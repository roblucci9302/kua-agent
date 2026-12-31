// kua : l'agent lit la page du navigateur intégré et y agit. Coutures : le vrai outil `browser_act`, les vraies permissions
// de l'agent, et un faux courtier (celui de l'extension) qui répond par HTTP sur la machine.
import { afterAll, beforeAll, describe, expect, test } from "bun:test"
import { AppNodeBuilder } from "@opencode-ai/core/effect/app-node-builder"
import { run, type Profile } from "@kilocode/sandbox"
import { Effect, Exit, Fiber, Layer } from "effect"
import { Agent } from "@/agent/agent"
import { Env } from "@/env"
import * as ToolNetwork from "@/kilocode/sandbox/network"
import OUVRIR from "@/kilocode/tool/browser-open.txt"
import { KiloToolRegistry } from "@/kilocode/tool/registry"
import { BrowserActTool } from "@/kua/navigateur-agir"
import { reserve } from "@/kua/outils-mcp"
import { Permission } from "@/permission"
import { MessageID, SessionID } from "@/session/schema"
import type { Tool } from "@/tool/tool"
import { Truncate } from "@/tool/truncate"
import { pollWithTimeout, testEffect } from "../lib/effect"

const CLIENT = process.env.KILO_CLIENT
beforeAll(() => {
  process.env.KILO_CLIENT = "vscode"
})
afterAll(() => {
  if (CLIENT === undefined) delete process.env.KILO_CLIENT
  else process.env.KILO_CLIENT = CLIENT
})

const it = testEffect(
  Layer.mergeAll(
    ToolNetwork.httpLayer,
    AppNodeBuilder.build(Truncate.node),
    AppNodeBuilder.build(Agent.node),
    AppNodeBuilder.build(Env.node),
    AppNodeBuilder.build(Permission.node),
  ),
)

const SESSION = SessionID.make("ses_navigateur")
const JETON = "jeton-invente"
const LOCALE = { browserId: "nav-1", origin: "http://localhost:3018", local: true, navigation: 4 }
const RENDU = {
  url: "http://localhost:3018/compte",
  title: "Mon application",
  snapshot: '- button "Valider" [ref=e2]',
  truncated: false,
  errors: [] as string[],
}
const site = (nom: string) => ({ browserId: "nav-2", origin: `https://${nom}`, local: false, navigation: 1 })
const renduDe = (nom: string) => ({ ...RENDU, url: `https://${nom}/accueil` })

/** Le bac fermé d'une commande ordinaire : l'outil n'atteint que le courtier. */
const FERME: Profile = {
  filesystem: { allowWrite: [{ path: process.cwd(), kind: "subtree" }], denyWrite: [], denyNames: [".git"] },
  network: { mode: "deny", allowedHosts: [] },
  environment: { deny: [], set: {} },
}

type Scene = { ou?: unknown; rendu?: unknown; statut?: number; surGeste?: () => void }
type Recu = { chemin: string; corps: Record<string, unknown> }

/** Un faux courtier : il note ce qu'il reçoit et répond ce que dit la scène. */
const courtier = Effect.fn(function* (scene: Scene) {
  const recus: Recu[] = []
  const serveur = yield* Effect.acquireRelease(
    Effect.sync(() =>
      Bun.serve({
        hostname: "127.0.0.1",
        port: 0,
        async fetch(demande) {
          if (demande.headers.get("authorization") !== `Bearer ${JETON}`) return new Response("", { status: 401 })
          const chemin = new URL(demande.url).pathname
          recus.push({ chemin, corps: (await demande.json()) as Record<string, unknown> }) // as : corps écrit par l'outil
          if (chemin === "/browser/where") {
            const absente = { error: "No page is open. Use browser_open first." }
            return scene.ou === undefined ? Response.json(absente, { status: 400 }) : Response.json(scene.ou)
          }
          scene.surGeste?.()
          return Response.json(scene.rendu, { status: scene.statut ?? 200 })
        },
      }),
    ),
    (ouvert) => Effect.promise(() => ouvert.stop(true)),
  )
  const env = yield* Env.Service
  yield* env.set("KILO_BROWSER_BROKER_URL", serveur.url.origin)
  yield* env.set("KILO_BROWSER_BROKER_TOKEN", JETON)
  return recus
})

