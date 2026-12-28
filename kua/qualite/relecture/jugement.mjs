// Juger une paire de projets : deux lectures, la seconde dans l'ordre inverse. Un avis qui change avec l'ordre n'en est pas un.
import { composer, lireReponse } from "./grille.mjs"

/** Trois issues, jamais deux : une panne n'est pas un avis. */
export const JUGE = "juge"
export const EGAL = "egal"
export const PAS_JUGE = "pas-juge"
/** En dessous, trop de preuves étaient fausses pour croire le reste. */
const QUESTIONS_MIN = 3
/** Quel projet, 1 ou 2, porte la lettre A puis la lettre B. */
const ORDRES = [{ A: 1, B: 2 }, { A: 2, B: 1 }]

const pasJuge = (raison) => ({ issue: PAS_JUGE, raison })

async function lire({ demande, demander }, projets) {
  const rendu = await demander(composer({ demande, ...projets }))
  if (rendu.raison) return rendu
  const reponses = lireReponse(rendu.texte, projets)
  return reponses ? { reponses } : { raison: "réponse illisible" }
}

/** L'avis d'une lecture, rapporté aux projets 1 et 2 ; une preuve inventée ne donne pas d'avis. */
function rapporter({ choix, preuve, preuveTrouvee, raison }, ordre) {
  const avis = preuveTrouvee ? (choix === "egal" ? "egal" : ordre[choix]) : "annulee"
  return { avis, preuve: { ...preuve, projet: ordre[preuve.projet] }, raison }
}

function reunir(id, lectures) {
  const [premier, second] = lectures.map(({ avis }) => avis)
  if (premier === "annulee" || second === "annulee") return { id, resultat: "annulee", instable: false, lectures }
  return { id, resultat: premier === second ? premier : "egal", instable: premier !== second, lectures }
}

function compter(questions) {
  const nombre = (resultat) => questions.filter((question) => question.resultat === resultat).length
  return { 1: nombre(1), 2: nombre(2), egal: nombre("egal"), instables: questions.filter(({ instable }) => instable).length, annulees: nombre("annulee") }
}

/**
 * `un`, `deux` : chemin → lignes, déjà anonymes. `demander({ consigne, message })` rend { texte } ou { raison }.
 * Rend { issue, gagnant?, raison?, questions?, compte?, parOrdre? } ; `gagnant` vaut 1 ou 2.
 */
export async function jugerPaire({ demande, un, deux, demander }) {
  const projets = { 1: un, 2: deux }
  const lectures = []
  for (const ordre of ORDRES) {
    const { reponses, raison } = await lire({ demande, demander }, { A: projets[ordre.A], B: projets[ordre.B] })
    // Le second ordre n'est pas payé pour rien : un seul avis ne suffit jamais.
    if (raison) return pasJuge(raison)
    lectures.push(reponses.map((reponse) => ({ id: reponse.id, ...rapporter(reponse, ordre) })))
  }
  const questions = lectures[0].map(({ id }, rang) => reunir(id, lectures.map((lecture) => lecture[rang])))
  const compte = compter(questions)
  const parOrdre = lectures.map((lecture) => ({ 1: lecture.filter(({ avis }) => avis === 1).length, 2: lecture.filter(({ avis }) => avis === 2).length }))
  const details = { questions, compte, parOrdre }
  if (questions.length - compte.annulees < QUESTIONS_MIN) return { ...pasJuge("trop de preuves qui n'existent pas"), ...details }
  if (compte[1] === compte[2]) return { issue: EGAL, ...details }
  return { issue: JUGE, gagnant: compte[1] > compte[2] ? 1 : 2, ...details }
}
