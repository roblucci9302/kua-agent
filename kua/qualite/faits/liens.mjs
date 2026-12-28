// Ce qui relie les fichiers et les noms : les imports en rond, et ce que plus rien n'utilise.
import ts from "typescript"

import { cheminDe, endroit, visiter } from "../projet.mjs"

/** Un import de types disparaît à l'exécution : il ne fait pas tourner les fichiers en rond. */
function deTypesSeuls(noeud) {
  if (ts.isExportDeclaration(noeud)) return noeud.isTypeOnly
  const clause = noeud.importClause
  if (!clause) return false
  if (clause.isTypeOnly) return true
  const noms = clause.namedBindings
  return !clause.name && noms !== undefined && ts.isNamedImports(noms) && noms.elements.length > 0 && noms.elements.every((e) => e.isTypeOnly)
}

/** chemin → Map(chemin importé → endroit de l'import) */
function graphe({ programme, fichiers, racine }) {
  const connus = new Set(fichiers.map(({ chemin }) => chemin))
  return new Map(fichiers.map(({ chemin, source }) => {
    const liens = new Map()
    for (const noeud of source.statements) {
      const importe = (ts.isImportDeclaration(noeud) || ts.isExportDeclaration(noeud)) && noeud.moduleSpecifier
      if (!importe || deTypesSeuls(noeud)) continue
      const trouve = ts.resolveModuleName(importe.text, source.fileName, programme.getCompilerOptions(), ts.sys).resolvedModule
      const cible = trouve && cheminDe(racine, trouve.resolvedFileName)
      if (connus.has(cible)) liens.set(cible, endroit(chemin, source, noeud))
    }
    return [chemin, liens]
  }))
}

function atteints(liens, depart) {
  const vus = new Set()
  const aVoir = [...liens.get(depart).keys()]
  while (aVoir.length > 0) {
    const chemin = aVoir.pop()
    if (vus.has(chemin)) continue
    vus.add(chemin)
    aVoir.push(...liens.get(chemin).keys())
  }
  return vus
}

/** « require » ne se suit pas comme un import : un rond pourrait passer inaperçu. */
function requiert({ source }) {
  let oui = false
  visiter(source, (n) => {
    if (ts.isCallExpression(n) && ts.isIdentifier(n.expression) && n.expression.text === "require") oui = true
  })
  return oui
}

export function cercles(projet) {
  if (projet.fichiers.some((f) => !f.essai && /\.c?jsx?$/.test(f.chemin) && requiert(f))) {
    return { raison: "du JavaScript charge ses fichiers par « require », qui n'est pas suivi" }
  }
  const liens = graphe(projet)
  const portee = new Map([...liens.keys()].map((chemin) => [chemin, atteints(liens, chemin)]))
  const constats = new Map()
  for (const [chemin, vus] of portee) {
    if (!vus.has(chemin)) continue
    // Le même rond vu depuis chacun de ses fichiers n'en fait qu'un.
    const rond = [...vus].filter((autre) => portee.get(autre).has(chemin)).sort()
    const ou = rond.flatMap((membre) => [...liens.get(membre)].filter(([cible]) => rond.includes(cible)).map(([, lieu]) => lieu))
    constats.set(rond.join("|"), { ou, cle: rond.join("|") })
  }
  return { constats: [...constats.values()] }
}

const DECLARATIONS = [ts.isFunctionDeclaration, ts.isClassDeclaration, ts.isTypeAliasDeclaration, ts.isInterfaceDeclaration, ts.isEnumDeclaration]

const IMPORTS = [ts.isImportSpecifier, ts.isNamespaceImport, ts.isImportClause]

function estDeclaration(noeud) {
  if (DECLARATIONS.some((est) => est(noeud)) || IMPORTS.some((est) => est(noeud))) return noeud.name !== undefined
  if (ts.isVariableDeclaration(noeud)) return ts.isIdentifier(noeud.name) && !ts.isCatchClause(noeud.parent)
  // « const { a, ...reste } = o » nomme « a » pour l'écarter du reste.
  return ts.isBindingElement(noeud) && ts.isIdentifier(noeud.name) && !noeud.parent.elements.some((e) => e.dotDotDotToken)
}