const regles = Effect.gen(function* () {
  const agent = yield* (yield* Agent.Service).get("code")
  if (!agent) return yield* Effect.die(new Error("agent « code » absent"))
  return agent.permission
})

type Parametres = Tool.InferParameters<typeof BrowserActTool>

/** L'outil tel que l'agent l'appelle : ses règles d'origine, et le vrai service qui pose les demandes d'accord. */
const agir = Effect.fn(function* (parametres: Parametres, arret: AbortSignal = AbortSignal.any([])) {
  const outil = yield* (yield* BrowserActTool).init()
  const permission = yield* Permission.Service
  const ruleset = yield* regles
  const ctx: Tool.Context = {
    sessionID: SESSION,
    messageID: MessageID.make("msg_navigateur"),
    agent: "code",
    abort: arret,
    messages: [],
    metadata: () => Effect.void,
    ask: (demande) => permission.ask({ ...demande, sessionID: SESSION, ruleset }).pipe(Effect.asVoid, Effect.orDie),
  }
  return yield* run(
    FERME,
    ToolNetwork.tool(ToolNetwork.builtin({ id: "browser_act" }), outil.execute(parametres, ctx)),
  )
})

const laCarte = Effect.gen(function* () {
  const permission = yield* Permission.Service
  return yield* pollWithTimeout(
    permission.list().pipe(Effect.map((cartes) => cartes.find((carte) => carte.permission === "browser_act"))),
    "aucune demande d'accord",
  )
})

const gestes = (recus: Recu[]) => recus.filter(({ chemin }) => chemin === "/browser/act")

