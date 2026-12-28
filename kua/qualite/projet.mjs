// Lire un projet écrit par une IA : ses fichiers, puis son programme TypeScript. Rien du projet n'est exécuté ici, et ses
// réglages de compilation sont ignorés : tous les projets sont jugés avec les mêmes.
import { existsSync, lstatSync, readFileSync, readdirSync, realpathSync } from "node:fs"
import { createRequire } from "node:module"
import { dirname, join, relative, sep } from "node:path"
import { fileURLToPath } from "node:url"

import ts from "typescript"

const IGNORES = new Set(["node_modules", ".git", "dist", "build", "coverage"])
/** Au-delà, ce n'est pas du code écrit à la main. */
const TAILLE_MAX = 1_000_000
const DEPOT = join(dirname(fileURLToPath(import.meta.url)), "..", "..")

export const estTypeScript = (chemin) => /\.(ts|tsx|mts|cts)$/.test(chemin)
export const estCode = (chemin) => /\.(ts|tsx|mts|cts|js|jsx|mjs|cjs)$/.test(chemin)
export const estEssai = (chemin) => /\.(test|spec)\.[cm]?[jt]sx?$|^(tests?|spec)\.[cm]?[jt]sx?$|(^|\/)(tests?|essais|__tests__)\//.test(chemin)
/** Un fichier de réglage d'un outil (« vite.config.js », « .eslintrc.cjs ») n'est pas le code du projet. */
const estReglage = (chemin) => /(^|\/)(\.[^/]*|[^/]*\.config)\.[cm]?js$/.test(chemin)

/** Chemins relatifs des fichiers ordinaires ; un lien n'est jamais suivi, il pourrait sortir du projet. */
export function lister(racine, sous = "") {
  return readdirSync(join(racine, sous)).sort().flatMap((nom) => {
    const chemin = sous ? `${sous}/${nom}` : nom
    const infos = lstatSync(join(racine, chemin))
    if (infos.isDirectory()) return IGNORES.has(nom) ? [] : lister(racine, chemin)
    return infos.isFile() && infos.size <= TAILLE_MAX ? [chemin] : []
  })
}

/** Le dossier des types de Node, s'il est installé dans le dépôt ; sinon null. */
function typesDeNode() {
  try {
    return dirname(createRequire(join(DEPOT, "package.json")).resolve("@types/node/package.json"))
  } catch {
    // bun range les paquets indirects à part.
    const range = join(DEPOT, "node_modules", ".bun", "node_modules", "@types", "node")
    return existsSync(range) ? realpathSync(range) : null
  }
}

function options(node) {
  return {
    strict: true,
    noEmit: true,
    skipLibCheck: true,
    target: ts.ScriptTarget.ES2023,
    module: ts.ModuleKind.ESNext,
    moduleResolution: ts.ModuleResolutionKind.Bundler,
    allowImportingTsExtensions: true,
    resolveJsonModule: true,
    // Le JavaScript est lu et jugé par les faits, sans vérifier ses types.
    allowJs: true,
    checkJs: false,
    jsx: ts.JsxEmit.Preserve,
    // Sans les types de Node, « console » et « setTimeout » viennent de ceux du navigateur.
    lib: node ? ["lib.es2023.d.ts"] : ["lib.es2023.d.ts", "lib.dom.d.ts"],
    typeRoots: node ? [dirname(node)] : [],
    types: node ? ["node"] : [],
  }
}

/**
 * Rend { racine, chemins, programme, fichiers: [{ chemin, source, essai }], node } ou { raison } quand il n'y a rien à
 * mesurer. `illisible` nomme le premier endroit que le compilateur ne sait pas lire.
 */
