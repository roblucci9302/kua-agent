// Faux masquages : dans trois projets libres, chaque `.env.example` est copié comme le ferait un utilisateur, puis chaque
// fichier suivi par git passe par le masque. Tout masquage hors d'un fichier `.env*` est montré : c'est un faux, ou un secret
// d'exemple recopié ailleurs. Trois issues : 0 mesuré, 2 pas pu mesurer.
import { copyFileSync, existsSync, readFileSync, statSync } from "node:fs"
import path from "node:path"
import { SecretsDuProjet } from "@/kua/secrets-projet"

const dossier = process.argv[2] ?? ""
const suivis = Bun.spawnSync(["git", "-C", dossier, "ls-files", "-z"]).stdout.toString().split("\0").filter(Boolean)
if (suivis.length === 0) {
  console.error("pas pu mesurer : aucun fichier")
  process.exit(2)
}
const env = (nom: string) => path.basename(nom).startsWith(".env")
const FIN = /\.(example|sample|template)$/
let copies = 0
for (const nom of suivis.filter((un) => env(un) && FIN.test(un))) {
  const neuf = path.join(dossier, nom.replace(FIN, ""))
  if (existsSync(neuf)) continue
  copyFileSync(path.join(dossier, nom), neuf)
  copies++
}
const projet = new SecretsDuProjet(dossier)
const debut = performance.now()
await projet.regarder()
const premier = performance.now() - debut
const encore = performance.now()
await projet.regarder()
const second = performance.now() - encore
console.log(`avertissement : ${projet.aDire() ?? "aucun"}`)
const MARQUE = /\[valeur de [^\]]* masquée par Kua\]/g
let lus = 0
let touches = 0
const noms = new Map<string, number>()
const debutMasque = performance.now()
for (const nom of suivis) {
  const chemin = path.join(dossier, nom)
  if (env(nom) || !existsSync(chemin) || !statSync(chemin).isFile() || statSync(chemin).size > 2_000_000) continue
  const texte = readFileSync(chemin, "utf8")
  if (texte.includes("\0")) continue
  lus++
  const rendu = projet.masquer(texte)
  if (rendu === texte) continue
  touches++
  for (const [marque] of rendu.matchAll(MARQUE)) noms.set(marque, (noms.get(marque) ?? 0) + 1)
  const ligne = rendu.split("\n").findIndex((une) => une.search(MARQUE) >= 0)
  if (touches <= 60) console.log(`${nom}:${ligne + 1}\n  avant : ${texte.split("\n")[ligne]?.trim().slice(0, 160)}\n  après : ${rendu.split("\n")[ligne]?.trim().slice(0, 160)}`)
}
console.log(`RESULTAT ${path.basename(dossier)} : ${copies} .env copiés, ${projet.lectures} fichiers de secrets lus, ${lus} fichiers passés, ${touches} touchés`)
console.log(`durées : premier parcours ${premier.toFixed(0)} ms, suivant ${second.toFixed(0)} ms, masque de tout ${(performance.now() - debutMasque).toFixed(0)} ms`)
for (const [marque, fois] of noms) console.log(`  ${fois} × ${marque}`)
if (projet.lectures === 0) {
  console.error("pas pu mesurer : aucun fichier de secrets lu")
  process.exit(2)
}
process.exit(0)
