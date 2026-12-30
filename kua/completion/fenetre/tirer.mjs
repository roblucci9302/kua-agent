#!/usr/bin/env node
// kua_change: fichier propre à Kua (mesure de la complétion). Le tirage du jeu des fenêtres : 200 trous dans les longs fichiers écrits par
// Kua, à une graine fixe et à des commits fixes. Rejoué, il rend le même fichier, au signe près.
// Usage, dans une copie qui a l'histoire : node tirer.mjs              écrit jeu.jsonl
//                                         node tirer.mjs --verifier   0 identique, 1 différent, 3 pas pu vérifier
// Un trou : le curseur entre deux mots d'une ligne de code (lire-code.mjs), 6 000 signes avant au moins, 2 000 après la fin de sa ligne.
// Écartés : ce que Kilo a écrit, les essais et leurs données, les fichiers de textes, et tout fichier où le filtre de clés du moteur
// trouve quelque chose. Moins de fichiers que prévu : moins de trous, et le compte le dit ; aucun critère ne se relâche.
import { execFileSync } from "node:child_process"
import { createHash } from "node:crypto"
import { readFileSync, writeFileSync } from "node:fs"
import { resolve } from "node:path"
import { fileURLToPath } from "node:url"

import { ENTIERE, JEU, TAILLES } from "./jeu.mjs"
import { coupesDeLaLigne, langueDe, lectureDe, marquer, partDeChaines } from "./lire-code.mjs"
import { estCheminDeSecrets, sansLesCles, zonesParLaForme } from "./moteur.mjs"

const GRAINE = 20261230
const NOMBRE = 200
const PAR_FICHIER = 4
/** Là où les fichiers sont lus : le jeu ne bouge pas quand ils changent. */
const COMMIT = "d7e24e7a643f0eeeaa71168148c581da3a9002f7"
/** Kilo : la tête de sa branche, et le commit d'où part Kua. Un fichier que Kilo a retiré depuis n'est que dans le second. */
const AMONT = "d9a6c776f53262ee6d15362eb640cf3e5865b510"
const BASE = "c0b44ac0b63b4c8354db3b36ac0ed19a552ccc56"
/** Les fichiers de textes sont au-dessus de 80 %, et le reste sous 70 % : les scripts shell, où presque tout est entre guillemets. */
const PART_DE_TEXTES = 0.75

const DOSSIERS_D_ESSAIS = /(?:^|\/)(?:tests?|e2e|essais|__tests__|fixtures?|temoins)\/|\.(?:test|spec)\.\w+$/
export const estDUnEssai = (chemin) => DOSSIERS_D_ESSAIS.test(chemin)

/** Un hasard qui se rejoue (mulberry32) : un entier sous `borne`. */
function creerHasard(graine) {
  let etat = graine >>> 0
  return (borne) => {
    etat = (etat + 0x6d2b79f5) >>> 0
    let melange = Math.imul(etat ^ (etat >>> 15), etat | 1)
    melange ^= melange + Math.imul(melange ^ (melange >>> 7), melange | 61)
    return Math.floor((((melange ^ (melange >>> 14)) >>> 0) / 2 ** 32) * borne)
  }
}

function melanger(liste, hasard) {
  const melee = [...liste]
  for (let rang = melee.length - 1; rang > 0; rang--) {
    const autre = hasard(rang + 1)
    ;[melee[rang], melee[autre]] = [melee[autre], melee[rang]]
  }
  return melee
}

/** Aux trois tailles, ce que le filtre laisse partir est ce qu'il a reçu. */
const sortIntact = (debut, fin) =>
  Object.values(TAILLES).every(({ avant, apres }) => {
    const [pres, suite] = [debut.slice(-avant), fin.slice(0, apres)]
    const montre = sansLesCles({ debut: pres, fin: suite }, () => [])
    return montre?.debut === pres && montre.fin === suite
  })

/** Par ligne qui en a, ses coupes possibles : { fin, coupes }. */
function placesDe(texte, marques) {
  const places = []
  let debut = 0
  for (const ligne of texte.split("\n")) {
    const fin = debut + ligne.trimEnd().length
    const assezLoin = texte.length - fin >= ENTIERE.apres
    const coupes = assezLoin ? coupesDeLaLigne(texte, marques, debut, fin).filter((place) => place >= ENTIERE.avant) : []
    if (coupes.length > 0) places.push({ fin, coupes })
    debut += ligne.length + 1
  }
  return places
}

