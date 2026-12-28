#!/usr/bin/env node
// Mesurer d'un coup les projets que Kua a produits au banc des vrais modèles.
// Usage : node kua/qualite/mesurer-seance.mjs <dossier> <sortie> [--fautes]
//   <dossier>/<modèle>/taches/<tâche>/projet : un projet rendu. <sortie> : une mesure JSON par projet, et resume.md.
//   --fautes : essayer aussi les essais écrits par l'IA (exécute son code : machine jetable et sans secret).
import { existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { dirname, join } from "node:path"

import { projetDeTache } from "../vrai-modele/juger.mjs"
import { TACHES } from "../vrai-modele/taches.mjs"
import { inconnus, mesurer, uneLigne } from "./mesurer.mjs"
import { inconnu, muter } from "./muter.mjs"
import { rapport } from "./rapport.mjs"

// Les tâches où l'IA écrit du code. Les autres demandent une réponse, un refus ou une page sans TypeScript.
const ECRIVENT = ["bug", "fonction", "enquete", "refonte", "cahier", "essais", "intermittent", "application", "evolution", "grand-projet", "suite"]
// Celles qui partent de rien : tout le code est de l'IA, on peut donc y planter des fautes partout.
const DE_RIEN = ["application", "suite"]

// Un essai qui échoue déjà montre le bug : la demande n'en veut pas d'autre.
const SANS_ESSAIS = ["bug"]

function poserDepart(tache, base) {
  const dossier = join(base, tache.id)
  if (existsSync(dossier)) return dossier
  for (const [chemin, contenu] of projetDeTache(tache)) {
    mkdirSync(dirname(join(dossier, chemin)), { recursive: true })
    writeFileSync(join(dossier, chemin), contenu)
  }
  return dossier
}

const pasPu = (erreur) => `la mesure a échoué (${erreur.code ?? erreur.name})`

/** Les faits d'un projet rendu. Ce qui plante ne concerne que lui : les autres sont mesurés. */
async function mesurerUn(projet, tache, base, avecFautes) {
  let faits
  try {
    faits = mesurer(projet, { depart: poserDepart(tache, base), sansEssais: SANS_ESSAIS.includes(tache.id) }).faits
  } catch (erreur) {
    faits = inconnus(pasPu(erreur))
  }
  if (avecFautes && DE_RIEN.includes(tache.id)) faits.push(await muter(projet).catch((erreur) => inconnu(pasPu(erreur))))
  return faits
}

const [dossier, sortie, option] = process.argv.slice(2)
if (!dossier || !sortie || (option && option !== "--fautes")) {
  console.error("Usage : node mesurer-seance.mjs <dossier> <sortie> [--fautes]")
  process.exit(2)
}
mkdirSync(sortie, { recursive: true })
const base = mkdtempSync(join(tmpdir(), "kua-departs-"))
const mesures = []
try {
  for (const modele of readdirSync(dossier).sort()) {
    for (const id of ECRIVENT) {
      const projet = join(dossier, modele, "taches", id, "projet")
      if (!existsSync(projet)) continue
      const tache = TACHES.find((candidate) => candidate.id === id)
      const mesure = { projet: `${modele} ${id}`, faits: await mesurerUn(projet, tache, base, Boolean(option)) }
      writeFileSync(join(sortie, `${modele}-${id}.json`), JSON.stringify(mesure, null, 2))
      mesures.push(mesure)
    }
  }
} finally {
  rmSync(base, { recursive: true, force: true })
}
if (mesures.length === 0) {
  console.error("Aucun projet rendu trouvé : rien n'a été mesuré.")
  process.exit(3)
}
writeFileSync(join(sortie, "resume.md"), rapport(mesures))
for (const { projet, faits } of mesures) {
  for (const { id, ok, valeur, ou, raison } of faits) if (ok !== true) console.log(uneLigne(`${projet} | ${id} | ${ok === null ? `pas pu : ${raison}` : valeur} | ${ou.join(", ")}`))
}
