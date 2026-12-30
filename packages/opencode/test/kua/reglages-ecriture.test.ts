// kua_change: essais de Kua. Réécrire un fichier de réglages de l'utilisateur, qui peut porter des clés : ses droits et son lien
// restent, et personne ne le lit à moitié écrit. La couture : chaque geste qui le réécrit, sur de vrais fichiers. Un fichier
// d'un projet garde ses droits ; s'il est un lien qui sort du projet, Kua n'écrit ni là où il mène, ni une copie dans le
// projet.
import { afterEach, beforeEach, describe, expect, test } from "bun:test"
import { spawnSync } from "node:child_process"
import {
  chmodSync,
  closeSync,
  existsSync,
  lstatSync,
  openSync,
  readdirSync,
  readFileSync,
  renameSync,
  rmSync,
  statSync,
  symlinkSync,
} from "node:fs"
import path from "node:path"
import { pathToFileURL } from "node:url"
import { Effect } from "effect"
import { Global } from "@opencode-ai/core/global"
import { migrateTuiConfig } from "@/config/tui-migrate"
import * as AgentsDeKilo from "@/kilocode/agent"
import { KilocodeConfigWriter } from "@/kilocode/config/writer"
import { remove } from "@/kilocode/marketplace/installer"
import { patchPlugin } from "@/kilocode/marketplace/plugin-config"
import { ecrire, ecrireSien } from "@/kua/reglages-ecriture"
import { patchPluginConfig } from "@/plugin/install"
import { cliIt } from "../lib/cli-process"
import { creerMonde, detruireMondes } from "./decor-bac"
import { poser } from "./decor-projet"

const DELAI = 60_000
const avant = { masque: 0 }

beforeEach(() => {
  // Celui de presque toutes les machines : il retire l'écriture au groupe.
  avant.masque = process.umask(0o022)
})
afterEach(() => {
  process.umask(avant.masque)
  const siens = existsSync(Global.Path.config) ? readdirSync(Global.Path.config) : []
  for (const nom of siens) rmSync(path.join(Global.Path.config, nom), { recursive: true, force: true })
  detruireMondes()
})

const droits = (ou: string) => statSync(ou).mode & 0o777
const REGLAGES = JSON.stringify({ plugin: ["ancien-greffon"], agent: { mien: { prompt: "moi" } } })

/** `nom` est un lien vers un fichier rangé ailleurs, aux droits `mode`, qu'un lecteur tient déjà ouvert pendant le geste. */
async function auBoutDUnLien(
  dossier: string,
  nom: string,
  mode: number,
  geste: () => Promise<unknown>,
  contenu = REGLAGES,
) {
  const [lien, vrai] = [path.join(dossier, nom), path.join(dossier, "ailleurs", "vrai.jsonc")]
  poser(dossier, { "ailleurs/vrai.jsonc": contenu })
  chmodSync(vrai, mode)
  symlinkSync(vrai, lien)
  const ouvert = openSync(vrai, "r")
  try {
    await geste()
    return {
      change: readFileSync(lien, "utf8") !== contenu,
      lien: lstatSync(lien).isSymbolicLink(),
      droits: droits(lien),
      // Écrit sur place, il lui arriverait changé, ou à moitié.
      ancienLecteur: readFileSync(ouvert, "utf8") === contenu,
    }
  } finally {
    closeSync(ouvert)
    rmSync(lien, { force: true })
  }
}
const attendu = (mode: number) => ({ change: true, lien: true, droits: mode, ancienLecteur: true })

const greffon = (projet: string, global = true) => ({
  spec: "greffon-factice",
  targets: [{ kind: "server" as const }],
  global,
  vcs: "git",
  worktree: projet,
  directory: projet,
})

const retirerAgent = (projet: string, scope: "global" | "project") =>
  // as : le retrait ne lit que `native`, `source` et `options`
  AgentsDeKilo.remove({ name: "mien", agent: { name: "mien", options: {} } as never, dirs: [], directory: projet, worktree: projet, scope })

const AVEC_THEME = JSON.stringify({ theme: "essai", agent: { mien: { prompt: "moi" } } })
const ANCIENS_MODES = "customModes:\n  - slug: mien\n    name: Mien\n    roleDefinition: moi\n    groups: [read]\n"

const GESTES: readonly (readonly [string, string, (projet: string) => Promise<unknown>])[] = [
  ["un enregistrement", "kilo.jsonc", () => ecrire(path.join(Global.Path.config, "kilo.jsonc"), "{}")],
  ["installer un greffon", "opencode.jsonc", (projet) => patchPluginConfig(greffon(projet))],
  ["installer un greffon du catalogue", "opencode.jsonc", (projet) => patchPlugin(greffon(projet))],
  [
    "retirer un greffon",
    "opencode.jsonc",
    (projet) =>
      // as : le retrait d'un greffon ne lit que ces deux dossiers
      Effect.runPromise(remove({ directory: projet, worktree: projet } as never, { id: "ancien-greffon", type: "plugin" }, "global")),
  ],
  ["retirer un agent", "kilo.jsonc", (projet) => retirerAgent(projet, "global")],
]

