// kua_change: sans clic, le bac fermé (M12c-a) : une commande que personne n'a acceptée d'un clic ne lit pas le dossier
// personnel et n'a que les variables ordinaires.
//
// La couture : la chaîne entière du moteur (decor-session.ts), avec un faux système : chaque commande est notée au moment
// de partir, avec le bac et les variables qu'elle aurait, puis lancée sans bac. Le vrai bac : sans-accord-reel.test.ts.
import { afterAll, afterEach, beforeAll, describe, expect, spyOn, test } from "bun:test"
import { existsSync, mkdirSync, realpathSync, renameSync, symlinkSync, writeFileSync } from "node:fs"
import path from "node:path"
import { Cause, Effect, Exit, Fiber, Layer } from "effect"
import { ChildProcessSpawner, make as faireUnLanceur } from "effect/unstable/process/ChildProcessSpawner"
import { AppNodeBuilder } from "@opencode-ai/core/effect/app-node-builder"
import { CrossSpawnSpawner } from "@opencode-ai/core/cross-spawn-spawner"
import { Global } from "@opencode-ai/core/global"
import * as Bac from "@kilocode/sandbox"
import { current, illisible, unrestricted, type Profile } from "@kilocode/sandbox"
import { profilDuProjet } from "@/kilocode/sandbox/policy"
import { consignesDeLArrierePlan, consignesDuShell } from "@/kua/bac-consignes"
import { Permission } from "@/permission"
import { SessionID } from "@/session/schema"
import { disposeAllInstances } from "../fixture/fixture"
import { applique, contexte, creerMonde, detruireMondes, ecrit, type Monde } from "./decor-bac"
import { enAttente, lancer, scene, type Options } from "./decor-session"

const DELAI = 60_000
const HOME_REEL = process.env.HOME
const JETON = "ESSAI_JETON"
const RAISON = "Il me faut ton jeton npm pour ce paquet."
const COMMANDE = "echo bonjour"
/** Comme l'application sur Mac : bac allumé, réseau ouvert. */
const REGLAGES = { sandbox: { enabled: true, network: "allow" } } as const

type Demande = Permission.Request
type Reponse = Omit<Permission.ReplyInput, "requestID">
const CLIC: Reponse = { reply: "once", interactive: true }

interface Depart {
  readonly bac: Profile | undefined
  readonly env: Record<string, string | undefined>
}

const departs: Depart[] = []
let systeme: { mockRestore(): void }

/** Note chaque commande au moment où elle part, puis la lance sans bac : aucun système d'ici ne sait tenir celui d'un Mac. */
const lanceur = Layer.effect(
  ChildProcessSpawner,
  Effect.gen(function* () {
    const vrai = yield* ChildProcessSpawner
    return faireUnLanceur((commande) =>
      Effect.gen(function* () {
        const bac = yield* current
        const donnees = commande._tag === "StandardCommand" ? commande.options.env : undefined
        const env: Record<string, string | undefined> = { ...donnees, ...bac?.environment?.set }
        for (const nom of bac?.environment?.deny ?? []) delete env[nom]
        departs.push({ bac, env })
        return yield* unrestricted(vrai.spawn(commande))
      }),
    )
  }),
).pipe(Layer.provide(AppNodeBuilder.build(CrossSpawnSpawner.node)))

beforeAll(() => {
  process.env[JETON] = "jeton-invente"
  systeme = spyOn(Bac, "backendSupport").mockReturnValue({ available: true })
})
afterEach(() => {
  departs.length = 0
  detruireMondes()
})
afterAll(async () => {
  systeme.mockRestore()
  delete process.env[JETON]
  process.env.HOME = HOME_REEL
  await disposeAllInstances()
})

/** Un monde dont le dossier personnel a des réglages, des documents et des accès. */
function decor(options?: Parameters<typeof creerMonde>[0]): Monde {
  const monde = creerMonde(options)
  for (const nom of ["Documents/ouvert", "Documents/autre", ".kua", ".kilo", ".claude/skills/dessin", ".claude/skills/autre"])
    mkdirSync(path.join(monde.maison, nom), { recursive: true })
  for (const nom of [
    ".zshrc",
    "Documents/ouvert/a.txt",
    "Documents/autre/b.txt",
    ".kilo/a.json",
    ".claude/settings.json",
    ".claude/skills/dessin/SKILL.md",
    ".claude/skills/dessin/tracer.sh",
    ".claude/skills/autre/SKILL.md",
    ".claude/skills/autre/autre.sh",
  ])
    writeFileSync(path.join(monde.maison, nom), "echo contenu\n")
  return monde
}

