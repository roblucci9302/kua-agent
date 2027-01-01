// kua_change: module de Kua, côté extension : la conversation à côté (`/side`). La page demande `kuaAnnexe` ; on crée une
// conversation marquée (la marque et ses droits : packages/opencode/src/kua/annexe.ts), on l'ouvre à côté, puis on y envoie
// la question. Rien n'est envoyé à la principale et sa vue ne change pas. Un échec rend le texte et se dit.
// Essais : tests/unit/kua/annexe-ecran.test.ts.
import { z } from "zod"
import type { FilePartInput, KiloClient, Session } from "@kilocode/sdk/v2/client"
import type { SandboxPreference } from "../services/sandbox-preference"
import { sandboxSessionMetadata } from "../shared/sandbox-session"

export const COMMANDE_OUVRIR = "kua.annexe.ouvrir"
const MARQUEUR = "kua_annexe"
const LIEN = "kua.annexeDe"
const AGENT = "ask"

const identifiant = z.string().startsWith("ses")

/** La principale d'une annexe, d'après les informations de la conversation ; rien si elles sont absentes ou mal formées. */
export function annexeDe(metadata: Record<string, unknown> | null | undefined): string | undefined {
  const lu = identifiant.safeParse(metadata?.[LIEN])
  return lu.success ? lu.data : undefined
}

const demande = z.object({
  type: z.literal("kuaAnnexe"),
  sessionID: z.string(),
  text: z.string(),
  draft: z.string(),
  files: z.array(
    z.object({
      mime: z.string(),
      url: z.string(),
      filename: z.string().optional(),
      source: z.custom<FilePartInput["source"]>().optional(),
    }),
  ),
  providerID: z.string().optional(),
  modelID: z.string().optional(),
  variant: z.string().optional(),
})
type Demande = z.infer<typeof demande>

/** Ce qu'on attend d'une vue de conversation (KiloProvider). */
export type Vue = {
  kuaAnnexeAffichee: () => boolean
  waitForReady: () => Promise<void>
  registerSession: (session: Session) => void
  openSession: (sessionID: string, directory?: string) => Promise<void>
  postMessage: (message: unknown) => void
}

export type Hote = {
  client: () => KiloClient | null
  preference: SandboxPreference | undefined
  platform?: string
  /** Le dossier de cette conversation. */
  dossier: (sessionID: string) => string
  /** Ouvre l'annexe à côté et rend sa vue. */
  ouvrir: (session: Session, directory: string) => PromiseLike<Vue>
  repondre: (message: unknown) => void
}

/**
 * Le panneau qui montre déjà une annexe reçoit la nouvelle en onglet ; sinon un panneau neuf, sans onglet vide. Une vue qui
 * montre une autre conversation n'est jamais prise : l'ouvrir là arrêterait les processus de celle qu'elle quitte.
 */
export async function ouvrirACote<V extends Vue>(
  panneaux: Iterable<readonly [{ reveal: () => void }, V]>,
  neuf: () => V,
  session: Session,
  directory: string,
): Promise<V> {
  const pris = [...panneaux].find(([, vue]) => vue.kuaAnnexeAffichee())
  pris?.[0].reveal()
  const vue = pris?.[1] ?? neuf()
  await vue.waitForReady()
  // Avant d'ouvrir : sans cela la vue ne connaît pas la conversation.
  vue.registerSession(session)
  await vue.openSession(session.id, directory)
  if (!pris) vue.postMessage({ type: "kuaAnnexeSeule" })
  return vue
}

/** La vue, sauf si elle montre une annexe : ce qu'on ajoute à une saisie ou à la mémoire n'y va pas. */
export function sansAnnexe<T>(vue: T | undefined): T | undefined {
  const montre = (vue as Partial<Vue> | undefined)?.kuaAnnexeAffichee?.() // as: la fenêtre « Agents » n'a pas cette méthode
  return montre ? undefined : vue
}

async function creer(message: Demande, hote: Hote, client: KiloClient) {
  const lire = async (sessionID: string) => {
    const { data } = await client.session.get({ sessionID, directory: hote.dossier(message.sessionID) }, { throwOnError: true })
    if (!data) throw new Error("conversation introuvable")
    return data
  }
  const affichee = await lire(message.sessionID)
  // D'une annexe naît une sœur : la même principale, jamais une chaîne.
  const principale = affichee.permission?.find((regle) => regle.permission === MARQUEUR)?.pattern ?? affichee.id
  const origine = principale === affichee.id ? affichee : await lire(principale)
  const directory = origine.directory
  const model =
    message.providerID && message.modelID
      ? { providerID: message.providerID, id: message.modelID, ...(message.variant ? { variant: message.variant } : {}) }
      : origine.model
  const metadata = await sandboxSessionMetadata(hote.preference, client, directory, { [LIEN]: principale })
  const { data: session } = await client.session.create(
    {
      directory,
      platform: hote.platform,
      permission: [{ permission: MARQUEUR, pattern: principale, action: "deny" }],
      metadata,
      agent: AGENT,
      model,
    },
    { throwOnError: true },
  )
  return { session, directory, model }
}

type Raison = "ressource" | "creation" | "envoi"

const echec = (sessionID: string, raison: Raison, text: string, files: Demande["files"]) => ({
  type: "kuaAnnexeEchec" as const, // as: le type littéral que la page reconnaît
  sessionID,
  raison,
  text,
  files,
})

async function partir(message: Demande, hote: Hote): Promise<void> {
  const rendre = (raison: Raison) => hote.repondre(echec(message.sessionID, raison, message.draft, message.files))
  // Avant de créer : le moteur la refuse aussi, mais la conversation existerait, vide.
  if (message.files.some((file) => file.source?.type === "resource")) return rendre("ressource")
  const client = hote.client()
  if (!client) return rendre("creation")
  const ouverte = await creer(message, hote, client)
    .then(async (creee) => ({ ...creee, vue: await hote.ouvrir(creee.session, creee.directory) }))
    .catch((erreur: unknown) => {
      console.warn("[Kua] conversation à côté, création :", erreur)
      return undefined
    })
  if (!ouverte) return rendre("creation")
  if (!message.text && message.files.length === 0) return
  const { session, directory, model, vue } = ouverte
  const parts = [
    ...message.files.map((file) => ({ type: "file" as const, ...file })), // as: le type littéral d'une pièce
    { type: "text" as const, text: message.text }, // as: le type littéral d'un texte
  ]
  try {
    await client.session.promptAsync(
      {
        sessionID: session.id,
        directory,
        parts,
        agent: AGENT,
        model: model && { providerID: model.providerID, modelID: model.id },
        variant: model?.variant,
      },
      { throwOnError: true },
    )
  } catch (erreur) {
    console.warn("[Kua] conversation à côté, envoi :", erreur)
    vue.postMessage(echec(session.id, "envoi", message.text, message.files))
  }
}

/** Traite `kuaAnnexe` ; rien pour un autre message. */
export function routerAnnexe(message: unknown, hote: Hote): Promise<void> | undefined {
  const lu = demande.safeParse(message)
  return lu.success ? partir(lu.data, hote) : undefined
}
