// kua : l'agent exécute une cellule d'un carnet Jupyter, hors du bac, seulement après un vrai clic, et exactement le code que la
// carte montrait. Coutures : le vrai outil `notebook_execute`, la vraie décision (`KiloSessionPrompt.askPermission`, puis le
// service des permissions), le clic noté comme le fait la conversation, et un faux hôte à la place de l'éditeur, qui note ce
// qu'il reçoit. L'aiguillage des réponses : le vrai service des carnets.
import { afterAll, beforeAll, beforeEach, describe, expect } from "bun:test"
import { mkdirSync, realpathSync, symlinkSync, writeFileSync } from "node:fs"
import path from "node:path"
import { AppNodeBuilder } from "@opencode-ai/core/effect/app-node-builder"
import { run, type Profile } from "@kilocode/sandbox"
import { Cause, Effect, Exit, Fiber, Layer } from "effect"
import { Agent } from "@/agent/agent"
import { Bus } from "@/bus"
import { InstanceState } from "@/effect/instance-state"
import { HostError, Notebook } from "@/kilocode/notebook/service"
import * as Network from "@/kilocode/sandbox/network"
import { KiloSessionPrompt } from "@/kilocode/session/prompt"
import { NotebookExecuteTool, NotebookReadTool } from "@/kilocode/tool/notebook-host"
import { LieuxCourants, type Lieux } from "@/kua/bac"
import { Accords } from "@/kua/bac-clic"
import { caches } from "@/kua/droits"
import { marque } from "@/kua/secrets"
import { ouvrirLaPorte } from "@/kua/secrets-projet"
import { Permission } from "@/permission"
import { MessageID, SessionID } from "@/session/schema"
import type { Session } from "@/session/session"
import * as Tool from "@/tool/tool"
import { Truncate } from "@/tool/truncate"
import { pollWithTimeout, testEffect } from "../lib/effect"
import { dossierJetable } from "./moteur-kua"

const CLIENT = process.env.KILO_CLIENT
beforeAll(() => {
  process.env.KILO_CLIENT = "vscode"
})
afterAll(() => {
  if (CLIENT === undefined) delete process.env.KILO_CLIENT
  else process.env.KILO_CLIENT = CLIENT
})

// --- L'éditeur, en faux -----------------------------------------------------------------------------------------------

const REVISION = "content:lue"
const SOURCE = "total = 12\nprint(total)"
/** Ce que l'éditeur dit d'une exécution. */
type Issue = {
  status: "success" | "error" | "unknown"
  reason?: string
  save?: string
  truncated?: boolean
  formatted?: boolean
  texte?: string
}
const hote: { recus: Notebook.Input[]; source: string; panne?: HostError; panneAuDepart?: HostError; issue: Issue } = {
  recus: [],
  source: SOURCE,
  issue: { status: "success" },
}
beforeEach(() => {
  hote.recus = []
  hote.source = SOURCE
  hote.panne = undefined
  hote.panneAuDepart = undefined
  hote.issue = { status: "success", save: "saved", texte: "12" }
})

