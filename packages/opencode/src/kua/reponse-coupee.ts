// kua : une réponse arrêtée par sa longueur maximale, ou perdue en route (connexion, panne du fournisseur), n'est pas une
// fin. Le moteur garde ce qui est affiché et redemande la suite tout seul, avec n'importe quel modèle, sans rien écrire au
// nom de l'utilisateur. Chaque reprise est une demande payée comme une autre : un seul compteur pour les deux cas, et après
// `REPRISES_MAX` réponses coupées de suite, plus aucune. L'avertissement de Kilo ou une erreur visible reste alors.
import type { ModelMessage } from "ai"
import { KiloSessionProcessor } from "@/kilocode/session/processor"
import { MessageV2 } from "@/session/message-v2"
import { SessionRetry } from "@/session/retry"

const REPRISES_MAX = 3

const TROP_LONGUE = `[RESPONSE CUT OFF] Your previous response reached the maximum output length and stopped there. A tool call that was not complete did not run. Continue the task now, from the current state.
- Do not repeat what is already written or done.
- Work in smaller steps: one file per tool call, and a long file in several parts.
- Keep your reasoning short before the next tool call.`

const PERDUE = `[RESPONSE CUT OFF] Your previous response was lost on the way: the connection or the provider failed. Whatever was received is above. Continue the task now, from the current state.
- Do not repeat what is already written or done.
- A tool call that is not shown above never ran.
- A tool call shown as interrupted or aborted may have acted in part: look at the current state before running it again.`

const AVERTISSEMENTS: readonly string[] = [
  KiloSessionProcessor.OUTPUT_LENGTH_WARNING,
  KiloSessionProcessor.REASONING_LENGTH_WARNING,
]

type Erreur = NonNullable<MessageV2.Assistant["error"]>
/** Une réponse perdue en route ; `error` : ce que le fournisseur ou le réseau en a dit, s'il a dit quelque chose. */
export interface Perte {
  readonly error?: Erreur
  /** Rien n'a été annoncé, ni fin ni panne. */
  readonly muette?: boolean
}

type Modele = Pick<MessageV2.Assistant, "providerID" | "modelID">
const nomDe = ({ providerID, modelID }: Modele) => `${providerID}/${modelID}`

/**
 * Ce que chaque modèle fait de ses fins, retenu tant que le moteur tourne. Un modèle qui les annonce et se tait a été coupé. Un
 * modèle jamais entendu qui répond deux fois sans rien annoncer est fait ainsi : sa réponse est finie, rien n'est repayé ensuite.
 */
const habitudes = new Map<string, "annonce" | "doute" | "muet">()
export const annonceSesFins = (modele: Modele) => void habitudes.set(nomDe(modele), "annonce")

const interrompu = ({ state }: MessageV2.ToolPart) => state.status === "error" && state.metadata?.interrupted === true
/** Un outil dont la boucle a le résultat, bon ou mauvais : elle l'enverra d'elle-même. */
const aRendu = (part: MessageV2.Part) =>
  part.type === "tool" &&
  !part.metadata?.providerExecuted &&
  (part.state.status === "completed" || (part.state.status === "error" && !interrompu(part)))

/** Une réponse muette mais complète est-elle la façon de faire de ce modèle ? Retient ce qu'elle en apprend. */
function estSaFacon(perte: Perte, modele: Modele, parts: readonly MessageV2.Part[]) {
  const connue = habitudes.get(nomDe(modele))
  // Rien d'écrit ni de rendu, ou un outil interrompu : ce n'est la façon de personne, la réponse est perdue.
  const entiere =
    parts.some((part) => aRendu(part) || (part.type === "text" && part.text.trim() !== "")) &&
    !parts.some((part) => part.type === "tool" && interrompu(part))
  if (!perte.muette || connue === "annonce" || !entiere) return false
  habitudes.set(nomDe(modele), connue ? "muet" : "doute")
  return connue !== undefined
}

