// Une erreur que l'amont écrit dans un flux déjà commencé (statut 200) : reconnue par la structure de
// l'événement, jamais par son texte, puis remplacée par la nôtre.
import { MESSAGES, SIGNES_CONTEXTE, refusDeLAmont } from "./erreurs.ts"
import type { RefusKua } from "./erreurs.ts"
import { FOURNISSEURS } from "./fournisseurs.ts"
import type { CodeErreur, NomFormat, NomFournisseur, Objet } from "./types.ts"
import { estObjet, objetOuVide } from "./usage.ts"

/** Rend l'erreur que porte l'événement, dans la forme de son fournisseur. */
function trouverErreur(format: NomFormat, evenement: Objet): unknown {
  // `response.incomplete` n'est pas une erreur : la réponse s'arrête à sa borne ou à un filtre.
  if (evenement.type === "response.failed") return objetOuVide(evenement.response).error ?? {}
  if (evenement.type === "error") return evenement.error ?? evenement
  if (evenement.type === undefined && evenement.error) return evenement.error
  // Forme propre à Alibaba : le code et le message à la racine, sans réponse.
  const nue = format === "chat" && evenement.choices === undefined && typeof evenement.code === "string"
  return nue ? evenement : undefined
}

// Une erreur de flux n'a pas de statut : celui que le même code aurait eu en réponse directe. Premier trouvé.
const STATUTS: [signe: RegExp, statut: number][] = [
  [/insufficient_quota/i, 429],
  [/auth|permission|billing|not_found|api_?key|access_?denied|arrearage/i, 401],
  [/too_large|context_length/i, 413],
  [/invalid|inspection|content|policy|bad_request/i, 400],
  [/overload|unavailable|server|internal|api_error|time_?out|throttl|rate_?limit|too_?many|exhausted/i, 503],
]
/** Code inconnu : panne définitive. Réessayer sans comprendre garderait une réservation à chaque fois. */
const STATUT_INCONNU = 401

function statutDe(erreur: Objet): number {
  const { code, type, status } = erreur
  if (typeof code === "number" && code >= 400 && code <= 599) return code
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
