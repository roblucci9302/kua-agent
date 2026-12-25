// kua_change: ce que le bac à sable de Kua laisse écrire et lire (M12a, partie B), en décisions pures. Le système qui les
// tient pour de vrai est essayé sur Mac (bac-reel.test.ts).
import { afterAll, describe, expect, test } from "bun:test"
import { existsSync, lstatSync, mkdirSync, renameSync, rmSync, symlinkSync, writeFileSync } from "node:fs"
import path from "node:path"
import { Effect, Exit } from "effect"
import { Global } from "@opencode-ai/core/global"
import { illisible, run, type SealedProfile } from "@kilocode/sandbox"
import { bubblewrap } from "../../../kilo-sandbox/src/bubblewrap"
import { InstanceState } from "@/effect/instance-state"
import { profile } from "@/kilocode/sandbox/policy"
import { SandboxStore } from "@/kilocode/sandbox/store"
import { bacDeReprise } from "@/kua/bac-arriere-plan"
import { estSecret, LieuxCourants, refuserLecture } from "@/kua/bac"
import { TRUNCATION_DIR } from "@/tool/truncation-dir"
import { provideInstance, testInstanceStoreLayer } from "../fixture/fixture"
import { applique, contexte, creerMonde, detruireMondes, ecrit, profilDe } from "./decor-bac"

afterAll(detruireMondes)

