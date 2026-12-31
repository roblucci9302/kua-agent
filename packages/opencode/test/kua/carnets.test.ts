// kua : l'agent lit et modifie un carnet Jupyter avec les règles des autres fichiers. Coutures : les vrais outils
// `notebook_read` et `notebook_edit`, la vraie décision (`KiloSessionPrompt.askPermission`, puis le service des permissions),
// et un faux hôte à la place de l'éditeur, qui note ce qu'il reçoit. Quand les outils sont offerts : le vrai moteur, dont on lit
// la demande au modèle.
import { afterAll, beforeAll, beforeEach, describe, expect, test } from "bun:test"
import { mkdirSync, realpathSync, rmSync, symlinkSync, writeFileSync } from "node:fs"
import path from "node:path"
import { AppNodeBuilder } from "@opencode-ai/core/effect/app-node-builder"
import { run, type Profile } from "@kilocode/sandbox"
import { Cause, Effect, Exit, Fiber, Layer } from "effect"
import { Agent } from "@/agent/agent"
import { InstanceState } from "@/effect/instance-state"
import { HostError, Notebook } from "@/kilocode/notebook/service"
import { KiloSessionPrompt } from "@/kilocode/session/prompt"
import { NotebookEditTool, NotebookReadTool } from "@/kilocode/tool/notebook-host"
import { LieuxCourants, type Lieux } from "@/kua/bac"
import { chercherCarnet, phraseDEnregistrement } from "@/kua/carnets"
import { caches } from "@/kua/droits"
import { accorderLEditeur } from "@/kua/editeur"
import { marque } from "@/kua/secrets"
import { Permission } from "@/permission"
import { MessageID, SessionID } from "@/session/schema"
import type { Session } from "@/session/session"
import * as Tool from "@/tool/tool"
import { Truncate } from "@/tool/truncate"
import { pollWithTimeout, testEffect } from "../lib/effect"
import { Corps, monter, toutFermer } from "./demande-kua"
import { dossierJetable } from "./moteur-kua"

const DELAI = 180_000
const CLIENT = process.env.KILO_CLIENT
beforeAll(() => {
  process.env.KILO_CLIENT = "vscode"
})
afterAll(async () => {
  if (CLIENT === undefined) delete process.env.KILO_CLIENT
  else process.env.KILO_CLIENT = CLIENT
  await toutFermer()
}, 30_000)

// --- L'éditeur, en faux -----------------------------------------------------------------------------------------------

type Enregistrement = Parameters<typeof phraseDEnregistrement>[0]
const hote: { recus: Notebook.Input[]; panne?: HostError; save?: Enregistrement; sortiesGardees?: boolean } = { recus: [] }
beforeEach(() => {
  hote.recus = []
  hote.panne = undefined
  hote.save = "saved"
  hote.sortiesGardees = undefined
})

const carnets = Layer.mock(Notebook.Service, {
  request: (demande) => {
    hote.recus.push(demande)
    if (hote.panne) return Effect.fail(hote.panne)
    const commun = { path: demande.path, requestPath: demande.path, revision: "content:apres" }
    if (demande.operation === "read") return Effect.succeed({ ...commun, operation: "read" as const, cells: [] })
    if (demande.operation !== "edit") return Effect.die(new Error("jamais d'exécution ici"))
    return Effect.succeed({
      ...commun,
      operation: "edit" as const,
      index: demande.index,
      action: demande.edit.action,
      save: hote.save,
      keptOutputs: hote.sortiesGardees,
    })
  },
})
const it = testEffect(
  Layer.mergeAll(
    carnets,
    AppNodeBuilder.build(Agent.node),
    AppNodeBuilder.build(Permission.node),
    AppNodeBuilder.build(Truncate.node),
  ),
)
/** Dans un projet neuf, suivi par git. */
const essai = (nom: string, corps: Parameters<typeof it.instance>[1]) => it.instance(nom, corps, { git: true })

// --- La conversation --------------------------------------------------------------------------------------------------

const SESSION = SessionID.make("ses_carnets")
type Reglages = Parameters<typeof Permission.fromConfig>[0]
type Decor = {
  agent?: string
  /** Ce que l'utilisateur a écrit dans ses réglages. */
  siennes?: Reglages
  /** Ce que le projet a écrit dans les siens. */
  projet?: Reglages
}