export function ouvrirProjet(dossier) {
  if (!existsSync(dossier)) return { raison: "le dossier du projet n'existe pas" }
  const racine = realpathSync(dossier)
  const chemins = lister(racine)
  const lus = chemins.filter((chemin) => estTypeScript(chemin) || (estCode(chemin) && !estReglage(chemin)))
  // Un projet tout en JavaScript n'est pas jugé ; comme projet de départ, ses anciens défauts sont tout de même lus.
  const raison = chemins.some(estTypeScript) ? undefined : "le projet ne contient aucun fichier TypeScript"
  if (lus.length === 0) return { racine, chemins, raison }
  const node = typesDeNode()
  const programme = ts.createProgram(lus.map((chemin) => join(racine, chemin)), options(node))
  // Relie chaque nœud à son parent : les mesures en ont besoin, dans n'importe quel ordre.
  programme.getTypeChecker()
  const fichiers = lus
    .filter((chemin) => !/\.d\.[cm]?ts$/.test(chemin))
    .map((chemin) => ({ chemin, source: programme.getSourceFile(join(racine, chemin)), essai: estEssai(chemin) }))
  return { racine, chemins, programme, fichiers, node, raison, illisible: premierIllisible(programme, fichiers) }
}

function premierIllisible(programme, fichiers) {
  for (const { chemin, source } of fichiers) {
    if (!source) return chemin
    const [erreur] = programme.getSyntacticDiagnostics(source)
    if (erreur) return `${chemin}:${ligneDe(source, erreur.start ?? 0)}`
  }
  return null
}

export const ligneDe = (source, position) => source.getLineAndCharacterOfPosition(position).line + 1
export const endroit = (chemin, source, noeud) => `${chemin}:${ligneDe(source, noeud.getStart(source))}`
/** La ligne elle-même reconnaît un défaut d'une version à l'autre, même déplacé. */
export const texteDeLigne = (source, position) => source.text.split("\n")[ligneDe(source, position) - 1].trim()
export const cheminDe = (racine, fichier) => relative(racine, fichier).split(sep).join("/")
export const lire = (racine, chemin) => readFileSync(join(racine, chemin), "utf8")

/** Parcourt tous les nœuds, le nœud donné compris. */
export function visiter(noeud, voir) {
  voir(noeud)
  ts.forEachChild(noeud, (enfant) => visiter(enfant, voir))
}

export function estValeur(noeud) {
  if (ts.isStringLiteralLike(noeud) || ts.isNumericLiteral(noeud)) return true
  if ([ts.SyntaxKind.TrueKeyword, ts.SyntaxKind.FalseKeyword, ts.SyntaxKind.NullKeyword].includes(noeud.kind)) return true
  if (ts.isPrefixUnaryExpression(noeud)) return estValeur(noeud.operand)
  if (ts.isAsExpression(noeud) || ts.isSatisfiesExpression(noeud)) return estValeur(noeud.expression)
  return estTable(noeud)
}

/** Une table de données : rien que des valeurs écrites, aucun calcul. Longue ou répétitive, elle n'est pas compliquée. */
export function estTable(noeud) {
  if (ts.isArrayLiteralExpression(noeud)) return noeud.elements.every(estValeur)
  if (!ts.isObjectLiteralExpression(noeud)) return false
  return noeud.properties.every((p) => ts.isPropertyAssignment(p) && estValeur(p.initializer))
}

/** Les jetons d'un nœud, dans l'ordre ; `ecarter` retire un sous-arbre entier. */
export function jetons(noeud, source, ecarter = () => false) {
  if (ecarter(noeud) || (noeud.kind >= ts.SyntaxKind.FirstJSDocNode && noeud.kind <= ts.SyntaxKind.LastJSDocNode)) return []
  const enfants = noeud.getChildren(source)
  if (enfants.length === 0) return noeud.kind === ts.SyntaxKind.EndOfFileToken ? [] : [noeud]
  return enfants.flatMap((enfant) => jetons(enfant, source, ecarter))
}

/** Les lignes qui portent au moins un jeton : ni les lignes vides, ni celles d'un commentaire seul. */
export function lignesDeCode(liste, source) {
  const lignes = new Set()
  for (const jeton of liste) {
    const fin = ligneDe(source, jeton.getEnd())
    for (let ligne = ligneDe(source, jeton.getStart(source)); ligne <= fin; ligne++) lignes.add(ligne)
  }
  return lignes.size
}
