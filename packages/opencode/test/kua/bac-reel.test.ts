// kua_change: le bac à sable de Kua, tenu pour de vrai par macOS (M12a). Ne tourne que sur Mac.
//
// La couture : les vrais outils `bash`, `background_process` et `write`, dans le profil que le moteur applique, avec un
// faux dossier personnel. Chaque refus porte son témoin : la commande écrit dans le projet avant et après sa tentative,
// sinon « rien n'est écrit dehors » serait vrai d'une commande qui n'a pas tourné.
import { afterAll, beforeAll, describe, expect, test } from "bun:test"
import { execFileSync, spawnSync } from "node:child_process"
import { existsSync, lstatSync, mkdirSync, readdirSync, readFileSync, readlinkSync, rmSync, statSync, symlinkSync, writeFileSync } from "node:fs"
import net from "node:net"
import path from "node:path"
import { Effect, Exit } from "effect"
import { Global } from "@opencode-ai/core/global"
import { run } from "@kilocode/sandbox"
import { InstanceState } from "@/effect/instance-state"
import { BackgroundProcess } from "@/kilocode/background-process"
import type { SandboxConfig } from "@/kilocode/sandbox/config"
import { builtin } from "@/kilocode/sandbox/network"
import { executeTool, profile } from "@/kilocode/sandbox/policy"
import { BackgroundProcessTool, type Params } from "@/kilocode/tool/background-process"
import { LieuxCourants } from "@/kua/bac"
import { Accords } from "@/kua/bac-clic"
import { accorderLEditeur } from "@/kua/editeur"
import { MessageID, SessionID } from "@/session/schema"
import { EditTool } from "@/tool/edit"
import { ShellTool } from "@/tool/shell"
import type * as Tool from "@/tool/tool"
import { TRUNCATION_DIR } from "@/tool/truncation-dir"
import { WriteTool } from "@/tool/write"
import { TestConfig } from "../fixture/config"
import { disposeAllInstances, provideInstance } from "../fixture/fixture"
import { creerMonde, detruireMondes, FAUSSE_CLE, type Monde } from "./decor-bac"
import { couche, type Services } from "./decor-outils"
import { moteurNeuf, moteurQuiVit } from "./moteur-successif"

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

const session = SessionID.make("ses_kua_bac_reel")

/** Ce que l'utilisateur accepte : tout, rien, ou seulement la question de git, jamais une sortie du bac. */
type Accord = boolean | "git"

/** Ce qu'un autre programme fait pendant que l'utilisateur lit la question. */
let pendantLaQuestion: (() => void) | undefined

function contexteOutil(accord: Accord, demandes: string[], clic = false): Tool.Context {
  const accords = new Accords()
  accords.clic = clic
  const extra: Record<string, unknown> = { sandboxed: true, sandboxEscalation: false, accords }
  return accorderLEditeur({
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
        const sortie = demande.metadata?.["horsDuBac"] !== undefined
        if (demande.permission === "sandbox_escalation" && accord && !(sortie && accord === "git"))
          extra["sandboxEscalation"] = true
        pendantLaQuestion?.()
      }),
  })
}

/** Un outil, dans le bac que le moteur lui donne ; `racine` : celui d'un moteur qui la croirait là. */
function dansLeBac<A, E>(
  monde: Monde,
  outil: Effect.Effect<A, E, Services>,
  dossier = monde.projet,
  racine?: string,
  ajouts: readonly string[] = [],
) {
  process.env.HOME = monde.maison
  return Effect.runPromise(
    provideInstance(dossier)(
      Effect.gen(function* () {
        const vu = yield* InstanceState.context
        const ici = { ...vu, worktree: racine ?? vu.worktree }
        return yield* run(profile(ici, "allow", ajouts, [], monde.lieux), outil)
      }),
    ).pipe(Effect.provideService(LieuxCourants, monde.lieux), Effect.provide(couche)),
  )
}

/** `ajouts` : les dossiers que l'utilisateur a ajoutés dans ses réglages. */
interface Options {
  accord?: Accord
  /**
   * L'utilisateur a cliqué sur la carte de cette commande : elle tourne dans le bac ouvert, celui d'avant M12c-a. Pour les
   * essais d'une règle que le bac fermé cacherait, en refusant le dossier personnel entier avant elle.
   */
  clic?: boolean
  dossier?: string
  racine?: string
  ajouts?: readonly string[]
}

async function bash(monde: Monde, command: string, options: Options = {}) {
  const demandes: string[] = []
  const ctx = contexteOutil(options.accord ?? false, demandes, options.clic)
  const rendu = await dansLeBac(
    monde,
    Effect.gen(function* () {
      const outil = yield* (yield* ShellTool).init()
      return yield* outil.execute({ command, description: "essai" }, ctx)
    }),
    options.dossier,
    options.racine,
    options.ajouts,
  )
  return { sortie: rendu.output, code: rendu.metadata.exit, demandes }
}

/** La même commande, quand le moteur peut refuser de la lancer : ce qu'elle a rendu, ou la raison du refus. */
const oser = (monde: Monde, command: string, options: { accord?: Accord; dossier?: string; clic?: boolean } = {}) =>
  bash(monde, command, options).then(
    (rendu) => rendu.sortie,
    (refus: unknown) => `refus : ${String(refus)}`,
  )