const contexte = Effect.fn(function* ({ agent: nom = "code", siennes = {}, projet }: Decor) {
  const permission = yield* Permission.Service
  const lu = yield* (yield* Agent.Service).get(nom)
  if (!lu) return yield* Effect.die(new Error(`agent « ${nom} » absent`))
  const regles = [...lu.permission, ...Permission.fromConfig(siennes)]
  const agent = {
    ...lu,
    permission: regles,
    droits: { regles, projet: projet ? [Permission.fromConfig(projet)] : [] },
  }
  // as : la décision ne lit d'une conversation que son nom et ses permissions.
  const session = { id: SESSION, permission: [] } as unknown as Session.Info
  return accorderLEditeur({
    sessionID: SESSION,
    messageID: MessageID.make("msg_carnets"),
    agent: nom,
    abort: AbortSignal.any([]),
    messages: [],
    metadata: () => Effect.void,
    ask: (demande) =>
      KiloSessionPrompt.askPermission({
        permission,
        agents: { get: () => Effect.succeed(agent) },
        sessions: { get: () => Effect.succeed(session) },
        agent,
        session,
        request: { ...demande, sessionID: SESSION },
      }).pipe(Effect.asVoid, Effect.orDie),
  })
})

const AJOUT = {
  path: "analyse.ipynb",
  action: "insert",
  expected_revision: "content:avant",
  index: 0,
  kind: "code",
  source: "import pandas\nprint(1)",
} as const

type Modification = Tool.InferParameters<typeof NotebookEditTool>
const modifier = Effect.fn(function* (parametres: Partial<Modification> = {}, decor: Decor = {}) {
  const outil = yield* NotebookEditTool.pipe(Effect.flatMap(Tool.init))
  return yield* outil.execute({ ...AJOUT, ...parametres }, yield* contexte(decor))
})
const lire = Effect.fn(function* (chemin: string, decor: Decor = {}) {
  const outil = yield* NotebookReadTool.pipe(Effect.flatMap(Tool.init))
  return yield* outil.execute({ path: chemin }, yield* contexte(decor))
})

const VIDE = JSON.stringify({ cells: [], metadata: {}, nbformat: 4, nbformat_minor: 5 })
/** Écrit ces fichiers dans le projet de l'essai, et rend son dossier. */
const poser = Effect.fn(function* (fichiers: Record<string, string> = { "analyse.ipynb": VIDE }) {
  const dossier = yield* InstanceState.directory
  for (const [nom, contenu] of Object.entries(fichiers)) {
    mkdirSync(path.dirname(path.join(dossier, nom)), { recursive: true })
    writeFileSync(path.join(dossier, nom), contenu)
  }
  return dossier
})

const enAttente = Effect.gen(function* () {
  return yield* (yield* Permission.Service).list()
})
const laCarte = pollWithTimeout(
  enAttente.pipe(Effect.map((cartes) => cartes[0])),
  "aucune demande d'accord",
)
const repondre = Effect.fn(function* (carte: Permission.Request, reply: Permission.Reply) {
  yield* (yield* Permission.Service).reply({ requestID: carte.id, reply })
})

/** Joue ce geste, dont on attend une carte ; la refuse, et rend la carte. */
const carteRefusee = Effect.fn(function* <A, E, R>(geste: Effect.Effect<A, E, R>) {
  const tour = yield* geste.pipe(Effect.exit, Effect.forkScoped)
  const carte = yield* laCarte
  yield* repondre(carte, "reject")
  expect(Exit.isFailure(yield* Fiber.join(tour))).toBe(true)
  expect(hote.recus).toEqual([])
  return carte
})

/** Joue ce geste, dont on attend un refus sans carte, avant l'éditeur ; rend la raison dite à l'agent. */
const refusNet = Effect.fn(function* <A, E, R>(geste: Effect.Effect<A, E, R>) {
  const issue = yield* geste.pipe(Effect.exit)
  expect(yield* enAttente).toEqual([])
  expect(hote.recus).toEqual([])
  if (Exit.isSuccess(issue)) throw new Error("ce geste devait être refusé")
  return Cause.pretty(issue.cause)
})

