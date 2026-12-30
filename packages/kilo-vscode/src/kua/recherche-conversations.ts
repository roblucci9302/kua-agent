// kua_change: module de Kua, côté extension : la recherche dans le contenu des conversations. La vue demande
// `kuaRecherche`, on interroge notre route du moteur (contrat dans packages/opencode/src/kua/recherche-conversations-route.ts)
// pour chaque dossier que l'historique liste, et on répond `kuaRechercheResultats`.
//
// Une réponse dépassée par une demande plus récente du même panneau est abandonnée. Moteur absent ou en erreur : la réponse
// est vide, la recherche par titre de la vue continue seule, et l'échec va au journal.
//
// `kuaCharger` : la vue ne connaît pas encore la conversation choisie ; elle est chargée, puis `kuaConversationChargee` le dit.
import { z } from "zod"

/** Les bornes de la route : un texte collé est raccourci plutôt que refusé. */
const MOTS_MAX = 12
const SIGNES_MAX = 256
const RESULTATS_MAX = 50
const ATTENTE_MAX_MS = 10_000

const demande = z.discriminatedUnion("type", [
  z.object({ type: z.literal("kuaRecherche"), requete: z.string(), numero: z.number() }),
  z.object({ type: z.literal("kuaCharger"), id: z.string() }),
])
const rendu = z.object({
  resultats: z.array(z.object({ id: z.string(), titre: z.string(), extrait: z.string() })),
  partiel: z.boolean().optional(),
})
type Rendu = z.infer<typeof rendu>

export type MessageRecherche = z.infer<typeof demande>
export type ReponseRecherche = {
  type: "kuaRechercheResultats"
  numero: number
  resultats: Rendu["resultats"]
  partiel: boolean
}

export type ReponseChargee = { type: "kuaConversationChargee"; id: string; ok: boolean }

type Serveur = { baseUrl: string; password: string }
export type Hote = {
  /** Le panneau : une demande plus récente du même abandonne la précédente. */
  cle: object
  serveur: () => Serveur | null | undefined
  /** Ceux que l'historique liste : le dossier ouvert et les copies de travail. */
  dossiers: () => Iterable<string>
  /** Donne cette conversation à la vue ; lève si elle ne le peut pas. */
  charger: (id: string) => Promise<void>
  repondre: (message: ReponseRecherche | ReponseChargee) => void
}

const enCours = new WeakMap<object, AbortController>()

const borner = (requete: string) => requete.trim().split(/\s+/).slice(0, MOTS_MAX).join(" ").slice(0, SIGNES_MAX)

async function interroger(serveur: Serveur, dossier: string, requete: string, signal: AbortSignal): Promise<Rendu> {
  const reponse = await fetch(`${serveur.baseUrl}/kua/recherche-conversations`, {
    method: "POST",
    headers: {
      authorization: `Basic ${Buffer.from(`kilo:${serveur.password}`).toString("base64")}`,
      "content-type": "application/json",
      "x-kilo-directory": encodeURIComponent(dossier),
    },
    body: JSON.stringify({ requete }),
    redirect: "error",
    signal,
  })
  if (!reponse.ok) throw new Error(`le moteur a répondu ${reponse.status}`)
  return rendu.parse(await reponse.json())
}

/** Un résultat de chaque dossier à tour de rôle, sans doublon : leurs classements ne se comparent pas. */
function meler(listes: Rendu["resultats"][]): Rendu["resultats"] {
  const plus = Math.max(0, ...listes.map((liste) => liste.length))
  const tous = Array.from({ length: plus }, (_, rang) => listes.flatMap((liste) => liste[rang] ?? [])).flat()
  return [...new Map(tous.map((trouve) => [trouve.id, trouve])).values()].slice(0, RESULTATS_MAX)
}

async function chercher({ requete, numero }: Extract<MessageRecherche, { type: "kuaRecherche" }>, hote: Hote): Promise<true> {
  enCours.get(hote.cle)?.abort()
  const abandon = new AbortController()
  enCours.set(hote.cle, abandon)
  const serveur = hote.serveur()
  const bornee = borner(requete)
  if (!serveur) console.warn("[Kua] recherche dans les conversations : moteur absent")
  const signal = AbortSignal.any([abandon.signal, AbortSignal.timeout(ATTENTE_MAX_MS)])
  const cibles = serveur && bornee ? [...new Set(hote.dossiers())].map((dossier) => ({ serveur, dossier })) : []
  const essais = await Promise.allSettled(
    cibles.map((cible) => interroger(cible.serveur, cible.dossier, bornee, signal)),
  )
  if (abandon.signal.aborted) return true
  const rendus = essais.flatMap((essai) => (essai.status === "fulfilled" ? [essai.value] : []))
  const [echec] = essais.flatMap((essai) => (essai.status === "rejected" ? [String(essai.reason)] : []))
  if (echec) console.warn("[Kua] recherche dans les conversations :", echec)
  hote.repondre({
    type: "kuaRechercheResultats",
    numero,
    resultats: meler(rendus.map((un) => un.resultats)),
    partiel: rendus.every((un) => un.partiel === true || un.resultats.length === 0) && rendus.some((un) => un.partiel),
  })
  return true
}

async function charger(id: string, hote: Hote): Promise<true> {
  const ok = await hote.charger(id).then(
    () => true,
    (erreur: unknown) => {
      console.warn("[Kua] conversation à ouvrir non chargée :", String(erreur))
      return false
    },
  )
  hote.repondre({ type: "kuaConversationChargee", id, ok })
  return true
}

/** `false` : ce message n'est pas pour nous. Sinon une promesse qui ne lève pas. */
export function routerRecherche(message: unknown, hote: Hote): false | Promise<true> {
  const lu = demande.safeParse(message)
  if (!lu.success) return false
  return lu.data.type === "kuaCharger" ? charger(lu.data.id, hote) : chercher(lu.data, hote)
}
