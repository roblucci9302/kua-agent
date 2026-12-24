// kua_change: ce que le bac à sable de Kua laisse écrire et lire (M12a, partie B), en décisions pures. Le système qui les
// tient pour de vrai est essayé sur Mac (bac-reel.test.ts).
import { afterAll, describe, expect, test } from "bun:test"
import { mkdirSync, symlinkSync, writeFileSync } from "node:fs"
import path from "node:path"
import { Effect, Exit } from "effect"
import { Global } from "@opencode-ai/core/global"
import { illisible, type SealedProfile } from "@kilocode/sandbox"
import { bubblewrap } from "../../../kilo-sandbox/src/bubblewrap"
import { SandboxStore } from "@/kilocode/sandbox/store"
import { bacDeReprise } from "@/kua/bac-arriere-plan"
import { dossierDesCaches, estSecret, LieuxCourants, refuserLecture } from "@/kua/bac"
import { TRUNCATION_DIR } from "@/tool/truncation-dir"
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

  test("on écrit dans le projet, les dossiers temporaires, les sorties coupées et nos caches, nulle part ailleurs", async () => {
    const monde = creerMonde()
    const bac = await applique(profilDe(monde))
    for (const dossier of [monde.projet, Global.Path.tmp, "/private/tmp", TRUNCATION_DIR, dossierDesCaches()])
      expect([dossier, ecrit(bac, path.join(dossier, "a", "b.txt"))]).toEqual([dossier, true])
    const { data, cache, config, state, log, repos, bin } = Global.Path
    for (const dossier of [data, cache, config, state, log, repos, bin, SandboxStore.root, monde.maison, monde.dehors])
      expect([dossier, ecrit(bac, path.join(dossier, "b.txt"))]).toEqual([dossier, false])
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
    const sansGit = await applique(profilDe(monde, contexte(monde.projet, "/", undefined)))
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
  })

  test("le dossier personnel ouvert comme projet : ses entrées cachées et Library restent fermées", async () => {
    const monde = creerMonde()
    const bac = await applique(profilDe(monde, contexte(monde.maison)))
    for (const nom of [".zshrc", ".config/x", ".ssh/id_essai", "Library/LaunchAgents/x.plist", ".kua/argv.json"])
      expect([nom, ecrit(bac, path.join(monde.maison, nom))]).toEqual([nom, false])
    expect(ecrit(bac, path.join(monde.maison, "Documents", "x.txt"))).toBe(true)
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
      expect([nom, profil.environment.set[nom]?.startsWith(dossierDesCaches() + path.sep)]).toEqual([nom, true])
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
