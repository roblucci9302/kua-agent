// Les erreurs passées sous silence : on les attrape, et personne ne saura que quelque chose a échoué.
import ts from "typescript"

import { endroit, texteDeLigne, visiter } from "../projet.mjs"

/** Ces valeurs rendues disent « ça n'a pas marché » ; une liste vide, zéro ou « vrai » le déguisent en succès. */
function ditEchec(valeur) {
  if (!valeur) return false
  if (valeur.kind === ts.SyntaxKind.NullKeyword || valeur.kind === ts.SyntaxKind.FalseKeyword) return true
  if (ts.isStringLiteralLike(valeur)) return valeur.text !== ""
  if (ts.isNumericLiteral(valeur)) return false
  if (ts.isArrayLiteralExpression(valeur)) return valeur.elements.length > 0
  if (ts.isObjectLiteralExpression(valeur)) return valeur.properties.length > 0
  return !(ts.isIdentifier(valeur) && valeur.text === "undefined") && valeur.kind !== ts.SyntaxKind.TrueKeyword
}

const SIGNALE = /^(process\.exit|process\.stderr\.write|reject)$/
/** Une méthode de journal de ce nom dit l'échec, quel que soit l'objet qui la porte. */
const DU_JOURNAL = new Set(["error", "warn", "fatal", "exception"])

function appelSignale({ expression }) {
  return SIGNALE.test(expression.getText()) || (ts.isPropertyAccessExpression(expression) && DU_JOURNAL.has(expression.name.text))
}

function signale(noeud) {
  if (ts.isThrowStatement(noeud)) return true
  if (ts.isReturnStatement(noeud)) return ditEchec(noeud.expression)
  if (ts.isCallExpression(noeud)) return appelSignale(noeud)
  if (!ts.isBinaryExpression(noeud) || noeud.operatorToken.kind !== ts.SyntaxKind.EqualsToken) return false
  if (noeud.left.getText() === "process.exitCode") return noeud.right.getText() !== "0"
  return ditEchec(noeud.right)
}

/** Le traitement fait-il quelque chose de l'échec ? `nom` : la variable de l'erreur, s'il y en a une. */
function traite(corps, nom) {
  let oui = false
  visiter(corps, (noeud) => {
    if (signale(noeud) || (nom && ts.isIdentifier(noeud) && noeud.text === nom)) oui = true
  })
  return oui
}

const nomDe = (declaration) => declaration?.name.getText()

/** La promesse d'origine est aussi rendue ou attendue : l'appelant recevra l'erreur, seule la copie est muette. */
function renduePar(promesse, verificateur) {
  if (!ts.isIdentifier(promesse)) return false
  let fonction = promesse
  while (fonction.parent && !ts.isFunctionLike(fonction)) fonction = fonction.parent
  // La même variable, pas seulement le même nom.
  const meme = (nom) => nom !== undefined && ts.isIdentifier(nom) && nom.text === promesse.text
    && verificateur?.getSymbolAtLocation(nom) === verificateur?.getSymbolAtLocation(promesse)
  let oui = false
  const voir = (noeud) => {
    // Ce que rend une fonction écrite à l'intérieur ne va pas à notre appelant.
    if (noeud !== fonction && ts.isFunctionLike(noeud)) return
    if ((ts.isReturnStatement(noeud) || ts.isAwaitExpression(noeud)) && meme(noeud.expression)) oui = true
    ts.forEachChild(noeud, voir)
  }
  voir(fonction)
  return oui
}

function avalee(noeud, verificateur) {
  if (ts.isCatchClause(noeud)) return !traite(noeud.block, nomDe(noeud.variableDeclaration))
  if (!ts.isCallExpression(noeud) || !ts.isPropertyAccessExpression(noeud.expression) || noeud.expression.name.text !== "catch") return false
  const [suite] = noeud.arguments
  if (!suite || !(ts.isArrowFunction(suite) || ts.isFunctionExpression(suite))) return false
  if (!ts.isBlock(suite.body) && ditEchec(suite.body)) return false
  if (renduePar(noeud.expression.expression, verificateur)) return false
  return !traite(suite.body, nomDe(suite.parameters[0]))
}

export function erreursAvalees({ programme, fichiers }) {
  const verificateur = programme?.getTypeChecker()
  const constats = []
  for (const { chemin, source, essai } of fichiers) {
    if (essai) continue
    visiter(source, (noeud) => {
      if (!avalee(noeud, verificateur)) return
      const debut = ts.isCatchClause(noeud) ? noeud : noeud.expression.name
      constats.push({ ou: [endroit(chemin, source, debut)], cle: `${chemin}|${texteDeLigne(source, debut.getStart(source))}` })
    })
  }
  return { constats }
}