interface Issue {
  readonly demandes: Demande[]
  /** Ce que l'outil a rendu, ou la raison de son refus. */
  readonly texte: string
  readonly departs: Depart[]
}

/** Un appel de `bash` par le modèle ; `repondre` dit, à chaque question, les réponses qui arrivent, dans l'ordre. */
const appeler = Effect.fn(function* (
  bash: Parameters<typeof lancer>[0],
  appel: Record<string, string>,
  repondre: (demande: Demande) => readonly Reponse[] = () => [],
) {
  const permission = yield* Permission.Service
  const demandes: Demande[] = []
  const avant = departs.length
  const ecran = yield* Effect.forkChild(
    Effect.gen(function* () {
      while (true) {
        for (const demande of yield* permission.list()) {
          if (demandes.some(({ id }) => id === demande.id)) continue
          demandes.push(demande)
          const reponses = repondre(demande)
          if (reponses.length === 0) return yield* Effect.die(new Error(`question inattendue : ${demande.permission}`))
          for (const reponse of reponses) yield* permission.reply({ requestID: demande.id, ...reponse })
        }
        yield* Effect.sleep("10 millis")
      }
    }),
  )
  const issue = yield* Effect.raceFirst(
    lancer(bash, `appel-${avant}-${Math.random()}`, { description: "essai", ...appel }).pipe(Effect.exit),
    Fiber.join(ecran),
  )
  yield* Fiber.interrupt(ecran)
  const rendu = Exit.isSuccess(issue) ? issue.value : undefined
  const texte = Exit.isFailure(issue)
    ? `refus : ${String(Cause.squash(issue.cause))} ${causeDe(Cause.squash(issue.cause))}`
    : typeof rendu === "object" && rendu !== null && "output" in rendu
      ? String(rendu.output)
      : JSON.stringify(rendu)
  return { demandes, texte, departs: departs.slice(avant) } satisfies Issue
})

/** `Effect.tryPromise` range l'erreur de l'outil dans la sienne. */
const causeDe = (erreur: unknown) => (erreur instanceof Error && erreur.cause ? String(erreur.cause) : "")

let rang = 0
/** Une conversation neuve, un seul appel. */
function jouer(
  monde: Monde,
  appel: Record<string, string>,
  repondre?: (demande: Demande) => readonly Reponse[],
  options: Options = {},
) {
  return scene(monde, `sans_accord_${rang++}`, (bash) => appeler(bash, appel, repondre), {
    reglages: REGLAGES,
    lanceur,
    ...options,
  })
}

const chezLui = (monde: Monde, nom: string) => path.join(monde.maison, nom)

/** Ce que cette commande aurait pu lire. */
function lisible({ bac }: Depart, cible: string) {
  if (!bac) throw new Error("la commande est partie sans bac")
  return !illisible(bac, realpathSync.native(cible))
}

/** La commande est partie une fois ; vrai si le dossier personnel et la variable de l'utilisateur lui étaient ouverts. */
function ouverte(monde: Monde, issue: Issue): boolean {
  expect(issue.departs, issue.texte).toHaveLength(1)
  const depart = issue.departs[0]!
  const vus = [
    lisible(depart, chezLui(monde, ".npmrc")),
    lisible(depart, chezLui(monde, ".zshrc")),
    depart.env[JETON] !== undefined,
  ]
  expect(new Set(vus).size, `à moitié ouverte : ${vus}`).toBe(1)
  // Dans tous les cas, le projet se lit et une clé ne se lit pas.
  expect(lisible(depart, path.join(monde.projet, "lisez.txt"))).toBe(true)
  expect(lisible(depart, chezLui(monde, ".ssh/id_essai"))).toBe(false)
  return vus[0]!
}

const DEMANDER = { "*": "allow", bash: "ask" } as const

