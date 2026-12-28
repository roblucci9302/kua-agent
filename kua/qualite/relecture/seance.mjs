// Une séance du banc est-elle allée à son terme ? Coupée, elle laisse un projet inachevé, copié comme les autres : le comparer
// jugerait la coupure et non le travail. Lu dans mesures.json, que kua/vrai-modele/jouer.mjs écrit pour chaque tâche.
import { readFileSync } from "node:fs"
import { join } from "node:path"

import { empechement } from "../../vrai-modele/juger.mjs"

/** L'agent s'est arrêté de lui-même : la seule fin normale. */
const AU_REPOS = "repos"
const COUPURES = {
  question: "l'agent attendait une réponse",
  erreur: "Kua montrait une erreur",
  delai: "pas finie à temps",
  panne: "le banc est tombé en panne",
}

/** Sans `finCoupee`, des mesures plus anciennes ne disent pas si une réponse coupée était la dernière : on ne juge pas. */
const surUneCoupure = ({ finCoupee, arretsRares = [] }) => finCoupee ?? arretsRares.length > 0

/** Seulement nos mots : rien de ce que portent les mesures n'est recopié. */
function coupureSelon(mesures, { demandes }) {
  const { fin, etapes } = mesures
  if (fin !== AU_REPOS) return `séance coupée : ${Object.hasOwn(COUPURES, fin) ? COUPURES[fin] : "fin inconnue"}`
  const toutesFinies = Array.isArray(etapes) && etapes.length === demandes?.length && etapes.every((etape) => etape?.fin === AU_REPOS)
  if (demandes && !toutesFinies) return "séance coupée : une des demandes n'a pas été menée à son terme"
  if ([mesures, ...(etapes ?? [])].some(surUneCoupure)) return "séance coupée : une réponse de l'agent a pu être coupée sans être reprise"
  return empechement(mesures) ? "séance coupée : le fournisseur a refusé de servir" : undefined
}

/** Pourquoi le projet laissé dans ce dossier n'est pas un travail fini, ou `undefined` s'il l'est. */
export function coupureDe(dossier, tache) {
  try {
    return coupureSelon(JSON.parse(readFileSync(join(dossier, "mesures.json"), "utf8")), tache)
  } catch (erreur) {
    return `mesures de la séance ${erreur.code === "ENOENT" ? "absentes" : "illisibles"}`
  }
}
