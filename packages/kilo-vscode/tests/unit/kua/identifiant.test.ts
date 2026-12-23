// kua_change: fichier propre à Kua (M2, « l'identifiant de l'agent »).
// L'extension s'identifie `kua.agent`, « Kua Agent » : kua/identite.json fait foi, écrit dans
// package.json à la construction seulement (les sources gardent l'identité de Kilo, que bun.lock
// connaît). Le double de vscode répond à n'importe quel identifiant : la constante de l'extension
// est donc comparée au fichier, et le double de cet essai ne connaît que l'identité du fichier.
import { afterEach, describe, expect, it, spyOn } from "bun:test"
import * as fs from "fs"
import * as os from "os"
import * as path from "path"
import * as vscode from "vscode"
import { keybindings } from "../../../src/kilo-provider/shortcut-context"
import * as noms from "../../../src/kua/noms"
import { localBwrapPath } from "../../../src/services/cli-backend/cli-resources"

const EXTENSION = path.resolve(import.meta.dir, "..", "..", "..")
const RACINE = path.resolve(EXTENSION, "..", "..")
const ANCIEN = "kilocode.kilo-code"

// Lue dans chaque essai : un fichier absent fait échouer l'essai, pas le chargement.
function identite(): { publisher: string; name: string; displayName: string } {
  return JSON.parse(fs.readFileSync(path.join(RACINE, "kua", "identite.json"), "utf8"))
}

const id = () => `${identite().publisher}.${identite().name}`

function sources(dir: string): string[] {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const chemin = path.join(dir, e.name)
    if (e.isDirectory()) return sources(chemin)
    return /\.(ts|tsx)$/.test(e.name) ? [chemin] : []
  })
}

const cache = process.env.XDG_CACHE_HOME

afterEach(() => {
  if (cache === undefined) delete process.env.XDG_CACHE_HOME
  else process.env.XDG_CACHE_HOME = cache
})

describe("kua identifiant agent", () => {
  it("kua/identite.json : kua.agent, « Kua Agent », notre dépôt, rien d'autre", () => {
    expect<unknown>(identite()).toEqual({
      publisher: "kua",
      name: "agent",
      displayName: "Kua Agent",
      repository: { type: "git", url: "https://github.com/roblucci9302/kua-agent.git" },
    })
  })

  it("la constante de l'extension est l'identité écrite à la construction", () => {
    expect((noms as Record<string, unknown>).ID_EXTENSION).toBe(id())
  })

  it("plus aucune lecture de l'ancien identifiant ; les quatre lectures passent par la constante", () => {
    const src = path.join(EXTENSION, "src")
    const lus = sources(src).map((f) => ({ f: path.relative(src, f), texte: fs.readFileSync(f, "utf8") }))
    const anciens = lus.filter(({ texte }) => new RegExp(`getExtension(<[^>]*>)?\\(\\s*["'\`]${ANCIEN}`).test(texte))
    expect(anciens.map(({ f }) => f)).toEqual([])
    const nombre = (f: string) => lus.find((l) => l.f === path.normalize(f))?.texte.split("getExtension(ID_EXTENSION)").length ?? 0
    expect(nombre("KiloProvider.ts") - 1).toBe(2)
    expect(nombre("MarketplacePanelProvider.ts") - 1).toBe(1)
    expect(nombre("kilo-provider/shortcut-context.ts") - 1).toBe(1)
  })

  it("les raccourcis de l'extension sont lus sous sa nouvelle identité", () => {
    const raccourci = { command: "kilo-code.new.essai", key: "ctrl+e", mac: "cmd+e" }
    const attendu = id()
    const double = spyOn(vscode.extensions, "getExtension").mockImplementation(((lu: string) =>
      lu === attendu ? { packageJSON: { contributes: { keybindings: [raccourci] } } } : undefined) as never)
    try {
      expect(keybindings().map((b) => b.command)).toEqual([raccourci.command])
    } finally {
      double.mockRestore()
    }
  })

  it("cache du bac à sable Linux : sous XDG_CACHE_HOME/kua, jamais sous kilo", () => {
    process.env.XDG_CACHE_HOME = path.join(path.sep, "cache-essai")
    expect(localBwrapPath("linux-x64")).toBe(path.join(path.sep, "cache-essai", "kua", "bwrap", "linux-x64", "bwrap"))
  })

  it("à la construction, package.json prend l'identité et ne change en rien d'autre ; une identité absente échoue", () => {
    const dossier = fs.mkdtempSync(path.join(os.tmpdir(), "kua-identifiant-"))
    try {
      const copie = path.join(dossier, "package.json")
      fs.copyFileSync(path.join(EXTENSION, "package.json"), copie)
      const avant = JSON.parse(fs.readFileSync(copie, "utf8"))
      const ecrire = (cible: string) =>
        Bun.spawnSync(["bash", "-c", 'set -euo pipefail; source "$1"; ecrire_identite_agent "$2"', "essai", path.join(RACINE, "kua", "identite_agent.sh"), cible])
      const resultat = ecrire(copie)
      expect(resultat.stderr.toString()).toBe("")
      expect(resultat.exitCode).toBe(0)
      const apres = JSON.parse(fs.readFileSync(copie, "utf8"))
      expect(apres).toEqual({ ...avant, ...identite() })
      expect(Object.keys(apres)).toEqual(Object.keys(avant))
      expect(ecrire(path.join(dossier, "absent.json")).exitCode).not.toBe(0)
    } finally {
      fs.rmSync(dossier, { recursive: true, force: true })
    }
  })
})
