// kua_change: ce que le bac à sable de Kua laisse écrire et lire (M12a, partie B), en décisions pures. Le système qui les
// tient pour de vrai est essayé sur Mac (bac-reel.test.ts).
import { afterAll, describe, expect, test } from "bun:test"
import { execFileSync } from "node:child_process"
import { existsSync, lstatSync, mkdirSync, renameSync, rmSync, symlinkSync, writeFileSync } from "node:fs"
import path from "node:path"
import { Effect, Exit } from "effect"
import { Global } from "@opencode-ai/core/global"
import { illisible, run, type SealedProfile } from "@kilocode/sandbox"
import { bubblewrap } from "../../../kilo-sandbox/src/bubblewrap"
import { InstanceState } from "@/effect/instance-state"
import { profile, profilDuProjet } from "@/kilocode/sandbox/policy"
import { SandboxPreference } from "@/kilocode/sandbox/preference"
import { SandboxStore } from "@/kilocode/sandbox/store"
import { bacDeReprise } from "@/kua/bac-arriere-plan"
import { estSecret, fermerLaMaison, LieuxCourants, refuserLecture } from "@/kua/bac"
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
    // Les dernières versions correctes des réglages portent les mêmes clés que les réglages.
    expect(chemins).toContain(path.join(SandboxPreference.root, "reglages-corrects"))
    expect(actif.filesystem.kua?.noms).toEqual(profil.filesystem.kua?.noms)
  })

  test("on écrit dans le projet, les dossiers temporaires et nos caches, nulle part ailleurs", async () => {
    const monde = creerMonde()
    const bac = await applique(profilDe(monde))
    for (const dossier of [monde.projet, Global.Path.tmp, "/private/tmp", monde.lieux.caches])
      expect([dossier, ecrit(bac, path.join(dossier, "a", "b.txt"))]).toEqual([dossier, true])
    const { data, cache, config, state, log, repos, bin } = Global.Path
    const moteur = [data, cache, config, state, log, repos, bin, SandboxStore.root, SandboxPreference.root, TRUNCATION_DIR]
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

  test("ce que lance un projet n'atteint pas les plans communs à tous les projets hors de git", async () => {
    const monde = creerMonde()
    const horsDeGit = contexte(monde.projet, "/")
    const config = { sandbox: { enabled: true, network: "allow" as const } }
    const plan = path.join(Global.Path.data, "plans", "1-plan.md")
    const agent = await applique(profilDe(monde, horsDeGit))
    const lance = await applique(profilDuProjet(horsDeGit, config, monde.lieux))
    expect([ecrit(agent, plan), ecrit(lance, plan)]).toEqual([true, false])
    expect(lance.filesystem.kua?.lecture?.ouverts).not.toContain(path.dirname(plan))
    // Son projet, ses propres plans et les dossiers de passage restent ouverts.
    for (const ouvert of [monde.projet, path.join(monde.projet, ".kilo", "plans"), Global.Path.tmp, monde.lieux.caches])
      expect([ouvert, ecrit(lance, path.join(ouvert, "x.md"))]).toEqual([ouvert, true])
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
      ".pypirc",
      ".pgpass",
      ".cargo/credentials.toml",
      ".cargo/credentials",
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
    for (const nom of [".npmrc", ".gitconfig", "Documents/x", ".sshx/id", ".cargo/config.toml", ".m2/settings.xml"])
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

  test("surveillance de fichiers : sondage par défaut dans les deux bacs, le réglage de l'utilisateur l'emporte", () => {
    const reglages = { CHOKIDAR_USEPOLLING: "1", CHOKIDAR_INTERVAL: "1000", WATCHPACK_POLLING: "1000" }
    const avant = Object.keys(reglages).map((nom) => [nom, process.env[nom]] as const)
    const monde = creerMonde()
    const bacs = () => [profilDe(monde), fermerLaMaison(profilDe(monde), monde.projet, [])]
    try {
      for (const nom of Object.keys(reglages)) delete process.env[nom]
      for (const bac of bacs()) expect(bac.environment.set).toMatchObject(reglages)
      process.env.CHOKIDAR_INTERVAL = "50"
      for (const bac of bacs()) expect(bac.environment.set).toMatchObject({ ...reglages, CHOKIDAR_INTERVAL: "50" })
    } finally {
      for (const [nom, valeur] of avant) {
        if (valeur === undefined) delete process.env[nom]
        else process.env[nom] = valeur
      }
    }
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

  test("serveur d'un projet : le dossier personnel ne se lit pas, sauf les outils, nos caches et ce que l'utilisateur a ouvert", async () => {
    const monde = creerMonde()
    const chez = (nom: string) => path.join(monde.maison, nom)
    const ouverts = [
      ".nvm/versions/node/v24/bin/node",
      ".nvm/versions/node/v24/lib/node_modules/npm/index.js",
      ".volta/bin/node",
      ".local/share/fnm/node-versions/x",
      ".asdf/shims/node",
      ".local/share/mise/installs/node/x",
      ".pyenv/versions/3.13/bin/python",
      ".local/share/uv/python/x",
      ".local/share/uv/tools/x",
      ".local/bin/uvx",
      ".bun/bin/bun",
      ".deno/bin/deno",
      ".cargo/bin/x",
      ".cargo/registry/index/index.crates.io-1949cf8c6b5b557f/x",
      ".cargo/registry/cache/index.crates.io-1949cf8c6b5b557f/x",
      ".cargo/registry/src/index.crates.io-1949cf8c6b5b557f/x",
      ".rustup/toolchains/x",
      ".rustup/update-hashes/x",
      "go/bin/x",
      "Library/pnpm/x",
      "Atelier/plan.txt",
    ]
    const fermes = [
      ".zshenv",
      ".zprofile",
      ".zshrc",
      ".npmrc",
      ".gitconfig",
      ".config/x/reglages.json",
      ".cargo/credentials.toml",
      ".cargo/config.toml",
      ".cargo/registry/x",
      // Un registre privé peut porter un jeton dans son adresse, que cargo recopie dans ces dossiers.
      ".cargo/registry/index/prive.exemple-1949cf8c6b5b557f/x",
      ".cargo/registry/cache/index.crates.io-prive.exemple-1949cf8c6b5b557f/x",
      ".cargo/registry/src/github.com-1949cf8c6b5b557f/x",
      ".local/share/uv/credentials/x",
      ".local/share/autre/x",
      ".nvm/versions/node/v24/etc/npmrc",
      ".pyenv/versions/3.13/pip.conf",
      ".ssh/id_essai",
      "Documents/x",
      "Library/Preferences/x.plist",
    ]
    for (const nom of [...ouverts, ...fermes]) {
      mkdirSync(path.dirname(chez(nom)), { recursive: true })
      if (!existsSync(chez(nom))) writeFileSync(chez(nom), "x")
    }
    const config = { sandbox: { enabled: true, network: "allow" as const, writable_paths: [chez("Atelier"), chez(".ssh")] } }
    const serveur = await applique(profilDuProjet(contexte(monde.projet), config, monde.lieux))
    for (const nom of ouverts) expect([nom, illisible(serveur, chez(nom))]).toEqual([nom, false])
    for (const nom of fermes) expect([nom, illisible(serveur, chez(nom))]).toEqual([nom, true])
    // Le dossier lui-même : le lire, c'est lister ce qui s'y trouve.
    expect(illisible(serveur, monde.maison)).toBe(true)
    for (const cible of [path.join(monde.projet, "a"), path.join(monde.lieux.caches, "a"), "/usr/bin/env"])
      expect([cible, illisible(serveur, cible)]).toEqual([cible, false])
    expect(serveur.environment.set.GIT_CONFIG_GLOBAL).toBe("/dev/null")

    // Le bac des commandes de l'agent n'a pas changé.
    const agent = await applique(profilDe(monde))
    for (const nom of [".zshrc", ".npmrc", "Documents/x"]) expect([nom, illisible(agent, chez(nom))]).toEqual([nom, false])
    expect(agent.environment.set).not.toHaveProperty("GIT_CONFIG_GLOBAL")
  })

  test("bac fermé : le Node que l'utilisateur a dans son PATH se lit où qu'il soit rangé, et lui seul", async () => {
    const monde = creerMonde()
    const chez = (nom: string) => path.join(monde.maison, nom)
    const installation = ["outils/node/bin/node", "outils/node/lib/node_modules/npm/cli.js"]
    const noms = [
      ...installation,
      ...["seul/bin/node", "bin/node", "lib/node_modules/npm/cli.js"],
      ...["outils/node/bin/envoyer", "outils/node/etc/npmrc", "outils/node/lib/node_modules/npm/npmrc", "outils/notes.txt"],
      ...["seul/bin/envoyer", "bin/envoyer", "ailleurs/bin/node", "ailleurs/lib/node_modules/x", "prive/jeton.txt"],
      // Un dossier nommé `node`, puis un fichier qui n'est pas un programme.
      ...["scripts/node/jeton.txt", "notes/node"],
    ]
    for (const nom of noms) {
      mkdirSync(path.dirname(chez(nom)), { recursive: true })
      writeFileSync(chez(nom), "x", { mode: nom === "notes/node" ? 0o644 : 0o755 })
    }
    symlinkSync(chez("outils/node"), chez("outils/actuel"))
    symlinkSync("../lib/node_modules/npm/cli.js", chez("outils/node/bin/npm"))
    // Un lien rangé à côté de Node, qui ne mène pas à ses paquets.
    symlinkSync(chez("prive/jeton.txt"), chez("outils/node/bin/jeton"))
    // Un vrai `bin` en compte parfois des centaines.
    for (let rang = 0; rang < 400; rang++) symlinkSync("../etc/npmrc", chez(`outils/node/bin/autre-${rang}`))
    mkdirSync(chez("liens"))
    for (const nom of ["node", "npm"]) symlinkSync(chez(`outils/node/bin/${nom}`), chez(`liens/${nom}`))
    // Posé par une commande, dans un projet ouvert : il choisirait ce que la suivante lit.
    mkdirSync(path.join(monde.projet, "outil", "bin"), { recursive: true })
    symlinkSync(chez("ailleurs/bin/node"), path.join(monde.projet, "outil", "bin", "node"))
    await applique(profilDe(monde))
    const PATH = process.env.PATH
    const lus = async (...dossiers: string[]) => {
      process.env.PATH = [...dossiers, "relatif/bin", "", "/usr/bin"].join(path.delimiter)
      const config = { sandbox: { enabled: true, network: "allow" as const } }
      const ferme = await applique(profilDuProjet(contexte(monde.projet), config, monde.lieux))
      return noms.filter((nom) => !illisible(ferme, chez(nom)))
    }
    try {
      expect(await lus()).toEqual([])
      for (const dossier of ["outils/node/bin", "outils/actuel/bin", "liens"])
        expect([dossier, await lus(chez(dossier))]).toEqual([dossier, installation])
      expect(await lus(chez("seul/bin"))).toEqual(["seul/bin/node"])
      expect(await lus(chez("bin"))).toEqual(["bin/node", "lib/node_modules/npm/cli.js"])
      for (const dossier of [chez("scripts"), chez("notes"), path.join(monde.projet, "outil/bin"), chez("absent")])
        expect([dossier, await lus(dossier)]).toEqual([dossier, []])
    } finally {
      if (PATH === undefined) delete process.env.PATH
      else process.env.PATH = PATH
    }
  })

  test("serveur d'un projet : un projet ne rouvre que lui et son dépôt, quoi que disent ses fichiers git", async () => {
    const monde = creerMonde()
    const chez = (nom: string) => path.join(monde.maison, nom)
    const lisible = async (nom: string, ici: ReturnType<typeof contexte>, ouverts: string[] = []) => {
      const config = { sandbox: { enabled: true, network: "allow" as const, writable_paths: ouverts } }
      return !illisible(await applique(profilDuProjet(ici, config, monde.lieux)), chez(nom))
    }
    const git = (dossier: string, ...args: string[]) => execFileSync("git", args, { cwd: dossier, stdio: "ignore" })
    for (const nom of ["Projets/a/x", "Projets/a/sous/x", "Projets/b/x", "Documents/x", ".zshrc", "rangement/bin/x"]) {
      mkdirSync(path.dirname(chez(nom)), { recursive: true })
      writeFileSync(chez(nom), "x")
    }
    const a = chez("Projets/a")
    git(a, "init", "-q")
    const sous = contexte(chez("Projets/a/sous"), a)
    expect(await lisible("Projets/a/x", sous)).toBe(true)
    expect(await lisible("Projets/a/.git/HEAD", sous)).toBe(true)
    expect(await lisible("Projets/b/x", sous)).toBe(false)
    // `core.worktree` ferait passer un dossier plus haut pour le projet.
    expect(await lisible("Projets/b/x", contexte(a, chez("Projets")))).toBe(false)
    expect(await lisible("Documents/x", contexte(a, monde.maison))).toBe(false)

    // Une copie de travail liée lit son dépôt, si ce dépôt la connaît.
    const copie = chez("Projets/copie")
    const identite = ["-c", "user.name=Essai", "-c", "user.email=essai@example.invalid", "-c", "commit.gpgsign=false"]
    git(a, ...identite, "commit", "-q", "--allow-empty", "-m", "depart")
    git(a, "worktree", "add", "-q", "-b", "copie", copie)
    expect(await lisible("Projets/a/.git/HEAD", contexte(copie))).toBe(true)
    expect(await lisible("Projets/a/x", contexte(copie))).toBe(false)
    // De ce dépôt, seulement ce que git y lit : ni les crochets, ni ce qui est propre aux autres copies.
    const parties = ["HEAD", "config", "objects/aa/bb", "refs/heads/x", "logs/HEAD", "packed-refs", "shallow", "info/exclude", "worktrees/copie/index"]
    const autres = ["index", "COMMIT_EDITMSG", "hooks/pre-commit", "modules/x/HEAD", "voisin/x", "worktrees/autre/HEAD", "worktrees"]
    const lus: string[] = []
    for (const nom of [...parties, ...autres])
      if (await lisible(path.join("Projets/a/.git", nom), contexte(copie))) lus.push(nom)
    expect(lus).toEqual(parties)
    // Une fausse, dont le « dépôt » est rangé dans le projet et désigne le dossier personnel.
    const b = chez("Projets/b")
    mkdirSync(path.join(b, "faux"))
    writeFileSync(path.join(b, ".git"), "gitdir: faux\n")
    writeFileSync(path.join(b, "faux", "gitdir"), path.join(b, ".git"))
    writeFileSync(path.join(b, "faux", "commondir"), monde.maison)
    expect(await lisible("Projets/b/x", contexte(b))).toBe(true)
    expect(await lisible("Documents/x", contexte(b))).toBe(false)

    // Un dossier de projets présenté comme le dépôt : les voisins restent fermés.
    const app = chez("Projets/app")
    for (const [nom, contenu] of [
      ["app/.git", "gitdir: ../worktrees/app\n"],
      ["worktrees/app/HEAD", "ref: refs/heads/principale\n"],
      ["worktrees/app/commondir", "../..\n"],
      ["worktrees/app/gitdir", "../../app/.git\n"],
      ["HEAD", "ref: refs/heads/principale\n"],
      ["objects/x", ""],
      ["refs/x", ""],
    ] as const) {
      mkdirSync(path.dirname(chez(`Projets/${nom}`)), { recursive: true })
      writeFileSync(chez(`Projets/${nom}`), contenu)
    }
    expect(await lisible("Projets/app/.git", contexte(app))).toBe(true)
    expect(await lisible("Projets/b/x", contexte(app))).toBe(false)
    expect(await lisible("Projets/a/.git/config", contexte(app))).toBe(false)

    // Le dossier personnel ouvert comme projet reste fermé ; ouvert par l'utilisateur, ses entrées cachées le restent.
    expect(await lisible("Documents/x", contexte(monde.maison))).toBe(false)
    expect(await lisible("Documents/x", contexte(a), [monde.maison])).toBe(true)
    expect(await lisible(".zshrc", contexte(a), [monde.maison])).toBe(false)

    // Un dossier d'outils rangé ailleurs par un lien se lit ; un lien vers le dossier personnel n'ouvre rien.
    mkdirSync(chez(".local"))
    symlinkSync(chez("rangement/bin"), chez(".local/bin"))
    mkdirSync(chez(".deno"))
    symlinkSync(monde.maison, chez(".deno/bin"))
    expect(await lisible("rangement/bin/x", contexte(a))).toBe(true)
    expect(await lisible("Documents/x", contexte(a))).toBe(false)
  })

  test("un serveur lancé dans le bac ne repart jamais dehors", () => {
    const bac = profilDe(creerMonde())
    expect(() => bacDeReprise(undefined, undefined, true)).toThrow("sandbox")
    expect(bacDeReprise(undefined, bac, true)).toBe(bac)
    expect(bacDeReprise(bac, undefined, true)).toBe(bac)
    expect(bacDeReprise(undefined, undefined, false)).toBeUndefined()
  })
})
