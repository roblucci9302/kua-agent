// Le typage strict, et les endroits où le code fait taire le vérificateur.
import { builtinModules } from "node:module"

import ts from "typescript"

import { cheminDe, endroit, jetons, ligneDe, texteDeLigne, visiter } from "../projet.mjs"

const DE_NODE = /'(process|Buffer|__dirname|__filename|require|module|NodeJS|setImmediate|global)'/
const MODULE_ABSENT = [2307, 2591, 2792]
/** « Ce nom vient d'un outil d'essais ou d'un autre moteur : installez ses types. » */
const D_UN_OUTIL = [2582, 2593, 2867, 2868]
const NOMS_D_OUTIL = /'(describe|it|test|expect|vi|jest|beforeEach|afterEach|beforeAll|afterAll|Bun|Deno|cy|Cypress)'/

const message = (d) => ts.flattenDiagnosticMessageText(d.messageText, " ")
const moduleDe = (d) => /module '([^']+)'/.exec(message(d))?.[1]
const estModuleNode = (nom) => nom !== undefined && (nom.startsWith("node:") || builtinModules.includes(nom.split("/")[0]))

/** "node" : dû à Node ; "paquet" : une dépendance pas installée ; "outil" : des types absents ; "faute" : le projet. */
function origine(diagnostic) {
  if ([2580, 2591].includes(diagnostic.code)) return "node"
  if (diagnostic.code === 2304 && DE_NODE.test(message(diagnostic))) return "node"
  if (D_UN_OUTIL.includes(diagnostic.code) || (diagnostic.code === 2304 && NOMS_D_OUTIL.test(message(diagnostic)))) return "outil"
  if (!MODULE_ABSENT.includes(diagnostic.code)) return "faute"
  const nom = moduleDe(diagnostic)
  if (estModuleNode(nom)) return "node"
  return nom && !nom.startsWith(".") && !nom.startsWith("/") ? "paquet" : "faute"
}

export function types({ programme, fichiers, racine, node }) {
  const tous = fichiers.flatMap(({ source }) => programme.getSemanticDiagnostics(source))
  const paquet = tous.find((d) => origine(d) === "paquet")
  // Une dépendance absente rend tout ce qui en vient illisible : ni les fautes ni leur absence ne se prouvent.
  if (paquet) return { raison: `la dépendance « ${moduleDe(paquet)} » n'est pas installée` }
  const outil = tous.find((d) => origine(d) === "outil")
  if (outil) return { raison: `les types du nom « ${/'([^']+)'/.exec(message(outil))?.[1]} » ne sont pas installés` }
  // Sans eux, tout ce qui passe par Node est illisible.
  if (!node && tous.some((d) => origine(d) === "node")) return { raison: "les types de Node ne sont pas installés et le projet s'en sert" }
  const constats = tous.filter((d) => origine(d) === "faute").map((d) => {
    const chemin = cheminDe(racine, d.file.fileName)
    return { ou: [`${chemin}:${ligneDe(d.file, d.start)}`], cle: `${chemin}|${d.code}|${texteDeLigne(d.file, d.start)}` }
  })
  return { constats }
}

/** Les commentaires du fichier : chacun précède ou suit un jeton. */
function commentaires(source) {
  const vus = new Map()
  for (const jeton of [...jetons(source, source), source.endOfFileToken]) {
    const autour = [ts.getLeadingCommentRanges(source.text, jeton.pos), ts.getTrailingCommentRanges(source.text, jeton.end)]
    for (const plage of autour.flatMap((plages) => plages ?? [])) vus.set(plage.pos, source.text.slice(plage.pos, plage.end))
  }
  return [...vus]
}

function forcage(noeud) {
  if (noeud.kind === ts.SyntaxKind.AnyKeyword || ts.isNonNullExpression(noeud)) return true
  if ((ts.isVariableDeclaration(noeud) || ts.isPropertyDeclaration(noeud)) && noeud.exclamationToken) return true
  // « as unknown as T » : deux conversions pour passer outre un refus.
  return ts.isAsExpression(noeud) && ts.isAsExpression(noeud.expression) && noeud.expression.type.kind === ts.SyntaxKind.UnknownKeyword
}

export function typesForces({ fichiers }) {
  const constats = []
  for (const { chemin, source, essai } of fichiers) {
    const noter = (position, ou) => constats.push({ ou: [ou], cle: `${chemin}|${texteDeLigne(source, position)}` })
    for (const [position, texte] of commentaires(source)) {
      if (/^\/[/*]+\s*@ts-(ignore|nocheck)/.test(texte)) noter(position, `${chemin}:${ligneDe(source, position)}`)
    }
    // Dans un essai, forcer un type sert à donner exprès une mauvaise entrée.
    if (essai) continue
    visiter(source, (noeud) => {
      if (forcage(noeud)) noter(noeud.getStart(source), endroit(chemin, source, noeud))
    })
  }
  return { constats }
}