describe("kua sans accord", () => {
  test("sans carte, le dossier personnel et les variables de l'utilisateur sont hors d'atteinte ; après un clic, ouverts", async () => {
    const monde = decor()
    const sans = await jouer(monde, { command: COMMANDE })
    expect(sans.demandes).toEqual([])
    expect(sans.texte).toContain("bonjour")
    expect(ouverte(monde, sans)).toBe(false)
    expect(sans.departs[0]!.env["PATH"]).toBe(process.env.PATH)
    expect(sans.departs[0]!.env["HOME"]).toBe(monde.maison)
    const avec = await jouer(monde, { command: COMMANDE }, () => [CLIC], { permission: DEMANDER })
    expect(avec.demandes.map(({ permission }) => permission)).toEqual(["bash"])
    expect(ouverte(monde, avec)).toBe(true)
  }, DELAI)

  test("ni un réglage, ni un préréglage, ni une réponse sans clic n'ouvrent quoi que ce soit", async () => {
    const monde = decor()
    for (const [cas, permission, reponses] of [
      ["bash: allow", { bash: "allow" }, []],
      ["tout permis", { "*": "allow" }, []],
      ["préréglage", { "*": "ask", bash: { "*": "ask", "echo *": "allow" } }, []],
      ["réponse automatique", DEMANDER, [{ reply: "once" }]],
      ["réponse automatique dite telle", DEMANDER, [{ reply: "once", interactive: false }]],
      ["« toujours » automatique", DEMANDER, [{ reply: "always" }]],
    ] as const) {
      const issue = await jouer(monde, { command: COMMANDE }, () => reponses, { permission })
      expect([cas, issue.demandes.length]).toEqual([cas, reponses.length])
      expect([cas, ouverte(monde, issue)]).toEqual([cas, false])
    }
  }, DELAI)

  test("« toujours » n'ouvre que la commande cliquée ; la même, ensuite, repart fermée", async () => {
    const monde = decor()
    const [cliquee, suivante] = await scene(
      monde,
      "toujours",
      (bash) =>
        Effect.gen(function* () {
          const cliquee = yield* appeler(bash, { command: COMMANDE }, () => [{ reply: "always", interactive: true }])
          return [cliquee, yield* appeler(bash, { command: COMMANDE })] as const
        }),
      { reglages: REGLAGES, lanceur, permission: DEMANDER },
    )
    expect(ouverte(monde, cliquee)).toBe(true)
    expect(suivante.demandes).toEqual([])
    expect(ouverte(monde, suivante)).toBe(false)
  }, DELAI)

  test("la question levée par « tout autoriser », ou par le « toujours » d'une autre, n'est pas un clic", async () => {
    for (const cas of ["tout autoriser", "toujours d'une autre"]) {
      const monde = decor()
      await scene(
        monde,
        cas === "tout autoriser" ? "levee_tout" : "levee_autre",
        (bash) =>
          Effect.gen(function* () {
            const permission = yield* Permission.Service
            const appels = cas === "tout autoriser" ? 1 : 2
            yield* Effect.all(
              [
                ...Array.from({ length: appels }, (_, n) =>
                  lancer(bash, `levee-${n}`, { command: `echo appel-${n}`, description: "essai" }),
                ),
                Effect.gen(function* () {
                  const demandes = yield* enAttente(appels)
                  if (appels === 1) return yield* permission.allowEverything({ enable: true, requestID: demandes[0]!.id })
                  yield* permission.reply({ requestID: demandes[0]!.id, reply: "always", interactive: true })
                }),
              ],
              { concurrency: "unbounded" },
            )
          }),
        { reglages: REGLAGES, lanceur, permission: DEMANDER },
      )
      const vus = departs.splice(0).map((depart) => ouverte(monde, { demandes: [], texte: "", departs: [depart] }))
      expect([cas, vus.sort()]).toEqual([cas, cas === "tout autoriser" ? [false] : [false, true]])
    }
  }, DELAI)

  test("une commande composée, dont une partie seulement est permise d'origine : fermée sans clic, ouverte d'un clic", async () => {
    const monde = decor()
    const permission = { "*": "allow", bash: { "*": "ask", "ls *": "allow", pwd: "allow" } } as const
    const command = `ls . && ${COMMANDE}`
    expect(ouverte(monde, await jouer(monde, { command: "ls . && pwd" }, undefined, { permission }))).toBe(false)
    expect(ouverte(monde, await jouer(monde, { command }, () => [{ reply: "once" }], { permission }))).toBe(false)
    expect(ouverte(monde, await jouer(monde, { command }, () => [CLIC], { permission }))).toBe(true)
  }, DELAI)

  test("un sous-agent suit la même règle", async () => {
    const monde = decor()
    const parent = SessionID.make("ses_kua_bac_parent")
    expect(ouverte(monde, await jouer(monde, { command: COMMANDE }, undefined, { parent }))).toBe(false)
    const cliquee = await jouer(monde, { command: COMMANDE }, () => [CLIC], { parent, permission: DEMANDER })
    expect(ouverte(monde, cliquee)).toBe(true)
  }, DELAI)

  test("un clic sur la seule carte du dossier extérieur ouvre la commande", async () => {
    const monde = decor()
    const appel = { command: `cat ${chezLui(monde, "Documents/autre/b.txt")}` }
    const permission = { "*": "allow", external_directory: "ask" } as const
    const cliquee = await jouer(monde, appel, () => [CLIC], { permission })
    expect(cliquee.demandes.map((demande) => demande.permission)).toEqual(["external_directory"])
    expect(ouverte(monde, cliquee)).toBe(true)
    // La même réponse, sans clic, n'ouvre pas même le dossier.
    const automatique = await jouer(monde, appel, () => [{ reply: "once" }], { permission })
    expect(ouverte(monde, automatique)).toBe(false)
    expect(lisible(automatique.departs[0]!, chezLui(monde, "Documents/autre/b.txt"))).toBe(false)
  }, DELAI)

  test("un dossier extérieur permis par une règle s'ouvre seul, jamais le dossier personnel ni les réglages de Kua", async () => {
    const monde = decor()
    symlinkSync(chezLui(monde, "Documents/autre"), chezLui(monde, "Documents/lien"))
    const [ouvert, autre, reglage] = ["Documents/ouvert/a.txt", "Documents/autre/b.txt", ".kilo/a.json"].map((nom) =>
      chezLui(monde, nom),
    ) as [string, string, string] // as : trois noms, trois chemins
    const regle = { "*": "allow", external_directory: { "*": "ask", [`${path.dirname(ouvert)}/*`]: "allow" } } as const
    const nommee = await jouer(monde, { command: `cat ${ouvert}` }, undefined, { permission: regle })
    expect(ouverte(monde, nommee)).toBe(false)
    expect([ouvert, autre].map((cible) => lisible(nommee.departs[0]!, cible))).toEqual([true, false])
    // Le dossier permis, que la commande ne nomme pas, reste fermé.
    const muette = await jouer(monde, { command: COMMANDE }, undefined, { permission: regle })
    expect(lisible(muette.departs[0]!, ouvert)).toBe(false)
    // Permettre tout dossier extérieur, ou tout court, n'ouvre pas davantage que ce qui est nommé.
    const large = { "*": "allow", external_directory: "allow" } as const
    for (const nom of [chezLui(monde, ".npmrc"), reglage, chezLui(monde, "Documents/lien/b.txt"), "/"]) {
      const issue = await jouer(monde, { command: `ls ${nom}` }, undefined, { permission: large })
      expect([nom, ouverte(monde, issue)]).toEqual([nom, false])
      expect([nom, lisible(issue.departs[0]!, reglage), lisible(issue.departs[0]!, autre)]).toEqual([nom, false, false])
    }
    const deux = await jouer(monde, { command: `cat ${ouvert} ${autre}` }, undefined, { permission: large })
    expect([ouvert, autre].map((cible) => lisible(deux.departs[0]!, cible))).toEqual([true, true])
    const yolo = await jouer(monde, { command: `cat ${ouvert}` }, undefined, { permission: { "*": "allow" } })
    expect(lisible(yolo.departs[0]!, ouvert)).toBe(false)
  }, DELAI)

  test("la suite d'une longue sortie et la compétence nommées se lisent sans carte, elles seules", async () => {
    const base = decor()
    // Comme chez l'utilisateur : les données du moteur sont dans son dossier personnel.
    const donnees = realpathSync.native(path.dirname(path.dirname(Global.Path.data)))
    const monde: Monde = { ...base, lieux: { ...base.lieux, maisons: [base.maison, donnees] } }
    const sorties = path.join(Global.Path.data, "tool-output")
    mkdirSync(sorties, { recursive: true })
    const [suite, voisine, reglages] = [
      path.join(sorties, "tool_essai"),
      path.join(sorties, "tool_voisin"),
      path.join(Global.Path.data, "essai.json"),
    ] as [string, string, string] // as : trois places
    for (const place of [suite, voisine, reglages]) writeFileSync(place, "suite\n")
    const permission = { "*": "allow", external_directory: "allow" } as const
    const suivie = await jouer(monde, { command: `tail -n 3 ${suite}` }, undefined, { permission })
    expect(ouverte(monde, suivie)).toBe(false)
    expect([suite, voisine, reglages].map((place) => lisible(suivie.departs[0]!, place))).toEqual([true, false, false])

    const [tracer, autre, profil] = [
      ".claude/skills/dessin/tracer.sh",
      ".claude/skills/autre/autre.sh",
      ".claude/settings.json",
    ].map((nom) => chezLui(monde, nom)) as [string, string, string] // as : trois noms
    for (const ecriture of [tracer, "~/.claude/skills/dessin/tracer.sh", '"$HOME/.claude/skills/dessin/tracer.sh"']) {
      const { departs } = await jouer(monde, { command: `sh ${ecriture}` }, undefined, { permission })
      const vus = [tracer, autre, profil].map((place) => lisible(departs[0]!, place))
      expect([ecriture, vus]).toEqual([ecriture, [true, false, false]])
    }
  }, DELAI)

  test("un lien qu'une commande a pu poser n'ouvre rien, ni à une commande ni à un programme du projet ; celui de l'utilisateur, si", async () => {
    const monde = decor({ projet: "maison/.claude/skills" })
    const cible = chezLui(monde, "Documents/autre/b.txt")
    writeFileSync(path.join(path.dirname(cible), "SKILL.md"), "# Visé\n")
    symlinkSync(path.dirname(cible), path.join(monde.projet, "pose"))
    const detournee = await jouer(monde, { command: "cat ~/.claude/skills/pose/b.txt" })
    expect(lisible(detournee.departs[0]!, cible)).toBe(false)

    const autre = decor()
    const prive = chezLui(autre, "Documents/autre/b.txt")
    writeFileSync(path.join(path.dirname(prive), "SKILL.md"), "# Range\n")
    symlinkSync(path.dirname(prive), chezLui(autre, ".claude/skills/range"))
    const rangee = await jouer(autre, { command: "cat ~/.claude/skills/range/b.txt" })
    expect(lisible(rangee.departs[0]!, prive)).toBe(true)
    // Un paquet téléchargé peut porter un lien, ou en être un : seul un dossier de compétence s'ouvre, où qu'il soit rangé.
    const paquet = decor()
    mkdirSync(chezLui(paquet, ".agents"))
    symlinkSync("../Documents", chezLui(paquet, ".agents/skills"))
    symlinkSync("../../Documents", chezLui(paquet, ".claude/skills/collection"))
    mkdirSync(chezLui(paquet, "Documents/croquis"))
    for (const nom of ["SKILL.md", "c.txt"]) writeFileSync(chezLui(paquet, `Documents/croquis/${nom}`), "croquis\n")
    for (const place of ["~/.agents/skills", "~/.claude/skills/collection"])
      for (const [nom, attendu] of [["autre/b.txt", [false, false]], ["croquis/c.txt", [false, true]]] as const) {
        const { departs } = await jouer(paquet, { command: `cat ${place}/${nom}` })
        const vus = ["autre/b.txt", "croquis/c.txt"].map((vu) => lisible(departs[0]!, chezLui(paquet, `Documents/${vu}`)))
        expect([place, nom, vus]).toEqual([place, nom, [...attendu]])
      }

    // Un dossier d'outils : relié au projet, où une commande a remplacé ce vers quoi il mène.
    const outils = decor()
    const vise = chezLui(outils, "Documents/autre/b.txt")
    mkdirSync(chezLui(outils, ".local"))
    symlinkSync(path.join(outils.projet, "bin"), chezLui(outils, ".local/bin"))
    symlinkSync(path.dirname(vise), path.join(outils.projet, "bin"))
    const issue = await jouer(outils, { command: COMMANDE })
    expect(lisible(issue.departs[0]!, vise)).toBe(false)
    const serveur = await applique(profilDuProjet(contexte(outils.projet), REGLAGES, outils.lieux))
    expect(lisible({ bac: serveur, env: {} }, vise)).toBe(false)
  }, DELAI)

  test("réseau coupé pour la conversation : coupé sans clic comme après un clic", async () => {
    const monde = decor()
    const reglages = { sandbox: { enabled: true, network: "deny" } } as const
    const sans = await jouer(monde, { command: COMMANDE }, undefined, { reglages })
    const avec = await jouer(monde, { command: COMMANDE }, () => [CLIC], { reglages, permission: DEMANDER })
    expect([ouverte(monde, sans), ouverte(monde, avec)]).toEqual([false, true])
    for (const { departs } of [sans, avec]) expect(departs[0]!.bac?.network.mode).toBe("deny")
  }, DELAI)

  test("demander les fichiers personnels : une carte, à chaque fois, qu'un clic seul accepte ; `.git` reste fermé", async () => {
    const monde = decor()
    const appel = { command: COMMANDE, personal_files: RAISON }
    const [premiere, seconde] = await scene(
      monde,
      "fichiers",
      (bash) =>
        Effect.gen(function* () {
          // Une réponse automatique est ignorée : la question attend encore quand le clic arrive.
          const reponses = [{ reply: "always" }, { reply: "always", interactive: true }] as const
          const premiere = yield* appeler(bash, appel, () => reponses)
          return [premiere, yield* appeler(bash, appel, () => [CLIC])] as const
        }),
      { reglages: REGLAGES, lanceur },
    )
    for (const issue of [premiere, seconde]) {
      expect(issue.demandes).toHaveLength(1)
      const { permission, always, metadata } = issue.demandes[0]!
      expect({ permission, always }).toEqual({ permission: "bash", always: [] })
      expect(metadata).toMatchObject({
        command: appel.command,
        sandboxEscalation: true,
      })
      expect(metadata["fichiersPersonnels"]).toEqual({ raison: RAISON })
      expect(ouverte(monde, issue)).toBe(true)
      expect(ecrit(issue.departs[0]!.bac!, path.join(monde.projet, ".git", "description"))).toBe(false)
      expect(ecrit(issue.departs[0]!.bac!, path.join(monde.projet, "a.txt"))).toBe(true)
    }
    // Ailleurs que dans le projet ouvert, la carte dit où.
    const sous = path.join(monde.projet, "sous")
    mkdirSync(sous)
    const ailleurs = await jouer(monde, { ...appel, workdir: sous }, () => [CLIC])
    expect(ailleurs.demandes[0]!.metadata["fichiersPersonnels"]).toEqual({ raison: RAISON, dossier: sous })
  }, DELAI)

  test("demander les fichiers personnels : refusés ou interdits, rien ne tourne ; une question de plus large suffit", async () => {
    const monde = decor()
    const appel = { command: "echo x > temoin", personal_files: RAISON }
    const refusee = await jouer(monde, appel, () => [{ reply: "reject", interactive: true }])
    expect([refusee.demandes.length, refusee.departs.length]).toEqual([1, 0])
    const interdite = await jouer(monde, appel, undefined, { permission: { "*": "allow", bash: "deny" } })
    expect([interdite.demandes.length, interdite.departs.length]).toEqual([0, 0])
    expect(existsSync(path.join(monde.projet, "temoin"))).toBe(false)
    // La carte du dossier extérieur, déjà acceptée d'un clic, vaut pour la commande entière.
    const dossier = await jouer(
      monde,
      { command: `cat ${chezLui(monde, ".zshrc")}`, personal_files: RAISON },
      () => [CLIC],
      { permission: { "*": "allow", external_directory: "ask" } },
    )
    expect(dossier.demandes.map(({ permission }) => permission)).toEqual(["external_directory"])
    expect(ouverte(monde, dossier)).toBe(true)
    // Sortir du bac, ou écrire dans `.git`, se demande déjà d'une carte qu'un clic seul accepte.
    const sortie = await jouer(monde, { ...appel, outside_sandbox: "Docker." }, () => [CLIC])
    expect(sortie.demandes.map(({ permission }) => permission)).toEqual(["sandbox_escalation"])
    expect(sortie.departs.map(({ bac }) => bac)).toEqual([undefined])
    const git = await jouer(monde, { command: "git commit -q --allow-empty -m x", personal_files: RAISON }, () => [CLIC])
    expect(git.demandes.map(({ permission }) => permission)).toEqual(["sandbox_escalation"])
    expect(ouverte(monde, git)).toBe(true)
  }, DELAI)

  test("un bac fermé qui ne se prépare pas : rien ne tourne, la raison est dite, et l'agent continue", async () => {
    const monde = decor()
    const range = `${monde.projet}-range`
    const permission = { "*": "allow", bash: { "*": "ask", "echo suite*": "allow" } } as const
    const [perdue, suite] = await scene(
      monde,
      "panne",
      (bash) =>
        Effect.gen(function* () {
          // Pendant la question, le dossier du projet est remplacé par un lien : le bac ne peut plus dire ce qu'il ouvre.
          const perdue = yield* appeler(bash, { command: "echo x > temoin" }, () => {
            renameSync(monde.projet, range)
            symlinkSync(monde.dehors, monde.projet)
            return [{ reply: "once" }]
          })
          renameSync(monde.projet, `${monde.projet}-lien`)
          renameSync(range, monde.projet)
          return [perdue, yield* appeler(bash, { command: "echo suite" })] as const
        }),
      { reglages: REGLAGES, lanceur, permission },
    )
    expect(perdue.departs).toEqual([])
    expect(perdue.texte).toContain("This command was not run")
    expect(perdue.texte).toContain("no longer leads to the same place")
    expect([existsSync(path.join(monde.dehors, "temoin")), existsSync(path.join(monde.projet, "temoin"))]).toEqual([false, false])
    expect(suite.texte).toContain("suite")
    expect(ouverte(monde, suite)).toBe(false)
  }, DELAI)

  test("protection éteinte, hors Mac ou hors de l'application : rien ne change", async () => {
    const monde = decor()
    const eteinte = await jouer(monde, { command: COMMANDE }, undefined, { reglages: { sandbox: { enabled: false } } })
    expect(eteinte.departs.map(({ bac, env }) => [bac, env[JETON] !== undefined])).toEqual([[undefined, true]])
    for (const lieux of [
      { ...monde.lieux, plateforme: "linux" },
      { ...monde.lieux, client: "cli" },
    ] as const) {
      const { departs, demandes } = await jouer({ ...monde, lieux }, { command: COMMANDE, personal_files: RAISON })
      expect(demandes).toEqual([])
      expect(departs).toHaveLength(1)
      expect(departs[0]!.bac?.filesystem.kua).toBeUndefined()
      expect(departs[0]!.env[JETON]).toBeDefined()
      expect(lisible(departs[0]!, chezLui(monde, ".npmrc"))).toBe(true)
    }
  }, DELAI)

  test("un échec dont la fermeture peut être la cause le dit, et comment demander ; un autre échec non", async () => {
    const monde = decor()
    const echouer = (texte: string, code = 1) => ({ command: `echo '${texte}'; exit ${code}` })
    const dit = async (appel: Record<string, string>, ...reste: [((d: Demande) => readonly Reponse[])?, Options?]) =>
      (await jouer(monde, appel, ...reste)).texte.includes("personal_files")
    for (const [texte, attendu] of [
      ["cat: .npmrc: Operation not permitted", true],
      ["npm error code E401", true],
      ["sh: outil: command not found", true],
      ["npm error code ENOTFOUND", false],
      ["1 test failed", false],
    ] as const)
      expect([texte, await dit(echouer(texte))]).toEqual([texte, attendu])
    expect(await dit(echouer("Operation not permitted", 0))).toBe(false)
    expect(await dit(echouer("Operation not permitted"), () => [CLIC], { permission: DEMANDER })).toBe(false)
  }, DELAI)

  test("le dossier personnel ouvert comme projet : fermé sans clic, et la raison est dite", async () => {
    const monde = decor()
    const permission = { "*": "allow", bash: { "*": "ask", "sh *": "allow" } } as const
    const options = { dossier: monde.maison, permission }
    const sans = await jouer(monde, { command: "sh -c 'echo Operation not permitted; exit 1'" }, undefined, options)
    expect(ouverte(monde, sans)).toBe(false)
    expect(sans.texte).toContain("home folder")
    expect(ouverte(monde, await jouer(monde, { command: COMMANDE }, () => [CLIC], options))).toBe(true)
  }, DELAI)

  test("l'agent sait ce qu'une commande sans clic ne voit pas, et comment demander ; pas un processus de fond", () => {
    const mac = { plateforme: "darwin", client: "vscode" } as const
    expect(consignesDuShell("Outil.", mac)).toContain("`personal_files`")
    expect(consignesDuShell("Outil.", { ...mac, client: "cli" })).toBe("Outil.")
    expect(consignesDeLArrierePlan("Outil.", mac)).not.toContain("personal_files")
  })
})
