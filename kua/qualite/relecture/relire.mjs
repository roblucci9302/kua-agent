#!/usr/bin/env node
// Faire relire à l'aveugle, par une IA, des projets écrits d'après la même demande. Rien d'un projet n'est exécuté.
// Usage : node kua/qualite/relecture/relire.mjs <relectrice> <plafond, ou vide> <tâches> <séances, ou vide> <sortie>   (la clé sur l'entrée standard)
//   <séances>/1/<modèle>/taches/<tâche>/{projet,mesures.json} et <séances>/2/… : ce qu'ont rendu deux lancements du banc.
//   Vide : les deux projets témoins, un bien construit et un mal construit ; dans chaque ordre, le bon doit gagner trois questions et n'en perdre aucune.
//   « faux » : fausse relectrice, sans clé, sans réseau et sans dépense.
// <sortie> n'existe à la fin que si la clé n'y a pas été trouvée.
// Sortie : 0 tout jugé (ou égal), 1 témoins mal jugés ou clé trouvée, 2 refusé avant tout appel à la relectrice, 3 pas pu juger une
// paire, ou panne après les appels.
import { randomBytes } from "node:crypto"
import { existsSync, mkdirSync, readFileSync, readdirSync, realpathSync, renameSync, rmSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import { fileURLToPath } from "node:url"

import { chercherFuite } from "../../garde-fuite.mjs"
import { projetDeTache } from "../../vrai-modele/juger.mjs"
import { FAUX, demandesDe, enDollars } from "../../vrai-modele/lancement.mjs"
import { TACHES } from "../../vrai-modele/taches.mjs"
import { lirePourRelecture, neutraliser } from "./aveugle.mjs"
import { creerFaux } from "./faux.mjs"
import { EGAL, JUGE, PAS_JUGE, jugerPaire } from "./jugement.mjs"
import { TEMOINS, choisirRelectrice, controlerFamilles, lireTachesRelues } from "./lancement.mjs"
import { ouvrirRelectrice } from "./relectrice.mjs"
import { coupureDe } from "./seance.mjs"

const BANC = fileURLToPath(new URL("../../vrai-modele/", import.meta.url))
/** Le premier est le bien construit. Même cahier des charges que la tâche « application ». */
const PROJETS_TEMOINS = [join(BANC, "projets", "evolution"), join(BANC, "temoins", "evolution-mal")]
const TACHE_DES_TEMOINS = "application"
/** Sur cinq, et dans chaque ordre : moins ne dirait pas que la relectrice sait distinguer les deux témoins. */
const VICTOIRES_MIN = 3

const tacheDe = (id) => TACHES.find((tache) => tache.id === id)

/** Ce que les auteurs ont reçu : la demande, et les documents du dossier de départ. */
function demandeDe(id) {
  const tache = tacheDe(id)
  const documents = [...projetDeTache(tache)].filter(([chemin]) => chemin.endsWith(".md")).map(([chemin, contenu]) => `${chemin} :\n${contenu}`)
  return neutraliser([...demandesDe(tache), ...documents].join("\n\n"))
}

/** Le seul modèle rangé à ce rang par le workflow. */
function auteurDe(seances, rang) {
  const noms = readdirSync(join(seances, String(rang)))
  if (noms.length !== 1) throw new Error(`séance ${rang} : un seul auteur est attendu`)
  return noms[0]
}

function projetDeSeance(seances, auteur, rang, id) {
  const dossier = join(seances, String(rang + 1), auteur, "taches", id)
  return { chemin: join(dossier, "projet"), coupure: coupureDe(dossier, tacheDe(id)) }
}

function pairesDe(seances, taches) {
  if (seances === "") return [{ nom: TEMOINS, auteurs: [TEMOINS], demande: demandeDe(TACHE_DES_TEMOINS), projets: PROJETS_TEMOINS.map((chemin) => ({ chemin })) }]
  const auteurs = [1, 2].map((rang) => auteurDe(seances, rang))
  return taches.map((id) => ({ nom: id, auteurs, demande: demandeDe(id), projets: auteurs.map((auteur, rang) => projetDeSeance(seances, auteur, rang, id)) }))
}

/** Une séance coupée ou un projet qui ne se lit pas n'arrête que sa paire, sans aucun appel. */
async function jugerUne({ demande, projets }, demander) {
  const lus = projets.map(({ chemin, coupure }) => (coupure ? { raison: coupure } : lirePourRelecture(chemin)))
  const raisons = lus.flatMap(({ raison }, rang) => (raison ? [`projet ${rang + 1} : ${raison}`] : []))
  if (raisons.length > 0) return { issue: PAS_JUGE, raison: raisons.join(" ; ") }
  return jugerPaire({ demande, un: lus[0].fichiers, deux: lus[1].fichiers, demander })
}

const temoinsTenus = ({ issue, parOrdre }) => issue === JUGE && parOrdre.every((ordre) => ordre[1] >= VICTOIRES_MIN && ordre[2] === 0)

function codeDe(paires, temoins) {
  if (paires.some(({ issue }) => issue === PAS_JUGE)) return 3
  return temoins && !paires.every(temoinsTenus) ? 1 : 0
}

/** Seulement nos mots et nos nombres : ce que la relectrice a écrit reste dans resultat.json. */
function direPaire(paire) {
  const { nom, auteurs, issue, gagnant, raison, compte, parOrdre } = paire
  if (issue === PAS_JUGE) return `- ${nom} : pas pu juger (${raison})`
  const details = `projet 1 : ${compte[1]}, projet 2 : ${compte[2]}, égal : ${compte.egal} dont ${compte.instables} instable(s), annulées : ${compte.annulees}`
  if (nom === TEMOINS) {
    const scores = parOrdre.map((ordre) => `${ordre[1]} à ${ordre[2]}`).join(", puis ")
    return `- témoins : ${temoinsTenus(paire) ? "le bien construit gagne" : "LE BIEN CONSTRUIT NE GAGNE PAS NETTEMENT"} (${scores} ; ${details})`
  }
  return `- ${nom} : ${issue === EGAL ? "égal" : `le projet ${gagnant} gagne`} (1 = ${auteurs[0]}, 2 = ${auteurs[1]} ; ${details})`
}

/** Écrit à côté, contrôlé, puis renommé : ce qui porte le nom attendu ne contient pas la clé. */
function deposer(sortie, fichiers, cle) {
  const brouillon = `${sortie}.brouillon`
  mkdirSync(brouillon, { recursive: true })
  try {
    for (const [nom, contenu] of Object.entries(fichiers)) writeFileSync(join(brouillon, nom), contenu)
    const { statut } = chercherFuite(cle, brouillon)
    if (statut === "absente") renameSync(brouillon, sortie)
    return statut === "absente"
  } finally {
    rmSync(brouillon, { recursive: true, force: true })
  }
}

/** Juge chaque paire, puis dépose. */
async function jouer({ nom, reel, plafond, paires, temoins, relectrice, lignes, sortie, cle }) {
  const jugees = []
  for (const paire of paires) jugees.push({ nom: paire.nom, auteurs: paire.auteurs, ...(await jugerUne(paire, relectrice.demander)) })

  const depenseDollars = relectrice.depenseDollars()
  const resume = `Relecture à l'aveugle par ${nom} : ${enDollars(depenseDollars.toFixed(4))}${reel ? "" : " (fictif)"}, plafond ${enDollars(plafond)}\n\n${jugees.map(direPaire).join("\n")}\n`
  const resultat = JSON.stringify({ relectrice: nom, plafondDollars: plafond, depenseDollars, paires: jugees }, null, 2)
  const depose = deposer(sortie, { "resultat.json": resultat, "resume.md": resume, "passerelle.jsonl": `${lignes.join("\n")}\n` }, cle)
  if (!depose) return { code: 1, resume: "clé trouvée dans les résultats, ou contrôle impossible : résultats détruits, rien n'est déposé\n" }
  return { code: codeDe(jugees, temoins), resume }
}

export async function relire({ nom, plafond: demande, taches, seances, sortie, lireCle, appeler }) {
  const { reel, plafond } = choisirRelectrice(nom, demande)
  const paires = pairesDe(seances, lireTachesRelues(taches))
  controlerFamilles(nom, paires.flatMap(({ auteurs }) => auteurs))
  if (existsSync(sortie)) throw new Error("le dossier de sortie existe déjà")

  const cle = reel ? lireCle() : `factice-${randomBytes(24).toString("hex")}`
  const lignes = []
  const noter = (ligne) => lignes.push(JSON.stringify(ligne))
  const relectrice = await ouvrirRelectrice({ nom, plafond, cle, noter, appeler: appeler ?? (reel ? fetch : creerFaux().appeler) })
  try {
    return await jouer({ nom, reel, plafond, paires, temoins: seances === "", relectrice, lignes, sortie, cle })
  } catch (erreur) {
    // Des appels ont pu partir : ce n'est plus un refus. Le message d'une panne peut porter un chemin : seul son code est dit.
    return { code: 3, resume: `::error::pas pu finir la relecture : panne après les appels (${erreur.code ?? erreur.name}), dépense ${enDollars(relectrice.depenseDollars().toFixed(4))}\n` }
  }
}

if (process.argv[1] && realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    if (process.env.CLE) throw new Error("une clé est dans l'environnement : elle se donne par l'entrée standard")
    const [, , nom, plafond = "", taches = "", seances = "", sortie] = process.argv
    if (!sortie) throw new Error("usage : relire.mjs <relectrice> <plafond> <tâches> <séances> <sortie>")
    const { code, resume } = await relire({ nom, plafond, taches, seances, sortie, lireCle: () => readFileSync(0, "utf8").trim() })
    process.stdout.write(resume)
    process.exitCode = code
  } catch (erreur) {
    process.stderr.write(`::error::relecture refusée : ${erreur.message}\n`)
    process.exitCode = 2
  }
}
