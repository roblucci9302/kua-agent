// kua_change: fichier propre à Kua (« les finitions du panneau »).
// La copie d'une conversation, demandée par la barre latérale comme par la fenêtre à plusieurs agents.
// Le moteur écrit « (fork #1) », calculé sur le seul titre de l'original : deux copies d'une même conversation portaient
// le même nom, et en anglais. Kua renomme la copie, d'après les titres déjà pris : « (copie) », puis « (copie 2) ».
// Pendant une réponse, la copie s'arrête avant elle : ce qui précède est fini, et la demande en cours revient dans la
// zone de saisie de la copie, sans partir. Une panne se dit en une phrase.
import type { KiloClient, Message, Part, Session, SessionStatus } from "@kilocode/sdk/v2/client"
import { forkSession, type ForkContext } from "../agent-manager/fork-session"
import { isRunningStatus } from "../session-status"
import { estTitreParDefaut } from "../../webview-ui/src/kua/titre"

/** Les textes de l'extension, dans la langue de Kua. */
type Texte = (cle: string) => string

const SUFFIXES = /(?: \((?:fork #\d+|copie(?: \d+)?|copy(?: \d+)?)\))+$/

/** Le premier nom de copie de `titre` qui n'est pas pris. */
export function titreCopie(titre: string, pris: ReadonlySet<string>, mot: string): string {
  for (let rang = 1; ; rang++) {
    const essai = `${titre} (${mot}${rang === 1 ? "" : ` ${rang}`})`
    if (!pris.has(essai)) return essai
  }
}

// Un renommage à la fois : deux copies presque simultanées liraient les mêmes titres pris. `nommer` n'échoue jamais.
let enCours: Promise<unknown> = Promise.resolve()

/** Renomme la copie que le moteur vient de faire. En cas d'échec, elle garde le nom du moteur. */
export function nommerCopie(client: KiloClient, copie: Session, directory: string, texte: Texte): Promise<Session> {
  const suite = enCours.then(() => nommer(client, copie, directory, texte))
  enCours = suite
  return suite
}

async function nommer(client: KiloClient, copie: Session, directory: string, texte: Texte): Promise<Session> {
  try {
    const origine = copie.title.replace(SUFFIXES, "")
    const titre = estTitreParDefaut(origine) ? texte("kua.session.nouvelle") : origine
    const { data: voisines } = await client.session.list(
      { directory, search: titre, limit: 1000 },
      { throwOnError: true },
    )
    const nom = titreCopie(titre, new Set(voisines.map((s) => s.title)), texte("kua.copie.mot"))
    const { data } = await client.session.update({ sessionID: copie.id, directory, title: nom }, { throwOnError: true })
    return data
  } catch (erreur) {
    console.warn("[Kua] nom de la copie :", erreur)
    return copie
  }
}

type Echange = { info: Message; parts: Part[] }

// Un résumé automatique ou une relance du moteur sont aussi des messages « user » : ils ne sont pas une demande.
const demande = (m: Echange) =>
  m.info.role === "user" && !m.parts.every((p) => p.type === "compaction" || (p.type === "text" && p.synthetic))

/** La demande à laquelle le moteur répond, ou va répondre ; `undefined` : rien n'attend de réponse. */
export function demandeEnCours(messages: readonly Echange[]): string | undefined {
  const demandes = messages.filter(demande).map((m) => m.info.id)
  const reponse = messages.map((m) => m.info).findLast((info) => info.role === "assistant")
  if (reponse?.role !== "assistant") return demandes[0]
  const finie =
    reponse.error !== undefined ||
    (reponse.time.completed !== undefined && !["tool-calls", "unknown", undefined].includes(reponse.finish))
  if (finie) return demandes.find((id) => id > reponse.parentID)
  return demandes.findLast((id) => id <= reponse.parentID)
}

export interface Copie {
  sessionID: string
  worktreeId?: string
  /** Le message d'où l'utilisateur repart ; absent : la conversation entière. */
  messageID?: string
  /** L'état de la conversation, s'il est déjà connu ; sinon le moteur le dit. */
  etat?: SessionStatus["type"]
  texte: Texte
  /** La copie est faite et nommée ; `messageID` : le message à remettre dans sa zone de saisie. */
  annoncer: (copie: Session, messageID: string | undefined) => void
  /** La copie n'a pas pu se faire : la phrase à montrer. */
  dire: (phrase: string) => void
}

type Contexte = Omit<ForkContext, "postError" | "notifyForked" | "registerSession">

/** Fait la copie par le chemin de Kilo (`forkSession`), coupée avant la réponse en cours, puis la nomme. */
export async function copierConversation(ctx: Contexte, copie: Copie): Promise<void> {
  const echec = (cause: unknown) => {
    ctx.log("[Kua] copie :", cause)
    copie.dire(copie.texte("kua.copie.echec"))
  }
  try {
    const client = ctx.getClient()
    const arbre = copie.worktreeId ? ctx.state?.getWorktree(copie.worktreeId)?.path : undefined
    const directory = arbre ?? ctx.directory ?? ""
    const { sessionID, messageID } = copie
    const etat =
      copie.etat ??
      (await client.session.status({ directory }, { throwOnError: true })).data?.[sessionID]?.type ??
      "idle"
    let debut: string | undefined
    if (isRunningStatus(etat)) {
      try {
        debut = demandeEnCours((await client.session.messages({ sessionID, directory }, { throwOnError: true })).data)
      } catch (cause) {
        // Sans l'historique, on ne sait pas où la réponse en cours commence : pas de copie à l'aveugle.
        ctx.log("[Kua] copie :", cause)
        return copie.dire(copie.texte("kua.copie.attends"))
      }
    }
    // La coupe est au message cliqué, sauf s'il attend derrière la réponse en cours.
    const coupe = debut && !(messageID && messageID < debut) ? debut : messageID
    let faite: Session | undefined
    await forkSession(
      { ...ctx, postError: echec, notifyForked: (session) => (faite = session), registerSession: () => {} },
      sessionID,
      copie.worktreeId,
      coupe,
    )
    if (!faite) return
    copie.annoncer(await nommerCopie(client, faite, directory, copie.texte), messageID ?? debut)
  } catch (erreur) {
    echec(erreur)
  }
}
