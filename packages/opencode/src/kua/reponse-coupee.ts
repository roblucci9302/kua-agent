// kua : une réponse arrêtée par sa longueur maximale n'est pas une fin. Le moteur redemande la suite tout seul, avec n'importe
// quel modèle, sans rien écrire au nom de l'utilisateur. Chaque reprise est une demande payée comme une autre : après
// `REPRISES_MAX` réponses coupées de suite, il ne la redemande plus et l'avertissement de Kilo reste.
import type { ModelMessage } from "ai"
import { KiloSessionProcessor } from "@/kilocode/session/processor"
import type { MessageV2 } from "@/session/message-v2"

const REPRISES_MAX = 3

const SUITE = `[RESPONSE CUT OFF] Your previous response reached the maximum output length and stopped there. A tool call that was not complete did not run. Continue the task now, from the current state.
- Do not repeat what is already written or done.
- Work in smaller steps: one file per tool call, and a long file in several parts.
- Keep your reasoning short before the next tool call.`

const AVERTISSEMENTS: readonly string[] = [
  KiloSessionProcessor.OUTPUT_LENGTH_WARNING,
  KiloSessionProcessor.REASONING_LENGTH_WARNING,
]

/** Le compte d'un tour : combien de réponses coupées de suite, et celle dont la suite est demandée. */
export function suivreLesCoupures() {
  let deSuite = 0
  let coupee: MessageV2.Assistant["id"] | undefined
  return {
    /** Une réponse vient de finir : le moteur doit-il en demander la suite ? */
    noter(message: Pick<MessageV2.Assistant, "id" | "finish" | "error">, dernierPas: boolean) {
      deSuite = message.finish === "length" ? deSuite + 1 : 0
      const reprendre = deSuite > 0 && deSuite <= REPRISES_MAX && !message.error && !dernierPas
      coupee = reprendre ? message.id : undefined
    },
    aReprendre: () => coupee,
    attendUneSuite: (id: string | undefined) => id !== undefined && id === coupee,
    contexte: (id: string | undefined): ModelMessage[] =>
      id !== undefined && id === coupee ? [{ role: "user", content: SUITE }] : [],
  }
}

/** Ce que Kilo écrit dans le fil quand une réponse est coupée : faux dès que la suite arrive. */
export const avertissementsDeCoupure = (parts: readonly MessageV2.Part[]) =>
  parts.filter((part) => part.type === "text" && part.ignored === true && AVERTISSEMENTS.includes(part.text))