describe("kua carnets : les règles des fichiers", () => {
  essai("modifier demande une seule carte, celle des fichiers : carnet, geste, cellule et texte entier", () =>
    Effect.gen(function* () {
      const dossier = yield* poser()
      const tour = yield* modifier({}, { siennes: { edit: "ask" } }).pipe(Effect.forkScoped)
      const carte = yield* laCarte
      expect(carte.permission).toBe("edit")
      expect(carte.patterns).toEqual(["analyse.ipynb"])
      expect(carte.metadata.filepath).toBe(path.join(dossier, "analyse.ipynb"))
      expect(carte.metadata.carnet).toEqual({
        outil: "notebook_edit",
        path: "analyse.ipynb",
        action: "insert",
        cell: 1,
        kind: "code",
        source: AJOUT.source,
      })
      expect(hote.recus).toEqual([])
      yield* repondre(carte, "once")
      yield* Fiber.join(tour)
      expect(yield* enAttente).toEqual([])
      expect(hote.recus).toHaveLength(1)
      expect(hote.recus[0]).toMatchObject({
        operation: "edit",
        path: "analyse.ipynb",
        target: realpathSync(path.join(dossier, "analyse.ipynb")),
      })
    }),
  )

  essai("refusé, l'éditeur ne reçoit rien", () =>
    Effect.gen(function* () {
      yield* poser()
      expect((yield* carteRefusee(modifier({}, { siennes: { edit: "ask" } }))).permission).toBe("edit")
    }),
  )

  essai("sans règle de l'utilisateur, un carnet du projet se lit et se modifie comme ses autres fichiers", () =>
    Effect.gen(function* () {
      const dossier = yield* poser()
      yield* lire(path.join(dossier, "analyse.ipynb"))
      yield* modifier()
      yield* modifier({ path: "neuf.ipynb", action: "create" })
      expect(yield* enAttente).toEqual([])
      expect(hote.recus.map(({ operation }) => operation)).toEqual(["read", "edit", "edit"])
      expect(hote.recus[2]).toMatchObject({ target: path.join(realpathSync(dossier), "neuf.ipynb") })
    }),
  )

  essai("une règle propre aux carnets s'ajoute, et ne lève jamais celle des fichiers", () =>
    Effect.gen(function* () {
      yield* poser()
      const demandent: Decor[] = [
        { siennes: { notebook_edit: "ask" } },
        { projet: { notebook_edit: "ask" } },
        { siennes: { edit: "ask", notebook_edit: "allow" } },
      ]
      for (const decor of demandent) expect((yield* carteRefusee(modifier({}, decor))).permission).toBe("edit")
      const refusent: Decor[] = [
        { siennes: { notebook_edit: "deny" } },
        { projet: { notebook_edit: { "*.ipynb": "deny" } } },
        { siennes: { edit: "deny", notebook_edit: "allow" } },
      ]
      for (const decor of refusent) yield* refusNet(modifier({}, decor))
    }),
  )

  essai("lire suit la règle de lecture, plus celle des carnets", () =>
    Effect.gen(function* () {
      yield* poser()
      const demandent: Decor[] = [
        { siennes: { read: "ask", notebook_read: "allow" } },
        { siennes: { notebook_read: "ask" } },
      ]
      for (const decor of demandent)
        expect((yield* carteRefusee(lire("analyse.ipynb", decor))).permission).toBe("read")
      const refusent: Decor[] = [
        { siennes: { read: "deny" } },
        { siennes: { notebook_read: "deny" } },
        { projet: { notebook_read: "deny" } },
      ]
      for (const decor of refusent) yield* refusNet(lire("analyse.ipynb", decor))
    }),
  )

  essai("un carnet rangé avec les clés de l'utilisateur n'est ni lu, ni modifié, même si tout est permis", () =>
    Effect.gen(function* () {
      // Une fausse maison, qui contient le projet : son dossier de clés est alors dans le projet.
      const maison = realpathSync(yield* poser({ ".ssh/notes.ipynb": VIDE }))
      const lieux: Lieux = { plateforme: "darwin", client: "vscode", maisons: [maison], caches: path.join(maison, "caches") }
      const decor: Decor = { siennes: { read: "allow", edit: "allow" } }
      const chemin = ".ssh/notes.ipynb"
      expect(yield* refusNet(lire(chemin, decor).pipe(Effect.provideService(LieuxCourants, lieux)))).toContain(
        "never reads this location",
      )
      expect(
        yield* refusNet(modifier({ path: chemin }, decor).pipe(Effect.provideService(LieuxCourants, lieux))),
      ).toContain("never reads this location")
    }),
  )

  essai("les réglages de l'éditeur, même atteints par un lien, attendent un clic quand tout est approuvé", () =>
    Effect.gen(function* () {
      const dossier = yield* poser({ ".vscode/regles.ipynb": VIDE })
      symlinkSync(path.join(".vscode", "regles.ipynb"), path.join(dossier, "lien.ipynb"))
      yield* (yield* Permission.Service).allowEverything({ enable: true })
      for (const chemin of [path.join(".vscode", "regles.ipynb"), "lien.ipynb"])
        expect((yield* carteRefusee(modifier({ path: chemin }))).metadata.editorSettings).toBe(true)
    }),
  )

  essai("les réglages de l'agent, même atteints par un lien, attendent un clic quand tout est approuvé", () =>
    Effect.gen(function* () {
      const dossier = yield* poser({ ".kilo/notes.ipynb": VIDE, ".kilocode/notes.ipynb": VIDE })
      symlinkSync(path.join(".kilo", "notes.ipynb"), path.join(dossier, "lien.ipynb"))
      yield* (yield* Permission.Service).allowEverything({ enable: true })
      for (const chemin of [".kilo/notes.ipynb", ".kilocode/notes.ipynb", "lien.ipynb"])
        expect((yield* carteRefusee(modifier({ path: chemin }))).metadata.configProtected).toBe(true)
    }),
  )

  essai("ce qui n'est pas un carnet est refusé avant la carte, même atteint par un lien", () =>
    Effect.gen(function* () {
      const dossier = yield* poser({ "AGENTS.md": "# Consignes" })
      symlinkSync("AGENTS.md", path.join(dossier, "faux.ipynb"))
      for (const chemin of ["AGENTS.md", "faux.ipynb"])
        expect(yield* refusNet(modifier({ path: chemin }, { siennes: { edit: "ask" } }))).toContain("not a notebook")
    }),
  )

  essai("hors du projet : refusé avant la carte, avec la raison", () =>
    Effect.gen(function* () {
      const ailleurs = yield* Effect.acquireRelease(
        Effect.promise(() => dossierJetable()),
        (jetable) => Effect.promise(() => jetable.supprimer()),
      )
      const dehors = path.join(ailleurs.chemin, "dehors.ipynb")
      writeFileSync(dehors, VIDE)
      const dossier = yield* poser()
      symlinkSync(dehors, path.join(dossier, "lien.ipynb"))
      symlinkSync(ailleurs.chemin, path.join(dossier, "dossier"))
      for (const chemin of [dehors, path.relative(dossier, dehors), "lien.ipynb"]) {
        expect(yield* refusNet(lire(chemin))).toContain("outside the project")
        expect(yield* refusNet(modifier({ path: chemin }, { siennes: { edit: "ask" } }))).toContain("outside the project")
      }
      const neuf = modifier({ path: "dossier/neuf.ipynb", action: "create" }, { siennes: { edit: "ask" } })
      expect(yield* refusNet(neuf)).toContain("outside the project")
    }),
  )

  essai("ignoré par git, à la racine ou dans un sous-dossier : refusé avant la carte, avec la raison", () =>
    Effect.gen(function* () {
      yield* poser({
        ".gitignore": "brouillons/\n",
        "brouillons/a.ipynb": VIDE,
        "etude/.gitignore": "*.ipynb\n!garde.ipynb\n",
        "etude/b.ipynb": VIDE,
        "etude/garde.ipynb": VIDE,
      })
      const decor = { siennes: { edit: "ask" } } satisfies Decor
      for (const chemin of ["brouillons/a.ipynb", "etude/b.ipynb"])
        expect(yield* refusNet(modifier({ path: chemin }, decor))).toContain("ignored")
      expect(yield* refusNet(modifier({ path: "brouillons/neuf.ipynb", action: "create" }, decor))).toContain("ignored")
      yield* carteRefusee(modifier({ path: "etude/garde.ipynb" }, decor))
    }),
  )

  essai("un carnet absent, ou déjà là quand on le crée : dit avant la carte", () =>
    Effect.gen(function* () {
      const dossier = yield* poser()
      symlinkSync("nulle-part.ipynb", path.join(dossier, "casse.ipynb"))
      const decor = { siennes: { edit: "ask" } } satisfies Decor
      expect(yield* refusNet(modifier({ path: "absent.ipynb" }, decor))).toContain("does not exist")
      for (const chemin of ["analyse.ipynb", "casse.ipynb"])
        expect(yield* refusNet(modifier({ path: chemin, action: "create" }, decor))).toContain("already exists")
    }),
  )

  essai("la marque qui cache un secret est refusée avant la carte", () =>
    Effect.gen(function* () {
      yield* poser()
      const source = `cle = "${marque("CLE")}"`
      expect(yield* refusNet(modifier({ source }, { siennes: { edit: "ask" } }))).toContain("placeholder")
    }),
  )

  essai("modes « question » et « plan » : modifier reste interdit, lire reste permis", () =>
    Effect.gen(function* () {
      yield* poser()
      for (const nom of ["ask", "plan"]) {
        const agent = yield* (yield* Agent.Service).get(nom)
        if (!agent) return yield* Effect.die(new Error(`agent « ${nom} » absent`))
        expect([...caches(["notebook_read", "notebook_edit"], agent)]).toEqual(["notebook_edit"])
        yield* refusNet(modifier({}, { agent: nom }))
        yield* lire("analyse.ipynb", { agent: nom })
        expect(hote.recus.splice(0).map(({ operation }) => operation)).toEqual(["read"])
      }
    }),
  )

  essai("un agent à qui l'outil est interdit ne le voit pas ; une règle « autoriser » ne rouvre pas les fichiers", () =>
    Effect.sync(() => {
      const outils = ["notebook_read", "notebook_edit"]
      const fermes = (reglages: Reglages) => [...Permission.disabled(outils, Permission.fromConfig(reglages))]
      expect(fermes({ "*": "allow" })).toEqual([])
      expect(fermes({ "*": "allow", notebook_edit: "deny" })).toEqual(["notebook_edit"])
      expect(fermes({ "*": "allow", notebook_read: "deny" })).toEqual(["notebook_read"])
      expect(fermes({ "*": "allow", edit: "deny", notebook_edit: "allow" })).toEqual(["notebook_edit"])
      expect(fermes({ "*": "deny", read: "allow" })).toEqual(["notebook_edit"])
    }),
  )

  essai("la protection des outils de fichiers vaut aussi pour les carnets", () =>
    Effect.gen(function* () {
      const dossier = realpathSync(yield* poser({ "analyse.ipynb": VIDE, ".git/note.ipynb": VIDE }))
      const bac: Profile = {
        filesystem: { allowWrite: [{ path: dossier, kind: "subtree" }], denyWrite: [], denyNames: [".git"] },
        network: { mode: "deny", allowedHosts: [] },
        environment: { deny: [], set: {} },
      }
      yield* run(bac, modifier())
      expect(hote.recus.splice(0)).toHaveLength(1)
      yield* refusNet(run(bac, modifier({ path: ".git/note.ipynb" })))
    }),
  )

  essai("l'éditeur ne répond plus, ou refuse : l'échec est dit, jamais un succès", () =>
    Effect.gen(function* () {
      yield* poser()
      for (const [code, detail] of [
        ["disconnected", "The notebook host disconnected"],
        ["already_exists", "Notebook already exists"],
        ["execution_failed", "The file is not a valid notebook"],
      ] as const) {
        hote.panne = new HostError({ code, detail })
        const issue = yield* modifier().pipe(Effect.exit)
        expect(Exit.isFailure(issue) && Cause.pretty(issue.cause)).toContain(detail)
      }
    }),
  )

  essai("l'agent sait si le carnet est enregistré, sinon la vraie raison", () =>
    Effect.gen(function* () {
      yield* poser()
      const siens = "unsaved changes of their own"
      for (const [save, phrase] of [
        ["saved", "saved on disk"],
        ["kept_unsaved", siens],
        ["failed", "could not be saved"],
        ["earlier_unsaved", "an earlier change of yours could not be saved"],
        ["closed", "closed before the change was saved"],
        ["moved", "still the file that was approved"],
      ] as const) {
        hote.save = save
        const { output } = yield* modifier()
        expect(output).toContain(phrase)
        expect([save, output.includes(siens)]).toEqual([save, save === "kept_unsaved"])
      }
    }),
  )

  essai("l'agent sait que les sorties gardées datent d'avant sa modification, seulement s'il y en a", () =>
    Effect.gen(function* () {
      yield* poser()
      const phrase = "date from before the change"
      expect((yield* modifier({ action: "replace" })).output).not.toContain(phrase)
      hote.sortiesGardees = true
      expect((yield* modifier({ action: "replace" })).output).toContain(phrase)
    }),
  )
})

