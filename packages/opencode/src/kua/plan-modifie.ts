// kua_change: fichier propre à Kua (« le plan modifié »).
// Le fichier du plan est lu juste avant la question « prêt à réaliser ? », puis relu après la réponse : s'il a changé, sa
// version actuelle part avec le message, pour que l'IA ne suive pas l'ancienne. Appelé par kilocode/plan-followup.ts.
import fs from "fs/promises"

/** Au-delà, le texte n'est pas recopié dans le message : l'IA relit le fichier. */
const PLAN_MAX_OCTETS = 256 * 1024

/** Le texte du plan, ou undefined s'il ne peut pas être lu : effacé, illisible, pas un fichier ou trop gros. */
async function lire(fichier: string) {
  try {
    const etat = await fs.stat(fichier)
    if (!etat.isFile() || etat.size > PLAN_MAX_OCTETS) return undefined
    return await fs.readFile(fichier, "utf8")
  } catch {
    return undefined // La cause ne change rien à la suite : l'IA est prévenue par `illisible`.
  }
}

const illisible = (nom: string) =>
  `The plan file (${nom}) can no longer be read (deleted, unreadable or larger than 256 KB). ` +
  "Read the file again before you act, and tell the user if you cannot."

const modifie = (nom: string, texte: string) =>
  `The user edited the plan file (${nom}) after you presented it. The current version, in full, is between the ` +
  "updated_plan tags below. It replaces every earlier version of the plan, including any summary or todo list derived " +
  `from it.\n\n<updated_plan>\n${texte}\n</updated_plan>`

/**
 * Lit le plan maintenant et rend de quoi le relire plus tard : la phrase à joindre au message, ou undefined s'il n'a pas
 * changé (ou s'il n'y a pas de fichier de plan).
 */
export async function suivrePlan(fichier: string | undefined, nom: (fichier: string) => string) {
  if (!fichier) return async () => undefined
  const avant = await lire(fichier)
  return async () => {
    const apres = await lire(fichier)
    if (apres === undefined) return illisible(nom(fichier))
    if (apres === avant) return undefined
    return modifie(nom(fichier), apres)
  }
}

/** Le message d'aujourd'hui, suivi de la phrase sur le plan quand il y en a une. */
export const joindre = (message: string, note: string | undefined) => (note ? `${message}\n\n${note}` : message)
