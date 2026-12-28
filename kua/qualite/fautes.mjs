// Les petites fautes qu'on peut planter dans un code, et le choix de celles qu'on plante.
import ts from "typescript"

import { FAUTES_MAX, GRAINE } from "./seuils.mjs"
import { estCode, estEssai, ligneDe, lire, lister, ouvrirProjet, visiter } from "./projet.mjs"

const K = ts.SyntaxKind
const OPERATEURS = new Map([
  [K.LessThanToken, "<="], [K.LessThanEqualsToken, "<"], [K.GreaterThanToken, ">="], [K.GreaterThanEqualsToken, ">"],
  [K.PlusToken, "-"], [K.MinusToken, "+"], [K.AmpersandAmpersandToken, "||"], [K.BarBarToken, "&&"],
  [K.EqualsEqualsEqualsToken, "!=="], [K.ExclamationEqualsEqualsToken, "==="],
])

/** La constante rendue à la place : toujours différente de ce qui était écrit. */
function constante(valeur) {
  if (valeur.kind === K.TrueKeyword) return "false"
  if (valeur.kind === K.FalseKeyword) return "true"
  return valeur.getText() === "0" ? "1" : "0"
}

/** [nœud remplacé, texte qui le remplace, ce qu'on a fait] ; null si ce nœud ne s'abîme pas. */
function faute(noeud) {
  if (ts.isBinaryExpression(noeud)) {
    const vers = OPERATEURS.get(noeud.operatorToken.kind)
    return vers ? [noeud.operatorToken, vers, `« ${noeud.operatorToken.getText()} » devient « ${vers} »`] : null
  }
  if (ts.isIfStatement(noeud)) return [noeud.expression, `!(${noeud.expression.getText()})`, "condition inversée"]
  if (ts.isReturnStatement(noeud) && noeud.expression && !ts.isNumericLiteral(noeud.expression)) {
    return [noeud.expression, constante(noeud.expression), "résultat remplacé par une constante"]
  }
  if (ts.isNumericLiteral(noeud) && !ts.isLiteralTypeNode(noeud.parent)) {
    return [noeud, String(Number(noeud.text) + 1), "nombre augmenté de un"]
  }
  return null
}

function fautesDe(racine, chemin) {
  const source = ts.createSourceFile(chemin, lire(racine, chemin), ts.ScriptTarget.Latest, true)
  const trouvees = []
  visiter(source, (noeud) => {
    const [cible, texte, genre] = faute(noeud) ?? []
    if (!cible) return
    const debut = cible.getStart(source)
    trouvees.push({ chemin, debut, fin: cible.getEnd(), texte, genre, ou: `${chemin}:${ligneDe(source, debut)}` })
  })
  return trouvees
}

/** Tirage reproductible (mulberry32). */
function hasard(graine) {
  let etat = graine
  return () => {
    etat = (etat + 0x6d2b79f5) | 0
    let t = Math.imul(etat ^ (etat >>> 15), 1 | etat)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

function melanger(liste, tirer) {
  for (let i = liste.length - 1; i > 0; i--) {
    const j = Math.floor(tirer() * (i + 1))
    ;[liste[i], liste[j]] = [liste[j], liste[i]]
  }
  return liste
}

/** Une faute qui ajoute une erreur de type se verrait sans aucun essai : le compilateur le dit avant le tirage. */
function casseLeTypage(racine) {
  const { programme } = ouvrirProjet(racine)
  if (!programme) return () => false
  const options = programme.getCompilerOptions()
  const hote = ts.createCompilerHost(options, true)
  const erreurs = (juge) => juge.getSemanticDiagnostics().length
  const avant = erreurs(programme)
  return ({ chemin, debut, fin, texte }) => {
    const fichier = programme.getSourceFile(`${racine}/${chemin}`)
    if (!fichier) return false
    const abime = fichier.text.slice(0, debut) + texte + fichier.text.slice(fin)
    const getSourceFile = (nom, cible) => {
      if (nom === fichier.fileName) return ts.createSourceFile(nom, abime, cible, true)
      return programme.getSourceFile(nom) ?? ts.createSourceFile(nom, ts.sys.readFile(nom) ?? "", cible, true)
    }
    const essai = ts.createProgram(programme.getRootFileNames(), options, { ...hote, getSourceFile }, programme)
    return erreurs(essai) > avant
  }
}

/** Au plus FAUTES_MAX, une par fichier à tour de rôle : un gros fichier ne prend pas toute la place. */
export function choisirFautes(racine) {
  const tirer = hasard(GRAINE)
  const paquets = lister(racine)
    .filter((chemin) => estCode(chemin) && !estEssai(chemin) && !/\.d\.[cm]?ts$/.test(chemin))
    .map((chemin) => melanger(fautesDe(racine, chemin), tirer))
  const exclue = casseLeTypage(racine)
  const choisies = []
  for (let rang = 0; choisies.length < FAUTES_MAX && paquets.some((paquet) => rang < paquet.length); rang++) {
    for (const paquet of paquets) {
      if (rang < paquet.length && choisies.length < FAUTES_MAX && !exclue(paquet[rang])) choisies.push(paquet[rang])
    }
  }
  return choisies
}
