// kua_change: fichier propre à Kua : les titres du résumé d'une conversation, traduits à l'affichage seulement. Le
// message gardé reste en anglais : le moteur relit son propre résumé pour écrire le suivant.

const TITRES: Record<string, string> = {
  "## Objective": "## Objectif",
  "## Important Details": "## Détails importants",
  "## Work State": "## État du travail",
  "### Completed": "### Terminé",
  "### Active": "### En cours",
  "### Blocked": "### Bloqué",
  "## Next Move": "## Prochaine étape",
  "## Relevant Files": "## Fichiers utiles",
}

export function traduireResume(texte: string, langue: string): string {
  if (langue !== "fr") return texte
  let code = false
  return texte
    .split("\n")
    .map((ligne) => {
      if (ligne.trimStart().startsWith("```")) code = !code
      const titre = ligne.trimEnd()
      return !code && Object.hasOwn(TITRES, titre) ? TITRES[titre] : ligne
    })
    .join("\n")
}

interface Message {
  role: string
  mode?: string
  summary?: unknown
}

/** La partie telle qu'elle se montre : dans le message de résumé, une vue de son texte aux titres traduits. */
export function partieAffichee<P extends object>(message: Message, partie: P, langue: () => string): P {
  const resume = message.role === "assistant" && (message.summary === true || message.mode === "compaction")
  if (!resume) return partie
  // Une vue, pas une copie : le texte qui arrive encore continue de s'afficher.
  return new Proxy(partie, {
    get(cible, cle) {
      const valeur: unknown = Reflect.get(cible, cle)
      return cle === "text" && typeof valeur === "string" ? traduireResume(valeur, langue()) : valeur
    },
  })
}
