// Les refus de la passerelle, dans la forme que le SDK de chaque fournisseur sait lire. Le texte de l'amont
// sert à choisir le code et n'est jamais recopié.
import { FOURNISSEURS } from "./fournisseurs.ts"
import type { CodeErreur, NomFormat, NomFournisseur } from "./types.ts"

// Le moteur réessaie dès qu'un message contient un nombre comme 429 ou des mots comme « timeout »
// (session/retry.ts) : ces phrases n'en ont pas.
export const MESSAGES: Record<CodeErreur, string> = {
  kua_session: "Session Kua absente ou fermée : reconnecte-toi.",
  kua_connexion: "Ce lien n'est plus valable : demandes-en un autre.",
  kua_demande: "Cette demande n'est pas permise par Kua.",
  kua_route: "Ce modèle ou ce chemin n'est pas proposé par Kua.",
  kua_contexte: "La conversation est trop longue pour ce modèle.",
  kua_plafond: "Le plafond de dépense du jour est atteint. Il se rouvre à minuit, heure UTC.",
  kua_fournisseur: "Ce fournisseur de modèles est indisponible chez Kua. Choisis un autre modèle.",
  kua_passager: "Le fournisseur de modèles ne répond pas pour le moment.",
}

const TROP_A_LA_FOIS = "Trop de demandes en même temps pour ce compte. La suivante partira dans un instant."
const ATTENTE_PLACE_SECONDES = "2"

const COMPLETION_A_SA_LIMITE =
  "La complétion a atteint sa limite de dépense du jour. Elle reprend à minuit, heure UTC ; l'agent a la sienne, à part."

export class RefusKua extends Error {
  readonly statut: number
  readonly code: CodeErreur
  readonly attente: string | undefined
  /** Pour le journal : un mot de notre vocabulaire ou un code système, jamais un texte reçu. */
  readonly motif: string | undefined
  /** Pour l'utilisateur ; par défaut, la phrase du code. */
  readonly phrase: string
  constructor(
    statut: number,
    code: CodeErreur,
    { attente, motif, phrase }: { attente?: string; motif?: string; phrase?: string } = {},
  ) {
    super(code)
    this.statut = statut
    this.code = code
    this.attente = attente
    this.motif = motif
    this.phrase = phrase ?? MESSAGES[code]
  }
}

/** Toutes les places du compte sont prises : l'agent réessaie de lui-même. */
export const refusSimultanees = () =>
  new RefusKua(429, "kua_passager", { motif: "simultanees", attente: ATTENTE_PLACE_SECONDES, phrase: TROP_A_LA_FOIS })

/** La limite de la complétion seule : l'agent n'est pas arrêté. */
export const refusPlafondCompletion = () =>
  new RefusKua(402, "kua_plafond", { motif: "completion", phrase: COMPLETION_A_SA_LIMITE })

function corpsErreur(format: NomFormat | undefined, { statut, code, phrase: message }: RefusKua): unknown {
  if (format === "anthropic") return { type: "error", error: { type: code, message } }
  if (format === "google") return { error: { code: statut, message, status: code } }
  return { error: { message, type: code, param: null, code } }
}

export function reponseErreur(format: NomFormat | undefined, refus: RefusKua): Response {
  const { statut, code, attente } = refus
  return new Response(JSON.stringify(corpsErreur(format, refus)), {
    status: statut,
    headers: {
      "content-type": "application/json",
      "x-kua-erreur": code,
      ...(attente === undefined ? {} : { "retry-after": attente }),
    },
  })
}

const ATTENTE_SIMPLE = /^(\d{1,6}(\.\d{1,3})?|[A-Z][a-z]{2}, \d{2} [A-Z][a-z]{2} \d{4} \d{2}:\d{2}:\d{2} GMT)$/
/** Clé refusée, solde vide, limite de dépense atteinte ou compte sans la conservation exigée, annoncés sous un statut qui dit autre chose. */
const SIGNES_PANNE =
  /API_KEY_INVALID|credit balance|API usage limits|enforced_spend_limit_reached|data retention enabled|Arrearage|p(?:re|ost)paidBillOverdue|CommodityNotPurchased|BudgetLimitExceeded/i
const QUOTA_EPUISE = /insufficient_quota/i
export const SIGNES_CONTEXTE =
  /prompt is too long|context_length_exceeded|maximum context length|input token count.{0,40}exceeds|Range of input length/i
const STATUTS_PANNE = [401, 402, 403, 404]
const STATUTS_PASSAGERS = [408, 429]

const soldeVide = (fournisseur: NomFournisseur, texte: string) =>
  SIGNES_PANNE.test(texte) || (!FOURNISSEURS[fournisseur].quotaEpuiseEstPassager && QUOTA_EPUISE.test(texte))

/** Traduit une réponse d'erreur de l'amont. */
export function refusDeLAmont(
  fournisseur: NomFournisseur,
  statut: number,
  texte: string,
  attenteRecue: string | null = null,
): RefusKua {
  const panne = statut < 400 || STATUTS_PANNE.includes(statut) || (statut < 500 && soldeVide(fournisseur, texte))
  if (panne) return new RefusKua(424, "kua_fournisseur", { motif: `amont_${statut}` })
  if (statut >= 500 || STATUTS_PASSAGERS.includes(statut)) {
    const attente = attenteRecue !== null && ATTENTE_SIMPLE.test(attenteRecue) ? { attente: attenteRecue } : {}
    return new RefusKua(statut, "kua_passager", { motif: `amont_${statut}`, ...attente })
  }
  if (statut === 413 || SIGNES_CONTEXTE.test(texte))
    return new RefusKua(413, "kua_contexte", { motif: `amont_${statut}` })
  return new RefusKua(400, "kua_demande", { motif: `amont_${statut}` })
}

/** Connexion jamais établie : la demande n'est pas partie, rien n'est facturé. Noms de Node et de Bun. */
const JAMAIS_PARTIE = new Set([
  "ECONNREFUSED",
  "ENOTFOUND",
  "EAI_AGAIN",
  "UND_ERR_CONNECT_TIMEOUT",
  "ConnectionRefused",
  "FailedToOpenSocket",
])
const CODE_SYSTEME = /^[A-Za-z_]{1,40}$/

/** Le code système d'une erreur ; jamais son message, qui peut citer une adresse ou une clé. */
export function codeDe(erreur: unknown): string {
  if (!(erreur instanceof Error)) return "inconnue"
  const cause = erreur.cause instanceof Error ? erreur.cause : erreur
  const code = "code" in cause ? cause.code : undefined
  return typeof code === "string" && CODE_SYSTEME.test(code) ? code : "sans_code"
}

export const jamaisPartie = (code: string) => JAMAIS_PARTIE.has(code)
