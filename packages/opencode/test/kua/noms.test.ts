// kua_change: fichier propre à Kua (M1, « les noms du moteur »).
// Le moteur s'appelle « kua » et range tout sous « kua » : dossiers de données, de réglages, de cache
// et d'état, dossier temporaire, bases (les deux résolveurs : celui du moteur et celui du cœur),
// fichier du projet dans le `.git` du dépôt, protection des réglages, nom de la commande. Les anciens
// noms `kilo` ne sont ni lus ni écrits.
// Coutures : Global.Path (XDG jetables posés par test/preload.ts), Database.getChannelPath (moteur)
// et Database.path (cœur, lu dans un processus à part sans KILO_DB), ProjectV2 (vrai dépôt git jetable), ConfigProtection.isAbsolute,
// Shell.args, la vraie commande `bun run src/index.ts --help` lancée comme processus, et render
// (contrôle du lancement en terminal), qui joint à son échec les journaux du processus lancé.
import { afterEach, describe, expect, test } from "bun:test"
import { $ } from "bun"
import fs from "fs/promises"
import os from "os"
import path from "path"
import { Effect } from "effect"
import { Global } from "@opencode-ai/core/global"
import { InstallationChannel } from "@opencode-ai/core/installation/version"
import { Database as CoeurDatabase } from "@opencode-ai/core/database/database"
import { AppNodeBuilder } from "@opencode-ai/core/effect/app-node-builder"
import { ProjectV2 } from "@opencode-ai/core/project"
import { AbsolutePath } from "@opencode-ai/core/schema"
import { Shell } from "@opencode-ai/core/shell"
import { Database } from "@/storage/db"
import { ConfigProtection } from "@/kilocode/permission/config-paths"
import { SandboxStore } from "@/kilocode/sandbox/store"
import { SandboxPreference } from "@/kilocode/sandbox/preference"
import { KiloSnapshotPrepare } from "@/kilocode/snapshot/prepare"
import { render } from "@/kilocode/cli/cmd/pty-smoke"

const RACINE_MOTEUR = path.resolve(import.meta.dir, "..", "..")
const canal = InstallationChannel.replace(/[^a-zA-Z0-9._-]/g, "-")
const avantDisable = process.env.KILO_DISABLE_CHANNEL_DB
const jetables: string[] = []

afterEach(async () => {
  if (avantDisable === undefined) delete process.env.KILO_DISABLE_CHANNEL_DB
  else process.env.KILO_DISABLE_CHANNEL_DB = avantDisable
  await Promise.all(jetables.splice(0).map((d) => fs.rm(d, { recursive: true, force: true })))
})

async function depot(): Promise<string> {
  const dossier = await fs.mkdtemp(path.join(os.tmpdir(), "kua-noms-depot-"))
  jetables.push(dossier)
  await $`git init -q`.cwd(dossier).quiet()
  await $`git config commit.gpgsign false`.cwd(dossier).quiet()
  await $`git -c user.email=essai@kua.invalid -c user.name=Essai commit -q --allow-empty -m racine`.cwd(dossier).quiet()
  return fs.realpath(dossier)
}

const RESOLVEUR_COEUR = path.resolve(RACINE_MOTEUR, "..", "core", "src", "database", "database.ts")

/** Profil jetable d'un processus lancé : dossier personnel et XDG à lui, sans KILO_DB, sans travail de fond. */
async function profil() {
  const racine = await fs.mkdtemp(path.join(os.tmpdir(), "kua-noms-profil-"))
  jetables.push(racine)
  const data = path.join(racine, "share")
  const env: Record<string, string> = {}
  for (const [cle, valeur] of Object.entries(process.env))
    if (valeur !== undefined && cle !== "KILO_DB" && cle !== "KILO_DISABLE_CHANNEL_DB") env[cle] = valeur
  Object.assign(env, {
    HOME: path.join(racine, "home"),
    KILO_TEST_HOME: path.join(racine, "home"),
    XDG_DATA_HOME: data,
    XDG_CONFIG_HOME: path.join(racine, "config"),
    XDG_CACHE_HOME: path.join(racine, "cache"),
    XDG_STATE_HOME: path.join(racine, "state"),
    KILO_PURE: "1",
    KILO_DISABLE_AUTOUPDATE: "1",
    KILO_DISABLE_MODELS_FETCH: "1",
    KILO_DISABLE_PROJECT_CONFIG: "1",
  })
  return { data, env }
}

