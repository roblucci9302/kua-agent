// kua_change: fichier propre à Kua (M1, « les noms du moteur »).
// L'extension range ses fichiers à côté de ceux du moteur, sous « kua » (plans, copies isolées,
// avatars, réglages globaux lus), jamais sous « kilo », et lance l'exécutable `bin/kua`.
// Coutures : les fonctions de Kilo qui calculent ces chemins (plansDir, poolHome, avatar,
// globalFiles) sous des XDG jetables, et ServerManager pour le chemin du moteur.
import { afterEach, beforeEach, describe, expect, it, spyOn } from "bun:test"
import * as fs from "fs"
import * as os from "os"
import * as path from "path"
import type * as vscode from "vscode"
import { plansDir } from "../../../src/documents/document-reader"
import { poolHome } from "../../../src/agent-manager/pool/home"
import { avatar } from "../../../src/agent-manager/project/avatar"
import { globalFiles } from "../../../src/kilo-provider/config-file"
import { ServerManager } from "../../../src/services/cli-backend/server-manager"

const VARIABLES = ["XDG_DATA_HOME", "XDG_CACHE_HOME", "XDG_CONFIG_HOME"] as const
const avant = new Map(VARIABLES.map((nom) => [nom, process.env[nom]]))
let racine = ""
let appel: ReturnType<typeof spyOn<typeof globalThis, "fetch">>

beforeEach(() => {
  racine = fs.mkdtempSync(path.join(os.tmpdir(), "kua-noms-ext-"))
  process.env.XDG_DATA_HOME = path.join(racine, "data")
  process.env.XDG_CACHE_HOME = path.join(racine, "cache")
  process.env.XDG_CONFIG_HOME = path.join(racine, "config")
  appel = spyOn(globalThis, "fetch").mockImplementation(() => Promise.reject(new Error("réseau interdit")))
})

afterEach(() => {
  appel.mockRestore()
  for (const [nom, valeur] of avant) {
    if (valeur === undefined) delete process.env[nom]
    else process.env[nom] = valeur
  }
  fs.rmSync(racine, { recursive: true, force: true })
})

function sansKilo(chemin: string) {
  expect(chemin).toContain(`${path.sep}kua${path.sep}`)
  expect(chemin).not.toMatch(/[\\/]kilo([\\/]|$)/)
}

function depot(organisation: string): string {
  const dossier = fs.mkdtempSync(path.join(racine, "depot-"))
  fs.mkdirSync(path.join(dossier, ".git"))
  fs.writeFileSync(
    path.join(dossier, ".git", "config"),
    `[remote "origin"]\n\turl = git@github.com:${organisation}/projet.git\n`,
  )
  return dossier
}

describe("kua noms extension", () => {
  it("plans : sous XDG_DATA_HOME/kua/plans", () => {
    expect(plansDir()).toBe(path.join(racine, "data", "kua", "plans"))
    sansKilo(plansDir())
  })

  it("copies isolées : sous XDG_DATA_HOME/kua/worktree-pool", () => {
    expect(poolHome()).toBe(path.join(racine, "data", "kua", "worktree-pool"))
    sansKilo(poolHome())
  })

  it("avatars : lus sous XDG_CACHE_HOME/kua, jamais sous kilo", () => {
    const kua = path.join(racine, "cache", "kua", "project-avatars")
    const kilo = path.join(racine, "cache", "kilo", "project-avatars")
    fs.mkdirSync(kua, { recursive: true })
    fs.mkdirSync(kilo, { recursive: true })
    fs.writeFileSync(path.join(kua, "kua-noms-a.png"), "png")
    fs.writeFileSync(path.join(kilo, "kua-noms-b.png"), "png")
    expect(avatar(depot("Kua-Noms-A"))).toBe(`data:image/png;base64,${Buffer.from("png").toString("base64")}`)
    // échec : l'avatar resté sous l'ancien dossier kilo n'est pas lu
    expect(avatar(depot("Kua-Noms-B"))).toBeUndefined()
  })

  it("réglages globaux : lus sous XDG_CONFIG_HOME/kua, l'ancien dossier kilo ignoré", () => {
    fs.mkdirSync(path.join(racine, "config", "kua"), { recursive: true })
    fs.mkdirSync(path.join(racine, "config", "kilo"), { recursive: true })
    fs.writeFileSync(path.join(racine, "config", "kua", "kilo.jsonc"), "{}")
    fs.writeFileSync(path.join(racine, "config", "kilo", "kilo.json"), "{}")
    const fichiers = globalFiles().map((entree) => entree.file)
    expect(fichiers).toContain(path.join(racine, "config", "kua", "kilo.jsonc"))
    for (const fichier of fichiers) expect(fichier).not.toContain(path.join(racine, "config", "kilo"))
  })

  it("le moteur lancé est bin/kua de l'extension", () => {
    // as : seul extensionPath est lu par getCliPath ; getCliPath est privé, lu pour l'essai
    const contexte = { extensionPath: path.join(racine, "extension") } as unknown as vscode.ExtensionContext
    const gestionnaire = new ServerManager(contexte) as unknown as { getCliPath(): string }
    const attendu = process.platform === "win32" ? "kua.exe" : "kua"
    expect(gestionnaire.getCliPath()).toBe(path.join(racine, "extension", "bin", attendu))
  })

  it("aucun dossier ou fichier temporaire de l'extension ne commence par « kilo »", () => {
    // Couture : les sources de l'extension, lues telles quelles (hors essais et doubles d'essai).
    const src = path.resolve(import.meta.dir, "..", "..", "..", "src")
    const fichiers: string[] = []
    const parcourir = (dir: string): void => {
      for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
        const chemin = path.join(dir, e.name)
        if (e.isDirectory()) {
          if (e.name !== "__tests__" && e.name !== "test") parcourir(chemin)
        } else if (/\.(ts|tsx)$/.test(e.name) && !/\.(test|spec)\./.test(e.name)) fichiers.push(chemin)
      }
    }
    parcourir(src)
    for (const a of ["agent-manager/GitOps.ts", "agent-manager/pr/PRActions.ts", "speech-to-text/capture.ts", "services/browser-automation/settings.ts"])
      expect(fichiers.some((f) => f.endsWith(a))).toBe(true)
    const fautifs: string[] = []
    for (const f of fichiers)
      fs.readFileSync(f, "utf8")
        .split("\n")
        .forEach((l, i) => {
          if (/tmpdir\(\)\s*,\s*["'`]kilo/.test(l)) fautifs.push(`${path.relative(src, f)}:${i + 1}`)
        })
    expect(fautifs).toEqual([])
  })
})
