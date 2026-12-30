// kua_change: fichier propre à Kua (mesure de la complétion). Les cinquante trous, lus depuis trous/*.txt. Module pur.
// Forme d'un trou dans un fichier « <langue>-<sorte>.txt » :
//   === <id> <sorte> <chemin>
//   le fichier entier, la bonne réponse entre ⟦ et ⟧
//   --- mauvaise
//   une réponse plausible mais fausse, mise à la place de la bonne
//   --- essai
//   l'essai, qui juge le comportement du fichier complété
import { createHash } from "node:crypto"
import { readdirSync, readFileSync } from "node:fs"
import { fileURLToPath } from "node:url"

const DOSSIER = fileURLToPath(new URL("./trous/", import.meta.url))
const BLOC = /^(\S+) (\S+) (\S+)\n([^⟦⟧]*)⟦([^⟦⟧]*)⟧([^⟦⟧]*)\n--- mauvaise\n([\s\S]*?)\n--- essai\n([\s\S]*)$/

export function lireTrous() {
  return readdirSync(DOSSIER)
    .filter((nom) => nom.endsWith(".txt"))
    .sort()
    .flatMap((nom) =>
      readFileSync(DOSSIER + nom, "utf8")
        .split(/^=== /m)
        .filter(Boolean)
        .map((bloc) => {
          const lu = BLOC.exec(bloc)
          if (!lu) throw new Error(`trou mal écrit dans ${nom} : ${bloc.split("\n")[0]}`)
          const [, id, sorte, chemin, debut, bonne, fin, mauvaise, essai] = lu
          return { id, langue: nom.split("-")[0], sorte, chemin, debut, fin: `${fin}\n`, bonne, mauvaise, essai }
        }),
    )
}

/** Ce qui dit que deux mesures ont posé les mêmes trous, à un signe près. */
export const empreinteDesTrous = (trous = lireTrous()) => createHash("sha256").update(JSON.stringify(trous)).digest("hex")
