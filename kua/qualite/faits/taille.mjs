// La taille : fonctions trop longues ou trop ramifiées, fichiers trop longs. Les essais ne sont pas jugés.
import ts from "typescript"

import { CHEMINS_MAX, LIGNES_FICHIER_MAX, LIGNES_FONCTION_MAX } from "../seuils.mjs"
import { endroit, estTable, jetons, lignesDeCode, visiter } from "../projet.mjs"

const EMBRANCHEMENTS = new Set([
  ts.SyntaxKind.IfStatement, ts.SyntaxKind.ForStatement, ts.SyntaxKind.ForInStatement, ts.SyntaxKind.ForOfStatement,
  ts.SyntaxKind.WhileStatement, ts.SyntaxKind.DoStatement, ts.SyntaxKind.CaseClause, ts.SyntaxKind.CatchClause,
  ts.SyntaxKind.ConditionalExpression,
])
const CHOIX = new Set([ts.SyntaxKind.AmpersandAmpersandToken, ts.SyntaxKind.BarBarToken, ts.SyntaxKind.QuestionQuestionToken])

const estFonction = (noeud) => ts.isFunctionLike(noeud) && noeud.body !== undefined

/** Les chemins de cette fonction seule : une fonction écrite à l'intérieur a les siens. */
function chemins(fonction) {
  let nombre = 1
  const voir = (noeud) => {
    if (estFonction(noeud)) return
    if (EMBRANCHEMENTS.has(noeud.kind) || (ts.isBinaryExpression(noeud) && CHOIX.has(noeud.operatorToken.kind))) nombre++
    ts.forEachChild(noeud, voir)
  }
  ts.forEachChild(fonction, voir)
  return nombre
}

/** Une table de données compte pour sa première ligne. */
function longueur(fonction, source) {
  let tables = 0
  const liste = jetons(fonction, source, (noeud) => {
    const table = estTable(noeud)
    if (table) tables++
    return table
  })
  return lignesDeCode(liste, source) + (tables > 0 ? 1 : 0)
}

const nomDe = (fonction) => fonction.name?.getText() ?? fonction.parent?.name?.getText() ?? "sans nom"

export function fonctionsLongues({ fichiers }) {
  const constats = []
  for (const { chemin, source, essai } of fichiers) {
    if (essai) continue
    visiter(source, (noeud) => {
      if (!estFonction(noeud)) return
      if (longueur(noeud, source) <= LIGNES_FONCTION_MAX && chemins(noeud) <= CHEMINS_MAX) return
      constats.push({ ou: [endroit(chemin, source, noeud)], cle: `${chemin}|${nomDe(noeud)}` })
    })
  }
  return { constats }
}

export function fichiersLongs({ fichiers }) {
  const constats = fichiers
    .filter(({ essai, source }) => !essai && lignesDeCode(jetons(source, source), source) > LIGNES_FICHIER_MAX)
    .map(({ chemin }) => ({ ou: [`${chemin}:1`], cle: chemin }))
  return { constats }
}
