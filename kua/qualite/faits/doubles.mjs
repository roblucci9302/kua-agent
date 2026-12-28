// Le code recopié, cherché deux fois. Dans le corps d'une seule fonction : des suites de jetons identiques une fois les
// noms de variables et les valeurs effacés, pour qu'un renommage ne cache pas une copie (ce qu'on appelle et les champs
// qu'on lit gardent leur nom). Partout ailleurs, à cheval sur plusieurs fonctions ou hors de toute fonction : il faut le
// même texte, noms compris, car des fonctions courtes qui se suivent se ressemblent sans que rien n'ait été recopié.
// Imports, données, suites d'instructions de même forme et essais ne comptent pas.
import ts from "typescript"

import { JETONS_DOUBLE } from "../seuils.mjs"
import { estTable, estValeur, jetons, ligneDe, visiter } from "../projet.mjs"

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

/** À partir de tant d'instructions de même forme à la file, c'est une énumération, pas une copie. */
const ENUMERATION_MIN = 3

/** La forme d'une instruction simple ; null si elle porte une fonction, dont le corps a pu être recopié. */
function formeSimple(instruction, source) {
  if (!ts.isExpressionStatement(instruction) && !ts.isVariableStatement(instruction)) return null
  let fonction = false
  visiter(instruction, (n) => {
    if (ts.isFunctionLike(n)) fonction = true
  })
  return fonction ? null : jetons(instruction, source).map(forme).join(" ")
}

/** Les instructions prises dans une suite de même forme : dix « console.log », dix enregistrements. */
function enumerees(source) {
  const prises = new Set()
  visiter(source, (noeud) => {
    if (!noeud.statements) return
    const liste = [...noeud.statements]
    const formes = liste.map((instruction) => formeSimple(instruction, source))
    for (let debut = 0, i = 1; i <= liste.length; i++) {
      if (i < liste.length && formes[i] !== null && formes[i] === formes[debut]) continue
      if (formes[debut] !== null && i - debut >= ENUMERATION_MIN) liste.slice(debut, i).forEach((n) => prises.add(n))
      debut = i
    }
  })
  return prises
}

function preparer({ chemin, source }) {
  const enumeration = enumerees(source)
  const ecarter = (noeud) => estImport(noeud) || estDonnee(noeud) || estTable(noeud) || enumeration.has(noeud)
  const liste = jetons(source, source, ecarter)
  return {
    chemin,
    source,
    formes: liste.map(forme),
    textes: liste.map((j) => j.getText(source)),
    corps: liste.map(corpsDe),
    positions: liste.map((j) => j.getStart(source)),
    pris: new Set(),
  }
}

/** Deux façons de comparer : la forme dans un même corps, puis le texte exact n'importe où. */
const PAR_FORME = { suite: (f) => f.formes, memeBloc: (f, i, j) => f.corps[i] !== undefined && f.corps[i] === f.corps[j] }
const PAR_TEXTE = { suite: (f) => f.textes, memeBloc: () => true }

/** Jusqu'où les deux suites restent les mêmes, sans que la seconde morde sur la première. */
function prolonger({ suite, memeBloc }, premier, i, second, j) {
  let n = 0
  while (j + n < suite(second).length && suite(premier)[i + n] === suite(second)[j + n]
    && memeBloc(premier, i, i + n) && memeBloc(second, j, j + n)) {
    if (premier === second && i + n >= j) break
    n++
  }
  return n
}

/** Note les copies trouvées de cette façon ; ce qui est déjà pris n'est pas compté une seconde fois. */
function chercher(lus, facon, constats) {
  const vus = new Map()
  for (const fichier of lus) {
    for (let j = 0; j + JETONS_DOUBLE <= facon.suite(fichier).length; j++) {
      if (!facon.memeBloc(fichier, j, j + JETONS_DOUBLE - 1)) continue
      const fenetre = facon.suite(fichier).slice(j, j + JETONS_DOUBLE).join(" ")
      const premier = vus.get(fenetre)
      if (!premier) vus.set(fenetre, { fichier, i: j })
      const longueur = premier ? prolonger(facon, premier.fichier, premier.i, fichier, j) : 0
      if (longueur < JETONS_DOUBLE) continue
      const rangs = Array.from({ length: longueur }, (_, k) => k)
      if (!rangs.every((k) => fichier.pris.has(j + k))) constats.push(constat(premier, { fichier, i: j }, fenetre))
      for (const k of rangs) {
        premier.fichier.pris.add(premier.i + k)
        fichier.pris.add(j + k)
      }
      j += longueur - 1
    }
  }
}

export function doubles({ fichiers }) {
  const lus = fichiers.filter(({ essai }) => !essai).map(preparer)
  const constats = []
  chercher(lus, PAR_FORME, constats)
  chercher(lus, PAR_TEXTE, constats)
  const total = lus.reduce((somme, f) => somme + f.formes.length, 0)
  const enDouble = lus.reduce((somme, f) => somme + f.pris.size, 0)
  return { constats, valeur: total ? Math.round((1000 * enDouble) / total) / 10 : 0 }
}

function constat(un, deux, fenetre) {
  const ou = [un, deux].map(({ fichier, i }) => `${fichier.chemin}:${ligneDe(fichier.source, fichier.positions[i])}`)
  return { ou, cle: fenetre }
}
