// kua_change: fichier propre à Kua (M1, « les noms du moteur »).
// Le moteur s'appelle « kua » et range tout sous « kua » : dossiers de données, de réglages, de cache
// et d'état, dossier temporaire, bases (les deux résolveurs : celui du moteur et celui du cœur),
// fichier du projet dans le `.git` du dépôt, protection des réglages, nom de la commande. Les anciens
// noms `kilo` ne sont ni lus ni écrits.
// Coutures : Global.Path (XDG jetables posés par test/preload.ts), Database.getChannelPath (moteur)
// et Database.path (cœur), ProjectV2 (vrai dépôt git jetable), ConfigProtection.isAbsolute,
// Shell.args, et la vraie commande `bun run src/index.ts --help` lancée comme processus.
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

  test("base du moteur : kua-<canal>.db sur le canal des essais, kua.db avec disableChannelDb", () => {
    expect(InstallationChannel).toBe("local")
    expect(Database.getChannelPath({ disableChannelDb: false })).toBe(path.join(Global.Path.data, `kua-${canal}.db`))
    expect(Database.getChannelPath({ disableChannelDb: true })).toBe(path.join(Global.Path.data, "kua.db"))
  })

  test("base du cœur : même nom que celle du moteur, jamais kilo.db", () => {
    delete process.env.KILO_DISABLE_CHANNEL_DB
    expect(CoeurDatabase.path()).toBe(path.join(Global.Path.data, `kua-${canal}.db`))
    process.env.KILO_DISABLE_CHANNEL_DB = "1"
    expect(CoeurDatabase.path()).toBe(path.join(Global.Path.data, "kua.db"))
    process.env.KILO_DISABLE_CHANNEL_DB = "true"
    expect(CoeurDatabase.path()).toBe(path.join(Global.Path.data, "kua.db"))
  })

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
      const proc = Bun.spawn(
        [
          process.execPath,
          "run",
          "--conditions=browser",
          "--preload=@opentui/solid/preload",
          path.join(RACINE_MOTEUR, "src", "index.ts"),
          "--help",
        ],
        { cwd: RACINE_MOTEUR, env: { ...process.env }, stdout: "pipe", stderr: "pipe" },
      )
      const [sortie, erreurs, code] = await Promise.all([
        new Response(proc.stdout).text(),
        new Response(proc.stderr).text(),
        proc.exited,
      ])
      const texte = sortie + erreurs
      expect(code).toBe(0)
      expect(texte).toMatch(/^\s*kua serve\b/m)
      expect(texte).not.toMatch(/^\s*kilo\s/m)
    },
    60_000,
  )
})
