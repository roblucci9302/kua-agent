// kua_change: module de Kua (« ce que l'IA qui résume reçoit est vrai »). Deux erreurs vues avec de vrais modèles : une sortie
// coupée pour le résumé passait pour un fichier tronqué ou jamais lu, et les étapes gardées mot pour mot après le résumé,
// inconnues de l'IA qui résume, lui faisaient écrire que rien n'avait été modifié. Pur : ni disque, ni moteur.
import type { SessionV1 } from "@opencode-ai/core/v1/session"
import * as TextStream from "@/kilocode/text-stream"

const MAX_APPELS = 30
const MAX_CIBLE = 160
const SUITE = "…"
/** Où un appel dit sur quoi il porte, du plus parlant au moins parlant. Jamais un champ qui porte un contenu. */
const CIBLES = ["filePath", "path", "command", "pattern", "url", "query", "description"] as const
const CHEMINS: readonly string[] = ["filePath", "path"]
/** Tout ce qu'un modèle peut lire comme un retour à la ligne. */
const FIN_DE_LIGNE = /[\r\n\u2028\u2029]/
/** Un nom de fichier ou une adresse, écrits par d'autres, ne doivent ni fermer ni rouvrir la section. */
const BALISE = /<(?=\s*\/?\s*kept-steps)/gi
const FICHIER_DE_PATCH = /^\*\*\* (?:(?:Add|Update|Delete) File|Move to): (.+)$/gm

/** La marque d'une sortie coupée pour le résumé. Elle reste vraie si la sortie était déjà tronquée par l'outil. */
export const marqueDeCoupure = (omis: number) =>
  `[Shortened for this summary only: omitted ${omis} chars. The agent received more than is shown here. This cut does not mean the file or output is truncated or unread, so do not report it as such; at most note that it can be read again for details.]`

/** Une ligne bornée : d'un chemin on garde la fin (le nom du fichier), du reste le début. */
function borner(texte: string, chemin: boolean) {
  const ligne = texte.trim().split(FIN_DE_LIGNE)[0]!.trim().replace(BALISE, "‹") // remplacé, pas retiré : « <</ » se reformerait
  if (ligne.length <= MAX_CIBLE) return ligne
  if (chemin) return SUITE + ligne.slice(-MAX_CIBLE)
  return TextStream.safeSlice(ligne, MAX_CIBLE) + SUITE
}

function cible(entree: Record<string, unknown>) {
  // Un patch porte ses fichiers dans son texte : les noms seuls en sortent.
  if (typeof entree.patchText === "string") {
    const fichiers = [...entree.patchText.matchAll(FICHIER_DE_PATCH)].map((trouve) => trouve[1]!.trim())
    return borner(fichiers.join(", "), false)
  }
  for (const nom of CIBLES) {
    const valeur = entree[nom]
    if (typeof valeur === "string" && valeur.trim()) return borner(valeur, CHEMINS.includes(nom))
  }
  return ""
}

function ligne(part: SessionV1.ToolPart) {
  const sur = cible(part.state.input)
  const appel = sur ? `- ${part.tool}: ${sur}` : `- ${part.tool}`
  if (part.state.status === "completed") return appel
  return `${appel} (${part.state.status === "error" ? "failed" : "not finished"})`
}

/** La section qui annonce les étapes gardées après le résumé ; rien quand aucune ne l'est. */
export function etapesGardees(gardes: readonly SessionV1.WithParts[]) {
  const etapes = gardes.filter((message) => message.info.role === "assistant")
  if (!etapes.length) return undefined
  const appels = etapes.flatMap((message) =>
    message.parts.filter((part): part is SessionV1.ToolPart => part.type === "tool"),
  )
  const omis = Math.max(0, appels.length - MAX_APPELS)
  return [
    "<kept-steps>",
    `The last ${etapes.length} steps of the conversation are not in the history you were given: they follow your summary word for word, and the agent will see them in full.`,
    ...(appels.length ? ["Their tool calls, oldest first:"] : ["They contain no tool call."]),
    ...(omis ? [`(${omis} earlier calls not listed)`] : []),
    ...appels.slice(omis).map(ligne),
    'Do not state that nothing was done, or that no file was changed, after the history you were given. Write the "Active" work and the "Next Move" with these steps in mind, without guessing their results.',
    "</kept-steps>",
  ].join("\n")
}