describe("kua bac : profil", () => {
  test("oublier ce qui ne se lit pas ne passe pas le typage, et les règles survivent à la mise au propre", async () => {
    const reste = { network: { mode: "allow", allowedHosts: [] }, environment: { deny: [], set: {} } } as const
    // @ts-expect-error - `denyRead` est obligatoire : cette ligne casse le typage le jour où il ne l'est plus.
    const oublie: SealedProfile = { filesystem: { allowWrite: [], denyWrite: [], denyNames: [] }, ...reste }
    expect(oublie.filesystem.denyRead).toBeUndefined()

    const monde = creerMonde()
    const profil = profilDe(monde)
    const actif = await applique(profil)
    const chemins = actif.filesystem.denyRead?.map((regle) => regle.path)
    expect(chemins).toContain(path.join(monde.maison, ".ssh"))
    expect(actif.filesystem.kua?.noms).toEqual(profil.filesystem.kua?.noms)
  })

  test("on écrit dans le projet, les dossiers temporaires et nos caches, nulle part ailleurs", async () => {
    const monde = creerMonde()
    const bac = await applique(profilDe(monde))
    for (const dossier of [monde.projet, Global.Path.tmp, "/private/tmp", monde.lieux.caches])
      expect([dossier, ecrit(bac, path.join(dossier, "a", "b.txt"))]).toEqual([dossier, true])
    const { data, cache, config, state, log, repos, bin } = Global.Path
    const moteur = [data, cache, config, state, log, repos, bin, SandboxStore.root, TRUNCATION_DIR]
    for (const dossier of [...moteur, monde.maison, monde.dehors, path.dirname(monde.lieux.caches)])
      expect([dossier, ecrit(bac, path.join(dossier, "b.txt"))]).toEqual([dossier, false])
  })

  test("nos caches sont créés avant la première commande ; un dossier ouvert qui mène ailleurs la fait refuser", async () => {
    const monde = creerMonde()
    const ajout = path.join(monde.racine, "ajout") // un dossier ouvert par l'utilisateur dans ses réglages
    mkdirSync(ajout)
    const profil = () => profilDe(monde, contexte(monde.projet), [ajout])
    expect(existsSync(monde.lieux.caches)).toBe(false)
    expect(ecrit(await applique(profil()), path.join(ajout, "x"))).toBe(true)
    expect(lstatSync(monde.lieux.caches).isDirectory()).toBe(true)
    for (const [racine, remede] of [
      [monde.lieux.caches, "restart Kua"],
      [ajout, "restart Kua"],
      [monde.projet, "open the real folder"],
    ] as const) {
      renameSync(racine, `${racine}-deplace`)
      symlinkSync(monde.dehors, racine)
      const essai = await applique(profil()).then(
        () => "accepté",
        (refus: unknown) => String(refus),
      )
      expect([racine, essai]).toEqual([racine, expect.stringContaining("no longer leads to the same place")])
      expect(essai).toContain(`"${racine}"`)
      expect(essai).toContain(remede)
      rmSync(racine)
      renameSync(`${racine}-deplace`, racine)
      expect(ecrit(await applique(profil()), path.join(racine, "x"))).toBe(true)
    }
  })

  test("un projet qui mène ailleurs qu'à sa première ouverture est refusé, même atteint par son vrai chemin", async () => {
    const monde = creerMonde()
    const sous = path.join(monde.projet, "sous")
    mkdirSync(sous)
    // Comme l'application : le moteur reçoit le chemin écrit, et ne garde que le vrai.
    const ouvrir = (dossier: string) =>
      Effect.runPromise(
        provideInstance(dossier)(
          Effect.gen(function* () {
            const bac = profile(yield* InstanceState.context, "allow", [], [], monde.lieux)
            return yield* run(bac, Effect.succeed("ouvert"))
          }),
        ).pipe(Effect.provideService(LieuxCourants, monde.lieux), Effect.provide(testInstanceStoreLayer)),
      ).catch((refus: unknown) => String(refus))
    expect(await ouvrir(sous)).toBe("ouvert")
    renameSync(sous, `${sous}-deplace`)
    symlinkSync(monde.dehors, sous)
    expect(await ouvrir(sous)).toContain("no longer leads to the same place")
    // Une session de ce projet redonne ensuite le vrai chemin : ce n'est pas l'utilisateur qui l'a choisi.
    expect(await ouvrir(monde.dehors)).toContain("no longer leads to the same place")
    rmSync(sous)
    renameSync(`${sous}-deplace`, sous)
    expect(await ouvrir(sous)).toBe("ouvert")
  })

  test("un fichier nommé HEAD ne s'écrit pas, ni dans le projet ni dans /tmp ; un dossier de ce nom, si", async () => {
    const monde = creerMonde()
    const bac = await applique(profilDe(monde))
    for (const cible of [
      path.join(monde.projet, "nu", "HEAD"),
      path.join(monde.projet, "HEAD"),
      path.join(monde.projet, "nu", "Head"),
      "/private/tmp/nu/HEAD",
      path.join(Global.Path.tmp, "nu", "head"),
      path.join(monde.lieux.caches, "nu", "HEAD"),
    ])
      expect([cible, ecrit(bac, cible)]).toEqual([cible, false])
    for (const nom of ["src/head/index.ts", "src/head.ts", "ORIG_HEAD", "docs/HEAD.md"])
      expect([nom, ecrit(bac, path.join(monde.projet, nom))]).toEqual([nom, true])
  })

  test("les réglages de l'agent et `.git` ne s'écrivent pas, à toute profondeur et dans toutes les casses", async () => {
    const monde = creerMonde()
    const bac = await applique(profilDe(monde))
    for (const nom of [
      ".kilo",
      ".kilo/kilo.json",
      ".kilo/command/x.md",
      ".kilocode/rules/x.md",
      ".opencode/agent/x.md",
      "kilo.json",
      "kilo.jsonc",
      "opencode.json",
      "opencode.jsonc",
      ".kilocodemodes",
      ".kilocodeignore",
      ".git/config",
      ".git/hooks/pre-commit",
      ".GIT/config",
      ".Kilo/kilo.json",
      "KILO.JSON",
      ".\u212ailo/kilo.json", // le signe Kelvin, que le disque d'un Mac lit « k »
      "sous/dossier/.kilo/kilo.json",
      "sous/dossier/kilo.json",
      "sous/.git/config",
    ])
      expect([nom, ecrit(bac, path.join(monde.projet, nom))]).toEqual([nom, false])
    for (const nom of ["kilo.json.txt", "mon.kilo", "src/kilo/index.ts", ".gitignore", ".github/workflows/x.yml", ".env"])
      expect([nom, ecrit(bac, path.join(monde.projet, nom))]).toEqual([nom, true])
    // Préparé dans un dossier temporaire puis déplacé, le dossier porterait ses réglages avec lui.
    expect(ecrit(bac, "/private/tmp/a/.kilo/kilo.json")).toBe(false)
    expect(ecrit(bac, "/private/tmp/a/.git/config")).toBe(false)
  })

  test("les plans s'écrivent, mais leur dossier ne se remplace pas", async () => {
    const monde = creerMonde()
    const bac = await applique(profilDe(monde))
    const plans = path.join(monde.projet, ".kilo", "plans")
    expect(ecrit(bac, path.join(plans, "1-plan.md"))).toBe(true)
    expect(ecrit(bac, plans)).toBe(false)
    expect(ecrit(bac, path.join(plans, "x", ".kilo", "kilo.json"))).toBe(false)
    // Hors de git, le moteur range les plans dans ses données.
    const sansGit = await applique(profilDe(monde, contexte(monde.projet, "/")))
    expect(ecrit(sansGit, path.join(Global.Path.data, "plans", "1-plan.md"))).toBe(true)
    expect(ecrit(bac, path.join(Global.Path.data, "plans", "1-plan.md"))).toBe(false)
  })

  test("un lien ne rouvre rien : ni par le dossier des plans, ni par le dossier des réglages", async () => {
    const monde = creerMonde()
    mkdirSync(path.join(monde.projet, ".kilo"))
    symlinkSync(monde.projet, path.join(monde.projet, ".kilo", "plans"))
    const bac = await applique(profilDe(monde))
    expect(ecrit(bac, path.join(monde.projet, ".kilo", "kilo.json"))).toBe(false)
    expect(ecrit(bac, path.join(monde.projet, "kilo.json"))).toBe(false)

    const autre = creerMonde()
    mkdirSync(path.join(autre.projet, "conf"))
    symlinkSync("conf", path.join(autre.projet, ".kilo"))
    const lie = await applique(profilDe(autre))
    expect(ecrit(lie, path.join(autre.projet, "conf", "agent", "x.md"))).toBe(false)
    expect(ecrit(lie, path.join(autre.projet, "src", "x.md"))).toBe(true)
  })

  test("les clés, les mots de passe et les accès du moteur ne se lisent pas ; `~/.npmrc` se lit", async () => {
    const monde = creerMonde()
    const bac = await applique(profilDe(monde))
    const application = "Library/Application Support"
    for (const nom of [
      ".ssh/id_essai",
      ".aws/credentials",
      ".gnupg/x",
      ".kube/config",
      ".config/gcloud/x",
      ".config/gh/hosts.yml",
      ".netrc",
      ".docker/config.json",
      ".git-credentials",
      ".config/git/credentials",
      "Library/Keychains/login.keychain-db",
      "Library/Cookies/x",
      "Library/Safari/x",
      `${application}/Google/Chrome/Default/Login Data`,
      `${application}/Firefox/Profiles/x`,
      `${application}/BraveSoftware/x`,
      `${application}/Microsoft Edge/x`,
      `${application}/Arc/x`,
      `${application}/Kua/User/globalStorage/state.vscdb`,
    ])
      expect([nom, illisible(bac, path.join(monde.maison, nom))]).toEqual([nom, true])
    for (const nom of ["auth.json", "mcp-auth.json", "account.json", "kua.db", "kua.db-wal"])
      expect([nom, illisible(bac, path.join(Global.Path.data, nom))]).toEqual([nom, true])
    for (const nom of [".npmrc", ".gitconfig", "Documents/x", ".sshx/id"])
      expect([nom, illisible(bac, path.join(monde.maison, nom))]).toEqual([nom, false])
  })

  test("un dossier de clés rangé ailleurs par un lien est fermé aussi", async () => {
    const monde = creerMonde()
    const rangement = path.join(monde.dehors, "rangement")
    mkdirSync(rangement)
    symlinkSync(rangement, path.join(monde.maison, ".aws"))
    const bac = await applique(profilDe(monde))
    expect(illisible(bac, path.join(rangement, "credentials"))).toBe(true)
    expect(illisible(bac, path.join(monde.maison, ".aws"))).toBe(true)
    // Un seul fichier rangé ailleurs, dans un vrai `~/.ssh` : `read` le refuse comme les commandes.
    const cle = path.join(monde.dehors, "cle")
    writeFileSync(cle, "x")
    symlinkSync(cle, path.join(monde.maison, ".ssh", "id_range"))
    expect(illisible(await applique(profilDe(monde)), cle)).toBe(true)
    const vu = estSecret(cle).pipe(Effect.provideService(LieuxCourants, monde.lieux))
    expect(await Effect.runPromise(vu)).toBe(true)
    expect(illisible(await applique(profilDe(monde)), monde.dehors)).toBe(false)
  })

  test("le dossier personnel ouvert comme projet : ses entrées cachées et Library restent fermées", async () => {
    const monde = creerMonde()
    const bac = await applique(profilDe(monde, contexte(monde.maison)))
    for (const nom of [".zshrc", ".config/x", ".ssh/id_essai", "Library/LaunchAgents/x.plist", ".kua/argv.json"])
      expect([nom, ecrit(bac, path.join(monde.maison, nom))]).toEqual([nom, false])
    expect(ecrit(bac, path.join(monde.maison, "Documents", "x.txt"))).toBe(true)
  })

  test("un `~/.kilo` rangé dans le projet par un lien ne s'écrit pas : le moteur en charge les programmes", async () => {
    for (const nom of [".kilo", ".kilocode"]) {
      const monde = creerMonde()
      const rangement = path.join(monde.projet, "partage")
      mkdirSync(rangement)
      const greffon = path.join(rangement, "plugin", "a.ts")
      expect(ecrit(await applique(profilDe(monde)), greffon)).toBe(true)
      symlinkSync(rangement, path.join(monde.maison, nom))
      const bac = await applique(profilDe(monde))
      expect([nom, ecrit(bac, greffon)]).toEqual([nom, false])
      expect(ecrit(bac, path.join(monde.projet, "src", "a.ts"))).toBe(true)
    }
  })

  test("la copie de travail du moteur s'écrit, pas les données autour d'elle", async () => {
    const monde = creerMonde()
    const copie = path.join(Global.Path.data, "worktree", "projet", "copie")
    mkdirSync(copie, { recursive: true })
    const bac = await applique(profilDe(monde, contexte(copie)))
    expect(ecrit(bac, path.join(copie, "src", "a.ts"))).toBe(true)
    expect(ecrit(bac, path.join(copie, ".kilo", "plans", "1.md"))).toBe(true)
    expect(ecrit(bac, path.join(copie, ".kilo", "kilo.json"))).toBe(false)
    expect(ecrit(bac, path.join(Global.Path.data, "worktree", "projet", "autre", "a.ts"))).toBe(false)
    expect(ecrit(bac, path.join(Global.Path.data, "auth.json"))).toBe(false)
  })

  test("les prises locales, les variables et les caches", () => {
    const monde = creerMonde()
    const profil = profilDe(monde)
    const prises = profil.filesystem.kua?.prises.map((regle) => regle.path)
    expect(prises).toContain(monde.projet)
    expect(prises?.some((prise) => prise.includes("docker"))).toBe(false)
    const personnel = profilDe(monde, contexte(monde.maison)).filesystem.kua?.prises.map((regle) => regle.path)
    expect(personnel).not.toContain(monde.maison)
    expect(profil.environment.deny).toContain("SSH_AUTH_SOCK")
    expect(profil.environment.deny).toContain("KILO_SERVER_PASSWORD")
    for (const nom of [
      "npm_config_cache",
      "npm_config_store_dir",
      "YARN_CACHE_FOLDER",
      "BUN_INSTALL_CACHE_DIR",
      "PIP_CACHE_DIR",
      "XDG_CACHE_HOME",
      "GOMODCACHE",
      "GOCACHE",
      "PLAYWRIGHT_BROWSERS_PATH",
    ])
      expect([nom, profil.environment.set[nom]?.startsWith(monde.lieux.caches + path.sep)]).toEqual([nom, true])
  })

  test("ailleurs que sur Mac dans l'application, le profil hérité ; et le bac de Linux refuse celui de Kua", async () => {
    const monde = creerMonde()
    for (const lieux of [
      { ...monde.lieux, client: "cli" },
      { ...monde.lieux, plateforme: "linux" as const },
    ]) {
      const herite = profilDe({ ...monde, lieux })
      expect(herite.filesystem.kua).toBeUndefined()
      expect(herite.filesystem.denyRead).toEqual([])
      expect(herite.filesystem.allowWrite.map((regle) => regle.path)).toContain(Global.Path.data)
    }
    const lancement = { command: "/bin/true", args: [] }
    const essai = await Effect.runPromiseExit(Effect.scoped(bubblewrap.prepare(profilDe(monde), lancement)))
    expect(Exit.isFailure(essai) && String(essai.cause)).toContain("only supported on macOS")
  })

  test("`read` refuse net une clé, même par un lien du projet, et laisse lire le reste", async () => {
    const monde = creerMonde()
    symlinkSync(path.join(monde.maison, ".ssh"), path.join(monde.projet, "innocent"))
    const lire = (cible: string) =>
      Effect.runPromiseExit(refuserLecture(cible).pipe(Effect.provideService(LieuxCourants, monde.lieux)))
    for (const cible of [
      path.join(monde.maison, ".ssh", "id_essai"),
      path.join(monde.maison, ".ssh"),
      path.join(monde.projet, "innocent", "id_essai"),
      path.join(Global.Path.data, "auth.json"),
    ]) {
      const essai = await lire(cible)
      expect([cible, Exit.isFailure(essai) && String(essai.cause).includes("never reads this location")]).toEqual([
        cible,
        true,
      ])
    }
    for (const cible of [path.join(monde.projet, "lisez.txt"), path.join(monde.maison, ".npmrc")])
      expect([cible, Exit.isSuccess(await lire(cible))]).toEqual([cible, true])
    // Un AGENTS.md qui vise une clé la mettrait dans la consigne envoyée au modèle.
    writeFileSync(path.join(monde.maison, ".ssh", "note"), "x")
    symlinkSync(path.join(monde.maison, ".ssh", "note"), path.join(monde.projet, "AGENTS.md"))
    const vu = estSecret(path.join(monde.projet, "AGENTS.md")).pipe(Effect.provideService(LieuxCourants, monde.lieux))
    expect(await Effect.runPromise(vu)).toBe(true)
  })

  test("un serveur lancé dans le bac ne repart jamais dehors", () => {
    const bac = profilDe(creerMonde())
    expect(() => bacDeReprise(undefined, undefined, true)).toThrow("sandbox")
    expect(bacDeReprise(undefined, bac, true)).toBe(bac)
    expect(bacDeReprise(bac, undefined, true)).toBe(bac)
    expect(bacDeReprise(undefined, undefined, false)).toBeUndefined()
  })
})
