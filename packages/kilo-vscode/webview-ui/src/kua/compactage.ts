// kua_change: fichier propre à Kua : où en est le résumé d'une conversation. Le moteur crée le message « compaction »
// AVANT d'écrire le résumé : l'état se lit sur le message de résumé qui lui répond.

export interface MessageResume {
  id: string
  role: string
  parentID?: string
  mode?: string
  summary?: unknown
  error?: { name: string }
  finish?: string
  time?: { completed?: number }
  tokens?: { input: number; output: number }
}

export type EtatResume = "encours" | "faite" | "echec"

const estResume = (m: MessageResume) => m.role === "assistant" && (m.summary === true || m.mode === "compaction")
const fini = (m: MessageResume) => !m.error && (!!m.finish || !!m.time?.completed)

/** L'état du résumé demandé par le message `id`. `occupe` : la session travaille encore. */
export function etatResume(messages: readonly MessageResume[], id: string, occupe: boolean): EtatResume {
  const resume = messages.filter((m) => m.parentID === id && estResume(m)).at(-1)
  if (resume?.error) return "echec"
  if (resume && fini(resume)) return "faite"
  if (occupe) return "encours"
  if (resume) return "echec"
  // Rien encore : la session n'est pas encore partie, sauf si une autre demande a déjà suivi.
  const ici = messages.findIndex((m) => m.id === id)
  return messages.slice(ici + 1).some((m) => m.role === "user") ? "echec" : "encours"
}

/** Vrai quand la dernière mesure connue est celle du résumé : elle compte l'ancienne conversation, pas la nouvelle. */
export function attendDemande(messages: readonly MessageResume[]): boolean {
  for (let i = messages.length - 1; i >= 0; i -= 1) {
    const m = messages[i]!
    if (m.role !== "assistant") continue
    if (estResume(m)) {
      if (fini(m)) return true
      continue
    }
    if (m.tokens && m.tokens.input + m.tokens.output > 0) return false
  }
  return false
}
