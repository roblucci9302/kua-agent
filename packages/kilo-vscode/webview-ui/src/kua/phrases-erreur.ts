// kua_change: fichier propre à Kua (M6b-2, « la limite et les pannes »).
// Le titre et la phrase de la carte d'erreur, par cas (kua/erreur.ts) : des fonctions pures, sans la vue. Aucune phrase
// ne dit de réessayer quand la carte n'a pas de bouton. La limite du jour se rouvre à minuit UTC après la date du
// message en erreur (kua/passerelle/passerelle.ts compte par jour UTC), dite en heure locale : la date de l'affichage
// ferait dire faux à une carte relue le lendemain.
import type { Message } from "../types/messages"
import type { CasErreur } from "./erreur"
import { texteKua } from "./textes"

export type ContexteErreur = {
  /** La carte porte « Réessayer ». */
  bouton: boolean
  /** Date du message en erreur, en millisecondes ; absente : message introuvable. */
  cree: number | undefined
  maintenant: number
  langue: string
  /** Fuseau d'affichage ; absent : celui de la machine. */
  fuseau?: string
  /** Le geste qu'une conversation à côté a refusé (cas « annexe »). */
  geste?: string
}

/** Les cas dont la phrase change selon que la carte porte un bouton. */
const CAS_AVEC_BOUTON: readonly CasErreur[] = ["sature", "panne", "cle"]

/** La date d'un message : `time.created` en millisecondes, sinon `createdAt` en ISO. */
export function dateDuMessage(message: Pick<Message, "time" | "createdAt"> | undefined) {
  if (!message) return undefined
  const date = message.time?.created ?? Date.parse(message.createdAt)
  return Number.isFinite(date) ? date : undefined
}

const minuitUtcSuivant = (instant: number) => {
  const date = new Date(instant)
  return Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate() + 1)
}

/** « 01:00 » en français, « 1:00 AM » sinon (Kua parle français et anglais, kua/textes.ts). */
function heure(instant: number, { langue, fuseau }: ContexteErreur) {
  const francais = langue === "fr"
  const format = new Intl.DateTimeFormat(francais ? "fr-FR" : "en-US", {
    hour: francais ? "2-digit" : "numeric",
    minute: "2-digit",
    timeZone: fuseau,
  })
  // Selon la version d'ICU, une espace fine précède « AM » : une espace ordinaire partout.
  return format.format(instant).replace(/\u202f/g, " ")
}

function textesLimite(contexte: ContexteErreur) {
  const texte = (cle: string) => texteKua(contexte.langue, `kua.erreur.plafond.${cle}`) ?? ""
  const enCours = texte("titre")
  if (contexte.cree === undefined) return { titre: enCours, phrase: texte("phrase.inconnue") }
  const reprise = minuitUtcSuivant(contexte.cree)
  if (contexte.maintenant >= reprise) return { titre: texte("titre.passe"), phrase: texte("phrase.passe") }
  return { titre: enCours, phrase: texte("phrase").replace("{{heure}}", heure(reprise, contexte)) }
}

export function textesErreur(cas: CasErreur, contexte: ContexteErreur): { titre: string; phrase: string } {
  if (cas === "plafond") return textesLimite(contexte)
  const texte = (cle: string) => texteKua(contexte.langue, `kua.erreur.${cas}.${cle}`) ?? ""
  if (cas === "annexe") return { titre: texte("titre"), phrase: texte(contexte.geste ?? "commande") }
  const seule = !contexte.bouton && CAS_AVEC_BOUTON.includes(cas)
  return { titre: texte("titre"), phrase: texte(seule ? "phrase.seule" : "phrase") }
}
