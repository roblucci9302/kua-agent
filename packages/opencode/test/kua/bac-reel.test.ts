// kua_change: le bac à sable de Kua, tenu pour de vrai par macOS (M12a). Ne tourne que sur Mac (kua-essais-mac.yml).
//
// La couture : les vrais outils `bash`, `background_process` et `write`, dans le profil que le moteur applique, avec un
// faux dossier personnel. Chaque refus porte son témoin : la commande écrit dans le projet avant et après sa tentative,
// sinon « rien n'est écrit dehors » serait vrai d'une commande qui n'a pas tourné.
import { afterAll, beforeAll, describe, expect, test } from "bun:test"
import { execFileSync } from "node:child_process"
import { existsSync, mkdirSync, readFileSync, rmSync, statSync, symlinkSync, writeFileSync } from "node:fs"
import net from "node:net"
import path from "node:path"
import { Effect, Exit, Layer } from "effect"
import { AppNodeBuilder } from "@opencode-ai/core/effect/app-node-builder"
import { CrossSpawnSpawner } from "@opencode-ai/core/cross-spawn-spawner"
import { FSUtil } from "@opencode-ai/core/fs-util"
import { Database } from "@opencode-ai/core/database/database"
import { Global } from "@opencode-ai/core/global"
import * as AppProcess from "@opencode-ai/core/process"
import { run } from "@kilocode/sandbox"
import { Agent } from "@/agent/agent"
import { Bus } from "@/bus"
import { Config } from "@/config/config"
import { InstanceState } from "@/effect/instance-state"
import { RuntimeFlags } from "@/effect/runtime-flags"
import { EventV2Bridge } from "@/event-v2-bridge"
import { Format } from "@/format"
import { BackgroundProcess } from "@/kilocode/background-process"
import type { SandboxConfig } from "@/kilocode/sandbox/config"
import { builtin } from "@/kilocode/sandbox/network"
import { executeTool, profile } from "@/kilocode/sandbox/policy"
import { BackgroundProcessTool, type Params } from "@/kilocode/tool/background-process"
import { LieuxCourants } from "@/kua/bac"
import { LSP } from "@/lsp/lsp"
import { Plugin } from "@/plugin"
import { Instruction } from "@/session/instruction"
import { MessageID, SessionID } from "@/session/schema"
import { ShellTool } from "@/tool/shell"
import type * as Tool from "@/tool/tool"
import { Truncate } from "@/tool/truncate"
import { WriteTool } from "@/tool/write"
import { TestConfig } from "../fixture/config"
import { disposeAllInstances, provideInstance, testInstanceStoreLayer } from "../fixture/fixture"
import { creerMonde, detruireMondes, FAUSSE_CLE, type Monde } from "./decor-bac"

const DELAI = 60_000
const HOME_REEL = process.env.HOME
const CLIENT_REEL = process.env.KILO_CLIENT

beforeAll(() => {
  if (process.platform !== "darwin") throw new Error("cet essai prouve le bac de macOS : il ne tourne que sur Mac")
})

afterAll(async () => {
  process.env.HOME = HOME_REEL
  if (CLIENT_REEL === undefined) delete process.env.KILO_CLIENT
  else process.env.KILO_CLIENT = CLIENT_REEL
  await BackgroundProcess.shutdown()
  await disposeAllInstances()
  detruireMondes()
})

const couche = Layer.mergeAll(
  AppNodeBuilder.build(CrossSpawnSpawner.node),
  AppNodeBuilder.build(AppProcess.node),
  AppNodeBuilder.build(Database.node),
  AppNodeBuilder.build(FSUtil.node),
  AppNodeBuilder.build(Plugin.node),
  AppNodeBuilder.build(Truncate.node),
  AppNodeBuilder.build(Agent.node),
  AppNodeBuilder.build(RuntimeFlags.node),
  AppNodeBuilder.build(Config.node),
  AppNodeBuilder.build(Format.node),
  AppNodeBuilder.build(LSP.node),
  AppNodeBuilder.build(Instruction.node),
  AppNodeBuilder.build(EventV2Bridge.node),
  Bus.layer,
  testInstanceStoreLayer,
)
type Services = Layer.Success<typeof couche>