const carnets = Layer.mock(Notebook.Service, {
  request: (demande) => {
    hote.recus.push(demande)
    const commun = { path: demande.path, requestPath: demande.path, revision: REVISION }
    if (demande.operation === "prepare") {
      if (hote.panne) return Effect.fail(hote.panne)
      const { index } = demande
      const cellule = { language: "python", source: hote.source, kernel: "ready" as const }
      return Effect.succeed({ ...commun, operation: "prepare" as const, index, ...cellule })
    }
    if (demande.operation === "read") {
      const cells = [{ index: 0, kind: "code" as const, language: "python", source: hote.source }]
      return Effect.succeed({ ...commun, operation: "read" as const, cells })
    }
    if (demande.operation !== "execute") return Effect.die(new Error("aucune modification ici"))
    if (hote.panneAuDepart) return Effect.fail(hote.panneAuDepart)
    const { texte = "", ...issue } = hote.issue
    const outputs = [{ mime: "text/plain", text: texte }]
    // as never : les raisons et l'enregistrement sont écrits ici en toutes lettres.
    return Effect.succeed({ ...commun, operation: "execute", index: demande.index, outputs, ...issue } as never)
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
/** Avec le vrai service des carnets, sans éditeur. */
const service = testEffect(Notebook.layer("10 seconds").pipe(Layer.provideMerge(Bus.layer)))

const operations = (): string[] => hote.recus.map(({ operation }) => operation)

// --- La conversation --------------------------------------------------------------------------------------------------

const SESSION = SessionID.make("ses_carnets_executer")
type Reglages = Parameters<typeof Permission.fromConfig>[0]
type Decor = {
  agent?: string
  siennes?: Reglages
  projet?: Reglages
  arret?: AbortSignal
  /** Joué dès que l'accord est donné, avant que l'outil ne reprenne. */
  apresLAccord?: () => void
  /** Toute question revient sans que personne ait cliqué. */
  sansClic?: boolean
}

const contexte = Effect.fn(function* (decor: Decor) {
  const { agent: nom = "code", siennes = {}, projet, arret = AbortSignal.any([]) } = decor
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
  const accords = new Accords()
  const ctx: Tool.Context = {
    sessionID: SESSION,
    messageID: MessageID.make("msg_carnets_executer"),
    agent: nom,
    abort: arret,
    messages: [],
    metadata: () => Effect.void,
    extra: { accords },
    ask: (demande) =>
      decor.sansClic
        ? Effect.void
        : KiloSessionPrompt.askPermission({
            permission,
            agents: { get: () => Effect.succeed(agent) },
            sessions: { get: () => Effect.succeed(session) },
            agent,
            session,
            request: { ...demande, sessionID: SESSION, signal: arret },
            noter: (issue) => accords.noter(demande, issue),
          }).pipe(
            Effect.tap(() => Effect.sync(() => demande.permission === "notebook_execute" && decor.apresLAccord?.())),
            Effect.asVoid,
            Effect.orDie,
          ),
  }
  return ctx
})

const executer = Effect.fn(function* (decor: Decor = {}, chemin = "analyse.ipynb") {
  const outil = yield* NotebookExecuteTool.pipe(Effect.flatMap(Tool.init))
  return yield* outil.execute({ path: chemin, expected_revision: REVISION, index: 1 }, yield* contexte(decor))
})

const VIDE = JSON.stringify({ cells: [], metadata: {}, nbformat: 4, nbformat_minor: 5 })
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
/** `interactive` : ce que seul un vrai clic pose. */
const repondre = Effect.fn(function* (carte: Permission.Request, reply: Permission.Reply, interactive = true) {
  yield* (yield* Permission.Service).reply({ requestID: carte.id, reply, interactive })
})

/** L'agent exécute, je clique « Autoriser une fois » ; rend le résultat, ou l'échec. */
const accepter = Effect.fn(function* (decor: Decor = {}) {
  const tour = yield* executer(decor).pipe(Effect.exit, Effect.forkScoped)
  yield* repondre(yield* laCarte, "once")
  return yield* Fiber.join(tour)
})
const accepte = Effect.fn(function* (decor: Decor = {}) {
  const issue = yield* accepter(decor)
  if (Exit.isFailure(issue)) throw new Error(Cause.pretty(issue.cause))
  return issue.value
})
const raison = (issue: Exit.Exit<unknown, unknown>) => {
  if (Exit.isSuccess(issue)) throw new Error("ce geste devait échouer")
  return Cause.pretty(issue.cause)
}

/** Un refus sans carte, rien d'exécuté ; rend la raison dite à l'agent. */
const refusNet = Effect.fn(function* <A, E, R>(geste: Effect.Effect<A, E, R>, recu: string[] = []) {
  const issue = yield* geste.pipe(Effect.exit)
  expect(yield* enAttente).toEqual([])
  expect(operations()).toEqual(recu)
  return raison(issue)
})

/** Un profil de bac, celui de Kua ou non. */
const bac = (kua: boolean, mode: "allow" | "deny"): Profile => ({
  filesystem: {
    allowWrite: [],
    denyWrite: [],
    denyNames: [],
    ...(kua
      ? { kua: { racines: [], noms: [], projets: [], verrous: [], maisons: [], rouverts: [], prises: [] } }
      : {}),
  },
  network: { mode, allowedHosts: [] },
  environment: { deny: [], set: {} },
})

describe("kua carnets : exécuter", () => {
  service.instance(
    "une opération inconnue n'accepte aucune réponse, et chaque opération n'accepte que la sienne",
    () =>
      Effect.gen(function* () {
        const carnet = yield* Notebook.Service
        const commun = { path: "analyse.ipynb", requestPath: "analyse.ipynb", revision: REVISION, index: 1 }
        const reponses = {
          edit: { ...commun, operation: "edit", action: "insert" },
          prepare: { ...commun, operation: "prepare", language: "python", source: SOURCE, kernel: "ready" },
          execute: { ...commun, operation: "execute", status: "success", outputs: [] },
        }
        for (const operation of ["inconnue", "prepare", "execute"]) {
          const demande = { operation, sessionID: SESSION, path: "analyse.ipynb", index: 1, edit: { action: "insert" } }
          // as never : une opération que le protocole ne connaît pas, c'est le sujet.
          const attente = yield* carnet.request({ ...demande, expectedRevision: REVISION } as never).pipe(
            Effect.exit,
            Effect.forkScoped,
          )
          const { id } = yield* pollWithTimeout(
            carnet.list().pipe(Effect.map((demandes) => demandes[0])),
            "la demande n'est pas partie",
          )
          for (const [nom, result] of Object.entries(reponses)) {
            if (nom === operation) continue
            const refus = yield* carnet.reply({ requestID: id, result: result as never }).pipe(Effect.exit) // as : idem
            expect([operation, nom, Exit.isFailure(refus)]).toEqual([operation, nom, true])
          }
          const sienne = Object.entries(reponses).find(([nom]) => nom === operation)?.[1]
          if (sienne) yield* carnet.reply({ requestID: id, result: sienne as never }) // as : idem
          else yield* carnet.reject({ requestID: id, error: { code: "unsupported", message: "inconnue" } })
          expect([operation, Exit.isSuccess(yield* Fiber.join(attente))]).toEqual([operation, sienne !== undefined])
        }
      }),
    { git: true },
  )

  essai("une seule carte, avec le carnet et le code entier ; rien ne part avant le clic, et ce code-là après", () =>
    Effect.gen(function* () {
      const dossier = yield* poser()
      const tour = yield* executer().pipe(Effect.forkScoped)
      const carte = yield* laCarte
      expect(carte.permission).toBe("notebook_execute")
      expect(carte.patterns).toEqual(["analyse.ipynb"])
      expect(carte.always).toEqual([])
      expect(carte.metadata).toMatchObject({
        gesteEnLigne: true,
        carnet: {
          outil: "notebook_execute",
          action: "execute",
          path: "analyse.ipynb",
          cell: 2,
          kind: "code",
          language: "python",
          source: SOURCE,
        },
      })
      expect(operations()).toEqual(["prepare"])
      yield* repondre(carte, "once")
      const { output } = yield* Fiber.join(tour)
      expect(yield* enAttente).toEqual([])
      const vise = {
        path: "analyse.ipynb",
        target: realpathSync(path.join(dossier, "analyse.ipynb")),
        expectedRevision: REVISION,
        index: 1,
      }
      expect(hote.recus).toMatchObject([
        { operation: "prepare", ...vise },
        { operation: "execute", ...vise, approved: { language: "python", source: SOURCE } },
      ])
      expect(output).toContain('"text": "12"')
      expect(output).toContain("finished without error")
      expect(output).toContain("saved on disk")
    }),
  )

  essai("atteint par un lien, la carte montre aussi le vrai carnet", () =>
    Effect.gen(function* () {
      const dossier = yield* poser({ "donnees/vrai.ipynb": VIDE })
      symlinkSync(path.join("donnees", "vrai.ipynb"), path.join(dossier, "lien.ipynb"))
      const tour = yield* executer({}, "lien.ipynb").pipe(Effect.exit, Effect.forkScoped)
      const carte = yield* laCarte
      expect(carte.metadata.carnet).toMatchObject({ path: "lien.ipynb", target: path.join("donnees", "vrai.ipynb") })
      yield* repondre(carte, "reject")
      yield* Fiber.join(tour)
    }),
  )

  essai("refusé, rien ne s'exécute", () =>
    Effect.gen(function* () {
      yield* poser()
      const tour = yield* executer().pipe(Effect.exit, Effect.forkScoped)
      yield* repondre(yield* laCarte, "reject")
      expect(Exit.isFailure(yield* Fiber.join(tour))).toBe(true)
      expect(operations()).toEqual(["prepare"])
    }),
  )

  essai("ni une règle « autoriser », ni « tout permettre », ni une réponse automatique ne valent un clic", () =>
    Effect.gen(function* () {
      yield* poser()
      yield* (yield* Permission.Service).allowEverything({ enable: true })
      const tour = yield* executer({ siennes: { "*": "allow", notebook_execute: "allow" } }).pipe(
        Effect.exit,
        Effect.forkScoped,
      )
      const carte = yield* laCarte
      yield* repondre(carte, "once", false)
      yield* repondre(carte, "always", false)
      expect((yield* enAttente).map(({ id }) => id)).toEqual([carte.id])
      expect(operations()).toEqual(["prepare"])
      yield* repondre(carte, "reject")
      yield* Fiber.join(tour)
    }),
  )

  essai("une question qui revient sans clic n'exécute rien", () =>
    Effect.gen(function* () {
      yield* poser()
      expect(yield* refusNet(executer({ sansClic: true }), ["prepare"])).toContain("did not click")
    }),
  )

  essai("un accord vaut pour une fois : la suivante redemande", () =>
    Effect.gen(function* () {
      yield* poser()
      yield* accepte()
      yield* accepte()
      expect(operations()).toEqual(["prepare", "execute", "prepare", "execute"])
    }),
  )

  essai("interdit par l'utilisateur, par le projet ou par le mode : rien ne s'exécute, sans carte", () =>
    Effect.gen(function* () {
      yield* poser()
      const interdits: Decor[] = [
        { siennes: { notebook_execute: "deny" } },
        { siennes: { notebook_execute: "allow" }, projet: { notebook_execute: "deny" } },
        { agent: "ask" },
        { agent: "plan" },
      ]
      for (const decor of interdits) {
        hote.recus = []
        yield* refusNet(executer(decor), ["prepare"])
      }
      for (const nom of ["ask", "plan"]) {
        const agent = yield* (yield* Agent.Service).get(nom)
        if (!agent) return yield* Effect.die(new Error(`agent « ${nom} » absent`))
        expect([...caches(["notebook_read", "notebook_execute"], agent)]).toEqual(["notebook_execute"])
      }
    }),
  )

  essai("la règle de lecture compte aussi, et un clic pour lire n'en vaut pas un pour exécuter", () =>
    Effect.gen(function* () {
      yield* poser()
      yield* refusNet(executer({ siennes: { read: "deny" } }))
      yield* refusNet(executer({ siennes: { notebook_read: "deny" } }))
      const tour = yield* executer({ siennes: { read: "ask" } }).pipe(Effect.exit, Effect.forkScoped)
      const lire = yield* laCarte
      expect(lire.permission).toBe("read")
      yield* repondre(lire, "once")
      const seconde = yield* pollWithTimeout(
        enAttente.pipe(Effect.map((cartes) => cartes.find(({ permission }) => permission === "notebook_execute"))),
        "exécuter n'a pas demandé son propre accord",
      )
      expect(operations()).toEqual(["prepare"])
      yield* repondre(seconde, "reject")
      yield* Fiber.join(tour)
    }),
  )

  essai("hors du projet, ignoré, absent, ou pas un carnet : refusé avant l'éditeur, avec la raison", () =>
    Effect.gen(function* () {
      const ailleurs = yield* Effect.acquireRelease(
        Effect.promise(() => dossierJetable()),
        (jetable) => Effect.promise(() => jetable.supprimer()),
      )
      const dehors = path.join(ailleurs.chemin, "dehors.ipynb")
      writeFileSync(dehors, VIDE)
      const dossier = yield* poser({ ".gitignore": "brouillons/\n", "brouillons/a.ipynb": VIDE, "notes.md": "x" })
      symlinkSync(dehors, path.join(dossier, "lien.ipynb"))
      for (const [chemin, dit] of [
        [dehors, "outside the project"],
        ["lien.ipynb", "outside the project"],
        ["brouillons/a.ipynb", "ignored"],
        ["absent.ipynb", "does not exist"],
        ["notes.md", "not a notebook"],
      ] as const)
        expect(yield* refusNet(executer({}, chemin))).toContain(dit)
    }),
  )

  essai("un carnet que le bac protège, ou rangé avec les clés, ne s'exécute pas", () =>
    Effect.gen(function* () {
      const dossier = realpathSync(yield* poser({ ".git/note.ipynb": VIDE, ".ssh/notes.ipynb": VIDE }))
      const protege = bac(false, "deny")
      const ferme: Profile = {
        ...protege,
        filesystem: { ...protege.filesystem, allowWrite: [{ path: dossier, kind: "subtree" }], denyNames: [".git"] },
      }
      yield* refusNet(run(ferme, executer({}, ".git/note.ipynb")))
      const lieux: Lieux = { plateforme: "darwin", client: "vscode", maisons: [dossier], caches: path.join(dossier, "caches") }
      const range = executer({}, ".ssh/notes.ipynb").pipe(Effect.provideService(LieuxCourants, lieux))
      expect(yield* refusNet(range)).toContain("never reads this location")
    }),
  )

  essai("une cellule qui ne se montrerait pas en entier, ou pas telle qu'elle est : aucune carte", () =>
    Effect.gen(function* () {
      yield* poser()
      const invisibles = ["\u200b", "\u202e", "\u2066", "\u00ad", "\u3164", "\u2800", "\r", "\u001b", "\u{e0041}"]
      for (const [source, dit] of [
        ["", "empty"],
        [" \n\t\n", "empty"],
        ["x = 1\n".repeat(100), "100 lines"],
        ["x".repeat(6_001), "6000 characters"],
        ...invisibles.map((signe) => [`x = 1${signe}`, "invisible"] as const),
      ] as const) {
        hote.recus = []
        hote.source = source
        expect(yield* refusNet(executer(), ["prepare"])).toContain(dit)
      }
    }),
  )

  essai("juste sous la limite, avec accents, émojis et fins de ligne de Windows, la cellule se montre et s'exécute", () =>
    Effect.gen(function* () {
      yield* poser()
      const lignes = Array.from({ length: 100 }, (_, rang) => `a${rang} = 1`)
      for (const [source, montre] of [
        [lignes.join("\n"), lignes.join("\n")],
        ["x".repeat(6_000), "x".repeat(6_000)],
        ['print("été ✔️ «\u00a0ok\u00a0»")\r\n\ty = 2', 'print("été ✔️ «\u00a0ok\u00a0»")\n\ty = 2'],
      ] as const) {
        hote.recus = []
        hote.source = source
        const tour = yield* executer().pipe(Effect.forkScoped)
        const carte = yield* laCarte
        expect(carte.metadata.carnet).toMatchObject({ source: montre })
        yield* repondre(carte, "once")
        yield* Fiber.join(tour)
        expect(hote.recus[1]).toMatchObject({ operation: "execute", approved: { source } })
      }
    }),
  )

  essai("une cellule qui porte la marque d'un secret caché ne s'exécute pas, et ne demande rien", () =>
    Effect.gen(function* () {
      yield* poser()
      hote.source = `cle = "${marque("CLE")}"`
      expect(yield* refusNet(executer(), ["prepare"])).toContain("placeholder")
    }),
  )

  essai("ce que l'éditeur refuse de préparer n'ouvre aucune carte, et l'agent sait pourquoi", () =>
    Effect.gen(function* () {
      yield* poser()
      for (const [code, detail] of [
        ["no_kernel", "No Jupyter kernel can run this cell"],
        ["stale_revision", "The notebook changed since you read it"],
        ["unsupported", "This cell may already be running"],
        ["disconnected", "The notebook host disconnected"],
      ] as const) {
        hote.recus = []
        hote.panne = new HostError({ code, detail })
        expect(yield* refusNet(executer(), ["prepare"])).toContain(detail)
      }
    }),
  )

  essai("arrêté entre le clic et le départ : rien ne part", () =>
    Effect.gen(function* () {
      yield* poser()
      const arret = new AbortController()
      const issue = yield* accepter({ arret: arret.signal, apresLAccord: () => arret.abort() })
      expect(Exit.isFailure(issue)).toBe(true)
      expect(operations()).toEqual(["prepare"])
    }),
  )

  essai("le carnet a changé pendant la carte : l'échec est dit, jamais un succès", () =>
    Effect.gen(function* () {
      yield* poser()
      hote.panneAuDepart = new HostError({ code: "stale_revision", detail: "The notebook changed since you read it" })
      expect(raison(yield* accepter())).toContain("changed since you read it")
    }),
  )

  essai("réussie, en erreur ou inconnue : l'agent reçoit la vraie issue, et ne relance pas ce qu'on ne sait pas", () =>
    Effect.gen(function* () {
      yield* poser()
      const reussie = "finished without error"
      for (const [issue, dit] of [
        [{ status: "success" }, reussie],
        [{ status: "error" }, "stopped on an error"],
        [{ status: "unknown", reason: "not_started" }, "waiting behind another cell of the notebook, and may still start"],
        [{ status: "unknown", reason: "still_running" }, "still running"],
        [{ status: "unknown", reason: "closed" }, "closed"],
        [{ status: "unknown", reason: "changed" }, "changed"],
        [{ status: "unknown", reason: "no_verdict" }, "did not say"],
        [{ status: "unknown", reason: "abandoned" }, "probably did not run"],
        [{ status: "unknown" }, "not known"],
      ] as const) {
        hote.issue = issue
        const { output, title } = yield* accepte()
        expect(output).toContain(dit)
        const inconnue = issue.status === "unknown"
        expect([issue, title.startsWith("Executed")]).toEqual([issue, !inconnue])
        expect([issue, output.includes("not saved on disk yet")]).toEqual([issue, inconnue])
        expect([issue, output.includes(reussie)]).toEqual([issue, issue.status === "success"])
        expect([issue, output.includes("Do not run it again on your own")]).toEqual([issue, inconnue])
      }
    }),
  )

  essai("une sortie coupée, un code mis en forme au départ ou un carnet non enregistré se disent", () =>
    Effect.gen(function* () {
      yield* poser()
      const simple = (yield* accepte()).output
      for (const dit of ["were cut", "formats a cell"]) expect(simple).not.toContain(dit)
      hote.issue = { status: "success", save: "kept_unsaved", truncated: true, formatted: true }
      const { output } = yield* accepte()
      for (const dit of ["were cut", "formats a cell", "was not saved"]) expect(output).toContain(dit)
    }),
  )

  essai("un secret à cheval sur la coupe d'un long texte ne laisse pas passer son début, à la lecture comme à l'exécution", () =>
    Effect.gen(function* () {
      const cle = ["kq7Zt2Xw", "9LmP4sVb"].join("")
      yield* poser({ "analyse.ipynb": VIDE, ".env": `API_KEY=${cle}\n` })
      const lire = yield* NotebookReadTool.pipe(Effect.flatMap(Tool.init))
      const porte = yield* ouvrirLaPorte("msg_carnets_executer")
      // La clé se répète tous les 17 signes : de ces trois départs, un au moins met plus de six signes d'elle avant la coupe.
      for (const decalage of [0, 6, 12]) {
        const long = "-".repeat(decalage) + `${cle} `.repeat(2_000)
        hote.source = long
        const lu = yield* lire.execute({ path: "analyse.ipynb" }, yield* contexte({}))
        hote.source = SOURCE
        hote.issue = { status: "success", texte: long }
        const execute = yield* accepte()
        for (const [outil, { output }] of [
          ["notebook_read", lu],
          ["notebook_execute", execute],
        ] as const) {
          expect(output).toContain('"omittedCharacters"')
          expect(yield* porte.finir(outil, "appel", output)).not.toContain(cle.slice(0, 6))
        }
      }
      porte.fermer()
    }),
  )

  essai("un secret du projet écrit dans la sortie arrive masqué à l'agent", () =>
    Effect.gen(function* () {
      const cle = ["kq7Zt2Xw", "9LmP4sVb"].join("")
      yield* poser({ "analyse.ipynb": VIDE, ".env": `API_KEY=${cle}\n` })
      hote.issue = { status: "success", save: "saved", texte: `ma clé : ${cle}` }
      const porte = yield* ouvrirLaPorte("msg_carnets_executer")
      const { output } = yield* accepte()
      const recu = yield* porte.finir("notebook_execute", "appel", output)
      porte.fermer()
      expect(output).toContain(cle)
      expect(recu).not.toContain(cle)
      expect(recu).toContain(marque("API_KEY"))
    }),
  )

  essai("le bac de Kua laisse passer cet outil ; un autre profil, ou un outil étranger du même nom, non", () =>
    Effect.gen(function* () {
      const passe = Effect.fn(function* (profil: Profile, outil: { id: string }) {
        const vu = { fait: false }
        const geste = Effect.sync(() => {
          vu.fait = true
        })
        yield* run(profil, Network.tool(outil, geste)).pipe(Effect.exit)
        return vu.fait
      })
      const id = "notebook_execute"
      for (const mode of ["allow", "deny"] as const) {
        expect(yield* passe(bac(true, mode), Network.builtin({ id }))).toBe(true)
        expect(yield* passe(bac(false, mode), Network.builtin({ id }))).toBe(false)
      }
      expect(yield* passe(bac(true, "deny"), { id })).toBe(false)
      // L'exception ne vaut que pour lui : un autre outil qui agit par l'éditeur ou par un service reste fermé.
      expect(yield* passe(bac(true, "deny"), Network.builtin({ id: "semantic_search" }))).toBe(false)
    }),
  )
})