interface Suite {
  readonly id: MessageV2.Assistant["id"]
  readonly consigne: string
  readonly numero: number
  readonly perte: Perte | undefined
}

/** Le compte d'un tour : combien de réponses coupées de suite, et celle dont la suite est demandée. */
export function suivreLesCoupures() {
  let deSuite = 0
  let suite: Suite | undefined
  const peutReprendre = (dernierPas: boolean) => deSuite < REPRISES_MAX && !dernierPas
  const attendUneSuite = (id: string | undefined) => id !== undefined && id === suite?.id
  return {
    peutReprendre,
    /** Une réponse vient de finir : le moteur doit-il en demander la suite ? */
    noter(message: Pick<MessageV2.Assistant, "id" | "finish" | "error">, dernierPas: boolean, perte?: Perte) {
      const coupee = perte !== undefined || message.finish === "length"
      const reprendre = coupee && peutReprendre(dernierPas) && !message.error
      deSuite = coupee ? deSuite + 1 : 0
      suite = reprendre
        ? { id: message.id, consigne: perte ? PERDUE : TROP_LONGUE, numero: deSuite, perte }
        : undefined
    },
    aReprendre: () => suite?.id,
    attendUneSuite,
    contexte: (id: string | undefined): ModelMessage[] =>
      suite && attendUneSuite(id) ? [{ role: "user", content: suite.consigne }] : [],
    /** Le temps à laisser à une panne avant de redemander, comme les autres reprises du moteur ; rien après une réponse trop longue. */
    attente() {
      if (!suite?.perte) return undefined
      const { error } = suite.perte
      const connue = MessageV2.APIError.isInstance(error) ? error : undefined
      const duree = Math.ceil(SessionRetry.delay(suite.numero, connue))
      return {
        duree,
        etat: {
          type: "retry" as const,
          attempt: suite.numero,
          message: connue?.data.message ?? KiloSessionProcessor.INCOMPLETE_RESPONSE_MESSAGE,
          next: Date.now() + duree,
        },
      }
    },
  }
}

/**
 * Finie sans raison, mais un outil a rendu son résultat : la boucle continue d'elle-même pour l'envoyer, comme chez Kilo. Rien
 * à redemander, donc rien à compter : un fournisseur qui n'annonce jamais ses fins peut travailler longtemps.
 */
const continueSeule = (finish: string | undefined, { error }: Perte, parts: readonly MessageV2.Part[]) =>
  !error && finish !== "error" && parts.some(aRendu)

/** La perte à rattraper, s'il y en a une. */
export function perteARattraper(
  perte: Perte | undefined,
  message: Pick<MessageV2.Assistant, "finish"> & Modele,
  parts: readonly MessageV2.Part[],
) {
  if (!perte || estSaFacon(perte, message, parts)) return undefined
  return continueSeule(message.finish, perte, parts) ? undefined : perte
}

/** L'erreur d'une réponse perdue sans explication, quand plus rien ne la reprend : l'écran la montre comme une panne du modèle. */
export const erreurDePerte = ({ providerID }: Pick<MessageV2.Assistant, "providerID">) =>
  KiloSessionProcessor.parseError(new KiloSessionProcessor.IncompleteResponseError(), { providerID, aborted: false })

/** Une erreur passagère après un début de réponse. Avant tout début, les tentatives de Kilo ont déjà eu lieu. */
export const estPassagere = (cause: unknown, error: Erreur, recu: KiloSessionProcessor.Attempt) =>
  (recu.text || recu.reasoning || recu.tool) &&
  !(cause instanceof KiloSessionProcessor.IncompleteResponseError) &&
  SessionRetry.retryable(error) !== undefined

/** Ce que Kilo écrit dans le fil quand une réponse est coupée : faux dès que la suite arrive. */
export const avertissementsDeCoupure = (parts: readonly MessageV2.Part[]) =>
  parts.filter((part) => part.type === "text" && part.ignored === true && AVERTISSEMENTS.includes(part.text))
