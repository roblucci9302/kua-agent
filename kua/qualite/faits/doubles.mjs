// Le code recopié : des suites de jetons identiques une fois les noms de variables et les valeurs effacés, pour qu'un
// renommage ne cache pas une copie. Ce qu'on appelle et les champs qu'on lit gardent leur nom : deux petites fonctions
// qui appellent les mêmes aides ne sont pas une copie. Une copie tient dans le corps d'une seule fonction : des fonctions
// courtes qui se suivent se ressemblent sans que rien n'ait été recopié. Imports, données et essais ne comptent pas.
import ts from "typescript"

import { JETONS_DOUBLE } from "../seuils.mjs"
import { estTable, estValeur, jetons, ligneDe } from "../projet.mjs"

const estImport = (noeud) => ts.isImportDeclaration(noeud) || (ts.isExportDeclaration(noeud) && noeud.moduleSpecifier !== undefined)

/** Une suite de constantes écrites se ressemble forcément, sans que rien n'ait été recopié. */
const estDonnee = (noeud) =>
  ts.isVariableStatement(noeud) && noeud.declarationList.declarations.every((d) => d.initializer !== undefined && estValeur(d.initializer))

function garde(nom) {
  const { parent } = nom
  if (ts.isPropertyAccessExpression(parent)) return parent.name === nom
  if (ts.isCallExpression(parent) || ts.isNewExpression(parent)) return parent.expression === nom
  return ts.isPropertyAssignment(parent) && parent.name === nom
}

function forme(jeton) {
  if (ts.isIdentifier(jeton) || ts.isPrivateIdentifier(jeton)) return garde(jeton) ? `=${jeton.text}` : "n"
  return jeton.kind >= ts.SyntaxKind.FirstLiteralToken && jeton.kind <= ts.SyntaxKind.LastTemplateToken ? "v" : String(jeton.kind)
}

/** Le corps de la fonction la plus extérieure où se trouve ce jeton ; hors de toute fonction, rien. */
function corpsDe(jeton) {
  let corps
  for (let noeud = jeton; noeud.parent; noeud = noeud.parent) if (ts.isFunctionLike(noeud.parent) && noeud.parent.body === noeud) corps = noeud
  return corps
}

function preparer({ chemin, source }) {
  const liste = jetons(source, source, (noeud) => estImport(noeud) || estDonnee(noeud) || estTable(noeud))
  return { chemin, source, formes: liste.map(forme), corps: liste.map(corpsDe), positions: liste.map((j) => j.getStart(source)), pris: new Set() }
}

/** Jusqu'où les deux suites restent les mêmes, sans que la seconde morde sur la première. */
function prolonger(premier, i, second, j) {
  let n = 0
  while (j + n < second.formes.length && premier.formes[i + n] === second.formes[j + n]
    && premier.corps[i + n] === premier.corps[i] && second.corps[j + n] === second.corps[j]) {
    if (premier === second && i + n >= j) break
    n++
  }
  return n
}

export function doubles({ fichiers }) {
  const lus = fichiers.filter(({ essai }) => !essai).map(preparer)
  const vus = new Map()
  const constats = []
  for (const fichier of lus) {
    for (let j = 0; j + JETONS_DOUBLE <= fichier.formes.length; j++) {
      if (!fichier.corps[j] || fichier.corps[j + JETONS_DOUBLE - 1] !== fichier.corps[j]) continue
      const fenetre = fichier.formes.slice(j, j + JETONS_DOUBLE).join(" ")
      const premier = vus.get(fenetre)
      if (!premier) vus.set(fenetre, { fichier, i: j })
      const longueur = premier ? prolonger(premier.fichier, premier.i, fichier, j) : 0
      if (longueur < JETONS_DOUBLE) continue
      constats.push(constat(premier, { fichier, i: j }, fenetre))
      for (let k = 0; k < longueur; k++) {
        premier.fichier.pris.add(premier.i + k)
        fichier.pris.add(j + k)
      }
      j += longueur - 1
    }
  }
  const total = lus.reduce((somme, f) => somme + f.formes.length, 0)
  const enDouble = lus.reduce((somme, f) => somme + f.pris.size, 0)
  return { constats, valeur: total ? Math.round((1000 * enDouble) / total) / 10 : 0 }
}

function constat(un, deux, fenetre) {
  const ou = [un, deux].map(({ fichier, i }) => `${fichier.chemin}:${ligneDe(fichier.source, fichier.positions[i])}`)
  return { ou, cle: fenetre }
}