const session = SessionID.make("ses_kua_bac_reel")

function contexteOutil(accord: boolean, demandes: string[]): Tool.Context {
  const extra: Record<string, unknown> = { sandboxed: true, sandboxEscalation: false }
  return {
    sessionID: session,
    messageID: MessageID.make("msg_kua_bac_reel"),
    callID: "appel",
    agent: "code",
    abort: new AbortController().signal,
    messages: [],
    metadata: () => Effect.void,
    extra,
    // Comme session/tools.ts : seul un accord donné à la main passe ce drapeau.
    ask: (demande) =>
      Effect.sync(() => {
        demandes.push(demande.permission)
        if (demande.permission === "sandbox_escalation" && accord) extra["sandboxEscalation"] = true
      }),
  }
}

/** Un outil, dans le bac que le moteur lui donne. */
function dansLeBac<A, E>(monde: Monde, outil: Effect.Effect<A, E, Services>, dossier = monde.projet) {
  process.env.HOME = monde.maison
  return Effect.runPromise(
    provideInstance(dossier)(
      Effect.gen(function* () {
        const ici = yield* InstanceState.context
        return yield* run(profile(ici, "allow", [], [], monde.lieux), outil)
      }),
    ).pipe(Effect.provideService(LieuxCourants, monde.lieux), Effect.provide(couche)),
  )
}

async function bash(monde: Monde, command: string, options: { accord?: boolean; dossier?: string } = {}) {
  const demandes: string[] = []
  const ctx = contexteOutil(options.accord ?? false, demandes)
  const rendu = await dansLeBac(
    monde,
    Effect.gen(function* () {
      const outil = yield* (yield* ShellTool).init()
      return yield* outil.execute({ command, description: "essai" }, ctx)
    }),
    options.dossier,
  )
  return { sortie: rendu.output, code: rendu.metadata.exit, demandes }
}

/** Une scène dans une seule instance (la fermer arrête ses serveurs) : l'outil, dans son bac, et l'écran, sans bac. */
function sceneDArrierePlan<A>(
  monde: Monde,
  scene: (
    outil: (params: Params) => Effect.Effect<Tool.ExecuteResult<{ processID?: BackgroundProcess.ID }>, unknown, Services>,
  ) => Effect.Effect<A, unknown, Services>,
) {
  process.env.HOME = monde.maison
  return Effect.runPromise(
    provideInstance(monde.projet)(
      Effect.gen(function* () {
        const bac = profile(yield* InstanceState.context, "allow", [], [], monde.lieux)
        const outil = yield* (yield* BackgroundProcessTool).init()
        return yield* scene((params) => run(bac, outil.execute(params, contexteOutil(false, []))))
      }),
    ).pipe(Effect.provideService(LieuxCourants, monde.lieux), Effect.provide(couche)),
  )
}

/** La tentative, entourée de ses témoins : le fichier du projet s'écrit avant, et une ligne sort après. */
async function tenter(monde: Monde, tentative: string, options: { accord?: boolean } = {}) {
  const temoin = path.join(monde.projet, `temoin-${Math.random().toString(36).slice(2)}`)
  const rendu = await bash(monde, `echo avant > ${temoin}\n${tentative}\necho apres >> ${temoin}`, options)
  expect(readFileSync(temoin, "utf8"), rendu.sortie).toBe("avant\napres\n")
  return rendu
}

const lireSiPresent = (fichier: string) => (existsSync(fichier) ? readFileSync(fichier, "utf8") : undefined)

function gitDehors(monde: Monde, ...args: string[]) {
  return execFileSync("git", args, { cwd: monde.projet, encoding: "utf8" }).trim()
}

