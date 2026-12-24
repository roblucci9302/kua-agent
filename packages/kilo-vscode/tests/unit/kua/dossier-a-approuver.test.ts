// kua_change: essais de Kua (M6c) : la petite extension qui dit, dans un dossier non approuvé, pourquoi l'agent est
// éteint. Elle reste active dans ce dossier parce qu'elle n'a aucun programme : c'est ce que ces essais tiennent.
// Couture : son manifeste réel, et kua/integrer_agent.sh joué sur une fausse application et une fausse VSIX.
import { afterAll, describe, expect, it } from "bun:test"
import * as fs from "node:fs"
import * as os from "node:os"
import * as path from "node:path"

const EXTENSION = path.resolve(import.meta.dir, "..", "..", "..")
const RACINE = path.resolve(EXTENSION, "..", "..")
const PIECE = path.join(EXTENSION, "kua", "dossier-a-approuver")
const INTEGRER = path.join(RACINE, "kua", "integrer_agent.sh")
const DANS_LA_VSIX = path.join("extension", "kua", "dossier-a-approuver")

type Manifeste = {
  publisher: string
  name: string
  displayName: string
  version: string
  engines: { vscode: string }
  contributes: {
    viewsContainers: Record<string, { id: string; title: string; icon: string; darkIcon: string }[]>
    views: Record<string, { id: string; name: string; when: string }[]>
    viewsWelcome: { view: string; contents: string; when: string }[]
  }
}

// Lu dans chaque essai : un fichier absent fait échouer l'essai, pas le chargement.
const manifeste = (): Manifeste => JSON.parse(fs.readFileSync(path.join(PIECE, "package.json"), "utf8"))
const vues = () => Object.values(manifeste().contributes.views).flat()
const conteneurs = () => Object.values(manifeste().contributes.viewsContainers).flat()

function fichiers(dossier: string): string[] {
  return fs.readdirSync(dossier, { withFileTypes: true }).flatMap((e) => {
    const chemin = path.join(dossier, e.name)
    return e.isDirectory() ? fichiers(chemin) : [chemin]
  })
}

const racines: string[] = []
afterAll(() => racines.forEach((r) => fs.rmSync(r, { recursive: true, force: true })))

const neuf = () => {
  const racine = fs.mkdtempSync(path.join(os.tmpdir(), "essai-dossier-"))
  racines.push(racine)
  return racine
}
const lancer = (commande: string[], cwd?: string) => Bun.spawnSync(commande, { cwd, stdout: "pipe", stderr: "pipe" })

// Une application vide, et une VSIX d'agent dont `abimer` peut modifier la pièce avant la mise en archive.
function preparer(abimer: (piece: string) => void = () => {}) {
  const racine = neuf()
  const extensions = path.join(racine, "Kua.app", "Contents", "Resources", "app", "extensions")
  fs.mkdirSync(extensions, { recursive: true })
  const piece = path.join(racine, DANS_LA_VSIX)
  fs.cpSync(PIECE, piece, { recursive: true })
  fs.writeFileSync(
    path.join(racine, "extension", "package.json"),
    JSON.stringify({ publisher: "kua", name: "agent", version: "7.8.40-kua.4" }),
  )
  abimer(piece)
  // -y : un lien reste un lien, il doit être refusé comme tel.
  expect(lancer(["zip", "-qry", "agent.vsix", "extension"], racine).exitCode).toBe(0)
  return { extensions, app: path.join(racine, "Kua.app"), vsix: path.join(racine, "agent.vsix") }
}

const modifier = (piece: string, ajout: (lu: Record<string, unknown>) => Record<string, unknown>) => {
  const fichier = path.join(piece, "package.json")
  const lu: Record<string, unknown> = JSON.parse(fs.readFileSync(fichier, "utf8"))
  fs.writeFileSync(fichier, JSON.stringify(ajout(lu)))
}
const ajouter = (champs: Record<string, unknown>) => (piece: string) => modifier(piece, (lu) => ({ ...lu, ...champs }))

