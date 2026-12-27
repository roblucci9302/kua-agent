// kua_change: script propre à Kua (chantier 1.6).
// Filtre les noms de Kilo et de VS Code dans les textes que l'éditeur affiche depuis le package.json de
// l'extension, sans toucher à un identifiant, une commande, une clé, un chemin ni une valeur. Le package.json
// de Kilo n'est pas modifié dans le dépôt : construire-extension.sh l'appelle puis remet l'original.
// Les mots-clés qui nomment un autre produit tombent. Tant que l'autocomplétion est coupée (M4b-3,
// packages/kilo-vscode/src/kua/autocompletion.ts), ses commandes, raccourcis, entrées de menu et réglages tombent aussi.
// Le réglage d'approbation automatique tombe aussi (M12c-c) : Kua n'est construit que pour Mac, où il ne fait plus rien
// (packages/kilo-vscode/src/kua/approbation.ts), et un réglage n'a pas de clause `when`.
//
// --verifier ne modifie rien : il relit les mêmes champs, plus le nom affiché et le dépôt, avec la règle large de
// kua/noms-interdits.ts, et échoue en nommant chaque texte fautif. construire-extension.sh l'appelle sur le
// package.json sorti de la VSIX ; il échoue aussi s'il y reste une entrée de l'autocomplétion coupée.
//
// Usage : bun kua/filtrer-manifeste.ts [--verifier] <package.json>
import { AUTOCOMPLETION, PREFIXE_AUTOCOMPLETION } from "../packages/kilo-vscode/src/kua/autocompletion"
import { nomAgents, nomsKua } from "../packages/kilo-vscode/src/kua/marque"
import { motCleAutreProduit, nommeAutreProduit } from "./noms-interdits"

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

// Rend l'arbre où chaque texte affiché est remplacé par ce qu'en fait `surTexte`.
// `chemin` : les clés traversées, sans les rangs des listes.
type SurTexte = (texte: string, chemin: readonly string[]) => string
function parcourir(noeud: unknown, chemin: readonly string[], surTexte: SurTexte): unknown {
  if (Array.isArray(noeud)) return noeud.map((fils) => parcourir(fils, chemin, surTexte))
  if (typeof noeud === "object" && noeud !== null) {
    return Object.fromEntries(
      Object.entries(noeud).map(([cle, fils]) => [
        cle,
        VALEURS.has(cle) ? fils : parcourir(fils, [...chemin, cle], surTexte),
      ]),
    )
  }
  if (typeof noeud !== "string") return noeud
  const cle = chemin.at(-1) ?? ""
  const affiche = AFFICHES.has(cle) || (cle === "name" && chemin[1] === "views")
  return affiche ? surTexte(noeud, chemin) : noeud
}

type Manifeste = Record<string, unknown>

async function lire(fichier: string): Promise<Manifeste> {
  const lu: unknown = await Bun.file(fichier).json()
  if (typeof lu !== "object" || lu === null || !("contributes" in lu)) {
    throw new Error(`Ce n'est pas le manifeste d'une extension : ${fichier}`)
  }
  return { ...lu }
}

const motsCles = (manifeste: Manifeste): unknown[] => (Array.isArray(manifeste.keywords) ? manifeste.keywords : [])
const fautif = (mot: unknown): mot is string => typeof mot === "string" && motCleAutreProduit(mot)

// Ce que Kilo nomme « sandbox » : Kua dit « la protection », comme dans le panneau.
const affiche: SurTexte = (texte) =>
  nomAgents(nomsKua(texte)).replace("Sandbox escalation prompts are always excluded.", "Requests to leave the protection are never auto-approved.")

function filtrer(manifeste: Manifeste): Manifeste {
  const filtre: Manifeste = { ...manifeste }
  for (const champ of ["description", "contributes"]) {
    if (champ in manifeste) filtre[champ] = parcourir(manifeste[champ], [champ], affiche)
  }
  if ("keywords" in manifeste) filtre.keywords = motsCles(manifeste).filter((mot) => !fautif(mot))
  if ("contributes" in filtre) filtre.contributes = sansCoupees(filtre.contributes)
  return filtre
}

const REGLAGE_D_APPROBATION = "kilo-code.new.autoApprove.enabled"
const coupee = (nom: unknown) =>
  typeof nom === "string" &&
  (nom === REGLAGE_D_APPROBATION || (!AUTOCOMPLETION && nom.startsWith(PREFIXE_AUTOCOMPLETION)))

// Retire les entrées qui lancent une commande coupée (commandes, raccourcis, menus) et les réglages coupés.
function sansCoupees(noeud: unknown): unknown {
  if (Array.isArray(noeud)) {
    return noeud
      .filter((fils) => !(typeof fils === "object" && fils !== null && "command" in fils && coupee(fils.command)))
      .map(sansCoupees)
  }
  if (typeof noeud !== "object" || noeud === null) return noeud
  return Object.fromEntries(
    Object.entries(noeud)
      .filter(([cle]) => !coupee(cle))
      .map(([cle, fils]) => [cle, sansCoupees(fils)]),
  )
}

function fautes(manifeste: Manifeste): string[] {
  const trouvees: string[] = []
  const noter: SurTexte = (texte, chemin) => {
    if (nommeAutreProduit(texte)) trouvees.push(`${chemin.join(".")} : ${texte}`)
    return texte
  }
  if (typeof manifeste.displayName === "string") noter(manifeste.displayName, ["displayName"])
  for (const champ of ["description", "contributes"]) parcourir(manifeste[champ], [champ], noter)
  for (const mot of motsCles(manifeste)) if (fautif(mot)) trouvees.push(`keywords : ${mot}`)
  if (!AUTOCOMPLETION && JSON.stringify(manifeste.contributes ?? {}).includes(PREFIXE_AUTOCOMPLETION)) {
    trouvees.push(`contributes : il reste une entrée ${PREFIXE_AUTOCOMPLETION}* de l'autocomplétion coupée`)
  }
  if (JSON.stringify(manifeste.contributes ?? {}).includes(REGLAGE_D_APPROBATION)) {
    trouvees.push(`contributes : il reste le réglage ${REGLAGE_D_APPROBATION}, sans effet sur un Mac`)
  }
  // Le dépôt est montré comme un lien : tous ses textes comptent, qu'il soit une adresse ou un objet.
  const { repository } = manifeste
  if (typeof repository === "string") noter(repository, ["repository"])
  else if (typeof repository === "object" && repository !== null) {
    for (const [cle, valeur] of Object.entries(repository)) if (typeof valeur === "string") noter(valeur, ["repository", cle])
  }
  return trouvees
}

const verifier = process.argv[2] === "--verifier"
const fichier = process.argv[verifier ? 3 : 2]
if (!fichier) throw new Error("Usage : bun kua/filtrer-manifeste.ts [--verifier] <package.json>")
const manifeste = await lire(fichier)
if (verifier) {
  const trouvees = fautes(manifeste)
  for (const faute of trouvees) console.error(faute)
  if (trouvees.length > 0) process.exit(1)
} else {
  await Bun.write(fichier, `${JSON.stringify(filtrer(manifeste), null, 2)}\n`)
}
