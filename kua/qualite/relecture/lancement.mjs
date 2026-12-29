// Ce qu'une relecture a le droit de demander : une relectrice, un plafond, des projets. Contrôlé avant la clé et avant tout appel.
// Usage : node kua/qualite/relecture/lancement.mjs <relectrice> <plafond, ou vide> <run 1, ou vide> <run 2, ou vide> <tâches>
// Écrit plafond=, mode= et taches= sur la sortie standard, pour le workflow. Sortie : 0 permis, 1 refusé.
import { realpathSync } from "node:fs"
import { fileURLToPath } from "node:url"

import { NANODOLLARS, plafondNecessaire } from "../../passerelle/prix.ts"
import { DONNEES, FAUX, choisir, enDollars, fabricantDe, plafondDe } from "../../vrai-modele/lancement.mjs"

/** Le plus qu'un lancement puisse dépenser, quel que soit le modèle. */
export const PLAFOND_MAX_DOLLARS = 1
/** Celles qui partent d'un dossier sans code : tout ce qui est relu a été écrit par l'IA jugée. */
export const TACHES_RELUES = ["application", "suite"]
export const TEMOINS = "temoins"
/** Les projets du dépôt, que le faux recopie, ont été écrits avec un modèle de cette famille. */
const FAMILLE_DU_DEPOT = "anthropic"
const RUN = /^[1-9][0-9]{0,15}$/

const estAbordable = (modele) => plafondNecessaire(modele) <= PLAFOND_MAX_DOLLARS * NANODOLLARS
/** Une équipe n'est jamais relectrice : la passerelle de la relecture ne sert qu'un modèle, et un avis a un seul auteur. */
const estSeule = ({ petit }) => petit === undefined
export const RELECTRICES = Object.keys(DONNEES.choix).filter((nom) => estSeule(choisir(nom)) && estAbordable(choisir(nom).modele))

/** La relectrice et ce qu'elle peut dépenser, en dollars. */
export function choisirRelectrice(nom, demande) {
  const choix = choisir(nom)
  if (!estSeule(choix)) throw new Error(`relectrice refusée : une équipe ne relit pas (${nom})`)
  if (!estAbordable(choix.modele)) throw new Error(`${choix.modele.nom} est trop cher pour relire : ${enDollars(PLAFOND_MAX_DOLLARS)} au plus par lancement`)
  const plafond = plafondDe({ ...choix, plafondDollars: Math.min(choix.plafondDollars, PLAFOND_MAX_DOLLARS) }, demande)
  return { ...choix, plafond }
}

function familleAuteur(nom) {
  if (nom === TEMOINS || nom === FAUX) return FAMILLE_DU_DEPOT
  if (!Object.hasOwn(DONNEES.choix, nom)) throw new Error("auteur inconnu : le compte rendu ne vient pas d'un modèle du banc")
  return fabricantDe(choisir(nom).modele)
}

/** Une IA est tentée de préférer ce qui lui ressemble : jamais de la famille d'un auteur. La fausse n'en a pas. */
export function controlerFamilles(relectrice, auteurs) {
  const familles = auteurs.map(familleAuteur)
  const { reel, modele } = choisir(relectrice)
  if (reel && familles.includes(fabricantDe(modele))) throw new Error(`relectrice refusée : ${modele.nom} est de la même famille que l'auteur d'un des deux projets`)
}

export function lireTachesRelues(liste) {
  const taches = liste.split(",")
  if (!taches.every((id) => TACHES_RELUES.includes(id)) || new Set(taches).size !== taches.length) throw new Error(`tâches refusées (permises, chacune une fois, séparées par des virgules : ${TACHES_RELUES.join(", ")})`)
  return taches
}

/** `run1`, `run2` : deux lancements du banc, ou rien pour relire les deux projets témoins. */
export function lireEntrees({ nom, plafond: demande, run1, run2, taches: liste }) {
  const { plafond } = choisirRelectrice(nom, demande)
  const taches = lireTachesRelues(liste)
  if (run1 === "" && run2 === "") {
    controlerFamilles(nom, [TEMOINS])
    return { plafond, mode: TEMOINS, taches }
  }
  if (!RUN.test(run1) || !RUN.test(run2) || run1 === run2) throw new Error("lancements refusés : deux numéros de run différents, ou aucun pour les témoins")
  return { plafond, mode: "seances", taches }
}

if (process.argv[1] && realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    const [, , nom, demande = "", run1 = "", run2 = "", liste = ""] = process.argv
    const { plafond, mode, taches } = lireEntrees({ nom, plafond: demande, run1, run2, taches: liste })
    process.stdout.write(`plafond=${plafond}\nmode=${mode}\ntaches=${taches.join(",")}\n`)
  } catch (erreur) {
    process.stderr.write(`::error::${erreur.message}\n`)
    process.exitCode = 1
  }
}