/** Lance `bun <args>` depuis le paquet du moteur ; rend la sortie (standard et erreurs) et le code. */
async function lancer(args: string[], env: Record<string, string>) {
  const proc = Bun.spawn([process.execPath, ...args], { cwd: RACINE_MOTEUR, env, stdout: "pipe", stderr: "pipe" })
  const [sortie, erreurs, code] = await Promise.all([
    new Response(proc.stdout).text(),
    new Response(proc.stderr).text(),
    proc.exited,
  ])
  return { sortie: sortie + erreurs, code }
}

const projet = <A>(f: (p: ProjectV2.Interface) => Effect.Effect<A>) =>
  Effect.runPromise(ProjectV2.Service.use(f).pipe(Effect.provide(AppNodeBuilder.build(ProjectV2.node))))

describe("kua noms moteur", () => {
  test("les dossiers de données, de réglages, de cache et d'état finissent par kua, sous les XDG jetables", () => {
    expect(Global.Path.data).toBe(path.join(process.env.XDG_DATA_HOME!, "kua"))
    expect(Global.Path.config).toBe(path.join(process.env.XDG_CONFIG_HOME!, "kua"))
    expect(Global.Path.cache).toBe(path.join(process.env.XDG_CACHE_HOME!, "kua"))
    expect(path.basename(Global.Path.state)).toBe("kua")
    expect(Global.Path.log).toBe(path.join(process.env.XDG_DATA_HOME!, "kua", "log"))
    expect(Global.Path.tmp).toBe(path.join(os.tmpdir(), "kua"))
    for (const chemin of [Global.Path.data, Global.Path.config, Global.Path.cache, Global.Path.state, Global.Path.tmp])
      expect(chemin).not.toMatch(/[\\/]kilo([\\/]|$)/)
  })

  test("les dossiers d'état du bac à sable et la marque des instantanés portent le nom kua", async () => {
    const etat = await fs.realpath(path.dirname(Global.Path.state))
    expect(SandboxStore.root).toBe(path.join(etat, "kua-sandbox-policy"))
    expect(SandboxPreference.root).toBe(path.join(etat, "kua-sandbox-preference"))
    expect(KiloSnapshotPrepare.MARKER).toBe("kua-prepared")
  })

  test("base du moteur : kua-<canal>.db sur le canal des essais, kua.db avec disableChannelDb", () => {
    expect(InstallationChannel).toBe("local")
    expect(Database.getChannelPath({ disableChannelDb: false })).toBe(path.join(Global.Path.data, `kua-${canal}.db`))
    expect(Database.getChannelPath({ disableChannelDb: true })).toBe(path.join(Global.Path.data, "kua.db"))
  })

  test("base du cœur : même nom que celle du moteur, jamais kilo.db", async () => {
    // KILO_DB est figé à « :memory: » par test/preload.ts à l'import : le résolveur du cœur est lu
    // dans un processus à part, sans KILO_DB, sous des XDG jetables.
    const xdg = await profil()
    const script = `const { Database } = await import(${JSON.stringify(RESOLVEUR_COEUR)}); console.log(Database.path())`
    const canalLocal = await lancer(["--eval", script], xdg.env)
    expect(canalLocal.code).toBe(0)
    expect(canalLocal.sortie.trim()).toBe(path.join(xdg.data, "kua", `kua-${canal}.db`))
    for (const valeur of ["1", "true"]) {
      const partagee = await lancer(["--eval", script], { ...xdg.env, KILO_DISABLE_CHANNEL_DB: valeur })
      expect(partagee.sortie.trim()).toBe(path.join(xdg.data, "kua", "kua.db"))
    }
  }, 60_000)

  test("le fichier du projet dans .git s'appelle kua ; l'ancien fichier kilo n'est ni lu ni écrit", async () => {
    const dossier = await depot()
    const git = path.join(dossier, ".git")
    // nominal : écrit sous le nom kua
    await projet((p) => p.commit({ store: AbsolutePath.make(git), id: ProjectV2.ID.make("id-kua") }))
    expect(await fs.readFile(path.join(git, "kua"), "utf8")).toBe("id-kua")
    expect(await Bun.file(path.join(git, "kilo")).exists()).toBe(false)
    // relu sous le nom kua
    const relu = await projet((p) => p.resolve(AbsolutePath.make(dossier)))
    expect(relu.previous).toBe(ProjectV2.ID.make("id-kua"))
  })

  test("un ancien fichier kilo dans .git est ignoré", async () => {
    const dossier = await depot()
    await fs.writeFile(path.join(dossier, ".git", "kilo"), "ancien-id")
    const resolu = await projet((p) => p.resolve(AbsolutePath.make(dossier)))
    expect(resolu.previous).toBeUndefined()
    expect(await fs.readFile(path.join(dossier, ".git", "kilo"), "utf8")).toBe("ancien-id")
  })

  test("la protection des réglages couvre le dossier kua", () => {
    const reglages = path.join(process.env.XDG_CONFIG_HOME!, "kua", "kilo.jsonc")
    expect(ConfigProtection.isAbsolute(reglages)).toBe(true)
    expect(ConfigProtection.isAbsolute(path.join(Global.Path.config, "agents", "a.md"))).toBe(true)
    // limite : un dossier voisin au nom proche n'est pas protégé
    expect(ConfigProtection.isAbsolute(path.join(process.env.XDG_CONFIG_HOME!, "kua-autre", "x.json"))).toBe(false)
  })

  test("les commandes de l'agent tournent sous le nom kua ($0 du shell)", () => {
    for (const shell of ["/bin/zsh", "/bin/bash"]) {
      const args = Shell.args(shell, "echo essai", "/tmp")
      expect(args).toContain("kua")
      expect(args).not.toContain("kilo")
    }
  })

  test(
    "--help affiche la commande kua",
    async () => {
      const xdg = await profil()
      const aide = await lancer(
        ["--conditions=browser", "--preload=@opentui/solid/preload", path.join(RACINE_MOTEUR, "src", "index.ts"), "--help"],
        xdg.env,
      )
      expect(aide.code).toBe(0)
      expect(aide.sortie).toMatch(/^\s*kua serve\b/m)
      expect(aide.sortie).not.toMatch(/^\s*kilo\s/m)
    },
    60_000,
  )

  test("le contrôle du lancement en terminal joint le journal écrit sous kua/log, pas l'ancien", async () => {
    const script = `
      const fs = require("fs")
      const path = require("path")
      for (const nom of ["kua", "kilo"]) {
        const dossier = path.join(process.env.XDG_DATA_HOME, nom, "log")
        fs.mkdirSync(dossier, { recursive: true })
        fs.writeFileSync(path.join(dossier, "essai.log"), "journal du dossier " + nom)
      }
      process.exit(7)
    `
    const echec = await render(process.execPath, ["-e", script]).then(
      () => "aucun échec",
      (err: unknown) => String(err),
    )
    expect(echec).toContain("code 7")
    expect(echec).toContain("journal du dossier kua")
    expect(echec).not.toContain("journal du dossier kilo")
  }, 60_000)

  test("aucun dossier ou fichier temporaire du moteur ne commence par « kilo »", async () => {
    // Couture : les sources du moteur, du cœur et du bac à sable, lues telles quelles (hors essais).
    const racines = ["opencode", "core", "kilo-sandbox"].map((p) => path.join(RACINE_MOTEUR, "..", p, "src"))
    const fichiers: string[] = []
    const parcourir = async (dir: string): Promise<void> => {
      for (const e of await fs.readdir(dir, { withFileTypes: true })) {
        const chemin = path.join(dir, e.name)
        if (e.isDirectory()) await parcourir(chemin)
        else if (/\.(ts|tsx)$/.test(e.name) && !/\.(test|spec)\./.test(e.name)) fichiers.push(chemin)
      }
    }
    for (const r of racines) await parcourir(r)
    const attendus = [
      "kilocode/marketplace/skill-archive.ts",
      "kilocode/session-portability/session-diff-restore.ts",
      "kilocode/auto-routing/eval.ts",
      "kilocode/cli/cmd/pty-smoke.ts",
      "kilo-sandbox/src/proxy.ts",
    ]
    for (const a of attendus) expect(fichiers.some((f) => f.endsWith(a))).toBe(true)
    const fautifs: string[] = []
    for (const f of fichiers) {
      const lignes = (await fs.readFile(f, "utf8")).split("\n")
      lignes.forEach((l, i) => {
        if (/tmpdir\(\)\s*,\s*["'`]kilo/.test(l)) fautifs.push(`${path.relative(RACINE_MOTEUR, f)}:${i + 1}`)
      })
    }
    expect(fautifs).toEqual([])
  })
})