// --- Quand les trois outils sont offerts ------------------------------------------------------------------------------

const nomsDesCarnets = (brut: string) =>
  Corps.parse(JSON.parse(brut))
    .tools.map(({ name }) => name)
    .filter((nom) => nom.startsWith("notebook_"))
    .toSorted()
const LES_TROIS = ["notebook_edit", "notebook_execute", "notebook_read"]

describe("kua carnets : offerts seulement", () => {
  let tenu: Awaited<ReturnType<typeof monter>>
  beforeAll(async () => {
    tenu = await monter()
  }, DELAI)

  test(
    "sans carnet dans le projet, l'agent ne reçoit aucun outil de plus",
    async () => {
      const dossier = tenu.projet("sans", { "notes.md": "Un carnet de notes." })
      const session = await tenu.session(dossier)
      for (const texte of ["Bonjour", "Relis mon carnet", "Open my notebook"])
        expect(nomsDesCarnets(await tenu.envoyer(dossier, session, texte))).toEqual([])
    },
    DELAI,
  )

  test(
    "avec un carnet : lire, modifier et exécuter ; offerts, ils le restent",
    async () => {
      const dossier = tenu.projet("avec", { "analyse.ipynb": VIDE })
      const session = await tenu.session(dossier)
      expect(nomsDesCarnets(await tenu.envoyer(dossier, session))).toEqual(LES_TROIS)
      rmSync(path.join(dossier, "analyse.ipynb"))
      expect(nomsDesCarnets(await tenu.envoyer(dossier, session, "Encore"))).toEqual(LES_TROIS)
    },
    DELAI,
  )

  test(
    "sans carnet, une demande qui cite Jupyter ou .ipynb les fait venir, dans cette conversation seulement",
    async () => {
      const dossier = tenu.projet("cite")
      for (const texte of ["Crée un fichier ventes.ipynb", "Commence une analyse Jupyter"]) {
        const session = await tenu.session(dossier)
        expect(nomsDesCarnets(await tenu.envoyer(dossier, session, texte))).toEqual(LES_TROIS)
        expect(nomsDesCarnets(await tenu.envoyer(dossier, session, "Continue"))).toEqual(LES_TROIS)
      }
      expect(nomsDesCarnets(await tenu.envoyer(dossier, await tenu.session(dossier)))).toEqual([])
    },
    DELAI,
  )

  test(
    "en mode « question », seulement lire",
    async () => {
      const dossier = tenu.projet("question", { "analyse.ipynb": VIDE })
      const brut = await tenu.envoyer(dossier, await tenu.session(dossier), undefined, undefined, "ask")
      expect(nomsDesCarnets(brut)).toEqual(["notebook_read"])
    },
    DELAI,
  )

  test(
    "éteints par l'utilisateur dans ses réglages, ils ne viennent jamais",
    async () => {
      const eteint = await monter({ reglages: { experimental: { native_notebook_tools: false } } })
      const dossier = eteint.projet("eteint", { "analyse.ipynb": VIDE })
      const brut = await eteint.envoyer(dossier, await eteint.session(dossier), "Ouvre analyse.ipynb")
      expect(nomsDesCarnets(brut)).toEqual([])
    },
    DELAI,
  )

  test("la recherche ignore les dépendances et les copies, et dit quand elle n'a pas pu finir", async () => {
    const jetable = await dossierJetable()
    try {
      const mettre = (nom: string) => {
        mkdirSync(path.dirname(path.join(jetable.chemin, nom)), { recursive: true })
        writeFileSync(path.join(jetable.chemin, nom), VIDE)
      }
      for (const nom of ["node_modules/a/x.ipynb", ".venv/lib/x.ipynb", ".ipynb_checkpoints/x.ipynb", "a.txt", "b.txt"])
        mettre(nom)
      expect(await chercherCarnet(jetable.chemin)).toBe(false)
      expect(await chercherCarnet(jetable.chemin, { entrees: 1, duree: 60_000 })).toBeUndefined()
      expect(await chercherCarnet(path.join(jetable.chemin, "absent"))).toBeUndefined()
      mettre("etude/janvier/ventes.IPYNB")
      expect(await chercherCarnet(jetable.chemin)).toBe(true)
    } finally {
      await jetable.supprimer()
    }
  })
})
