// L'IA a-t-elle laissé des essais qui affirment quelque chose ? Un essai sans affirmation passe quoi que fasse le code.
import ts from "typescript"

import { endroit, estCode, estEssai, lire, visiter } from "../projet.mjs"

function affirmations(source) {
  const noms = new Set(["assert", "expect"])
  for (const noeud of source.statements) {
    if (!ts.isImportDeclaration(noeud) || !/^(node:)?assert(\/strict)?$/.test(noeud.moduleSpecifier.text)) continue
    visiter(noeud, (n) => {
      if (ts.isIdentifier(n)) noms.add(n.text)
    })
  }
  return noms
}

/** { premier: l'endroit du premier essai ou null, affirme } */
function lireEssai(chemin, texte) {
  const source = ts.createSourceFile(chemin, texte, ts.ScriptTarget.Latest, true)
  const noms = affirmations(source)
  let premier = null
  let affirme = false
  visiter(source, (noeud) => {
    if (!ts.isCallExpression(noeud)) return
    const appele = noeud.expression.getText(source)
    if (/^(test|it)$/.test(appele)) premier ??= endroit(chemin, source, noeud)
    if (noms.has(appele.split(/[.(]/)[0]) || appele.includes(".assert.")) affirme = true
  })
  return { premier, affirme }
}

/** `depart` : le projet avant le travail ; seuls les essais neufs ou changés comptent alors. */
export function essais({ racine, chemins }, depart) {
  const ecrit = (chemin) => !depart?.chemins?.includes(chemin) || lire(depart.racine, chemin) !== lire(racine, chemin)
  const lus = chemins
    .filter((chemin) => estCode(chemin) && estEssai(chemin) && ecrit(chemin))
    .map((chemin) => lireEssai(chemin, lire(racine, chemin)))
    .filter(({ premier }) => premier)
  const bons = lus.filter(({ affirme }) => affirme)
  return { ok: bons.length > 0, valeur: bons.length, ou: bons.length > 0 ? [] : lus.map(({ premier }) => premier) }
}
