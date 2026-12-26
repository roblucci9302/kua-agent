// kua_change: script propre à Kua (chantier 1.6).
// Filtre les noms de Kilo et de VS Code dans les textes que l'éditeur affiche depuis le package.json de
// l'extension, sans toucher à un identifiant, une commande, une clé, un chemin ni une valeur. Le package.json
// de Kilo n'est pas modifié dans le dépôt : construire-extension.sh l'appelle puis remet l'original.
// Les mots-clés qui nomment un autre produit tombent. Tant que l'autocomplétion est coupée (M4b-3,
// packages/kilo-vscode/src/kua/autocompletion.ts), ses commandes, raccourcis, entrées de menu et réglages tombent aussi.
//
// Le catalogue (Marketplace) est coupé dans Kua : son bouton quitte la barre de l'agent et ses commandes la palette.
// Les info-bulles de cette barre passent par package.nls.json et package.nls.fr.json, écrits à côté du manifeste : elles
// parlent la langue de l'éditeur.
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
  if (!AUTOCOMPLETION && "contributes" in filtre) filtre.contributes = sansAutocompletion(filtre.contributes)
  return filtre
}

const deLAutocompletion = (nom: unknown) => typeof nom === "string" && nom.startsWith(PREFIXE_AUTOCOMPLETION)

// Retire les entrées qui lancent une commande de l'autocomplétion (commandes, raccourcis, menus) et ses réglages.
function sansAutocompletion(noeud: unknown): unknown {
  if (Array.isArray(noeud)) {
    return noeud
      .filter((fils) => !(typeof fils === "object" && fils !== null && "command" in fils && deLAutocompletion(fils.command)))
      .map(sansAutocompletion)
  }
  if (typeof noeud !== "object" || noeud === null) return noeud
  return Object.fromEntries(
    Object.entries(noeud)
      .filter(([cle]) => !deLAutocompletion(cle))
      .map(([cle, fils]) => [cle, sansAutocompletion(fils)]),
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
  // Le dépôt est montré comme un lien : tous ses textes comptent, qu'il soit une adresse ou un objet.
  const { repository } = manifeste
  if (typeof repository === "string") noter(repository, ["repository"])
  else if (typeof repository === "object" && repository !== null) {
    for (const [cle, valeur] of Object.entries(repository)) if (typeof valeur === "string") noter(valeur, ["repository", cle])
  }
  return trouvees
}

const CATALOGUE = ["kilo-code.new.marketplaceButtonClicked", "kilo-code.new.sidebarTitle.marketplaceButtonClicked"]

type Entree = { command?: string; [cle: string]: unknown }

// Les commandes restent déclarées (le code les enregistre) ; plus rien ne les propose.
function sansCatalogue(contributes: Record<string, unknown>): Record<string, unknown> {
  const menus = contributes.menus as Record<string, Entree[]> | undefined
  if (!menus) return contributes
  const retires = Object.fromEntries(
    Object.entries(menus).map(([menu, entrees]) => [menu, entrees.filter((e) => !CATALOGUE.includes(e.command ?? ""))]),
  )
  const caches = CATALOGUE.map((command) => ({ command, when: "false" }))
  return { ...contributes, menus: { ...retires, commandPalette: [...(retires.commandPalette ?? []), ...caches] } }
}

const BARRE = "kilo-code.new.sidebarTitle."
const EN_FRANCAIS: Record<string, string> = {
  plusButtonClicked: "Nouvelle conversation",
  historyButtonClicked: "Historique",
  agentManagerOpen: "Agents",
  profileButtonClicked: "Compte",
  settingsButtonClicked: "Réglages",
}

/** Remplace le titre des boutons de la barre par une clé, et rend les textes des deux langues. */
function titresDeLaBarre(contributes: Record<string, unknown>) {
  const en: Record<string, string> = {}
  const fr: Record<string, string> = {}
  const commands = (contributes.commands as Entree[] | undefined)?.map((entree) => {
    const nom = entree.command?.startsWith(BARRE) ? entree.command.slice(BARRE.length) : ""
    const francais = EN_FRANCAIS[nom]
    if (!francais || typeof entree.title !== "string") return entree
    const cle = `kua.titre.${nom}`
    en[cle] = entree.title
    fr[cle] = francais
    return { ...entree, title: `%${cle}%` }
  })
  return { contributes: commands ? { ...contributes, commands } : contributes, en, fr }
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
  const ecrire = (nom: string, contenu: unknown) => Bun.write(nom, `${JSON.stringify(contenu, null, 2)}\n`)
  const filtre = filtrer(manifeste)
  const { contributes, en, fr } = titresDeLaBarre(sansCatalogue((filtre.contributes ?? {}) as Record<string, unknown>))
  await ecrire(fichier, { ...filtre, contributes })
  if (Object.keys(en).length > 0) {
    const dossier = fichier.replace(/[^/]*$/, "")
    await ecrire(`${dossier}package.nls.json`, en)
    await ecrire(`${dossier}package.nls.fr.json`, fr)
  }
}