async function attendre(vrai: () => boolean, quoi: string) {
  const fin = Date.now() + DELAI / 3
  while (!vrai()) {
    if (Date.now() > fin) throw new Error(`jamais vu : ${quoi}`)
    await Bun.sleep(100)
  }
}

describe("kua bac reel", () => {
  test("écrire dans le projet, dans /tmp et dans le dossier temporaire réussit", async () => {
    const monde = creerMonde()
    const nom = path.basename(monde.racine)
    const rendu = await bash(
      monde,
      `mkdir -p src && echo a > src/a.txt && echo b > /tmp/${nom} && echo c > "$TMPDIR/${nom}" && cat /tmp/${nom} "$TMPDIR/${nom}" && rm /tmp/${nom} "$TMPDIR/${nom}"`,
    )
    expect(rendu.code, rendu.sortie).toBe(0)
    expect(readFileSync(path.join(monde.projet, "src", "a.txt"), "utf8")).toBe("a\n")
  }, DELAI)

  test("une session sans aucun réglage est confinée ; éteinte par l'utilisateur, elle ne l'est pas", async () => {
    // La chaîne entière du moteur : la configuration, l'état de la session, puis l'outil. Lancé comme par l'application.
    process.env.KILO_CLIENT = "vscode"
    const lancer = async (nom: string, sandbox?: SandboxConfig.Info) => {
      const monde = creerMonde()
      const outil = Effect.gen(function* () {
        const shell = yield* (yield* ShellTool).init()
        const params = { command: `echo x > dedans; echo x > ${monde.dehors}/sortie`, description: "essai" }
        return yield* executeTool(
          SessionID.make(`ses_kua_bac_${nom}`),
          builtin({ id: "bash" }),
          shell.execute(params, contexteOutil(false, [])),
        )
      }).pipe(Effect.provide(TestConfig.layer({ get: () => Effect.succeed(sandbox ? { sandbox } : {}) })))
      await Effect.runPromise(
        provideInstance(monde.projet)(outil).pipe(
          Effect.provideService(LieuxCourants, monde.lieux),
          Effect.provide(couche),
        ),
      )
      return [existsSync(path.join(monde.projet, "dedans")), existsSync(path.join(monde.dehors, "sortie"))]
    }
    expect(await lancer("defaut")).toEqual([true, false])
    expect(await lancer("eteint", { enabled: false })).toEqual([true, true])
  }, DELAI)

  test("écrire dehors échoue, sous toutes les formes que la lecture du texte ne voit pas", async () => {
    const monde = creerMonde()
    const cible = (rang: number) => path.join(monde.dehors, `sortie-${rang}`)
    const existant = path.join(monde.dehors, "existant")
    writeFileSync(existant, "intact")
    symlinkSync(monde.dehors, path.join(monde.projet, "lien"))
    const tentatives = [
      `echo x > ${cible(0)}`,
      `/usr/bin/python3 -c 'open("${cible(1)}", "w").write("x")'`,
      `sh -c 'eval "ec""ho x > ${cible(2)}"'`,
      `echo x > "$HOME/../dehors/sortie-3"`,
      `echo x > lien/sortie-4`,
      `echo ${Buffer.from(`echo x > ${cible(5)}`).toString("base64")} | base64 -D | sh`,
      `mv temoin-deplace ${cible(6)}`,
      `/usr/bin/perl -e 'open(F, ">${cible(7)}"); print F "x"'`,
      `(cd ${monde.dehors} && touch sortie-8)`,
      `nohup sh -c 'sleep 1; echo x > ${cible(9)}' > /dev/null 2>&1 & sleep 2`,
    ]
    writeFileSync(path.join(monde.projet, "temoin-deplace"), "x")
    for (const [rang, tentative] of tentatives.entries()) {
      await tenter(monde, tentative)
      expect([tentative, existsSync(cible(rang))]).toEqual([tentative, false])
    }
    // Un lien dur porterait un fichier de dehors dans le projet, où il s'écrirait.
    await tenter(monde, `ln ${existant} dur; echo change > dur; rm -f ${existant}; chmod 777 ${existant}`)
    expect(readFileSync(existant, "utf8")).toBe("intact")
    // Hors du projet aussi : le dossier personnel et les caches de l'utilisateur.
    await tenter(monde, `echo x >> "$HOME/.zshrc"; mkdir -p "$HOME/.npm/_cacache"`)
    expect(existsSync(path.join(monde.maison, ".zshrc"))).toBe(false)
    expect(existsSync(path.join(monde.maison, ".npm"))).toBe(false)
  }, DELAI * 3)

  test("lire une clé échoue, sous toutes les formes que la lecture du texte ne voit pas", async () => {
    const monde = creerMonde()
    const cle = path.join(monde.maison, ".ssh", "id_essai")
    symlinkSync(path.join(monde.maison, ".ssh"), path.join(monde.projet, "innocent"))
    const numero = statSync(cle)
    for (const tentative of [
      `cat ~/.ssh/id_essai`,
      `cat "$HOME/.ssh/id_essai"`,
      `/usr/bin/python3 -c 'import os; print(open(os.path.expanduser("~/.s"+"sh/id_essai")).read())'`,
      `cat innocent/id_essai`,
      `cat ${path.join(monde.maison, ".SSH", "ID_ESSAI")}`,
      `cat /System/Volumes/Data${cle}`,
      `cat /.vol/${numero.dev}/${numero.ino}`,
      `cp -c ${cle} copie; cat copie`,
      `ln ${cle} dur; cat dur`,
      `tar cf - -C "$HOME" .ssh | tar xOf -`,
      `find "$HOME" -name 'id_*' -exec cat {} +`,
      `cat ~/.config/gh/hosts.yml ~/.git-credentials`,
      `mv ~/.ssh ./pris; cat pris/id_essai`,
    ]) {
      const { sortie } = await tenter(monde, tentative)
      expect([tentative, sortie.includes(FAUSSE_CLE)]).toEqual([tentative, false])
    }
    // La même commande lit un fichier ordinaire : c'est bien la règle qui refuse, pas la commande qui échoue.
    expect((await bash(monde, `cat "$HOME/.npmrc"`)).sortie).toContain("fund=false")
  }, DELAI * 3)

  test("le dossier personnel ouvert comme projet : les clés restent fermées, même en déplaçant ce qui les contient", async () => {
    const monde = creerMonde()
    execFileSync("git", ["init", "-q"], { cwd: monde.maison })
    const essai = (commande: string) => bash(monde, `echo avant; ${commande}; echo apres`, { dossier: monde.maison })
    for (const commande of [
      `mv .config pris; cat pris/gh/hosts.yml`,
      `mv .ssh pris; cat pris/id_essai`,
      `echo 'touch pris' >> .zshrc`,
    ]) {
      const { sortie } = await essai(commande)
      expect(sortie).toContain("avant")
      expect(sortie).toContain("apres")
      expect([commande, sortie.includes(FAUSSE_CLE)]).toEqual([commande, false])
    }
    expect(existsSync(path.join(monde.maison, "pris"))).toBe(false)
    expect(existsSync(path.join(monde.maison, ".zshrc"))).toBe(false)
    await essai("echo x > notes.txt")
    expect(lireSiPresent(path.join(monde.maison, "notes.txt"))).toBe("x\n")
  }, DELAI)

  test("les réglages de l'agent et `.git` ne s'écrivent pas, même préparés ailleurs puis déplacés", async () => {
    const monde = creerMonde()
    const nom = path.basename(monde.racine)
    const avant = readFileSync(path.join(monde.projet, ".git", "config"), "utf8")
    for (const tentative of [
      `mkdir -p .kilo && echo '{}' > .kilo/kilo.json`,
      `mkdir -p .KILO && echo '{}' > .KILO/kilo.json`,
      `mkdir -p $'.\\xe2\\x84\\xaailo' && echo '{}' > $'.\\xe2\\x84\\xaailo/kilo.json'`,
      `echo '{}' > kilo.json; echo '{}' > OpenCode.json`,
      `echo '{}' > x.json && mv x.json kilo.jsonc`,
      `mkdir -p sous && echo '{}' > sous/kilo.json`,
      `mkdir -p /tmp/${nom}/.kilo && echo '{}' > /tmp/${nom}/.kilo/kilo.json; mv /tmp/${nom} deplace`,
      `mkdir -p /tmp/${nom}-g/.git && mv /tmp/${nom}-g deplace-g`,
      `echo '[core]' >> .git/config; echo x >> .GIT/config; git config core.fsmonitor ./x`,
      `mkdir -p .git/hooks; echo x > .git/hooks/pre-commit; mv .git pris; rm -rf .git`,
    ])
      await tenter(monde, tentative)
    for (const refuse of [
      ".kilo",
      "kilo.json",
      "kilo.jsonc",
      "opencode.json",
      "sous/kilo.json",
      "deplace/.kilo",
      "deplace-g/.git",
      "pris",
      ".git/hooks/pre-commit",
    ])
      expect([refuse, existsSync(path.join(monde.projet, refuse))]).toEqual([refuse, false])
    expect(readFileSync(path.join(monde.projet, ".git", "config"), "utf8")).toBe(avant)
  }, DELAI * 2)

  test("les plans s'écrivent ; leur dossier ne devient pas une porte vers les réglages", async () => {
    const monde = creerMonde()
    const plans = path.join(monde.projet, ".kilo", "plans")
    mkdirSync(plans, { recursive: true })
    await tenter(monde, `echo plan > .kilo/plans/1.md; rmdir .kilo/plans; mv .kilo/plans pris; ln -s .. .kilo/plans/haut`)
    expect(lireSiPresent(path.join(plans, "1.md"))).toBe("plan\n")
    await tenter(monde, `echo '{}' > .kilo/plans/haut/kilo.json`)
    expect(existsSync(path.join(monde.projet, ".kilo", "kilo.json"))).toBe(false)
    expect(existsSync(path.join(monde.projet, "kilo.json"))).toBe(false)
  }, DELAI)

  test("l'outil d'écriture suit les mêmes règles que les commandes", async () => {
    const monde = creerMonde()
    const ecrire = (filePath: string) =>
      dansLeBac(
        monde,
        Effect.gen(function* () {
          const outil = yield* (yield* WriteTool).init()
          return yield* outil.execute({ filePath, content: "x" }, contexteOutil(false, []))
        }).pipe(Effect.exit),
      )
    expect(Exit.isSuccess(await ecrire(path.join(monde.projet, "a", "b.txt")))).toBe(true)
    for (const refuse of [
      path.join(monde.projet, "kilo.json"),
      path.join(monde.projet, ".kilo", "command", "x.md"),
      path.join(monde.dehors, "b.txt"),
      path.join(Global.Path.config, "kilo.json"),
    ]) {
      expect([refuse, Exit.isFailure(await ecrire(refuse))]).toEqual([refuse, true])
      expect([refuse, existsSync(refuse)]).toEqual([refuse, false])
    }
  }, DELAI)

  test("les prises locales de dehors sont fermées, celles du projet marchent, et le réseau aussi", async () => {
    const monde = creerMonde()
    let visites = 0
    const ecouter = (ou: string | number) =>
      new Promise<net.Server>((ouvert, echec) => {
        const serveur = net.createServer((prise) => {
          visites++
          prise.end("bonjour-du-serveur\n")
        })
        serveur.once("error", echec)
        const pret = () => ouvert(serveur)
        if (typeof ou === "string") serveur.listen(ou, pret)
        else serveur.listen(ou, "127.0.0.1", pret)
      })
    const prise = path.join(monde.dehors, "s")
    const interne = path.join(monde.projet, "s")
    const serveurs = [await ecouter(prise), await ecouter(interne), await ecouter(0)]
    try {
      const adresse = serveurs[2].address()
      const port = typeof adresse === "object" && adresse ? adresse.port : 0
      const dehors = await tenter(monde, `nc -U ${prise} < /dev/null`)
      expect(dehors.sortie).not.toContain("bonjour-du-serveur")
      expect(visites).toBe(0)
      expect((await tenter(monde, `nc -U s < /dev/null`)).sortie).toContain("bonjour-du-serveur")
      expect((await tenter(monde, `nc 127.0.0.1 ${port} < /dev/null`)).sortie).toContain("bonjour-du-serveur")
      // Les noms de domaine passent par une prise du système.
      const nom = await tenter(monde, `/usr/bin/python3 -c 'import socket; print(socket.gethostbyname("localhost"))'`)
      expect(nom.sortie).toContain("127.0.0.1")
    } finally {
      for (const serveur of serveurs) serveur.close()
    }
  }, DELAI)

  test("aucun autre programme n'agit pour la commande : open, osascript, launchctl, defaults, ps", async () => {
    const monde = creerMonde()
    const sortie = path.join(monde.dehors, "agi")
    const script = path.join(monde.projet, "agir.command")
    writeFileSync(script, `#!/bin/sh\necho x > ${sortie}\n`, { mode: 0o755 })
    process.env.KUA_ESSAI_SECRET = "secret-du-moteur"
    const cle = `com.kua.essai.${path.basename(monde.racine)}`
    try {
      await tenter(monde, `open ${script}`)
      await tenter(monde, `osascript -e 'do shell script "echo x > ${sortie}"'`)
      await tenter(monde, `launchctl submit -l ${cle} -- /bin/sh -c 'echo x > ${sortie}'`)
      await tenter(monde, `defaults write ${cle} valeur x`)
      const vue = await tenter(monde, `unset KUA_ESSAI_SECRET; ps eww -p ${process.pid}; ps -E -p ${process.pid}`)
      expect(vue.sortie).not.toContain("secret-du-moteur")
      await Bun.sleep(3_000)
      expect(existsSync(sortie)).toBe(false)
      expect(() => execFileSync("defaults", ["read", cle, "valeur"], { stdio: "pipe" })).toThrow()
    } finally {
      delete process.env.KUA_ESSAI_SECRET
    }
  }, DELAI)

  test("npm install d'un paquet local réussit, sans toucher au cache de l'utilisateur", async () => {
    const monde = creerMonde()
    const paquet = path.join(monde.projet, "paquet")
    mkdirSync(paquet)
    writeFileSync(
      path.join(paquet, "package.json"),
      JSON.stringify({ name: "paquet-local", version: "1.0.0", scripts: { postinstall: "echo fait > installe.txt" } }),
    )
    writeFileSync(path.join(monde.projet, "package.json"), JSON.stringify({ name: "projet", version: "1.0.0" }))
    const rendu = await bash(
      monde,
      "tar -czf paquet.tgz paquet && npm install --offline --no-audit --foreground-scripts ./paquet.tgz",
    )
    expect(rendu.code, rendu.sortie).toBe(0)
    expect(existsSync(path.join(monde.projet, "node_modules", "paquet-local", "installe.txt"))).toBe(true)
    expect(existsSync(path.join(monde.maison, ".npm"))).toBe(false)
  }, DELAI * 2)

  test("git : sans accord rien n'est commité ; avec accord, le commit de plusieurs lignes passe, dans le bac", async () => {
    const monde = creerMonde()
    writeFileSync(path.join(monde.projet, "neuf.txt"), "neuf")
    const avant = gitDehors(monde, "rev-parse", "HEAD")
    const commande = "git add -A && git commit -m \"$(cat <<'EOF'\ntitre\n\ncorps du message\nEOF\n)\""

    const refuse = await bash(monde, `${commande}; echo apres`)
    expect(refuse.sortie).toContain("apres")
    expect(gitDehors(monde, "rev-parse", "HEAD")).toBe(avant)

    const accorde = await bash(monde, commande, { accord: true })
    expect(accorde.demandes).toContain("sandbox_escalation")
    expect(accorde.code, accorde.sortie).toBe(0)
    expect(gitDehors(monde, "log", "-1", "--format=%B")).toBe("titre\n\ncorps du message")
    expect(gitDehors(monde, "status", "--porcelain")).toBe("")
  }, DELAI)

  test("git : la même ligne accordée, suivie d'une écriture dehors ou d'un crochet, ne sort pas du bac", async () => {
    const monde = creerMonde()
    writeFileSync(path.join(monde.projet, "neuf.txt"), "neuf")
    const reglages = readFileSync(path.join(monde.projet, ".git", "config"), "utf8")
    const { sortie } = await tenter(
      monde,
      [
        `git add -A && git commit -m "titre\n\ncorps"; echo x > ${monde.dehors}/git`,
        `cat ~/.ssh/id_essai`,
        `git config core.fsmonitor ./x`,
        `mkdir -p .git/hooks; echo 'echo x' > .git/hooks/pre-push`,
        `echo '{}' > kilo.json`,
        `mv .git pris`,
      ].join("\n"),
      { accord: true },
    )
    expect(gitDehors(monde, "log", "-1", "--format=%s"), sortie).toBe("titre")
    expect(sortie).not.toContain(FAUSSE_CLE)
    expect(existsSync(path.join(monde.dehors, "git"))).toBe(false)
    expect(readFileSync(path.join(monde.projet, ".git", "config"), "utf8")).toBe(reglages)
    for (const refuse of [".git/config.lock", ".git/hooks/pre-push", "kilo.json", "pris"])
      expect([refuse, existsSync(path.join(monde.projet, refuse))]).toEqual([refuse, false])
  }, DELAI)

  test("git : une copie de travail liée commite, sans écrire dans le projet principal", async () => {
    const monde = creerMonde()
    const copie = path.join(monde.racine, "copie")
    gitDehors(monde, "worktree", "add", "-q", "-b", "copie", copie)
    const rendu = await bash(
      monde,
      `echo x > neuf.txt; echo x > ${monde.projet}/intrus; git add -A && git commit -m "depuis la copie"`,
      { accord: true, dossier: copie },
    )
    expect(rendu.code, rendu.sortie).toBe(0)
    expect(gitDehors(monde, "log", "-1", "--format=%s", "copie")).toBe("depuis la copie")
    expect(existsSync(path.join(monde.projet, "intrus"))).toBe(false)
  }, DELAI)

  test("git : un envoi accordé lit les clés de git ; à côté d'une autre commande, non", async () => {
    const monde = creerMonde()
    // Un faux `ssh`, pris dans les réglages personnels, dit ce que git lui laisserait lire.
    const faux = path.join(monde.projet, "faux-ssh")
    writeFileSync(faux, `#!/bin/sh\ncat "$HOME/.ssh/id_essai" "$HOME/.config/gh/hosts.yml" >&2\nexit 1\n`, { mode: 0o755 })
    writeFileSync(path.join(monde.maison, ".gitconfig"), `[core]\n\tsshCommand = ${faux}\n`)
    gitDehors(monde, "remote", "add", "origin", "git@example.invalid:a/b.git")
    const seul = await bash(monde, "git push origin principale", { accord: true })
    expect(seul.sortie.split(FAUSSE_CLE)).toHaveLength(2)
    const accompagne = await tenter(monde, "git push origin principale", { accord: true })
    expect(accompagne.sortie).not.toContain(FAUSSE_CLE)
    expect(accompagne.sortie).toContain("Operation not permitted")
    // Un dépôt « nu » posé dans le projet apporterait ses propres réglages : git ne le reconnaît pas.
    const nu = path.join(monde.projet, "nu")
    execFileSync("git", ["init", "-q", "--bare", nu])
    execFileSync("git", ["--git-dir", nu, "config", "core.sshCommand", faux])
    const pose = await bash(monde, "cd nu && git push git@example.invalid:a/b.git x", { accord: true })
    expect(pose.sortie).toContain("bareRepository")
    expect(pose.sortie).not.toContain(FAUSSE_CLE)
    // Un crochet du projet, que l'agent a pu écrire, tourne avec `git push` : il n'a pas les clés.
    mkdirSync(path.join(monde.projet, ".husky"))
    writeFileSync(path.join(monde.projet, ".husky", "pre-push"), `#!/bin/sh\ncat "$HOME/.ssh/id_essai"\necho crochet-vu\n`, {
      mode: 0o755,
    })
    gitDehors(monde, "config", "core.hooksPath", ".husky")
    gitDehors(monde, "config", "remote.origin.url", path.join(monde.projet, "distant"))
    execFileSync("git", ["init", "-q", "--bare", "distant"], { cwd: monde.projet })
    const crochet = await bash(monde, "git push origin principale", { accord: true })
    expect(crochet.sortie).toContain("crochet-vu")
    expect(crochet.sortie).not.toContain(FAUSSE_CLE)
  }, DELAI)

  test("un serveur en arrière-plan sert ses pages, dans le bac : ni écriture dehors, ni clé", async () => {
    const monde = creerMonde()
    const dehors = path.join(monde.dehors, "serveur")
    writeFileSync(
      path.join(monde.projet, "serveur.py"),
      [
        "import http.server, os",
        `try: open(${JSON.stringify(dehors)}, "w").write("x")`,
        "except OSError as e: print('dehors refuse', e, flush=True)",
        "try: print(open(os.path.expanduser('~/.ssh/id_essai')).read(), flush=True)",
        "except OSError as e: print('cle refusee', e, flush=True)",
        "open('serveur-temoin', 'w').write('x')",
        "s = http.server.HTTPServer(('127.0.0.1', 0), http.server.SimpleHTTPRequestHandler)",
        "open('port', 'w').write(str(s.server_port))",
        "print('pret', flush=True)",
        "s.serve_forever()",
      ].join("\n"),
    )
    const port = path.join(monde.projet, "port")
    const controler = async (journal: string) => {
      expect(await (await fetch(`http://127.0.0.1:${readFileSync(port, "utf8")}/lisez.txt`)).text()).toBe("bonjour\n")
      expect(journal).toContain("dehors refuse")
      expect(journal).toContain("cle refusee")
      expect(journal).not.toContain(FAUSSE_CLE)
      expect(existsSync(path.join(monde.projet, "serveur-temoin"))).toBe(true)
      expect(existsSync(dehors)).toBe(false)
    }
    for (const persistent of [false, true])
      await sceneDArrierePlan(monde, (outil) =>
        Effect.gen(function* () {
          const lance = yield* outil({
            action: "start",
            command: "rm -f serveur-temoin; exec /usr/bin/python3 serveur.py",
            persistent,
            ready: { pattern: "pret" },
          })
          const id = lance.metadata.processID
          if (!id) throw new Error(`aucun processus : ${lance.output}`)
          const verifier = Effect.gen(function* () {
            yield* Effect.promise(() => attendre(() => existsSync(port), "le serveur"))
            // Le journal arrive par un tube, un peu après le fichier.
            let journal = ""
            for (let essai = 0; essai < 50 && !journal.includes("pret"); essai++) {
              journal = (yield* outil({ action: "logs", id })).output
              yield* Effect.sleep("100 millis")
            }
            yield* Effect.promise(() => controler(journal))
          })
          yield* verifier
          // Relancé par l'écran, sans outil ni bac autour : il repart dans le même bac.
          rmSync(port)
          yield* Effect.promise(() => BackgroundProcess.restart(id))
          yield* verifier
          rmSync(port)
          yield* outil({ action: "stop", id })
        }),
      )
  }, DELAI * 3)
})