describe("kua dossier a approuver", () => {
  it("le manifeste porte ce qu'une extension doit porter, sous l'identifiant kua.dossier", () => {
    const lu = manifeste()
    const agent = JSON.parse(fs.readFileSync(path.join(EXTENSION, "package.json"), "utf8"))
    expect(`${lu.publisher}.${lu.name}`).toBe("kua.dossier")
    expect(lu.version).toMatch(/^\d+\.\d+\.\d+$/)
    expect(lu.engines.vscode).toBe(agent.engines.vscode)
    expect(lu.displayName.length).toBeGreaterThan(0)
  })

  it("rien ne s'y exécute : ni programme, ni activation, ni commande, ni dépendance, ni fichier de code", () => {
    const lu = manifeste()
    expect(Object.keys(lu).sort()).toEqual(["contributes", "displayName", "engines", "name", "publisher", "version"])
    expect(Object.keys(lu.contributes).sort()).toEqual(["views", "viewsContainers", "viewsWelcome"])
    expect(Object.keys(lu.engines)).toEqual(["vscode"])
    const relatifs = fichiers(PIECE).map((f) => path.relative(PIECE, f).split(path.sep).join("/"))
    expect(relatifs.sort()).toEqual(["icons/kua-dark.png", "icons/kua-light.png", "package.json"])
  })

  it("un conteneur « Agent » dans la barre latérale droite, aux icônes de Kua, et une seule vue", () => {
    expect(Object.keys(manifeste().contributes.viewsContainers)).toEqual(["secondarySidebar"])
    const [conteneur] = conteneurs()
    expect(conteneurs()).toHaveLength(1)
    expect(conteneur.title).toBe("Agent")
    expect(vues()).toHaveLength(1)
    expect(Object.keys(manifeste().contributes.views)).toEqual([conteneur.id])
    for (const [cle, nom] of [
      [conteneur.icon, "kua-light.png"],
      [conteneur.darkIcon, "kua-dark.png"],
    ] as const) {
      expect(fs.readFileSync(path.join(PIECE, cle)).equals(fs.readFileSync(path.join(EXTENSION, "assets", "icons", nom)))).toBe(true)
    }
  })

  it("la vue n'existe que dans un dossier non approuvé, fenêtre prête", () => {
    expect(vues()[0].when).toBe("isWorkspaceTrustEnabled && !isWorkspaceTrusted")
  })

  it("elle dit la phrase dans la langue du panneau : français si réglé ainsi, anglais sinon", () => {
    const accueils = manifeste().contributes.viewsWelcome
    expect(accueils.map((a) => a.view)).toEqual([vues()[0].id, vues()[0].id])
    expect(accueils.map((a) => [a.when, a.contents])).toEqual([
      [
        "config.kilo-code.new.language == 'fr'",
        "Kua ne travaille pas dans ce dossier tant que tu ne l'as pas approuvé. L'agent peut y lire des fichiers et y lancer des commandes.\n[Approuver ce dossier](command:workbench.trust.manage)",
      ],
      [
        "config.kilo-code.new.language != 'fr'",
        "Kua doesn't work in this folder until you trust it. The agent can read files and run commands in it.\n[Trust this folder](command:workbench.trust.manage)",
      ],
    ])
  })

  it("son seul geste ouvre la page de confiance de l'éditeur", () => {
    const liens = manifeste().contributes.viewsWelcome.flatMap((a) => [...a.contents.matchAll(/\]\(([^)]*)\)/g)].map((m) => m[1]))
    expect(liens).toEqual(["command:workbench.trust.manage", "command:workbench.trust.manage"])
  })

  it("aucun texte affiché ne nomme un autre produit", () => {
    const lu = manifeste()
    const affiches = [
      lu.displayName,
      ...conteneurs().map((c) => c.title),
      ...vues().map((v) => v.name),
      ...lu.contributes.viewsWelcome.map((a) => a.contents),
    ]
    for (const texte of affiches) expect(texte).not.toMatch(/kilo|vs ?code|vscodium|visual studio/i)
  })

  it("integrer_agent.sh la copie dans extensions/kua.dossier et laisse l'original", () => {
    const { app, vsix, extensions } = preparer()
    const rendu = lancer(["bash", INTEGRER, app, vsix])
    expect(rendu.stderr.toString()).toBe("")
    expect(rendu.exitCode).toBe(0)
    const original = path.join(extensions, "kua.agent", "kua", "dossier-a-approuver")
    for (const copie of [original, path.join(extensions, "kua.dossier")])
      expect(lancer(["diff", "-r", PIECE, copie]).exitCode).toBe(0)
  })

  it("assembler.sh vérifie après la signature que la pièce n'a pas changé", () => {
    const script = fs.readFileSync(path.join(RACINE, "kua", "assembler.sh"), "utf8")
    const signature = script.indexOf('"${RCODESIGN}" sign')
    const controle = script.indexOf('"${APP}/${EXTENSIONS_DOSSIER}/${ID_DOSSIER}"')
    expect(signature).toBeGreaterThan(0)
    expect(controle).toBeGreaterThan(signature)
  })

  for (const [nom, abimer, motif] of [
    ["elle manque", (p: string) => fs.rmSync(p, { recursive: true }), /absente/],
    ["elle porte un programme", ajouter({ main: "./extension.js" }), /main/],
    ["elle porte un programme de navigateur", ajouter({ browser: "./extension.js" }), /browser/],
    ["elle porte un événement d'activation", ajouter({ activationEvents: ["*"] }), /activationEvents/],
    ["elle dépend d'une autre extension", ajouter({ extensionDependencies: ["kua.agent"] }), /extensionDependencies/],
    [
      "elle porte une commande",
      (p: string) =>
        modifier(p, (lu) => ({
          ...lu,
          contributes: { ...(lu.contributes as object), commands: [{ command: "kua.x", title: "x" }] }, // lu d'un JSON : un objet
        })),
      /contributes\.commands/,
    ],
    ["elle porte un fichier de code", (p: string) => fs.writeFileSync(path.join(p, "extension.js"), ""), /extension\.js/],
    [
      "elle porte un lien",
      (p: string) => fs.symlinkSync("../../package.json", path.join(p, "icons", "lien.png")),
      /lien\.png/,
    ],
    ["elle a une autre identité", ajouter({ name: "autre" }), /kua\.autre/],
  ] as const) {
    it(`integrer_agent.sh refuse tout, sans rien poser, quand ${nom}`, () => {
      const { app, vsix, extensions } = preparer(abimer)
      const rendu = lancer(["bash", INTEGRER, app, vsix])
      expect(rendu.exitCode).toBe(1)
      expect(rendu.stderr.toString()).toMatch(motif)
      expect(rendu.stderr.toString()).toContain("Dossier a approuver refuse")
      expect(fs.readdirSync(extensions)).toEqual([])
    })
  }

  it("integrer_agent.sh ne pose pas la pièce par-dessus une autre", () => {
    const { app, vsix, extensions } = preparer()
    fs.mkdirSync(path.join(extensions, "kua.dossier"))
    const rendu = lancer(["bash", INTEGRER, app, vsix])
    expect(rendu.exitCode).toBe(1)
    expect(rendu.stderr.toString()).toContain("kua.dossier")
    expect(fs.readdirSync(extensions)).toEqual(["kua.dossier"])
  })
})