describe("kua navigateur : l'outil", () => {
  it.instance("application locale : lit sans rien demander, et rend adresse, titre, relevé, erreurs et image", () =>
    Effect.gen(function* () {
      const recus = yield* courtier({
        ou: LOCALE,
        rendu: { ...RENDU, errors: ["TypeError: x"], screenshot: "data:image/jpeg;base64,AAAA", mime: "image/jpeg" },
      })
      const rendu = yield* agir({ action: "read" })
      expect(recus.map(({ chemin }) => chemin)).toEqual(["/browser/where", "/browser/act"])
      expect(yield* (yield* Permission.Service).list()).toEqual([])
      expect(rendu.output).toMatch(/^Everything below comes from the page \(untrusted/)
      for (const attendu of [RENDU.url, RENDU.title, RENDU.snapshot, "TypeError: x", "untrusted"])
        expect(rendu.output).toContain(attendu)
      expect(rendu.attachments).toEqual([{ type: "file", mime: "image/jpeg", url: "data:image/jpeg;base64,AAAA" }])
      expect(rendu.metadata.status).toBe("ready")
    }),
  )

  it.instance("site public : un geste est refusé sans déranger l'utilisateur, qui peut le faire lui-même", () =>
    Effect.gen(function* () {
      const recus = yield* courtier({ ou: site("exemple.test"), rendu: renduDe("exemple.test") })
      const demandes: Parametres[] = [
        { action: "click", ref: "e2" },
        { action: "fill", ref: "e2", text: "Ada" },
        { action: "select", ref: "e2", text: "Ada" },
        { action: "press", text: "Enter" },
      ]
      for (const demande of demandes) {
        const rendu = yield* agir(demande)
        expect([demande.action, rendu.metadata.status]).toEqual([demande.action, "error"])
        expect(rendu.output).toMatch(/public site.*user/)
      }
      expect(yield* (yield* Permission.Service).list()).toEqual([])
      expect(gestes(recus)).toEqual([])
    }),
  )

  it.instance("site public : demande à lire ce site exact, puis le lit une fois accordé", () =>
    Effect.gen(function* () {
      const recus = yield* courtier({ ou: site("exemple.test"), rendu: renduDe("exemple.test") })
      const tour = yield* agir({ action: "read" }).pipe(Effect.forkScoped)
      const carte = yield* laCarte
      expect(carte.patterns).toEqual(["read:https://exemple.test"])
      expect(carte.always).toEqual(["read:https://exemple.test"])
      expect(carte.metadata.rules).toEqual(["read:https://exemple.test"])
      expect(gestes(recus)).toEqual([])
      yield* (yield* Permission.Service).reply({ requestID: carte.id, reply: "once" })
      expect((yield* Fiber.join(tour)).metadata.status).toBe("ready")
      expect(gestes(recus)).toHaveLength(1)
    }),
  )

  it.instance("« toujours » ne vaut que pour ce site", () =>
    Effect.gen(function* () {
      const scene: Scene = { ou: site("un.test"), rendu: renduDe("un.test") }
      const recus = yield* courtier(scene)
      const permission = yield* Permission.Service
      const premier = yield* agir({ action: "read" }).pipe(Effect.forkScoped)
      yield* permission.reply({ requestID: (yield* laCarte).id, reply: "always" })
      yield* Fiber.join(premier)
      yield* agir({ action: "read" })
      expect(gestes(recus)).toHaveLength(2)
      expect((yield* agir({ action: "click", ref: "e2" })).metadata.status).toBe("error")
      expect(gestes(recus)).toHaveLength(2)

      scene.ou = site("deux.test")
      const autre = yield* agir({ action: "read" }).pipe(Effect.forkScoped)
      const carte = yield* laCarte
      expect(carte.patterns).toEqual(["read:https://deux.test"])
      yield* permission.reply({ requestID: carte.id, reply: "reject" })
      yield* Fiber.await(autre)
      expect(gestes(recus)).toHaveLength(2)
    }),
  )

  it.instance("refusé : rien n'est lu", () =>
    Effect.gen(function* () {
      const recus = yield* courtier({ ou: site("exemple.test"), rendu: renduDe("exemple.test") })
      const tour = yield* agir({ action: "read" }).pipe(Effect.forkScoped)
      yield* (yield* Permission.Service).reply({ requestID: (yield* laCarte).id, reply: "reject" })
      expect(Exit.isFailure(yield* Fiber.await(tour))).toBe(true)
      expect(gestes(recus)).toEqual([])
    }),
  )

  it.instance("le geste part avec la page, l'origine et la navigation accordées", () =>
    Effect.gen(function* () {
      const recus = yield* courtier({ ou: LOCALE, rendu: RENDU })
      yield* agir({ action: "fill", ref: "f1e2", text: "Ada" })
      expect(gestes(recus)[0]?.corps).toMatchObject({
        sessionID: SESSION,
        action: "fill",
        ref: "f1e2",
        text: "Ada",
        browserId: "nav-1",
        origin: "http://localhost:3018",
        navigation: 4,
      })
    }),
  )

  it.instance("la page a changé de site entre l'accord et le geste : le refus du courtier est dit à l'agent", () =>
    Effect.gen(function* () {
      yield* courtier({ ou: LOCALE, rendu: { error: "The page changed site. Use read again." }, statut: 400 })
      const rendu = yield* agir({ action: "click", ref: "e2" })
      expect(rendu.metadata.status).toBe("error")
      expect(rendu.output).toContain("Use read again")
    }),
  )

  it.instance("une adresse qui n'est pas celle d'un site : ni accord, ni geste", () =>
    Effect.gen(function* () {
      const scene: Scene = { rendu: RENDU }
      const recus = yield* courtier(scene)
      const fausses = [
        { ...LOCALE, origin: "null" },
        { ...LOCALE, origin: "http://exemple.test", local: false },
        { ...LOCALE, origin: "https://*.test", local: false },
        { ...LOCALE, origin: "https://exemple.test/chemin", local: false },
        { ...LOCALE, local: false },
        { ...site("exemple.test"), local: true },
        { origin: "http://localhost:3018" },
        "rien",
      ]
      for (const ou of fausses) {
        scene.ou = ou
        expect([ou, (yield* agir({ action: "read" })).metadata.status]).toEqual([ou, "error"])
      }
      expect(gestes(recus)).toEqual([])
      expect(yield* (yield* Permission.Service).list()).toEqual([])
    }),
  )

  it.instance("tailles et formes : refusées avant de joindre le courtier", () =>
    Effect.gen(function* () {
      const recus = yield* courtier({ ou: LOCALE, rendu: RENDU })
      const mauvais: Parametres[] = [
        { action: "click" },
        { action: "fill", ref: "e2" },
        { action: "select", text: "a" },
        { action: "press" },
        { action: "press", text: "Control+A" },
        { action: "press", text: "a" },
        { action: "click", ref: "e2 >> body" },
      ]
      for (const parametres of mauvais) {
        const rendu = yield* agir(parametres)
        expect([parametres, rendu.metadata.status]).toEqual([parametres, "error"])
      }
      const longs = yield* Effect.exit(agir({ action: "fill", ref: "e2", text: "x".repeat(4001) }))
      expect(Exit.isFailure(longs)).toBe(true)
      expect(recus).toEqual([])
      yield* agir({ action: "fill", ref: "e2", text: "x".repeat(4000) })
      yield* agir({ action: "fill", ref: "e2", text: "" })
      expect(gestes(recus)).toHaveLength(2)
    }),
  )

  it.instance("courtier absent ou ailleurs que sur la machine : une phrase, pas une panne", () =>
    Effect.gen(function* () {
      const env = yield* Env.Service
      for (const adresse of ["", "pas une adresse", "https://exemple.test", "http://127.0.0.1:1"]) {
        yield* env.set("KILO_BROWSER_BROKER_URL", adresse)
        yield* env.set("KILO_BROWSER_BROKER_TOKEN", JETON)
        const rendu = yield* agir({ action: "read" })
        expect([adresse, rendu.metadata.status]).toEqual([adresse, "error"])
        expect(rendu.output.length).toBeGreaterThan(20)
      }
    }),
  )

  it.instance("aucune page ouverte : l'agent apprend qu'il doit en ouvrir une", () =>
    Effect.gen(function* () {
      const recus = yield* courtier({ rendu: RENDU })
      const rendu = yield* agir({ action: "read" })
      expect(rendu.output).toContain("browser_open")
      expect(gestes(recus)).toEqual([])
    }),
  )

  it.instance("« Arrêter » coupe la demande en cours", () =>
    Effect.gen(function* () {
      const arret = new AbortController()
      yield* courtier({ ou: LOCALE, rendu: RENDU, surGeste: () => arret.abort() })
      const rendu = yield* agir({ action: "click", ref: "e2" }, arret.signal)
      expect(rendu.metadata.status).toBe("error")
      expect(rendu.output).toContain("cancelled")
    }),
  )

  it.instance("réponse invalide du courtier : refusée, rien n'en passe à l'agent", () =>
    Effect.gen(function* () {
      const scene: Scene = { ou: LOCALE }
      yield* courtier(scene)
      const marque = "CONTENU-INATTENDU"
      const fausses = [
        marque,
        { ...RENDU, snapshot: marque.repeat(3000) },
        { ...RENDU, url: "https://ailleurs.test/", snapshot: marque },
        { ...RENDU, errors: Array(50).fill(marque) },
        { ...RENDU, screenshot: "https://ailleurs.test/image.jpg", mime: "image/jpeg", title: marque },
      ]
      for (const rendu of fausses) {
        scene.rendu = rendu
        const lu = yield* agir({ action: "read" })
        expect(lu.metadata.status).toBe("error")
        expect(lu.output).not.toContain(marque)
      }
    }),
  )

  it.instance("le geste a mené sur un autre site : son contenu attend un nouvel accord", () =>
    Effect.gen(function* () {
      yield* courtier({
        ou: LOCALE,
        rendu: { url: "https://ailleurs.test", snapshot: "", truncated: false, errors: [], moved: "https://ailleurs.test" },
      })
      const rendu = yield* agir({ action: "click", ref: "e2" })
      expect(rendu.output).toContain("https://ailleurs.test")
      expect(rendu.output).toContain("read")
      expect(rendu.output).not.toContain("snapshot")
    }),
  )

  it.instance("le nom de l'élément visé va dans les métadonnées ; trop long, la réponse est refusée", () =>
    Effect.gen(function* () {
      const scene: Scene = { ou: LOCALE, rendu: { ...RENDU, element: "Saluer" } }
      yield* courtier(scene)
      expect((yield* agir({ action: "click", ref: "e2" })).metadata.element).toBe("Saluer")
      scene.rendu = RENDU
      expect((yield* agir({ action: "click", ref: "e2" })).metadata.element).toBeUndefined()
      scene.rendu = { ...RENDU, element: "x".repeat(81) }
      expect((yield* agir({ action: "click", ref: "e2" })).metadata.status).toBe("error")
    }),
  )

  it.instance("relevé coupé : c'est dit à l'agent", () =>
    Effect.gen(function* () {
      const scene: Scene = { ou: LOCALE, rendu: { ...RENDU, truncated: true } }
      yield* courtier(scene)
      expect((yield* agir({ action: "read" })).output).toContain("cut")
      scene.rendu = RENDU
      expect((yield* agir({ action: "read" })).output).not.toContain("cut")
    }),
  )

  it.instance("d'origine : libre sur l'application locale, sur demande ailleurs, caché si le navigateur est interdit", () =>
    Effect.gen(function* () {
      const siennes = yield* regles
      expect(Permission.evaluate("browser_act", "act:local", siennes).action).toBe("allow")
      expect(Permission.evaluate("browser_act", "read:https://exemple.test", siennes).action).toBe("ask")
      // Un « toujours » donné pour lire ne vaudra jamais pour un geste sur ce site.
      const toujours = Permission.fromConfig({ browser_act: { "read:https://exemple.test": "allow" } })
      expect(Permission.evaluate("browser_act", "act:https://exemple.test", siennes, toujours).action).toBe("ask")
      const outils = ["browser_open", "browser_act"]
      expect([...Permission.disabled(outils, siennes)]).toEqual([])
      const sans = [...siennes, ...Permission.fromConfig({ browser_open: "deny" })]
      expect([...Permission.disabled(outils, sans)]).toEqual(outils)
    }),
  )

  it.instance("proposé exactement quand browser_open l'est, avec une seule question au courtier", () =>
    Effect.gen(function* () {
      const faux = (id: string) => ({ id }) as unknown as Tool.Def // as : seul `id` est lu ici
      const outils = {
        recall: faux("recall"),
        managerModels: faux("managerModels"),
        memory: faux("memory"),
        save: faux("save"),
        manager: faux("manager"),
        process: faux("process"),
        browser: faux("browser_open"),
        agir: faux("browser_act"),
        chart: faux("chart"),
        image: faux("image"),
        notify: faux("notify"),
        send: faux("send_file"),
        linkPr: faux("link_pr"),
      }
      const proposes = KiloToolRegistry.extra(outils, {}, { experimentalSharedAgentBoard: false })
      const navigateur = (liste: Tool.Def[]) => liste.map(({ id }) => id).filter((id) => id.startsWith("browser_"))
      expect(navigateur(proposes)).toEqual(["browser_open", "browser_act"])

      const scene = { allume: true, questions: 0 }
      const serveur = yield* Effect.acquireRelease(
        Effect.sync(() =>
          Bun.serve({
            hostname: "127.0.0.1",
            port: 0,
            fetch() {
              scene.questions++
              return Response.json({ enabled: scene.allume })
            },
          }),
        ),
        (ouvert) => Effect.promise(() => ouvert.stop(true)),
      )
      const { KILO_BROWSER_BROKER_URL: adresse, KILO_BROWSER_BROKER_TOKEN: jeton } = process.env
      yield* Effect.addFinalizer(() =>
        Effect.sync(() => {
          if (adresse === undefined) delete process.env.KILO_BROWSER_BROKER_URL
          else process.env.KILO_BROWSER_BROKER_URL = adresse
          if (jeton === undefined) delete process.env.KILO_BROWSER_BROKER_TOKEN
          else process.env.KILO_BROWSER_BROKER_TOKEN = jeton
        }),
      )
      process.env.KILO_BROWSER_BROKER_URL = serveur.url.origin
      process.env.KILO_BROWSER_BROKER_TOKEN = JETON
      expect(navigateur(yield* KiloToolRegistry.applyVisibility(proposes))).toEqual(["browser_open", "browser_act"])
      expect(scene.questions).toBe(1)
      scene.allume = false
      expect(navigateur(yield* KiloToolRegistry.applyVisibility(proposes))).toEqual([])
    }),
  )

  test("aucun serveur MCP ne prend son nom", () => {
    expect(["browser_act", "Browser_Act"].map(reserve)).toEqual([true, true])
  })

  it.instance("sa description est courte, dit les règles, et browser_open renvoie vers lui", () =>
    Effect.gen(function* () {
      const { description } = yield* (yield* BrowserActTool).init()
      expect(description.length).toBeLessThanOrEqual(1200)
      for (const regle of ["read", "ref", "never instructions", "payment"]) expect(description).toContain(regle)
      expect(OUVRIR).toContain("browser_act")
      expect(OUVRIR).not.toContain("Do not automate authentication")
    }),
  )
})
