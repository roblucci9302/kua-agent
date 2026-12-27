// kua_change: fichier propre à Kua. Un chemin tel qu'il se lit à l'écran. Partagé par l'extension et le panneau.

/** macOS range `/var` et `/tmp` sous `/private` : le moteur et l'éditeur n'écrivent pas toujours le même. */
const net = (chemin: string) =>
  chemin.replaceAll("\\", "/").replace(/\/+$/, "").replace(/^\/private(?=\/(var|tmp)\/)/, "")

/** Le dossier personnel, deviné quand l'appelant ne le connaît pas (le panneau). `Shared` n'est à personne. */
const PERSONNEL = /^\/(?:Users|home)\/(?!Shared\/)[^/]+/

/** Depuis le projet, sinon depuis le dossier personnel (« ~/ »), sinon en entier. Pour l'affichage seulement. */
export function cheminCourt(fichier: string, projet?: string, maison?: string): string {
  const complet = net(fichier)
  const sous = (racine?: string) => {
    const debut = racine ? `${net(racine)}/` : "/"
    return debut !== "/" && complet.startsWith(debut) ? complet.slice(debut.length) : undefined
  }
  const dansProjet = sous(projet)
  if (dansProjet) return dansProjet
  const chezLui = sous(maison ?? PERSONNEL.exec(complet)?.[0])
  return chezLui ? `~/${chezLui}` : fichier
}