/** Pourquoi ce fichier est écarté, ou ses places. */
function examiner({ chemin, texte }) {
  if (!lectureDe(chemin)) return { raison: "pasDuCode" }
  if (estDUnEssai(chemin)) return { raison: "essais" }
  if (texte.length < ENTIERE.avant + ENTIERE.apres) return { raison: "courts" }
  const marques = marquer(texte, lectureDe(chemin))
  if (partDeChaines(texte, marques) > PART_DE_TEXTES) return { raison: "textes" }
  if (estCheminDeSecrets(chemin) || zonesParLaForme(texte).length > 0) return { raison: "cles" }
  const places = placesDe(texte, marques)
  return places.length > 0 ? { places } : { raison: "sansPlace" }
}

/** Au plus PAR_FICHIER trous de ce fichier, dans l'ordre du hasard, chacun sur sa ligne. */
function trousDuFichier({ chemin, texte, places }, hasard) {
  const empreinte = createHash("sha256").update(texte).digest("hex")
  const trous = []
  for (const { fin, coupes } of melanger(places, hasard)) {
    if (trous.length === PAR_FICHIER) break
    const position = coupes[hasard(coupes.length)]
    const debut = texte.slice(position - ENTIERE.avant, position)
    const suite = texte.slice(fin, fin + ENTIERE.apres)
    if (!sortIntact(debut, suite)) continue
    trous.push({ chemin, empreinte, position, langue: langueDe(chemin), reponse: texte.slice(position, fin), debut, fin: suite })
  }
  return trous
}

/** Un trou par fichier, puis un deuxième, jusqu'à `nombre` : aucun fichier ne pèse plus qu'il ne faut. */
export function tirer(fichiers, { graine, nombre }) {
  const hasard = creerHasard(graine)
  const comptes = { lus: fichiers.length, pasDuCode: 0, essais: 0, courts: 0, textes: 0, cles: 0, sansPlace: 0, admissibles: 0 }
  const admissibles = []
  for (const fichier of [...fichiers].sort((a, b) => (a.chemin < b.chemin ? -1 : 1))) {
    const { raison = "admissibles", places } = examiner(fichier)
    comptes[raison] += 1
    if (places) admissibles.push({ ...fichier, places })
  }
  const parFichier = melanger(admissibles, hasard).map((fichier) => trousDuFichier(fichier, hasard))
  const tires = Array.from({ length: PAR_FICHIER }, (_, tour) => parFichier.flatMap((siens) => siens.slice(tour, tour + 1))).flat().slice(0, nombre)
  return { trous: tires.map((trou, rang) => ({ id: `f-${String(rang + 1).padStart(3, "0")}`, ...trou })), comptes }
}

function lireLesFichiers() {
  const depot = fileURLToPath(new URL("../../../", import.meta.url))
  const git = (...arguments_) => execFileSync("git", ["-C", depot, ...arguments_], { encoding: "utf8", maxBuffer: 1e9 })
  const cheminsDe = (commit) => git("ls-tree", "-r", "-z", "--name-only", commit).split("\0").filter(Boolean)
  const deKilo = new Set([AMONT, BASE].flatMap(cheminsDe))
  // Un fichier à nous qui n'est pas du code n'a pas à être lu : ce serait télécharger des images.
  return cheminsDe(COMMIT)
    .filter((chemin) => !deKilo.has(chemin))
    .map((chemin) => ({ chemin, texte: lectureDe(chemin) ? git("show", `${COMMIT}:${chemin}`) : "" }))
}

function principal(verifier) {
  const { trous, comptes } = tirer(lireLesFichiers(), { graine: GRAINE, nombre: NOMBRE })
  const origine = { commit: COMMIT, amont: AMONT, base: BASE, graine: GRAINE, fichiers: new Set(trous.map(({ chemin }) => chemin)).size, comptes }
  const jeu = `${[origine, ...trous].map((ligne) => JSON.stringify(ligne)).join("\n")}\n`
  console.log(`${trous.length} trous dans ${origine.fichiers} fichiers ; fichiers de Kua : ${JSON.stringify(comptes)}`)
  if (!verifier) return writeFileSync(JEU, jeu)
  const identique = readFileSync(JEU, "utf8") === jeu
  console.log(identique ? "tirage rejoué : jeu identique" : "::error::le tirage rejoué rend un autre jeu")
  if (!identique) process.exitCode = 1
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    principal(process.argv[2] === "--verifier")
  } catch (erreur) {
    console.error(`::error::Tirage : pas pu travailler, ${erreur.message}`)
    process.exitCode = 3
  }
}
