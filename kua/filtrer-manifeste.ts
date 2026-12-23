// kua_change: script propre à Kua (chantier 1.6).
// Filtre les noms de Kilo et de VS Code dans les textes que l'éditeur affiche depuis le package.json de
// l'extension, sans toucher à un identifiant, une commande, une clé, un chemin ni une valeur. Le package.json
// de Kilo n'est pas modifié dans le dépôt : construire-extension.sh l'appelle puis remet l'original.
//
// Usage : bun kua/filtrer-manifeste.ts <package.json>
import { nomsKua } from "../packages/kilo-vscode/src/kua/marque"

const AFFICHES = new Set([
  "title",
  "shortTitle",
  "contextualTitle",
  "category",
  "description",
  "markdownDescription",
  "deprecationMessage",
  "markdownDeprecationMessage",
  "enumDescriptions",
  "markdownEnumDescriptions",
  "enumItemLabels",
  "label",
])
// Ce qui vit sous ces clés est une valeur lue par du code, même si un champ s'y appelle `title` ou `label`.
const VALEURS = new Set(["default", "enum", "examples", "const", "configurationDefaults"])

// `chemin` : les clés traversées, sans les rangs des listes.
function filtrer(noeud: unknown, chemin: readonly string[]): unknown {
  if (Array.isArray(noeud)) return noeud.map((fils) => filtrer(fils, chemin))
  if (typeof noeud === "object" && noeud !== null) {
    return Object.fromEntries(
      Object.entries(noeud).map(([cle, fils]) => [cle, VALEURS.has(cle) ? fils : filtrer(fils, [...chemin, cle])]),
    )
  }
  if (typeof noeud !== "string") return noeud
  const cle = chemin.at(-1) ?? ""
  const affiche = AFFICHES.has(cle) || (cle === "name" && chemin[1] === "views")
  return affiche ? nomsKua(noeud) : noeud
}

const fichier = process.argv[2]
if (!fichier) throw new Error("Usage : bun kua/filtrer-manifeste.ts <package.json>")
const manifeste: unknown = await Bun.file(fichier).json()
if (typeof manifeste !== "object" || manifeste === null || !("contributes" in manifeste)) {
  throw new Error(`Ce n'est pas le manifeste d'une extension : ${fichier}`)
}
const description = "description" in manifeste ? { description: filtrer(manifeste.description, ["description"]) } : {}
const filtre = { ...manifeste, ...description, contributes: filtrer(manifeste.contributes, ["contributes"]) }
await Bun.write(fichier, `${JSON.stringify(filtre, null, 2)}\n`)