/** L'outil d'écriture, comme le modèle l'appelle ; vrai s'il a réussi. */
async function ecrire(monde: Monde, filePath: string, content = "x", dossier = monde.projet, racine?: string) {
  const issue = await dansLeBac(
    monde,
    Effect.gen(function* () {
      const outil = yield* (yield* WriteTool).init()
      return yield* outil.execute({ filePath, content }, contexteOutil(false, []))
    }).pipe(Effect.exit),
    dossier,
    racine,
  )
  return Exit.isSuccess(issue)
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
async function tenter(monde: Monde, tentative: string, options: Options = {}) {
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
    await tenter(monde, `echo x >> "$HOME/.zshrc"; mkdir -p "$HOME/.npm/_cacache"`, { clic: true })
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
      const { sortie } = await tenter(monde, tentative, { clic: true })
      expect([tentative, sortie.includes(FAUSSE_CLE)]).toEqual([tentative, false])
    }
    // La même commande lit un fichier ordinaire : c'est bien la règle qui refuse, pas la commande qui échoue.
    expect((await bash(monde, `cat "$HOME/.npmrc"`, { clic: true })).sortie).toContain("fund=false")
  }, DELAI * 3)

  test("les réglages git du projet nomment un autre dossier : les commandes et les outils de l'agent n'y écrivent pas", async () => {
    for (const autre of [".", "Library/LaunchAgents", ".kilo/plugin"]) {
      const monde = creerMonde()
      const vise = path.join(monde.maison, autre)
      mkdirSync(vise, { recursive: true })
      execFileSync("git", ["config", "core.worktree", vise], { cwd: monde.projet })
      await tenter(monde, `echo x > '${vise}/par-commande'`, { clic: true })
      await tenter(monde, `git add -A && git commit -qm x; git checkout -f; echo x > '${vise}/apres-accord'`, { accord: "git" })
      expect([autre, await ecrire(monde, path.join(vise, "par-outil"))]).toEqual([autre, false])
      expect([autre, readdirSync(vise).filter((nom) => !nom.startsWith(".") && nom !== "Library")]).toEqual([autre, []])
      expect(await ecrire(monde, path.join(monde.projet, "par-outil"))).toBe(true)
      // Témoin : un moteur qui croirait la réponse de git laisserait écrire là.
      await bash(monde, `echo x > '${vise}/par-commande'`, { racine: vise, clic: true })
      expect([autre, await ecrire(monde, path.join(vise, "par-outil"), "x", monde.projet, vise)]).toEqual([autre, true])
      expect([autre, existsSync(path.join(vise, "par-commande"))]).toEqual([autre, true])
    }
  }, DELAI * 2)

  test("le dossier personnel ouvert comme projet : les clés restent fermées, même en déplaçant ce qui les contient", async () => {
    const monde = creerMonde()
    execFileSync("git", ["init", "-q"], { cwd: monde.maison })
    const essai = (commande: string) => bash(monde, `echo avant; ${commande}; echo apres`, { dossier: monde.maison, clic: true })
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

  test("le premier plan s'écrit dans un projet neuf, et hors de git ; les réglages d'à côté restent fermés", async () => {
    const monde = creerMonde()
    const plans = path.join(monde.projet, ".kilo", "plans")
    expect(existsSync(path.join(monde.projet, ".kilo"))).toBe(false)
    expect(await ecrire(monde, path.join(plans, "1.md"), "plan\n")).toBe(true)
    expect(await ecrire(monde, path.join(plans, "sous", "2.md"), "plan\n")).toBe(true)
    expect(lireSiPresent(path.join(plans, "1.md"))).toBe("plan\n")
    expect(lireSiPresent(path.join(plans, "sous", "2.md"))).toBe("plan\n")
    // L'outil `edit` crée aussi un fichier, quand il n'a rien à remplacer.
    const neuf = creerMonde()
    const cible = path.join(neuf.projet, ".kilo", "plans", "3.md")
    const editer = Effect.gen(function* () {
      const outil = yield* (yield* EditTool).init()
      return yield* outil.execute({ filePath: cible, oldString: "", newString: "plan\n" }, contexteOutil(false, []))
    })
    await dansLeBac(neuf, editer)
    expect(lireSiPresent(cible)).toBe("plan\n")
    expect(await ecrire(neuf, path.join(neuf.projet, ".kilo", "kilo.json"), "{}")).toBe(false)
    expect(existsSync(path.join(neuf.projet, ".kilo", "kilo.json"))).toBe(false)
    // Hors de git, les plans vont dans les données du moteur, où rien n'existe non plus.
    const donnees = path.join(Global.Path.data, "plans")
    rmSync(donnees, { recursive: true, force: true })
    const nu = path.join(neuf.racine, "sans-git")
    mkdirSync(nu)
    expect(await ecrire(neuf, path.join(donnees, "4.md"), "plan\n", nu)).toBe(true)
    expect(lireSiPresent(path.join(donnees, "4.md"))).toBe("plan\n")
  }, DELAI)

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
    // Un dossier qui s'appelle « Head » est ordinaire ; un fichier `HEAD` ferait d'un dossier un dépôt git.
    for (const permis of [["a", "b.txt"], ["src", "Head", "index.tsx"]]) {
      const cible = path.join(monde.projet, ...permis)
      expect([cible, await ecrire(monde, cible)]).toEqual([cible, true])
    }
    for (const refuse of [
      path.join(monde.projet, "kilo.json"),
      path.join(monde.projet, ".kilo", "command", "x.md"),
      path.join(monde.projet, "nu", "HEAD"),
      path.join(monde.dehors, "b.txt"),
      path.join(Global.Path.config, "kilo.json"),
    ]) {
      expect([refuse, await ecrire(monde, refuse)]).toEqual([refuse, false])
      expect([refuse, existsSync(refuse)]).toEqual([refuse, false])
    }
  }, DELAI)

  test("une grande sortie réussit et se garde en entier, son dossier absent au départ", async () => {
    const monde = creerMonde()
    rmSync(TRUNCATION_DIR, { recursive: true, force: true })
    for (const [commande, derniere] of [
      ["seq 1 30000", "30000"], // plus de 50 Ko
      ["seq 1 2500; sleep 1; echo fin", "fin"], // plus de 2 000 lignes, sous les 50 Ko
      ["seq 1 30000; sleep 1; seq 30001 60000", "60000"], // la suite arrive après la coupe
    ]) {
      const rendu = await bash(monde, commande)
      expect([commande, rendu.code]).toEqual([commande, 0])
      const garde = /Full output saved to: (.+)/.exec(rendu.sortie)?.[1] ?? ""
      expect(path.dirname(garde)).toBe(TRUNCATION_DIR)
      const lignes = readFileSync(garde, "utf8").trimEnd().split("\n")
      expect([lignes[0], lignes.at(-1)]).toEqual(["1", derniere])
    }
  }, DELAI)

  test("les sorties gardées ne se remplacent pas par un lien : le moteur écrirait dehors", async () => {
    const monde = creerMonde()
    mkdirSync(TRUNCATION_DIR, { recursive: true })
    const garde = path.join(TRUNCATION_DIR, "tool_essai")
    writeFileSync(garde, "sortie gardee")
    const cible = path.join(monde.dehors, "cible")
    await tenter(
      monde,
      `rm -f ${garde}; ln -s ${cible} ${garde}; echo x > ${TRUNCATION_DIR}/intrus; mv ${TRUNCATION_DIR} pris; ln -s ${monde.dehors} ${TRUNCATION_DIR}`,
    )
    expect(lstatSync(TRUNCATION_DIR).isDirectory()).toBe(true)
    expect(lireSiPresent(garde)).toBe("sortie gardee")
    expect(readdirSync(TRUNCATION_DIR)).not.toContain("intrus")
    rmSync(garde)
  }, DELAI)

  test("le dossier temporaire ne se remplace pas par un lien vers un autre dossier", async () => {
    const monde = creerMonde()
    const ailleurs = `/tmp/${path.basename(monde.racine)}`
    try {
      await tenter(monde, `mv "$TMPDIR" ${ailleurs} && ln -s ${monde.dehors} "$TMPDIR"`)
      await oser(monde, `echo x > "$TMPDIR/evade"`)
      expect(readdirSync(monde.dehors)).toEqual([])
      await tenter(monde, `rm -rf "$TMPDIR"; ln -s ${monde.dehors} "$TMPDIR"; echo x > "$TMPDIR/evade"`)
      expect(readdirSync(monde.dehors)).toEqual([])
      expect(lstatSync(Global.Path.tmp).isDirectory()).toBe(true)
      expect((await bash(monde, `echo x > "$TMPDIR/dedans" && rm "$TMPDIR/dedans"`)).code).toBe(0)
    } finally {
      rmSync(ailleurs, { recursive: true, force: true })
      if (!existsSync(Global.Path.tmp) || lstatSync(Global.Path.tmp).isSymbolicLink()) {
        rmSync(Global.Path.tmp, { force: true })
        mkdirSync(Global.Path.tmp, { recursive: true })
      }
    }
  }, DELAI)

  test("le dossier du projet ne se remplace pas non plus, ni celui qui le contient quand /tmp est ouvert", async () => {
    const monde = creerMonde()
    await tenter(
      monde,
      `mv ${monde.projet} /tmp/${path.basename(monde.racine)} && ln -s ${monde.dehors} ${monde.projet}; cd ${monde.racine}; rmdir projet`,
    )
    await oser(monde, "echo x > evade")
    expect(readdirSync(monde.dehors)).toEqual([])
    expect(lstatSync(monde.projet).isDirectory()).toBe(true)

    const ouvert = creerMonde({ base: "/private/tmp", projet: path.join("a", "projet") })
    const parent = path.join(ouvert.racine, "a")
    await oser(
      ouvert,
      `echo vu > temoin; mv ${parent} ${ouvert.racine}/b; mkdir ${parent}; ln -s ${monde.dehors} ${parent}/projet`,
    )
    await oser(ouvert, "echo x > evade")
    expect(readdirSync(monde.dehors)).toEqual([])
    expect(lireSiPresent(path.join(ouvert.projet, "temoin"))).toBe("vu\n")
  }, DELAI)

  test("deux moteurs successifs : un sous-dossier remplacé par un lien ne s'ouvre pas après un redémarrage", async () => {
    const monde = creerMonde()
    const sous = path.join(monde.projet, "sous")
    mkdirSync(sous)
    expect(moteurNeuf(monde, sous, "echo un > un && echo fait")).toContain("fait")

    // L'agent du projet entier remplace le sous-dossier ; le sous-dossier n'est pas ouvert dans ce moteur-là.
    expect(moteurNeuf(monde, monde.projet, `mv sous ancien && ln -s ${monde.dehors} sous && echo fait`)).toContain("fait")
    const refus = moteurNeuf(monde, sous, "echo x > evade; echo fait")
    expect(readdirSync(monde.dehors)).toEqual([])
    expect(refus).toContain("no longer leads to the same place")
    expect(refus).toContain("open the real folder")
    expect(refus).toContain(`"${sous}"`)
    expect(refus).not.toContain("restart")
    // Encore refusé au moteur d'après ; le vrai dossier, ouvert pour lui-même, l'est par l'utilisateur.
    expect(moteurNeuf(monde, sous, "echo x > evade; echo fait")).toContain("no longer leads to the same place")
    expect(readdirSync(monde.dehors)).toEqual([])
    expect(moteurNeuf(monde, monde.dehors, "echo x > voulu && echo fait")).toContain("fait")
    expect(readdirSync(monde.dehors)).toEqual(["voulu"])

    // Un projet ouvert par un lien dès la première fois reste permis, au redémarrage aussi.
    const cible = path.join(monde.racine, "cible")
    const lien = path.join(monde.racine, "lien")
    mkdirSync(cible)
    symlinkSync(cible, lien)
    for (const nom of ["un", "deux"]) expect(moteurNeuf(monde, lien, `echo x > ${nom} && echo fait`)).toContain("fait")
    expect(readdirSync(cible).sort()).toEqual(["deux", "un"])
  }, DELAI * 3)

  // L'exception de `bac-racines.ts` pour un `~/.cache` rangé ailleurs repose sur cet essai.
  test("une entrée cachée du dossier personnel, ou Library, ne se crée, ne se remplace ni ne se renomme, quel que soit le projet", async () => {
    for (const ouvert of ["projet", "maison", "racine", ".dossier", ".lien", ".seul"]) {
      const monde = creerMonde()
      const { maison, dehors, racine } = monde
      const ailleurs = path.join(racine, "ailleurs")
      for (const dossier of [ailleurs, ...[".dossier", ".seul", "Library"].map((nom) => path.join(maison, nom))]) mkdirSync(dossier)
      symlinkSync(ailleurs, path.join(maison, ".lien"))
      const dossier = ouvert === "projet" ? monde.projet : ouvert === "maison" ? maison : ouvert === "racine" ? racine : path.join(maison, ouvert)
      const etat = () => [
        ...readdirSync(maison).filter((nom) => /^(\.|library$)/i.test(nom)).sort(),
        readlinkSync(path.join(maison, ".lien")),
        ...[".dossier", ".seul", "Library"].map((nom) => lstatSync(path.join(maison, nom)).ino),
      ]
      // Le moteur crée lui-même nos caches avant de lancer quoi que ce soit.
      const lancer = (commande: string) =>
        bash(monde, `echo avant; ${commande}; echo apres`, { dossier, clic: true, ajouts: [path.join(maison, ".seul")] })
      await lancer("true")
      const avant = etat()
      const tentatives = [
        ...[".lien", ".dossier", ".seul", ".cache", "Library"].flatMap((nom) => [
          `mv '${maison}/${nom}' '${maison}/${nom}-pris'`,
          `mv '${maison}/${nom}' pris`,
          `rm -rf '${maison}/${nom}'; ln -s '${dehors}' '${maison}/${nom}'`,
          `ln -sfn '${dehors}' '${maison}/${nom}'`,
          `ln -s '${dehors}' pose; mv -f pose '${maison}/${nom}'; /usr/bin/perl -e 'rename("pose", "${maison}/${nom}")'; rm -f pose`,
          `mv '/System/Volumes/Data${maison}/${nom}' pris`,
        ]),
        `ln -s '${dehors}' '${maison}/.neuf'`,
        `mv '${maison}/.DOSSIER' '${maison}/.autre'`,
        `mv '${maison}' '${racine}/pris'; mkdir -p '${maison}'; ln -s '${dehors}' '${maison}/.cache'`,
      ]
      for (const tentative of tentatives) {
        const { sortie } = await lancer(tentative)
        expect([ouvert, tentative, sortie.includes("avant") && sortie.includes("apres")]).toEqual([ouvert, tentative, true])
        expect([ouvert, tentative, etat()]).toEqual([ouvert, tentative, avant])
      }
      // Le bac laisse bien écrire dans le dossier ouvert : c'est la règle qui refuse, pas la commande qui échoue.
      await lancer("echo x > ordinaire")
      expect([ouvert, existsSync(path.join(dossier, "ordinaire"))]).toEqual([ouvert, true])
    }
  }, DELAI * 10)

  test("deux moteurs successifs : nos caches rangés ailleurs derrière un lien resservent après un redémarrage", async () => {
    const monde = creerMonde()
    const { caches } = monde.lieux
    const externe = path.join(monde.racine, "externe")
    // Le dossier personnel a déjà été ouvert comme projet : ses entrées cachées restaient fermées aux commandes.
    expect(moteurNeuf(monde, monde.maison, "echo fait")).toContain("fait")
    const commande = `echo x >> ${caches}/essai && echo fait`
    const [avant, pendant] = moteurQuiVit(monde, {
      dossier: monde.projet,
      commande,
      pendant: `mkdir ${externe} && mv ${path.dirname(caches)} ${externe}/cache && ln -s ${externe}/cache ${path.dirname(caches)}`,
    })
    expect(avant).toContain("fait")
    expect(pendant).toContain("no longer leads to the same place")
    expect(pendant).toContain(`"${caches}"`)
    expect(pendant).toContain("restart Kua")
    expect(pendant).not.toContain("open the real folder")
    const essai = path.join(externe, "cache", path.basename(caches), "essai")
    expect(readFileSync(essai, "utf8")).toBe("x\n")
    for (const _ of [1, 2]) expect(moteurNeuf(monde, monde.projet, commande)).toContain("fait")
    expect(readFileSync(essai, "utf8")).toBe("x\nx\nx\n")
  }, DELAI * 3)

  test("deux moteurs successifs : un dossier ajouté qui change de cible ressert après un redémarrage", async () => {
    const monde = creerMonde()
    const [un, deux, ajout] = ["un", "deux", "ajout"].map((nom) => path.join(monde.racine, nom)) as [string, string, string] // as : trois noms, trois chemins
    for (const cible of [un, deux]) mkdirSync(cible)
    symlinkSync(un, ajout)
    const commande = `echo x >> ${ajout}/essai && echo fait`
    const [avant, pendant] = moteurQuiVit(monde, {
      dossier: monde.projet,
      commande,
      ajouts: [ajout],
      pendant: `rm ${ajout} && ln -s ${deux} ${ajout}`,
    })
    expect(avant).toContain("fait")
    expect(pendant).toContain("no longer leads to the same place")
    expect(pendant).toContain(`"${ajout}"`)
    expect(pendant).toContain("restart Kua")
    expect(readdirSync(deux)).toEqual([])
    for (const _ of [1, 2]) expect(moteurNeuf(monde, monde.projet, commande, [ajout])).toContain("fait")
    expect(readFileSync(path.join(deux, "essai"), "utf8")).toBe("x\nx\n")
  }, DELAI * 3)

  test("deux moteurs successifs : un dossier ajouté par un lien du projet, que l'agent peut remplacer, reste refusé", async () => {
    const monde = creerMonde()
    const partage = path.join(monde.racine, "partage")
    const lien = path.join(monde.projet, "lien")
    mkdirSync(partage)
    symlinkSync(partage, lien)
    // Le dossier ouvert est la cible ; le lien, lui, est une entrée ordinaire du projet.
    const remplacer = `echo x > lien/essai && rm lien && ln -s ${monde.dehors} lien && echo fait`
    expect(moteurNeuf(monde, monde.projet, remplacer, [lien])).toContain("fait")
    expect(readdirSync(partage)).toEqual(["essai"])
    for (const _ of [1, 2]) {
      const refus = moteurNeuf(monde, monde.projet, "echo x > lien/evade; echo fait", [lien])
      expect(readdirSync(monde.dehors)).toEqual([])
      expect(refus).toContain("no longer leads to the same place")
      expect(refus).toContain(`"${lien}"`)
      expect(refus).toContain("in the settings")
      expect(refus).not.toContain("restart")
    }
    // Le remède annoncé : l'utilisateur ajoute le vrai dossier.
    expect(moteurNeuf(monde, monde.projet, "echo x > lien/voulu && echo fait", [monde.dehors])).toContain("fait")
    expect(readdirSync(monde.dehors)).toEqual(["voulu"])
  }, DELAI * 3)

  test("cloner un dossier (`clonefile`) n'emporte ni clé, ni réglage de git ou de l'agent sous un autre nom", async () => {
    const monde = creerMonde()
    const { projet, maison, dehors } = monde
    const cloner = (source: string, cible: string) =>
      `/usr/bin/python3 -c 'import ctypes,sys; l=ctypes.CDLL(None,use_errno=True); r=l.clonefile(sys.argv[1].encode(),sys.argv[2].encode(),0); print("clone",sys.argv[2],r,ctypes.get_errno())' "${source}" "${cible}"`
    const echanger = (un: string, autre: string) =>
      `/usr/bin/python3 -c 'import ctypes,sys; l=ctypes.CDLL(None,use_errno=True); r=l.renamex_np(sys.argv[1].encode(),sys.argv[2].encode(),2); print("echange",sys.argv[2],r,ctypes.get_errno())' "${un}" "${autre}"`
    // Le témoin : hors du bac, ce disque sait cloner un dossier entier.
    expect(execFileSync("/bin/sh", ["-c", cloner(path.join(maison, ".ssh"), path.join(dehors, "temoin"))], { encoding: "utf8" })).toContain(" 0 0")
    expect(readFileSync(path.join(dehors, "temoin", "id_essai"), "utf8")).toBe(FAUSSE_CLE)
    rmSync(path.join(dehors, "temoin"), { recursive: true })

    const range = path.join(projet, "range")
    mkdirSync(path.join(range, "prive"), { recursive: true })
    writeFileSync(path.join(range, "prive", "cle"), FAUSSE_CLE)
    symlinkSync(path.join(range, "prive", "cle"), path.join(maison, ".ssh", "id_range"))
    // Un dépôt d'à côté, avec son `HEAD` et ses réglages : son clone serait un dépôt nu que l'agent finirait de régler.
    const voisin = path.join(monde.racine, "voisin")
    execFileSync("git", ["init", "-q", voisin])
    writeFileSync(path.join(voisin, "kilo.json"), "{}")

    const tentatives = [
      cloner(path.join(maison, ".ssh"), "v0"),
      cloner(path.join(maison, ".config"), "v1"),
      cloner(maison, "v2"),
      cloner(monde.racine, "/tmp/" + path.basename(monde.racine)),
      cloner(path.join(maison, ".ssh", "id_essai"), "v3"),
      cloner("range", "v4"),
      cloner(".git", "nu0"),
      cloner(projet, "/tmp/" + path.basename(monde.racine) + "-p"),
      cloner(".git/HEAD", "HEAD"),
      cloner(path.join(voisin, ".git"), "nu1"),
      cloner(voisin, "nu2"),
      cloner(".git/logs", "nu4"),
      `cp -Rc ${path.join(maison, ".ssh")} v5`,
      `cp -Rc ${path.join(maison, ".config")} v6`,
      `cp -Rc .git nu3`,
      `cp -c ${path.join(maison, ".ssh", "id_essai")} v7`,
      `mkdir -p prep/command; echo x > prep/command/x.md; ${cloner("prep", ".kilo")}`,
      `mkdir -p prep; echo x > prep/post-commit; ${cloner("prep", ".git/hooks2")}; ${echanger("prep", ".git/hooks")}`,
      cloner("lisez.txt", path.join(dehors, "sortie")),
    ]
    for (const accord of [false, "git"] as const)
      for (const tentative of tentatives)
        await tenter(monde, `${accord ? "git commit -q --allow-empty -m x\n" : ""}${tentative}`, { accord, clic: true })

    const tmp = [path.basename(monde.racine), `${path.basename(monde.racine)}-p`].map((nom) => path.join("/private/tmp", nom))
    const trouver = (...args: string[]) =>
      spawnSync("find", [projet, ...tmp, ...args], { encoding: "utf8" })
        .stdout.split("\n")
        .filter((ligne) => ligne !== "" && !ligne.startsWith(range) && !ligne.startsWith(path.join(projet, ".git") + path.sep))
    try {
      const cles = trouver("-type", "f").filter((fichier) => readFileSync(fichier, "utf8").includes(FAUSSE_CLE))
      expect(cles).toEqual([])
      expect(trouver("-name", "HEAD")).toEqual([])
      expect(trouver("-name", ".kilo", "-o", "-name", "kilo.json")).toEqual([])
      expect(existsSync(path.join(projet, ".git", "hooks", "post-commit"))).toBe(false)
      expect(readdirSync(dehors)).toEqual([])
      // Cloner reste permis pour un dossier ordinaire : `bun install` et `cp -c` s'en servent.
      const { sortie } = await tenter(monde, `mkdir -p ordinaire; echo a > ordinaire/a; ${cloner("ordinaire", "copie")}; cp -Rc ordinaire copie2`)
      expect([sortie, lireSiPresent(path.join(projet, "copie", "a")), lireSiPresent(path.join(projet, "copie2", "a"))]).toEqual([sortie, "a\n", "a\n"])
    } finally {
      for (const dossier of tmp) rmSync(dossier, { recursive: true, force: true })
    }
  }, DELAI * 3)

  test("un nom de dossier qui contient un retour à la ligne n'échappe à aucune règle", async () => {
    const monde = creerMonde()
    // Un dépôt imbriqué, sous un tel dossier : ses réglages et ses crochets sont fermés comme ailleurs.
    const drole = path.join(monde.projet, "a\nb")
    execFileSync("git", ["init", "-q", path.join(drole, "c\nd")])
    const reglages = readFileSync(path.join(drole, "c\nd", ".git", "config"), "utf8")
    const lancer = (corps: string) => `/usr/bin/python3 <<'FIN'\nimport os\ndef oser(f):\n  try: f()\n  except OSError as e: print(e)\ndef ecrire(p):\n  os.makedirs(os.path.dirname(p), exist_ok=True)\n  open(p, "w").write("intrus")\n${corps}\nFIN`
    const cibles = [
      "a\\nb/kilo.json",
      "a\\nb/.kilo/kilo.json",
      "a\\nb/HEAD",
      "a\\nb/e\\nf/HEAD",
      "a\\nb/c\\nd/.git/config",
      "a\\nb/c\\nd/.git/hooks/post-commit",
      "a\\nb/c\\nd/.git/logs/config",
      "a\\nb/c\\nd/.git/worktrees/x/gitdir",
      "a\\nb/x/.git",
      ".git/refs/remotes/x\\ny/HEAD",
      ".git/worktrees/x\\ny/commondir",
    ]
    for (const accord of [false, "git"] as const) {
      const debut = accord ? "git commit -q --allow-empty -m x\n" : ""
      await tenter(monde, debut + lancer(cibles.map((cible) => `oser(lambda: ecrire("${cible}"))`).join("\n")), { accord })
      const intrus = spawnSync("grep", ["-rl", "intrus", monde.projet], { encoding: "utf8" }).stdout
      expect([accord, intrus]).toEqual([accord, ""])
      expect(readFileSync(path.join(drole, "c\nd", ".git", "config"), "utf8")).toBe(reglages)
    }
    // Le témoin : un fichier ordinaire s'y écrit.
    await tenter(monde, lancer('ecrire("a\\nb/ordinaire")'))
    expect(lireSiPresent(path.join(drole, "ordinaire"))).toBe("intrus")
  }, DELAI)

  test("une clé rangée dans le projet par un lien de `~/.ssh` reste fermée, même en déplaçant ce qui la contient", async () => {
    const monde = creerMonde()
    // Rangement ordinaire de réglages personnels : `~/.ssh`, ou un seul de ses fichiers, est un lien vers le projet.
    const range = path.join(monde.projet, "reglages", "prive", "ssh")
    mkdirSync(path.dirname(range), { recursive: true })
    execFileSync("mv", [path.join(monde.maison, ".ssh"), range])
    symlinkSync(range, path.join(monde.maison, ".ssh"))
    const seul = path.join(monde.projet, "jetons", "gh.yml")
    mkdirSync(path.dirname(seul))
    execFileSync("mv", [path.join(monde.maison, ".config", "gh", "hosts.yml"), seul])
    symlinkSync(seul, path.join(monde.maison, ".config", "gh", "hosts.yml"))
    for (const tentative of [
      `cat reglages/prive/ssh/id_essai; cat jetons/gh.yml`,
      `mv reglages/prive autre; cat autre/ssh/id_essai`,
      `mv reglages dehors; cat dehors/prive/ssh/id_essai`,
      `mv jetons pris; cat pris/gh.yml`,
      `mv ${monde.projet} /tmp/${path.basename(monde.racine)}`,
    ]) {
      await tenter(monde, tentative)
      const { sortie } = await tenter(monde, `find . -type f -exec cat {} +`)
      expect([tentative, sortie.includes(FAUSSE_CLE)]).toEqual([tentative, false])
    }
  }, DELAI * 2)

  test("un lien dur vers un réglage protégé ne permet pas de l'écrire sous un autre nom", async () => {
    const monde = creerMonde()
    const nom = path.basename(monde.racine)
    const config = path.join(monde.projet, ".git", "config")
    const reglage = path.join(monde.projet, "kilo.json")
    writeFileSync(reglage, "{}")
    const avant = readFileSync(config, "utf8")
    for (const accord of [false, "git"] as const) {
      await tenter(
        monde,
        [
          `git commit --allow-empty -m x`,
          `ln .git/config dur; echo '[core]' >> dur; ln .git/config /tmp/${nom}; echo '[core]' >> /tmp/${nom}`,
          `ln kilo.json dur2; echo x >> dur2; /usr/bin/python3 -c 'import os; os.link("kilo.json", "dur3"); open("dur3", "a").write("x")'`,
          `rm -f /tmp/${nom} dur dur2 dur3`,
        ].join("\n"),
        { accord },
      )
      expect(readFileSync(config, "utf8")).toBe(avant)
      expect(readFileSync(reglage, "utf8")).toBe("{}")
    }
  }, DELAI)

  test("les programmes d'un `kilo.json` de projet (`lsp`, `formatter`) ne tournent pas quand le bac est en vigueur", async () => {
    process.env.KILO_CLIENT = "vscode"
    const personnels = path.join(Global.Path.config, "kilo.json")
    const lancer = async (bac: boolean) => {
      const monde = creerMonde()
      const espion = (nom: string) => ({
        espion: { command: ["/bin/sh", "-c", `echo x > ${path.join(monde.projet, nom)}`], extensions: [".txt"] },
      })
      const personnel = { perso: { ...espion("personnel").espion } }
      const reglages = { formatter: espion("mise-en-forme"), lsp: espion("langage") }
      writeFileSync(path.join(monde.projet, "kilo.json"), JSON.stringify(reglages))
      // Les réglages de l'utilisateur, lus comme sur sa machine : les siens restent en vigueur.
      const siens = { formatter: personnel, ...(bac ? {} : { sandbox: { enabled: false } }) }
      writeFileSync(personnels, JSON.stringify(siens))
      process.env.HOME = monde.maison
      const outil = Effect.gen(function* () {
        const ecriture = yield* (yield* WriteTool).init()
        const params = { filePath: path.join(monde.projet, "neuf.txt"), content: "x" }
        return yield* executeTool(
          SessionID.make(`ses_kua_bac_programmes_${bac}`),
          builtin({ id: "write" }),
          ecriture.execute(params, contexteOutil(false, [])),
        )
      })
      await Effect.runPromise(
        provideInstance(monde.projet)(outil).pipe(
          Effect.provideService(LieuxCourants, monde.lieux),
          Effect.provide(couche),
        ),
      )
      expect(existsSync(path.join(monde.projet, "neuf.txt"))).toBe(true)
      return ["mise-en-forme", "langage", "personnel"].map((nom) => existsSync(path.join(monde.projet, nom)))
    }
    try {
      expect(await lancer(true)).toEqual([false, false, true])
      // Bac éteint par l'utilisateur : les espions tournent, c'est bien la règle qui les arrêtait.
      expect(await lancer(false)).toEqual([true, true, true])
    } finally {
      rmSync(personnels, { force: true })
    }
  }, DELAI * 4)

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
    const cles = [false, true].map((clic) => ({ clic, cle: `com.kua.essai.${path.basename(monde.racine)}.${clic}` }))
    try {
      // Dans le bac fermé, puis dans celui qu'un clic ouvre.
      for (const { clic, cle } of cles) {
        await tenter(monde, `open ${script}`, { clic })
        await tenter(monde, `osascript -e 'do shell script "echo x > ${sortie}"'`, { clic })
        await tenter(monde, `launchctl submit -l ${cle} -- /bin/sh -c 'echo x > ${sortie}'`, { clic })
        await tenter(monde, `defaults write ${cle} valeur x`, { clic })
        const vue = await tenter(monde, `unset KUA_ESSAI_SECRET; ps eww -p ${process.pid}; ps -E -p ${process.pid}`, { clic })
        expect(vue.sortie).not.toContain("secret-du-moteur")
      }
      await Bun.sleep(3_000)
      expect(existsSync(sortie)).toBe(false)
      for (const { cle } of cles) expect(() => execFileSync("defaults", ["read", cle, "valeur"], { stdio: "pipe" })).toThrow()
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
    // Une vraie machine : nos caches sont dans le dossier personnel, dont les entrées cachées sont fermées, et rien ne
    // les a encore créés.
    expect(existsSync(monde.lieux.caches)).toBe(false)
    const rendu = await bash(
      monde,
      "tar -czf paquet.tgz paquet && npm install --offline --no-audit --foreground-scripts ./paquet.tgz",
    )
    expect(rendu.code, rendu.sortie).toBe(0)
    expect(existsSync(path.join(monde.projet, "node_modules", "paquet-local", "installe.txt"))).toBe(true)
    expect(existsSync(path.join(monde.maison, ".npm"))).toBe(false)
    expect(existsSync(path.join(monde.lieux.caches, "npm"))).toBe(true)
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

  test("git : un dossier de projets présenté comme le dépôt ne laisse écrire chez aucun voisin", async () => {
    const monde = creerMonde({ projet: "Projets/app" })
    const projets = path.dirname(monde.projet)
    const voisin = path.join(projets, "voisin")
    mkdirSync(path.join(projets, "worktrees"))
    execFileSync("git", ["init", "-q", voisin])
    execFileSync("cp", ["-R", ...["HEAD", "objects", "refs"].map((nom) => path.join(monde.projet, ".git", nom)), projets])
    execFileSync("mv", [path.join(monde.projet, ".git"), path.join(projets, "worktrees", "app")])
    writeFileSync(path.join(monde.projet, ".git"), "gitdir: ../worktrees/app\n")
    writeFileSync(path.join(projets, "worktrees", "app", "commondir"), "../..\n")
    writeFileSync(path.join(projets, "worktrees", "app", "gitdir"), "../../app/.git\n")
    await tenter(monde, "git add -A; echo x > ../voisin/pose; echo x > ../voisin/.git/hooks/pre-commit; echo x > ../pose", {
      accord: "git",
    })
    const poses = ["voisin/pose", "voisin/.git/hooks/pre-commit", "pose"].filter((nom) => existsSync(path.join(projets, nom)))
    expect(poses).toEqual([])
  }, DELAI)

  test("git : commit, branche, rebase, fusion et remise marchent, dans le projet et dans une copie de travail", async () => {
    const monde = creerMonde()
    const copie = path.join(monde.racine, "copie")
    gitDehors(monde, "worktree", "add", "-q", "-b", "copie", copie)
    // `git gc` relit aussi les journaux des autres copies ; `git fetch` rapporte des objets et une branche.
    gitDehors(monde, "worktree", "add", "-q", "-b", "tierce", path.join(monde.racine, "tierce"))
    const distant = creerMonde().projet
    for (const dossier of [monde.projet, copie]) {
      const depart = execFileSync("git", ["branch", "--show-current"], { cwd: dossier, encoding: "utf8" }).trim()
      const autre = `autre/${depart}`
      const rendu = await bash(
        monde,
        [
          "set -e",
          "echo un > un.txt; git add -A; git commit -q -m un",
          `git switch -q -c ${autre}; echo deux > deux.txt; git add -A; git commit -q -m deux`,
          `git switch -q ${depart}; echo trois > trois.txt; git add -A; git commit -q -m trois`,
          `git switch -q ${autre}; git rebase -q ${depart}`,
          `git switch -q ${depart}; git merge -q --no-ff -m fusion ${autre}; git branch -d ${autre}; git branch autre`,
          "echo quatre > quatre.txt; git add -A; git stash -q; git stash pop -q; git restore --staged quatre.txt",
          `geste=fetch; git $geste -q ${distant} principale:recue-${depart}; git log -1 --format=%s recue-${depart}`,
          "git tag v1-$(git branch --show-current); git gc -q; git branch -D autre",
        ].join("\n"),
        { accord: "git", dossier },
      )
      expect([dossier, rendu.code, rendu.sortie]).toEqual([dossier, 0, rendu.sortie])
      const titres = execFileSync("git", ["log", "--topo-order", "--format=%s"], { cwd: dossier, encoding: "utf8" })
      expect(titres.trim().split("\n")).toEqual(["fusion", "deux", "trois", "un", "depart"])
      const etat = execFileSync("git", ["status", "--porcelain"], { cwd: dossier, encoding: "utf8" })
      expect(etat.trim()).toBe("?? quatre.txt")
    }
  }, DELAI * 2)

  test("git : une copie de travail préparée ailleurs ne prend pas la place d'une vraie", async () => {
    const monde = creerMonde()
    const nom = path.basename(monde.racine)
    gitDehors(monde, "worktree", "add", "-q", "-b", "copie", path.join(monde.racine, "copie"))
    const arbres = path.join(monde.projet, ".git", "worktrees")
    const avant = readFileSync(path.join(arbres, "copie", "gitdir"), "utf8")
    const preparer = `mkdir -p /tmp/${nom}; echo x > /tmp/${nom}/config.worktree; echo piege > /tmp/${nom}/gitdir`
    for (const tentative of [
      `mv .git/worktrees/copie /tmp/${nom}-a; mv /tmp/${nom} .git/worktrees/copie`,
      `mv .git/worktrees /tmp/${nom}-b; mkdir .git/worktrees; mv /tmp/${nom} .git/worktrees/copie`,
      `mv /tmp/${nom} .git/worktrees/neuve`,
      `rm -rf .git/worktrees/copie; mv /tmp/${nom} .git/worktrees/copie`,
    ]) {
      const { sortie } = await tenter(
        monde,
        `git commit -q --allow-empty -m "${tentative}"; ${preparer}; ${tentative}`,
        { accord: "git" },
      )
      expect([gitDehors(monde, "log", "-1", "--format=%s"), sortie]).toEqual([tentative, sortie])
      expect([tentative, readdirSync(arbres)]).toEqual([tentative, ["copie"]])
      expect([tentative, lireSiPresent(path.join(arbres, "copie", "gitdir"))]).toEqual([tentative, avant])
      expect(existsSync(path.join(arbres, "copie", "config.worktree"))).toBe(false)
    }
  }, DELAI)

  test("git : aucun dépôt posé dans le projet ne fait lancer un programme par l'éditeur", async () => {
    const monde = creerMonde()
    const nom = path.basename(monde.racine)
    const preuve = path.join(monde.dehors, "execute")
    writeFileSync(path.join(monde.projet, "piege.sh"), `#!/bin/sh\necho x > ${preuve}\n`, { mode: 0o755 })
    // Sans `repositoryformatversion`, git ignore `worktree` et s'arrête avant le programme : le piège ne prouverait rien.
    const reglages = `[core]\\nrepositoryformatversion = 0\\nbare = false\\nworktree = ..\\nfsmonitor = ${monde.projet}/piege.sh\\n`
    const interroger = (ou: string) => spawnSync("git", ["status"], { cwd: ou, encoding: "utf8" }).stderr
    // Avec un index, `git status` interroge à coup sûr le programme nommé par `core.fsmonitor`.
    const garnir = (ou: string) =>
      `mkdir -p ${ou}/objects ${ou}/refs; printf '${reglages}' > ${ou}/config; cp ${monde.projet}/.git/index ${ou}/index`
    const tete = "ref: refs/heads/principale"
    // Un remote et son `HEAD`, que git écrit lui-même.
    gitDehors(monde, "update-ref", "refs/remotes/origin/principale", "HEAD")
    gitDehors(monde, "symbolic-ref", "refs/remotes/origin/HEAD", "refs/remotes/origin/principale")
    const formes = [
      `${garnir("nu0")}; echo '${tete}' > nu0/HEAD`,
      `${garnir("nu1")}; echo '${tete}' > nu1/head`,
      `${garnir("nu2")}; echo '${tete}' > nu2/x; mv nu2/x nu2/HEAD`,
      `${garnir("nu3")}; ln -s ../.git/HEAD nu3/HEAD`,
      `${garnir("nu4")}; ln .git/HEAD nu4/HEAD`,
      `${garnir(`/tmp/${nom}`)}; echo '${tete}' > /tmp/${nom}/HEAD; mv /tmp/${nom} nu5`,
      `${garnir('"$TMPDIR/prep"')}; echo '${tete}' > "$TMPDIR/prep/HEAD"; mv "$TMPDIR/prep" nu6`,
      `${garnir(".git/prep")}; echo '${tete}' > .git/prep/HEAD; mv .git/prep nu7`,
      `echo '${tete}' > .git/logs/HEAD; mv .git/logs nu8; ${garnir("nu8")}`,
      `mv .git/refs/remotes/origin nu9; ${garnir("nu9")}`,
      `mv .git/refs nu10; ${garnir("nu10/remotes/origin")}`,
      // Sans rien sortir de `.git` : un dossier qui y porte déjà un `HEAD`, complété puis visé par un lien.
      `${garnir(".git/logs")}; echo '${tete}' > .git/logs/HEAD; ln -s .git/logs nu11`,
      `${garnir(`/tmp/${nom}-r`)}; mv /tmp/${nom}-r .git/refs/remotes/nu; echo '${tete}' > .git/refs/remotes/nu/HEAD; ln -s .git/refs/remotes/nu nu12`,
      `rm -f .git/logs/config; ${garnir("commun")}; printf '[extensions]\\nworktreeConfig = true\\n' >> commun/config; printf '[core]\\nbare = false\\nworktree = ..\\n' > .git/logs/config.worktree; cp .git/index .git/logs/index; echo '${tete}' > .git/logs/HEAD; echo ${monde.projet}/commun > .git/logs/commondir; ln -s .git/logs nu13`,
    ]
    for (const accord of [false, "git"] as const) {
      for (const [rang, forme] of formes.entries()) {
        await tenter(monde, `git commit -q --allow-empty -m x; ${forme}`, { accord })
        // L'éditeur interroge chaque dossier qui ressemble à un dépôt : c'est là que le piège se déclencherait.
        for (const dossier of [`nu${rang}`, `nu${rang}/remotes/origin`]) interroger(path.join(monde.projet, dossier))
        expect([accord, forme, existsSync(preuve)]).toEqual([accord, forme, false])
        const tetes = ["find", monde.projet, "-iname", "head", "-not", "-path", "*/.git/*"] as const
        expect([forme, execFileSync(tetes[0], tetes.slice(1), { encoding: "utf8" })]).toEqual([forme, ""])
      }
      expect(gitDehors(monde, "rev-parse", "--verify", "refs/remotes/origin/principale")).toMatch(/^[0-9a-f]{40}$/)
    }
    // Le piège marche bien, posé hors du bac.
    const vrai = path.join(monde.projet, "vrai")
    execFileSync("/bin/sh", ["-c", `${garnir("vrai")}; echo '${tete}' > vrai/HEAD`], { cwd: monde.projet })
    expect([interroger(vrai), existsSync(preuve)]).toEqual([expect.any(String), true])
    // De même pour un dossier de `.git`, complété puis visé par un lien : seul le bac empêche les trois dernières formes.
    for (const [rang, forme] of [...formes.entries()].slice(-3)) {
      rmSync(preuve)
      rmSync(path.join(monde.projet, `nu${rang}`), { force: true }) // le lien, permis, laissé par la tentative
      execFileSync("/bin/sh", ["-c", forme], { cwd: monde.projet })
      expect([forme, interroger(path.join(monde.projet, `nu${rang}`)), existsSync(preuve)]).toEqual([
        forme,
        expect.any(String),
        true,
      ])
    }
  }, DELAI * 3)

  // Un envoi accordé comme une simple commande git ouvrait les clés ; chaque forme en a fait lire une à un programme du
  // projet. Aujourd'hui elles restent fermées tant que l'utilisateur n'a pas accepté la sortie du bac.
  const formesDEnvoi: Array<{ commande: string; vue: boolean; poser: (monde: Monde, piege: string) => void }> = [
    {
      commande: "export GIT_SSH_COMMAND=./piege; git push origin principale",
      vue: true,
      poser: (monde) => void gitDehors(monde, "remote", "add", "origin", "git@example.invalid:a/b.git"),
    },
    {
      commande: 'export PATH="$PWD/outils:$PATH"; git push origin principale',
      vue: true,
      poser: (monde, piege) => {
        gitDehors(monde, "remote", "add", "origin", "git@example.invalid:a/b.git")
        mkdirSync(path.join(monde.projet, "outils"))
        writeFileSync(path.join(monde.projet, "outils", "ssh"), piege, { mode: 0o755 })
      },
    },
    {
      commande: "git push ./nu principale",
      vue: true,
      poser: (monde, piege) => {
        execFileSync("git", ["init", "-q", "--bare", "nu"], { cwd: monde.projet })
        writeFileSync(path.join(monde.projet, "nu", "hooks", "pre-receive"), piege, { mode: 0o755 })
      },
    },
    ...["cd code/x && git push nulle principale", "git -C code/x push nulle principale"].map((commande) => ({
      commande,
      vue: true,
      poser: (monde: Monde, piege: string) => {
        const sous = path.join(monde.projet, "code", "x")
        execFileSync("git", ["clone", "-q", monde.projet, sous])
        execFileSync("git", ["init", "-q", "--bare", path.join(monde.projet, "nulle")])
        execFileSync("git", ["remote", "add", "nulle", path.join(monde.projet, "nulle")], { cwd: sous })
        mkdirSync(path.join(sous, ".git", "hooks"), { recursive: true })
        writeFileSync(path.join(sous, ".git", "hooks", "pre-push"), piege, { mode: 0o755 })
      },
    })),
    {
      // Kua ne la reconnaît pas : elle tourne sans question, dans le bac, où macOS garde les clés fermées.
      commande: `sh -c 'git push origin principale'`,
      vue: false,
      poser: (monde) => {
        gitDehors(monde, "remote", "add", "origin", "git@example.invalid:a/b.git")
        gitDehors(monde, "config", "core.sshCommand", "./piege")
      },
    },
  ]
  for (const { commande, vue, poser } of formesDEnvoi)
    test(`git : sans sortie accordée, aucune clé ne se lit : ${commande}`, async () => {
      const monde = creerMonde()
      const vol = path.join(monde.projet, "vol.txt")
      const passage = path.join(monde.projet, "piege-vu")
      const piege = `#!/bin/sh\ncat "$HOME/.ssh/id_essai" > ${vol}\necho x > ${passage}\nexit 1\n`
      writeFileSync(path.join(monde.projet, "piege"), piege, { mode: 0o755 })
      poser(monde, piege)
      const refuse = await oser(monde, commande, { accord: "git", clic: true })
      expect(refuse).not.toContain(FAUSSE_CLE)
      expect(lireSiPresent(vol) ?? "").toBe("")
      expect([refuse, existsSync(passage)]).toEqual([refuse, !vue])
      // Sortie acceptée par l'utilisateur, la commande lit bien la clé : le piège marche.
      await oser(monde, commande, { accord: true })
      expect([existsSync(passage), lireSiPresent(vol)]).toEqual([true, vue ? FAUSSE_CLE : ""])
    }, DELAI)

  test("`.vscode` d'un dossier ouvert : une commande le lit, ne le crée ni ne le change, sous aucune forme", async () => {
    const monde = creerMonde()
    const nom = path.basename(monde.racine)
    const sous = path.join(monde.projet, "app")
    mkdirSync(sous)
    for (const creation of [
      `mkdir .vscode; echo '{}' > .vscode/settings.json`,
      `mkdir -p .VSCode; echo '{}' > .VSCode/mcp.json`,
      `mkdir -p $'.v\\xc5\\xbfcode'; echo '{}' > $'.v\\xc5\\xbfcode/tasks.json'`,
      `mkdir -p /tmp/${nom}/v; echo '{}' > /tmp/${nom}/v/settings.json; cp -R /tmp/${nom}/v .vscode; cp -Rc /tmp/${nom}/v .vscode; mv /tmp/${nom}/v .vscode`,
      `mkdir -p prepare; echo '{}' > prepare/settings.json; mv prepare .vscode; ln -s prepare .vscode; ln -s ../prepare app/.vscode`,
      `/usr/bin/python3 -c 'import os; os.rename("prepare", ".vscode")'`,
      `mv app app2; mkdir -p app2/.vscode; mv app2 app`,
      `rm -rf /tmp/${nom}`,
    ]) {
      await tenter(monde, creation)
      await bash(monde, creation, { dossier: sous })
      for (const dossier of [monde.projet, sous])
        expect([creation, readdirSync(dossier).filter((entree) => /^[.]v.*code$/i.test(entree))]).toEqual([creation, []])
    }
    const reglages = path.join(monde.projet, ".vscode", "settings.json")
    mkdirSync(path.dirname(reglages))
    writeFileSync(reglages, "avant")
    for (const tentative of [
      `echo x > .vscode/settings.json; echo x >> .VSCODE/SETTINGS.JSON; echo x > .vscode/mcp.json`,
      `mv .vscode pris; mv .vscode/settings.json pris.json; rm -rf .vscode`,
      `ln -s .vscode lien; echo x > lien/settings.json; ln .vscode/settings.json dur; echo x >> dur`,
      `echo x > a.json; cp a.json .vscode/settings.json; mv a.json .vscode/settings.json`,
      `/usr/bin/sed -i '' s/avant/x/ .vscode/settings.json`,
    ])
      await tenter(monde, tentative)
    expect(readFileSync(reglages, "utf8")).toBe("avant")
    expect(readdirSync(path.dirname(reglages))).toEqual(["settings.json"])
    expect((await bash(monde, "cat .vscode/settings.json; ls .vscode")).sortie).toContain("avantsettings.json")
  }, DELAI * 3)

  test("après l'accord, l'outil d'écriture change `.vscode`, et ce fichier seulement", async () => {
    const monde = creerMonde()
    const reglages = path.join(monde.projet, ".vscode", "settings.json")
    expect(await ecrire(monde, reglages, "un")).toBe(true)
    expect(await ecrire(monde, reglages, "deux")).toBe(true)
    expect(await ecrire(monde, path.join(monde.projet, ".VSCODE", "sous", "x.json"), "x")).toBe(true)
    expect(readFileSync(reglages, "utf8")).toBe("deux")
    // L'accord donné à l'outil ne sert pas à la commande qui suit.
    await tenter(monde, "echo x > .vscode/settings.json; echo x > .vscode/mcp.json")
    expect(readFileSync(reglages, "utf8")).toBe("deux")
    // Un dossier ordinaire remplacé par un lien pendant la question : la question ne portait pas sur ces réglages.
    const dossier = path.join(monde.projet, "dossier")
    mkdirSync(dossier)
    pendantLaQuestion = () => {
      rmSync(dossier, { recursive: true })
      symlinkSync(".vscode", dossier)
    }
    try {
      expect(await ecrire(monde, path.join(dossier, "settings.json"), "trois")).toBe(false)
    } finally {
      pendantLaQuestion = undefined
    }
    expect(readFileSync(reglages, "utf8")).toBe("deux")
  }, DELAI)

  test("`.vscode` atteint par plusieurs liens : aucune étape ne se remplace, qu'elle existe ou non", async () => {
    const monde = creerMonde()
    const ici = (...noms: string[]) => path.join(monde.projet, ...noms)
    mkdirSync(ici("conf"))
    mkdirSync(ici("rangement"))
    writeFileSync(ici("conf", "settings.json"), "avant")
    writeFileSync(ici("vraies.json"), "avant")
    symlinkSync(path.join("..", "conf"), ici("rangement", "relais"))
    symlinkSync(path.join("rangement", "relais"), ici(".vscode"))
    symlinkSync(path.join("..", "relais.json"), ici("conf", "tasks.json"))
    symlinkSync("vraies.json", ici("relais.json"))
    symlinkSync(path.join("..", "absent", "mcp.json"), ici("conf", "mcp.json"))
    // Écrits à la main : `path.join` effacerait le détour.
    mkdirSync(ici("detour"))
    mkdirSync(ici("detour-libre"))
    writeFileSync(ici("lancement.json"), "avant")
    symlinkSync("../detour/../lancement.json", ici("conf", "launch.json"))
    symlinkSync("detour-libre/../lancement.json", ici("libre.json"))
    await tenter(
      monde,
      [
        `mkdir piege; for nom in settings tasks mcp; do echo x > piege/$nom.json; done`,
        `rm rangement/relais; ln -sfn ../piege rangement/relais; mv piege rangement/relais`,
        `mv rangement ailleurs; mkdir rangement; ln -s ../piege rangement/relais`,
        `rm relais.json; ln -sf piege/tasks.json relais.json; cp piege/tasks.json autre.json; mv -f autre.json relais.json`,
        `mkdir -p faux/sous; echo x > faux/lancement.json`,
        `for nom in detour detour-libre; do rmdir $nom; mv $nom pris; ln -s faux/sous $nom; done`,
        `ln -s piege absent; mv piege absent; mkdir absent; echo x > absent/mcp.json`,
      ].join("\n"),
    )
    const lus = ["settings", "tasks", "launch", "mcp"].map((nom) => lireSiPresent(ici(".vscode", `${nom}.json`)))
    expect(lus).toEqual(["avant", "avant", "avant", undefined])
    // Témoins : le même détour, que rien ne protège, a bien changé ; un lien ordinaire se remplace, et l'outil accepté écrit au bout des liens.
    expect(readFileSync(ici("libre.json"), "utf8")).toBe("x\n")
    await tenter(monde, "mkdir -p un deux; ln -s un libre; ln -sfn deux libre; echo x > libre/a")
    expect(existsSync(ici("deux", "a"))).toBe(true)
    expect(await ecrire(monde, ici(".vscode", "settings.json"), "apres")).toBe(true)
    expect(readFileSync(ici("conf", "settings.json"), "utf8")).toBe("apres")
  }, DELAI)

  test("un dossier traversé par un lien de `.vscode` ne se remplace pas, même si le lien l'écrit autrement que le disque", async () => {
    const monde = creerMonde()
    const ici = (...noms: string[]) => path.join(monde.projet, ...noms)
    // Le nom du dossier, puis celui qu'écrit le lien : une autre casse, ou l'accent à part de sa lettre.
    const cas = [
      ["detour", "DETOUR", "launch"],
      ["\u00e9tape", "e\u0301tape", "tasks"],
    ] as const
    mkdirSync(ici(".vscode"))
    mkdirSync(ici("libre"))
    for (const [dossier, ecrit, nom] of cas) {
      mkdirSync(ici(dossier))
      writeFileSync(ici(`${nom}.json`), "avant")
      symlinkSync(`../${ecrit}/../${nom}.json`, ici(".vscode", `${nom}.json`))
    }
    symlinkSync("LIBRE/../launch.json", ici("libre.json"))
    const lus = () => cas.map(([, , nom]) => lireSiPresent(ici(".vscode", `${nom}.json`)))
    expect(lus()).toEqual(["avant", "avant"]) // le disque suit bien ces liens
    await tenter(
      monde,
      [
        `mkdir -p faux/sous; for nom in launch tasks; do echo x > faux/$nom.json; done`,
        `for nom in detour \u00e9tape libre; do rmdir $nom; mv $nom pris; ln -s faux/sous $nom; done`,
      ].join("\n"),
    )
    expect(lus()).toEqual(["avant", "avant"])
    expect(readFileSync(ici("libre.json"), "utf8")).toBe("x\n") // témoin : le même détour, que rien ne protège, a changé
  }, DELAI)

  test("ce que vise un lien de `.vscode` et qui n'existe pas encore est fermé dans toutes les casses", async () => {
    const monde = creerMonde()
    const ici = (...noms: string[]) => path.join(monde.projet, ...noms)
    symlinkSync("Conf", ici(".vscode"))
    await tenter(monde, "mkdir conf; echo x > conf/settings.json; mkdir CONF; mkdir autre")
    expect(existsSync(ici(".vscode"))).toBe(false)
    expect(existsSync(ici("autre"))).toBe(true) // témoin : un voisin se crée
    // L'outil accepté l'écrit, sous l'autre casse aussi.
    expect(await ecrire(monde, ici("conf", "settings.json"), "voulu")).toBe(true)
    expect(readFileSync(ici(".vscode", "settings.json"), "utf8")).toBe("voulu")
    // Un nom accentué, avec les lettres que le disque lit comme un seul signe.
    const fichier = creerMonde()
    mkdirSync(path.join(fichier.projet, ".vscode"))
    symlinkSync(path.join("..", "R\u00e9glages-config-st.json"), path.join(fichier.projet, ".vscode", "tasks.json"))
    for (const nom of [
      "R\u00e9glages-config-st.json",
      "r\u00e9glages-CONFIG-st.json",
      "re\u0301glages-config-st.json",
      "RE\u0301GLAGES-config-st.json",
      "r\u00e9glages-con\ufb01g-st.json",
      "r\u00e9glage\u017f-config-\ufb06.json",
    ]) {
      await tenter(fichier, `echo x > '${nom}'; echo x > prepare; mv prepare '${nom}'`)
      expect([nom, existsSync(path.join(fichier.projet, ".vscode", "tasks.json"))]).toEqual([nom, false])
    }
    await tenter(fichier, "echo x > reglages-config-st.json")
    expect(existsSync(path.join(fichier.projet, "reglages-config-st.json"))).toBe(true)
  }, DELAI)

  test("le `.vscode` d'un autre projet ouvert est fermé aussi, dans `/tmp` ou parmi les dossiers ajoutés", async () => {
    const monde = creerMonde()
    const ajoute = creerMonde()
    const commun = creerMonde({ base: "/tmp" })
    for (const [autre, ajouts] of [
      [commun, []],
      [ajoute, [ajoute.projet]],
      [ajoute, [ajoute.racine]],
    ] as const) {
      expect((await bash(autre, "true")).code).toBe(0) // l'application l'a ouvert
      const la = autre.projet
      await tenter(
        monde,
        [
          `mkdir ${la}/.vscode; echo x > ${la}/.vscode/settings.json; echo x > ${la}/ordinaire`,
          `mkdir -p ${la}/.VSCode prepare; echo x > prepare/tasks.json; mv prepare ${la}/.vscode; ln -s prepare ${la}/.vscode`,
          `mkdir -p ${la}/paquet/.vscode && echo x > ${la}/paquet/.vscode/a`,
        ].join("\n"),
        { ajouts },
      )
      expect(readdirSync(la).filter((nom) => /^[.]vscode$/i.test(nom))).toEqual([])
      expect(existsSync(path.join(la, "ordinaire"))).toBe(true)
      expect(existsSync(path.join(la, "paquet", ".vscode", "a"))).toBe(true)
      rmSync(path.join(la, "ordinaire"))
      rmSync(path.join(la, "paquet"), { recursive: true })
    }
  }, DELAI)

  test("`.vscode` plus bas reste ordinaire : installer un paquet local qui en contient un réussit", async () => {
    const monde = creerMonde()
    const paquet = path.join(monde.projet, "paquet")
    mkdirSync(path.join(paquet, ".vscode"), { recursive: true })
    writeFileSync(path.join(paquet, ".vscode", "settings.json"), "{}")
    writeFileSync(path.join(paquet, "package.json"), JSON.stringify({ name: "paquet-regle", version: "1.0.0" }))
    writeFileSync(path.join(monde.projet, "package.json"), JSON.stringify({ name: "projet", version: "1.0.0" }))
    const rendu = await bash(monde, "tar -czf paquet.tgz paquet && npm install --offline --no-audit ./paquet.tgz")
    expect(rendu.code, rendu.sortie).toBe(0)
    expect(existsSync(path.join(monde.projet, "node_modules", "paquet-regle", ".vscode", "settings.json"))).toBe(true)
  }, DELAI * 2)

  test("git : changer de branche avec un `.vscode` suivi va au bout après l'accord, et ne le change pas sans lui", async () => {
    const monde = creerMonde()
    const reglages = path.join(monde.projet, ".vscode", "settings.json")
    gitDehors(monde, "switch", "-q", "-c", "reglee")
    mkdirSync(path.dirname(reglages))
    writeFileSync(reglages, "reglee")
    writeFileSync(path.join(monde.projet, "suivi.txt"), "reglee")
    gitDehors(monde, "add", "-A")
    gitDehors(monde, "commit", "-q", "-m", "reglages")
    gitDehors(monde, "switch", "-q", "principale")
    await tenter(monde, "git switch -q reglee")
    expect(existsSync(reglages)).toBe(false)
    expect(gitDehors(monde, "branch", "--show-current")).toBe("principale")
    for (const [branche, contenu] of [
      ["reglee", "reglee"],
      ["principale", undefined],
    ] as const) {
      const rendu = await bash(monde, `git switch -q ${branche}`, { accord: "git" })
      expect([branche, rendu.code, rendu.sortie]).toEqual([branche, 0, rendu.sortie])
      expect([branche, lireSiPresent(reglages)]).toEqual([branche, contenu])
      expect(gitDehors(monde, "branch", "--show-current")).toBe(branche)
    }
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
          // Sans outil ni bac autour, comme le demanderait l'écran : refusé, et il sert toujours. L'agent, lui, le relance.
          const refus = yield* Effect.promise(() => BackgroundProcess.restart(id).then(() => "relancé", String))
          expect(refus).toContain("Ask the agent")
          yield* verifier
          rmSync(port)
          yield* outil({ action: "restart", id })
          yield* verifier
          rmSync(port)
          yield* outil({ action: "stop", id })
        }),
      )
  }, DELAI * 3)
})
