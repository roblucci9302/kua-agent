// Une erreur que l'amont écrit dans un flux déjà commencé (statut 200) : reconnue par la structure de
// l'événement, jamais par son texte, puis remplacée par la nôtre.
import { MESSAGES, RefusKua, SIGNES_CONTEXTE, refusDeLAmont } from "./erreurs.ts"
import { FOURNISSEURS } from "./fournisseurs.ts"
import { estObjet } from "./types.ts"
import type { CodeErreur, NomFormat, NomFournisseur, Objet } from "./types.ts"
import { listeOuVide, objetOuVide } from "./usage.ts"

/** Définitif : réessayer sans comprendre garderait une réservation à chaque fois. */
export const REFUS_ILLISIBLE = new RefusKua(424, "kua_fournisseur", { motif: "illisible" })

const CHAMPS_GOOGLE = ["candidates", "usageMetadata", "promptFeedback"]

/** Dit si l'objet a la forme d'un événement de réponse. Les types nouveaux d'Anthropic et d'OpenAI en sont. */
function estReponse(format: NomFormat, evenement: Objet): boolean {
  if (format === "chat") return Array.isArray(evenement.choices)
  if (format === "google") return CHAMPS_GOOGLE.some((champ) => evenement[champ] !== undefined)
  return typeof evenement.type === "string"
}

const present = (valeur: unknown) => valeur !== undefined && valeur !== null && valeur !== ""

/** Une réponse finie en erreur sans dire laquelle : une panne en route, que l'agent reprend. Un refus, lui, se nomme. */
const SANS_DETAIL: Objet = { type: "server_error" }

/** Au format `chat`, l'erreur peut n'être posée que sur la réponse qu'elle interrompt, parfois sans détail. */
function erreurDUnChoix(evenement: Objet): unknown {
  const rate = listeOuVide(evenement.choices)
    .map(objetOuVide)
    .find((choix) => present(choix.error) || choix.finish_reason === "error")
  return rate && (present(rate.error) ? rate.error : SANS_DETAIL)
}

/** Rend l'erreur que porte l'événement, dans la forme de son fournisseur. */
function trouverErreur(format: NomFormat, evenement: Objet): unknown {
  // `response.incomplete` n'est pas une erreur : la réponse s'arrête à sa borne ou à un filtre.
  if (evenement.type === "response.failed") return objetOuVide(evenement.response).error ?? {}
  if (present(evenement.error)) return evenement.error
  const duChoix = format === "chat" ? erreurDUnChoix(evenement) : undefined
  if (duChoix !== undefined) return duChoix
  // Le code et le message peuvent aussi être posés à la racine (Alibaba), sous n'importe quel type.
  const posee = present(evenement.message) && (present(evenement.code) || present(evenement.status))
  return posee || evenement.type === "error" || !estReponse(format, evenement) ? evenement : undefined
}

// Une erreur de flux n'a pas de statut : celui que le même code aurait eu en réponse directe. Premier trouvé.
const STATUTS: [signe: RegExp, statut: number][] = [
  [/insufficient_quota/i, 429],
  [/auth|permission|billing|not_found|api_?key|access_?denied|arrearage/i, 401],
  [/too_large|context_length/i, 413],
  // Débits d'abord : Alibaba nomme l'un d'eux `throttling.data_inspection`.
  [/throttl|rate_?limit|limit_?requests|limit_?burst|too_?many/i, 429],
  [/invalid|inspection|content|policy|bad_request/i, 400],
  [/overload|unavailable|server|internal|api_error|time_?out|exhausted/i, 503],
]
/** Code inconnu : définitif, comme un événement illisible. */
const STATUT_INCONNU = 401
const STATUT_HTTP = /^[45]\d\d$/

function statutDe(erreur: Objet): number {
  const { code, type, status } = erreur
  if (STATUT_HTTP.test(String(code))) return Number(code)
  const etiquette = [code, type, status].filter((valeur) => typeof valeur === "string").join(" ")
  return STATUTS.find(([signe]) => signe.test(etiquette))?.[1] ?? STATUT_INCONNU
}

export function lireErreurDeFlux(fournisseur: NomFournisseur, evenement: Objet): RefusKua | undefined {
  const trouvee = trouverErreur(FOURNISSEURS[fournisseur].format, evenement)
  if (trouvee === undefined) return undefined
  const erreur = estObjet(trouvee) ? trouvee : {}
  const texte = JSON.stringify(trouvee)
  return refusDeLAmont(fournisseur, SIGNES_CONTEXTE.test(texte) ? 413 : statutDe(erreur), texte)
}

/** Les codes que le moteur sait classer dans un flux (provider/error.ts) : rejouable, trop long, définitif. */
const CODES_MOTEUR: Partial<Record<CodeErreur, string>> = {
  kua_passager: "server_error",
  kua_contexte: "context_length_exceeded",
}
const DEFINITIF = "424"

const ecrire = (evenement: Objet) => `data: ${JSON.stringify(evenement)}\n\n`

/** Sans réponse commencée, le SDK d'Anthropic ferait de toute erreur une panne 500, donc rejouable. */
const DEBUT_ANTHROPIC = ecrire({ type: "message_start", message: { usage: { input_tokens: 0 } } })

/** `premier` : aucun autre événement n'est passé avant. */
export function ecrireErreurDeFlux(format: NomFormat, { code, statut }: RefusKua, premier: boolean): string {
  const erreur = { type: code, code: CODES_MOTEUR[code] ?? DEFINITIF, message: MESSAGES[code] }
  if (format === "openai") return ecrire({ type: "error", sequence_number: 0, error: { ...erreur, param: null } })
  // Le SDK de Google saute un événement d'erreur sans rien dire ; `candidates` illisible l'oblige à le signaler.
  // Le moteur n'en voit que le texte, où UNAVAILABLE veut dire « réessayer ».
  if (format === "google") {
    const status = code === "kua_passager" ? "UNAVAILABLE" : code
    return ecrire({ error: { code: statut, message: erreur.message, status, details: [{ reason: code }] }, candidates: code })
  }
  // Ici le moteur ne reçoit que `message`, qu'il lit comme du JSON s'il le peut : l'erreur entière y voyage.
  const message = JSON.stringify({ type: "error", error: erreur })
  if (format === "chat") return ecrire({ error: { ...erreur, message, param: null } })
  return `${premier ? DEBUT_ANTHROPIC : ""}event: error\n${ecrire({ type: "error", error: { type: code, message } })}`
}
