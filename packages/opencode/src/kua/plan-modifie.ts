// kua_change: fichier propre à Kua (« le plan modifié »).
// Le fichier du plan est lu juste avant la question « prêt à réaliser ? », puis relu après la réponse : s'il a changé, sa
// version actuelle part avec le message, pour que l'IA ne suive pas l'ancienne. Appelé par kilocode/plan-followup.ts.
import fs from "fs/promises"

/** Au-delà, le texte n'est pas recopié dans le message : l'IA relit le fichier. */
const PLAN_MAX_OCTETS = 256 * 1024

/** `texte` : absent si le plan est effacé, illisible, pas un fichier ou trop gros ; `marque` dit alors s'il a changé. */
async function lire(fichier: string): Promise<{ texte?: string; marque: string }> {
  try {
    const etat = await fs.stat(fichier)
    const marque = `${etat.size} ${etat.mtimeMs}`
    if (!etat.isFile() || etat.size > PLAN_MAX_OCTETS) return { marque }
    return { texte: await fs.readFile(fichier, "utf8"), marque }
  } catch {
    return { marque: "illisible" } // La cause ne change rien à la suite : l'IA est prévenue par `illisible`.
  }
}

const illisible = (nom: string) =>
  `The plan file (${nom}) can no longer be read (deleted, unreadable or larger than 256 KB). ` +
  "Read the file again before you act, and tell the user if you cannot."

/** Le plan est une donnée : il ne peut ni fermer son cadre ni en ouvrir un autre. */
const enfermer = (texte: string) => texte.replace(/<(?=\s*\/?\s*updated_plan)/gi, "&lt;")

// Qui a changé le fichier n'est pas connu : l'utilisateur, le plus souvent, mais aussi un autre programme.
const modifie = (nom: string, texte: string) =>
  `The plan file (${nom}) changed after you presented it. The current version, in full, is between the ` +
  "updated_plan tags below. It replaces every earlier version of the plan, including any summary or todo list derived " +
  `from it.\n\n<updated_plan>\n${enfermer(texte)}\n</updated_plan>`

/**
 * Lit le plan maintenant et rend de quoi le relire plus tard : la phrase à joindre au message, ou undefined s'il n'a pas
 * changé (ou s'il n'y a pas de fichier de plan).
 */
export async function suivrePlan(fichier: string | undefined, nom: (fichier: string) => string) {
  if (!fichier) return async () => undefined
  const avant = await lire(fichier)
  return async () => {
    const apres = await lire(fichier)
    if (apres.texte === undefined) return apres.marque === avant.marque ? undefined : illisible(nom(fichier))
    if (apres.texte === avant.texte) return undefined
    return modifie(nom(fichier), apres.texte)
  }
}

/** Le message d'aujourd'hui, suivi de la phrase sur le plan quand il y en a une. */
export const joindre = (message: string, note: string | undefined) => (note ? `${message}\n\n${note}` : message)