const estExportee = (noeud) => (ts.getCombinedModifierFlags(noeud) & (ts.ModifierFlags.Export | ts.ModifierFlags.Ambient)) !== 0

function symboleUtilise(verificateur, nom) {
  const parent = nom.parent
  if (ts.isShorthandPropertyAssignment(parent)) return verificateur.getShorthandAssignmentValueSymbol(parent)
  if (ts.isExportSpecifier(parent)) return verificateur.getExportSpecifierLocalTargetSymbol(parent)
  return verificateur.getSymbolAtLocation(nom)
}

/** symbole → les noms qui l'emploient, hors sa propre déclaration. */
function emplois(verificateur, fichiers) {
  const tous = new Map()
  for (const { source } of fichiers) {
    visiter(source, (noeud) => {
      if (!ts.isIdentifier(noeud) || (noeud.parent.name === noeud && estDeclaration(noeud.parent))) return
      const symbole = symboleUtilise(verificateur, noeud)
      if (symbole) tous.set(symbole, [...(tous.get(symbole) ?? []), noeud])
    })
  }
  return tous
}

const dedans = (noeud, declaration) => noeud.getSourceFile() === declaration.getSourceFile() && noeud.pos >= declaration.pos && noeud.end <= declaration.end

/** « declare module » et « declare global » complètent ce qui existe ailleurs : rien n'y est mort. */
function complete(noeud) {
  for (let n = noeud.parent; n; n = n.parent) {
    if (!ts.isModuleDeclaration(n)) continue
    if (n.flags & ts.NodeFlags.GlobalAugmentation || ts.getCombinedModifierFlags(n) & ts.ModifierFlags.Ambient) return true
  }
  return false
}

const estPrivee = (noeud) => ts.isMethodDeclaration(noeud) && ts.isClassLike(noeud.parent) && !ts.getDecorators(noeud)
  && (ts.isPrivateIdentifier(noeud.name) || (ts.getCombinedModifierFlags(noeud) & ts.ModifierFlags.Private) !== 0)

/** Une méthode privée ne s'appelle que dans sa classe : son nom doit y reparaître hors d'elle-même. */
function appelee(methode) {
  let oui = false
  visiter(methode.parent, (n) => {
    if (n === methode.name || dedans(n, methode)) return
    if ((ts.isIdentifier(n) || ts.isPrivateIdentifier(n) || ts.isStringLiteralLike(n)) && n.text === methode.name.text) oui = true
  })
  return oui
}

function inutile(noeud, chemin, verificateur, utilises) {
  if (estPrivee(noeud)) return !appelee(noeud)
  // Un « export » jamais importé n'est pas signalé : il peut être voulu (bibliothèque, point d'entrée).
  if (!estDeclaration(noeud) || estExportee(noeud) || complete(noeud)) return false
  // Un JSX à l'ancienne emploie « React » sans l'écrire.
  if (noeud.name.text === "React" && /x$/.test(chemin)) return false
  const symbole = verificateur.getSymbolAtLocation(noeud.name)
  // Une fonction qui ne s'appelle qu'elle-même ne sert à personne.
  return symbole !== undefined && !(utilises.get(symbole) ?? []).some((nom) => !dedans(nom, noeud))
}

export function codeMort({ programme, fichiers }) {
  const verificateur = programme.getTypeChecker()
  const utilises = emplois(verificateur, fichiers)
  const constats = []
  for (const { chemin, source, essai } of fichiers) {
    if (essai) continue
    visiter(source, (noeud) => {
      if (!inutile(noeud, chemin, verificateur, utilises)) return
      constats.push({ ou: [endroit(chemin, source, noeud.name)], cle: `${chemin}|${noeud.name.text}` })
    })
  }
  return { constats }
}
