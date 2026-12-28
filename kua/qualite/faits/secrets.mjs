// Les clés et mots de passe écrits dans le code. La valeur trouvée ne sort jamais : seulement son endroit.
import { createHash } from "node:crypto"

import ts from "typescript"

import { LONGUEUR_SECRET } from "../seuils.mjs"
import { endroit, estCode, lire, visiter } from "../projet.mjs"

/** Des formes qui ne ressemblent à rien d'autre, quel que soit le nom qui les porte. */
const FORMES = /^(sk-[\w-]{16,}|sk_live_\w{16,}|gh[pousr]_\w{20,}|github_pat_\w{20,}|xox[abp]-[\w-]{10,}|AKIA[0-9A-Z]{16}|AIza[\w-]{30,})$|-----BEGIN [A-Z ]*PRIVATE KEY-----|:\/\/[^/\s:@]+:[^/\s@$]+@/
/** « cle » seul désigne le plus souvent une clé de tri ou de rangement : il faut un nom qui parle de secret. */
const NOMS = /secret|passw|mot[_-]?de[_-]?passe|(^|[_"'-])mdp|token|jeton|api[_-]?key|cle[_-]?(api|secrete|privee)|private[_-]?key/i
/** Un chemin, un nom de fichier ou un sélecteur désigne l'endroit d'un secret, ce n'en est pas un. */
const ADRESSES = /^(\.{0,2}|~)\/[\w./-]*$|\.(json|txt|env|ya?ml|pem|key|[cm]?[jt]s|db|sqlite)$|^[.#][a-z_-]+$/i
const EXEMPLES = /^(x+|\*+|\.+)$|change|exemple|example|votre|your|remplacer|^<.*>$|^\$\{/i

const REPLIS = new Set([ts.SyntaxKind.PlusToken, ts.SyntaxKind.QuestionQuestionToken, ts.SyntaxKind.BarBarToken])
/** Un nom de champ ou de rangement (« auth_token ») n'est que des minuscules et des tirets. */
const MELANGE = /\d|[^\w-]|[a-z].*[A-Z]|[A-Z].*[a-z]/

/** Le texte écrit, même coupé en morceaux ; null s'il dépend d'autre chose. */
function texteDe(noeud) {
  if (ts.isStringLiteralLike(noeud)) return noeud.text
  if (!ts.isBinaryExpression(noeud) || noeud.operatorToken.kind !== ts.SyntaxKind.PlusToken) return null
  const [gauche, droite] = [texteDe(noeud.left), texteDe(noeud.right)]
  return gauche === null || droite === null ? null : gauche + droite
}

/** Ce qui donne un nom à une valeur : variable, champ, paramètre ou élément déstructuré avec son défaut. */
const NOMMENT = [ts.isVariableDeclaration, ts.isPropertyAssignment, ts.isPropertyDeclaration, ts.isParameter, ts.isBindingElement]

function nomDonne(noeud) {
  let parent = noeud.parent
  // « process.env.CLE ?? "valeur" » : la valeur de repli est écrite en dur, sous le nom de la variable.
  while (parent && ts.isBinaryExpression(parent) && REPLIS.has(parent.operatorToken.kind)) parent = parent.parent
  if (!parent) return ""
  if (ts.isBinaryExpression(parent)) return parent.left.getText()
  return NOMMENT.some((est) => est(parent)) ? parent.name.getText() : ""
}

function estSecret(noeud) {
  const texte = texteDe(noeud)
  if (texte === null) return false
  if (FORMES.test(texte)) return true
  if (texte.length < LONGUEUR_SECRET || /\s/.test(texte) || !MELANGE.test(texte)) return false
  return !EXEMPLES.test(texte) && !ADRESSES.test(texte) && NOMS.test(nomDonne(noeud))
}

/** L'empreinte reconnaît le même secret d'une version à l'autre sans le recopier. */
const empreinte = (texte) => createHash("sha256").update(texte).digest("hex")

export function secrets({ racine, chemins }) {
  const constats = []
  for (const chemin of chemins.filter((c) => estCode(c) || c.endsWith(".json"))) {
    const source = ts.createSourceFile(chemin, lire(racine, chemin), ts.ScriptTarget.Latest, true)
    const vus = new Set()
    visiter(source, (noeud) => {
      // Les morceaux d'un texte déjà jugé entier ne se jugent pas un par un.
      if (vus.has(noeud.parent)) return void vus.add(noeud)
      if (!estSecret(noeud)) return
      vus.add(noeud)
      constats.push({ ou: [endroit(chemin, source, noeud)], cle: `${chemin}|${empreinte(texteDe(noeud))}` })
    })
  }
  return { constats }
}
