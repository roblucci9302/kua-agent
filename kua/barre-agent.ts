// kua_change: script propre à Kua (« Réglages propres »).
// La barre de boutons de l'agent, dans le manifeste construit (après kua/filtrer-manifeste.ts) :
// - le catalogue (Marketplace) est coupé dans Kua : son bouton quitte la barre et ses commandes la palette ; elles
//   restent déclarées, le code les enregistre ;
// - trois commandes de la palette (`PALETTE`) ont leur titre français, comme les info-bulles ;
// - les info-bulles passent par package.nls.json et package.nls.fr.json, écrits à côté du manifeste : elles parlent la
//   langue de l'éditeur.
//
// Usage : bun kua/barre-agent.ts <package.json>

const CATALOGUE = ["kilo-code.new.marketplaceButtonClicked", "kilo-code.new.sidebarTitle.marketplaceButtonClicked"]
const BARRE = "kilo-code.new.sidebarTitle."
const EN_FRANCAIS: Record<string, string> = {
  plusButtonClicked: "Nouvelle conversation",
  historyButtonClicked: "Historique",
  agentManagerOpen: "Agents",
  profileButtonClicked: "Compte",
  settingsButtonClicked: "Réglages",
}

// Les commandes de la palette à traduire, hors de la barre.
const PALETTE: Record<string, string> = {
  "kilo-code.new.reprendreReglages": "Reprendre mes réglages d'un autre éditeur",
  "kilo-code.new.generateTerminalCommand": "Écrire une commande de terminal",
  "kilo-code.new.generateCommitMessage": "Écrire le message de commit",
}

type Entree = { command?: string; title?: string; [cle: string]: unknown }
type Manifeste = { contributes: { commands: Entree[]; menus: Record<string, Entree[]> } }

const fichier = process.argv[2]
if (!fichier) throw new Error("Usage : bun kua/barre-agent.ts <package.json>")
const manifeste = (await Bun.file(fichier).json()) as Manifeste

const menus = Object.fromEntries(
  Object.entries(manifeste.contributes.menus).map(([menu, entrees]) => [
    menu,
    entrees.filter((e) => !CATALOGUE.includes(e.command ?? "")),
  ]),
)
menus.commandPalette = [...(menus.commandPalette ?? []), ...CATALOGUE.map((command) => ({ command, when: "false" }))]

const en: Record<string, string> = {}
const fr: Record<string, string> = {}
const commands = manifeste.contributes.commands.map((entree) => {
  const nom = entree.command?.startsWith(BARRE) ? entree.command.slice(BARRE.length) : ""
  const palette = PALETTE[entree.command ?? ""]
  const francais = palette ?? EN_FRANCAIS[nom]
  if (!francais || !entree.title) return entree
  const cle = `kua.titre.${palette ? entree.command?.split(".").at(-1) : nom}`
  en[cle] = entree.title
  fr[cle] = francais
  return { ...entree, title: `%${cle}%` }
})

const ecrire = (nom: string, contenu: unknown) => Bun.write(nom, `${JSON.stringify(contenu, null, 2)}\n`)
const dossier = fichier.replace(/[^/]*$/, "")
await ecrire(fichier, { ...manifeste, contributes: { ...manifeste.contributes, commands, menus } })
await ecrire(`${dossier}package.nls.json`, en)
await ecrire(`${dossier}package.nls.fr.json`, fr)