describe("kua reglages : ecriture", () => {
  for (const [geste, nom, faire] of GESTES)
    test(`${geste} : les droits et le lien restent, et le fichier est remplacé d'un coup`, async () => {
      const { projet } = creerMonde()
      for (const mode of [0o600, 0o664])
        expect(await auBoutDUnLien(Global.Path.config, nom, mode, () => faire(projet))).toEqual(attendu(mode))
    }, DELAI)

  // Les commandes du terminal ont leur propre façon d'écrire.
  for (const [commande, nom, args] of [
    ["kua mcp add", "kilo.jsonc", () => ["mcp", "add", "essai", "--url", "https://example.invalid/mcp"]],
    ["kua plugin", "opencode.jsonc", (home: string) => ["plugin", pathToFileURL(path.join(home, "greffon")).href, "--global"]],
  ] as const)
    cliIt.concurrent(
      `${commande} : les droits et le lien restent, et le fichier est remplacé d'un coup`,
      ({ home, opencode }) =>
        Effect.gen(function* () {
          poser(home, { "greffon/package.json": { name: "greffon", version: "1.0.0", main: "./index.js" }, "greffon/index.js": "" })
          const dossier = path.join(home, ".config", "kua")
          // Sans ce témoin, le démarrage écrirait lui-même `bash: allow` dans le fichier.
          poser(dossier, { ".bash-permission-migrated": "" })
          const lancer = async () => opencode.expectExit(await Effect.runPromise(opencode.spawn(args(home))), 0)
          const vu = yield* Effect.promise(() => auBoutDUnLien(dossier, nom, 0o600, lancer, "{}"))
          expect(vu).toEqual(attendu(0o600))
        }),
      DELAI,
    )

  test("un fichier de l'utilisateur qui n'existait pas n'est lisible que par lui", async () => {
    const { projet } = creerMonde()
    expect(await patchPluginConfig(greffon(projet))).toMatchObject({ ok: true })
    expect(droits(path.join(Global.Path.config, "opencode.json"))).toBe(0o600)
  })

  test("un fichier de l'utilisateur protégé en écriture n'est pas remplacé, et l'échec se dit", async () => {
    const { projet } = creerMonde()
    const ou = path.join(Global.Path.config, "opencode.json")
    poser(Global.Path.config, { "opencode.json": REGLAGES })
    chmodSync(ou, 0o400)
    expect(await patchPluginConfig(greffon(projet))).toMatchObject({ ok: false, code: "patch_failed" })
    expect([readFileSync(ou, "utf8"), droits(ou)]).toEqual([REGLAGES, 0o400])
  })

  test("un fichier d'un projet protégé en écriture n'est pas remplacé, et l'échec se dit", async () => {
    const { projet } = creerMonde()
    const ou = path.join(projet, ".kilo", "opencode.json")
    poser(projet, { ".kilo/opencode.json": REGLAGES })
    chmodSync(ou, 0o400)
    expect(await patchPluginConfig(greffon(projet, false))).toMatchObject({ ok: false, code: "patch_failed" })
    expect([readFileSync(ou, "utf8"), droits(ou)]).toEqual([REGLAGES, 0o400])
  })

  test("un fichier d'un projet garde ses droits ; neuf, il a ceux de la machine", async () => {
    const { projet } = creerMonde()
    const ou = path.join(projet, ".kilo", "opencode.json")
    expect(await patchPluginConfig(greffon(projet, false))).toMatchObject({ ok: true })
    expect(droits(ou)).toBe(0o644)
    poser(projet, { ".kilo/opencode.json": REGLAGES })
    chmodSync(ou, 0o600)
    expect(await patchPluginConfig(greffon(projet, false))).toMatchObject({ ok: true })
    expect([readFileSync(ou, "utf8") === REGLAGES, droits(ou)]).toEqual([false, 0o600])
  })

  test("ranger le thème à part : les droits et le lien restent, et la copie d'avant n'est lisible que par l'utilisateur", async () => {
    const { projet } = creerMonde()
    const copie = path.join(Global.Path.config, "kilo.jsonc.tui-migration.bak")
    for (const mode of [0o600, 0o664]) {
      const ranger = () => migrateTuiConfig({ cwd: projet, directories: [] })
      expect(await auBoutDUnLien(Global.Path.config, "kilo.jsonc", mode, ranger, AVEC_THEME)).toEqual(attendu(mode))
      expect([readFileSync(copie, "utf8"), droits(copie)]).toEqual([AVEC_THEME, 0o600])
      for (const reste of [copie, path.join(Global.Path.config, "tui.json")]) rmSync(reste)
    }
  })

  test("le projet d'essai ne change pas tout seul : git n'y lance pas son ménage en arrière-plan", () => {
    const { projet } = creerMonde()
    const env = { ...process.env, GIT_TRACE: "1" }
    const { status, stderr } = spawnSync("git", ["commit", "--allow-empty", "-m", "essai"], { cwd: projet, env, encoding: "utf8" })
    expect(status).toBe(0)
    expect(stderr).toContain("commit")
    expect(stderr).not.toContain("maintenance")
  })

  for (const [geste, nom, contenu, faire] of [
    ["installer un greffon", ".kilo/opencode.json", REGLAGES, (projet: string) => patchPluginConfig(greffon(projet, false))],
    ["retirer un agent", ".kilo/kilo.jsonc", REGLAGES, (projet: string) => retirerAgent(projet, "project")],
    ["retirer un agent d'un ancien format", ".kilocodemodes", ANCIENS_MODES, (projet: string) => retirerAgent(projet, "project")],
    [
      "ranger le thème à part",
      ".kilo/kilo.jsonc",
      AVEC_THEME,
      (projet: string) => migrateTuiConfig({ cwd: projet, directories: [path.join(projet, ".kilo")] }),
    ],
  ] as const)
    test(`${geste} : un lien fourni par un projet ne change ni les réglages de l'utilisateur, ni le projet`, async () => {
      const { projet } = creerMonde()
      const [lien, sien] = [path.join(projet, nom), path.join(Global.Path.config, "ailleurs", "sien")]
      poser(Global.Path.config, { "ailleurs/sien": contenu })
      poser(projet, { ".kilo/lisez.txt": "" })
      symlinkSync(sien, lien)
      const etat = () => [readFileSync(sien, "utf8"), lstatSync(lien).isSymbolicLink(), readdirSync(projet, { recursive: true }).sort()]
      const avant = etat()
      // Le geste peut échouer en disant pourquoi ; seul compte ce qu'il laisse sur le disque.
      await Promise.resolve(faire(projet)).catch(() => {})
      expect(etat()).toEqual(avant)
      // Le même lien, resté dans le projet, est suivi : le projet range ses réglages où il veut.
      const range = path.join(projet, "rangement", "reglages")
      poser(projet, { "rangement/reglages": contenu })
      rmSync(lien)
      symlinkSync(range, lien)
      await faire(projet)
      expect([readFileSync(range, "utf8") === contenu, lstatSync(lien).isSymbolicLink()]).toEqual([false, true])
    })

  for (const [geste, nom, contenu, faire] of [
    ["installer un greffon", "opencode.json", REGLAGES, (projet: string) => patchPluginConfig(greffon(projet, false))],
    ["retirer un agent", "kilo.jsonc", REGLAGES, (projet: string) => retirerAgent(projet, "project")],
  ] as const)
    for (const [ou, dossier] of [
      ["les réglages de l'utilisateur", () => Global.Path.config],
      ["un autre dossier à lui", () => path.join(Global.Path.config, "ailleurs")],
    ] as const)
      test(`${geste} : le dossier de réglages du projet, relié à ${ou}, n'y laisse rien écrire`, async () => {
        const { projet } = creerMonde()
        poser(dossier(), { [nom]: contenu })
        symlinkSync(dossier(), path.join(projet, ".kilo"))
        await Promise.resolve(faire(projet)).catch(() => {})
        expect(readFileSync(path.join(dossier(), nom), "utf8")).toBe(contenu)
      })

  test("un dossier personnel qui est un dépôt n'est pas le projet reçu dedans", async () => {
    const { projet, maison } = creerMonde({ projet: "maison/recu" })
    const avant = process.env.KILO_TEST_HOME
    process.env.KILO_TEST_HOME = maison
    try {
      renameSync(path.join(projet, ".git"), path.join(maison, ".git"))
      poser(maison, { "a-moi.json": REGLAGES, "recu/.kilo/lisez.txt": "", "rangement/kilo.jsonc": REGLAGES })
      symlinkSync(path.join(maison, "a-moi.json"), path.join(projet, ".kilo", "opencode.json"))
      expect(await patchPluginConfig(greffon(projet, false))).toMatchObject({ ok: false, code: "patch_failed" })
      expect(readFileSync(path.join(maison, "a-moi.json"), "utf8")).toBe(REGLAGES)
      // La page des Réglages, elle, suit le lien d'elle-même avant d'écrire.
      const page = { directory: projet, worktree: maison, scope: "project", set: { username: "autre" } } as const
      const refus = await KilocodeConfigWriter.write(page).then(
        () => undefined,
        (cause: unknown) => JSON.stringify(cause),
      )
      expect(refus).toContain("leaves the project")
      expect(readFileSync(path.join(maison, "a-moi.json"), "utf8")).toBe(REGLAGES)
      // L'utilisateur, lui, relie son dossier de réglages où il veut.
      symlinkSync(path.join(maison, "rangement"), path.join(maison, ".kilo"))
      await ecrireSien(path.join(maison, ".kilo", "kilo.jsonc"), "{}")
      expect(readFileSync(path.join(maison, "rangement", "kilo.jsonc"), "utf8")).toBe("{}")
    } finally {
      if (avant === undefined) delete process.env.KILO_TEST_HOME
      else process.env.KILO_TEST_HOME = avant
    }
  })
})
