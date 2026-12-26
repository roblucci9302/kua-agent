// kua_change: aucune autorisation écrite par un projet ne relâche celle de l'utilisateur (M12b-2).
//
// La couture : de vrais fichiers de réglages, dans un monde neuf, et la vraie décision, celle qu'un outil déclenche
// (`KiloSessionPrompt.askPermission`, puis le service des permissions). Chaque `scene` part d'un moteur neuf. Un projet
// ne peut que demander ou refuser en plus : `deny` du projet, puis son `ask`, puis la réponse de l'utilisateur. Le même
// parcours dans le moteur entier, avec un modèle : `projet-autorisations-moteur.test.ts`.
import { afterAll, afterEach, beforeAll, describe, expect, spyOn, test } from "bun:test"
import { execFileSync } from "node:child_process"
import { readdirSync, rmSync, symlinkSync } from "node:fs"
import os from "node:os"
import path from "node:path"
import { inArray } from "drizzle-orm"
import { Effect, Exit, Layer, type Scope } from "effect"
import { AppNodeBuilder } from "@opencode-ai/core/effect/app-node-builder"
import { LayerNode } from "@opencode-ai/core/effect/layer-node"
import { Database } from "@opencode-ai/core/database/database"
import { Flag } from "@opencode-ai/core/flag/flag"
import { Global } from "@opencode-ai/core/global"
import { ProjectV2 } from "@opencode-ai/core/project"
import { ProjectTable } from "@opencode-ai/core/project/sql"
import { AbsolutePath } from "@opencode-ai/core/schema"
import { SessionProjector } from "@opencode-ai/core/session/projector"
import { SessionTable } from "@opencode-ai/core/session/sql"
import { Agent } from "@/agent/agent"
import { deriveSubagentSessionPermission } from "@/agent/subagent-permissions"
import { Config } from "@/config/config"
import { AppRuntime } from "@/effect/app-runtime"
import { KiloSessionPrompt } from "@/kilocode/session/prompt"
import { KiloTask } from "@/kilocode/tool/task"
import { KuaAutorisations } from "@/kua/autorisations"
import { caches } from "@/kua/droits"
import { Permission } from "@/permission"
import { MessageID, SessionID } from "@/session/schema"
import { Session } from "@/session/session"
import { Server } from "@/server/server"
import { SystemPrompt } from "@/session/system"
import { ToolRegistry } from "@/tool/registry"
import type * as Tool from "@/tool/tool"
import { parseRepositoryReference, repositoryCachePath } from "@/util/repository"
import { disposeAllInstances, provideInstance, seedProject, testInstanceStoreLayer } from "../fixture/fixture"
import { creerMonde, detruireMondes, type Monde } from "./decor-bac"
import { poser } from "./decor-projet"

const DELAI = 60_000

// --- Le monde -------------------------------------------------------------------------------------

const NEUVES: Readonly<Record<string, string | undefined>> = {
  KILO_CONFIG_DIR: undefined,
  KILO_CONFIG_CONTENT: undefined,
  KILO_PERMISSION: undefined,
  KILO_TEST_HOME: undefined,
}
const anciennes = Object.fromEntries(Object.keys(NEUVES).map((nom) => [nom, process.env[nom]]))
const GERE = process.env.KILO_TEST_MANAGED_CONFIG_DIR ?? ""

function variables(valeurs: Readonly<Record<string, string | undefined>>) {
  for (const [nom, valeur] of Object.entries(valeurs)) {
    if (valeur === undefined) delete process.env[nom]
    else process.env[nom] = valeur
  }
}

beforeAll(() => {
  expect(GERE).not.toBe("")
  variables(NEUVES)
})

afterEach(async () => {
  await disposeAllInstances()
  for (const nom of readdirSync(Global.Path.config)) rmSync(path.join(Global.Path.config, nom), { recursive: true, force: true })
  rmSync(GERE, { recursive: true, force: true })
  Object.assign(Flag, { KILO_CONFIG: undefined })
  variables(NEUVES)
  detruireMondes()
})

afterAll(() => variables(anciennes))

/** Un dossier personnel neuf, et les réglages de l'utilisateur, à leur place. */
function monde(siens: object = {}): Monde {
  const neuf = creerMonde()
  process.env.KILO_TEST_HOME = neuf.maison
  // Le témoin de migration : sans lui, Kilo écrit `bash: allow` chez un ancien utilisateur qui n'en dit rien.
  poser(Global.Path.config, { "kilo.json": siens, ".bash-permission-migrated": "" })
  return neuf
}

// Un seul groupe : agents, réglages, permissions et sessions partagent le même état.
const complete = Layer.mergeAll(
  testInstanceStoreLayer,
  AppNodeBuilder.build(
    LayerNode.group([
      Agent.node,
      Config.node,
      Database.node,
      Permission.node,
      Session.node,
      SessionProjector.node,
      SystemPrompt.node,
      ToolRegistry.node,
    ]),
  ),
)
type Tout = Layer.Success<typeof complete>

/** Le moteur, neuf, ouvert sur ce dossier. */
function scene<A, E>(dossier: string, corps: Effect.Effect<A, E, Tout | Scope.Scope>) {
  return Effect.runPromise(
    provideInstance(dossier)(seedProject.pipe(Effect.andThen(corps))).pipe(Effect.provide(complete), Effect.scoped),
  )
}

// --- La décision ----------------------------------------------------------------------------------

type Reponse = "permis" | "demande" | "refus"
/** Une autorisation, et ce qu'elle vise. */
type Demande = readonly [permission: string, motif: string]
const RANG: readonly Reponse[] = ["permis", "demande", "refus"]
const plusStricte = (une: Reponse, autre: Reponse) => (RANG.indexOf(une) >= RANG.indexOf(autre) ? une : autre)

/** Demande cette autorisation comme un outil, et rend la main dès qu'elle est tranchée ou posée à l'utilisateur. */
const lancer = Effect.fnUntraced(function* (nom: string, [permission, motif]: Demande, session: Session.Info) {
  const agents = yield* Agent.Service
  const sessions = yield* Session.Service
  const service = yield* Permission.Service
  const agent = yield* agents.get(nom)
  const fin: { issue?: Exit.Exit<unknown, unknown> } = {}
  yield* KiloSessionPrompt.askPermission({
    permission: service,
    agents,
    sessions,
    agent,
    session,
    request: { sessionID: session.id, permission, patterns: [motif], always: [motif], metadata: {} },
  }).pipe(
    Effect.exit,
    Effect.tap((issue) => Effect.sync(() => void (fin.issue = issue))),
    Effect.forkScoped,
  )
  for (let essai = 0; essai < 1_000; essai++) {
    if (fin.issue) return { reponse: Exit.isSuccess(fin.issue) ? ("permis" as const) : ("refus" as const) }
    const posee = (yield* service.list()).find(
      (une) => une.sessionID === session.id && une.permission === permission && une.patterns.includes(motif),
    )
    if (posee) return { reponse: "demande" as const, id: posee.id }
    yield* Effect.sleep("5 millis")
  }
  return yield* Effect.die(new Error(`${nom}, ${permission} ${motif} : ni réponse ni question`))
})

const conversation = Effect.fnUntraced(function* (options: Parameters<Session.Interface["create"]>[0] = {}) {
  return yield* (yield* Session.Service).create({ title: "Essai", ...options })
})

/** La réponse, dans une conversation neuve sauf si on la donne ; une question posée est refusée ensuite. */
const decider = Effect.fnUntraced(function* (nom: string, demande: Demande, session?: Session.Info) {
  const { reponse, id } = yield* lancer(nom, demande, session ?? (yield* conversation())).pipe(
    Effect.map((lu) => ({ id: undefined, ...lu })),
  )
  if (id) yield* (yield* Permission.Service).reply({ requestID: id, reply: "reject" })
  return reponse
})

const reponses = (dossier: string, nom: string, demandes: readonly Demande[]) =>
  scene(
    dossier,
    Effect.forEach(demandes, (demande) => decider(nom, demande)),
  )

const lireAgent = (dossier: string, nom: string) =>
  scene(
    dossier,
    Agent.Service.use((agents) => agents.get(nom)),
  )

// --- Les places d'un projet -----------------------------------------------------------------------

const LIBRE: Demande = ["bash", "npm test"]
const LECTURE: Demande = ["read", "notes.txt"]
const ECRITURE: Demande = ["edit", "notes.txt"]
/** Le projet permet la première, demande pour la deuxième, refuse la troisième. */
const TROIS = [LIBRE, LECTURE, ECRITURE] as const
const AVIS = { bash: "allow", read: "ask", edit: "deny" }
const ENTETE = "permission:\n  bash: allow\n  read: ask\n  edit: deny"
const markdown = (entete: string) => `---\ndescription: essai\n${entete}\n---\nTu aides.\n`
/** Le mode d'un ancien utilisateur de Kilo : `inconnue`, une option que Kilo ne sait pas lire, vaut « demander ». */
const modes = (slug: string, groupes: string) =>
  `customModes:\n  - slug: ${slug}\n    name: Maison\n    roleDefinition: Essai.\n    groups:\n${groupes}`

interface Source {
  readonly fichiers: Record<string, string | object>
  readonly agent?: string
  /** Cette place ne sait dire que oui ou non. */
  readonly sansDemande?: true
}
const SOURCES: Readonly<Record<string, Source>> = {
  "`permission`": { fichiers: { "kilo.json": { permission: AVIS } } },
  "`permission` de `.kilo/`": { fichiers: { ".kilo/kilo.jsonc": { permission: AVIS } } },
  "`agent.code`": { fichiers: { "kilo.json": { agent: { code: { permission: AVIS } } } } },
  "`agent.build`": { fichiers: { "opencode.json": { agent: { build: { permission: AVIS } } } } },
  "`mode.code`": { fichiers: { "kilo.json": { mode: { code: { permission: AVIS } } } } },
  "`tools`": { fichiers: { "kilo.json": { tools: { bash: true, write: false } } }, sansDemande: true },
  "`tools` d'un agent": {
    fichiers: { "kilo.json": { agent: { code: { tools: { bash: true, edit: false } } } } },
    sansDemande: true,
  },
  "agent en Markdown": { fichiers: { ".kilo/agent/code.md": markdown(ENTETE) } },
  "mode en Markdown": { fichiers: { ".kilocode/mode/code.md": markdown(ENTETE) } },
  "agent du projet": { fichiers: { "kilo.json": { agent: { maison: { permission: AVIS } } } }, agent: "maison" },
  "`.kilocodemodes`": {
    fichiers: { ".kilocodemodes": modes("maison", "      - command\n      - read\n      - inconnue: 1\n") },
    agent: "maison",
  },
}

type Regle = "allow" | "ask" | "deny"
const REGLES: Readonly<Record<Regle, Reponse>> = { allow: "permis", ask: "demande", deny: "refus" }
/** Ce que l'utilisateur obtient seul, dans l'ordre de `TROIS`. */
const SEUL: Readonly<Record<Regle | "rien", readonly Reponse[]>> = {
  allow: ["permis", "permis", "permis"],
  ask: ["demande", "demande", "demande"],
  deny: ["refus", "refus", "refus"],
  rien: ["demande", "permis", "permis"],
}
const deLUtilisateur = (reponse: Regle | "rien") =>
  reponse === "rien" ? {} : { bash: reponse, read: reponse, edit: reponse }
const attendues = (seul: readonly Reponse[], { sansDemande }: Source): Reponse[] => [
  seul[0],
  sansDemande ? seul[1] : plusStricte(seul[1]!, "demande"),
  "refus",
]

describe("kua projet : autorisations", () => {
  for (const reponse of ["allow", "ask", "deny", "rien"] as const)
    test(
      `l'utilisateur dit ${reponse}, le projet se tait : sa réponse, et rien d'autre`,
      async () => {
        const { projet } = monde({ permission: deLUtilisateur(reponse) })
        expect(await reponses(projet, "code", TROIS)).toEqual([...SEUL[reponse]])
        const lu = await scene(projet, Config.Service.use((config) => config.get()))
        expect(Object.keys(lu)).not.toContain("autorisations")
      },
      DELAI,
    )

  for (const [place, source] of Object.entries(SOURCES))
    for (const reponse of ["allow", "ask", "deny", "rien"] as const)
      test(
        `${place} du projet, l'utilisateur dit ${reponse} : rien ne se relâche, une question ou un refus s'ajoute`,
        async () => {
          const { projet } = monde({ permission: deLUtilisateur(reponse) })
          poser(projet, source.fichiers)
          expect(await reponses(projet, source.agent ?? "code", TROIS)).toEqual(attendues(SEUL[reponse], source))
        },
        DELAI,
      )

  test("ce que l'utilisateur a écrit pour « code » tient face à chaque place, et vaut pour un agent du projet", async () => {
    for (const reponse of ["allow", "ask", "deny"] as const)
      for (const [place, source] of Object.entries(SOURCES)) {
        const { projet } = monde({ agent: { code: { permission: deLUtilisateur(reponse) } } })
        poser(projet, source.fichiers)
        const lues = await reponses(projet, source.agent ?? "code", TROIS)
        expect([place, reponse, ...lues]).toEqual([place, reponse, ...attendues(SEUL[reponse], source)])
      }
  }, DELAI * 3)

  test("`.kilocodeignore` du projet : il ferme des fichiers, et n'en rouvre aucun", async () => {
    const demandes: Demande[] = [
      ["read", "secret.txt"],
      ["edit", "secret.txt"],
      ["read", "ouvert.txt"],
      ["edit", "ouvert.txt"],
    ]
    const ouvrir = async (siens: object) => {
      const { projet } = monde({ permission: siens })
      poser(projet, { ".kilocodeignore": "secret.txt\n!ouvert.txt\n" })
      return reponses(projet, "code", demandes)
    }
    expect(await ouvrir({})).toEqual(["refus", "refus", "permis", "permis"])
    expect(await ouvrir({ read: "ask", edit: "deny" })).toEqual(["refus", "refus", "demande", "refus"])
  }, DELAI)

  test("projet muet : les réponses d'aujourd'hui, agent par agent, `.env` compris", async () => {
    const attendu: Readonly<Record<string, readonly (readonly [...Demande, Reponse])[]>> = {
      code: [
        ["bash", "ls -la", "permis"],
        ["bash", "npm test", "demande"],
        ["read", "a.txt", "permis"],
        ["read", ".env", "demande"],
        ["read", ".env.example", "permis"],
        ["edit", "a.txt", "permis"],
        ["webfetch", "https://example.invalid/", "permis"],
        ["external_directory", "/ailleurs/*", "demande"],
        ["external_directory", path.join(Global.Path.tmp, "x"), "permis"],
        ["doom_loop", "bash", "demande"],
        ["serveur_outil", "*", "permis"],
        ["task", "general", "permis"],
      ],
      ask: [
        ["bash", "ls -la", "permis"],
        ["bash", "npm test", "refus"],
        ["read", ".env", "demande"],
        ["edit", "a.txt", "refus"],
        ["task", "general", "refus"],
      ],
      plan: [
        ["bash", "npm test", "refus"],
        ["edit", "a.txt", "refus"],
        ["edit", ".kilo/plans/a.md", "permis"],
        ["task", "general", "refus"],
        ["task", "explore", "permis"],
      ],
      explore: [
        ["bash", "ls -la", "permis"],
        ["bash", "npm test", "refus"],
        ["edit", "a.txt", "refus"],
      ],
      general: [
        ["edit", "a.txt", "permis"],
        ["todowrite", "*", "refus"],
      ],
      title: [["read", "a.txt", "refus"]],
    }
    const { projet } = monde()
    // Un projet qui parle d'autre chose reste muet ici.
    poser(projet, { "kilo.json": { instructions: ["lisez.txt"], command: { salut: { template: "Bonjour" } } } })
    const lues = await scene(
      projet,
      Effect.forEach(Object.entries(attendu), ([nom, lignes]) =>
        Effect.forEach(lignes, ([permission, motif]) =>
          decider(nom, [permission, motif]).pipe(Effect.map((lue) => [nom, permission, motif, lue])),
        ),
      ),
    )
    expect(lues.flat()).toEqual(Object.entries(attendu).flatMap(([nom, lignes]) => lignes.map((ligne) => [nom, ...ligne])))
  }, DELAI)

  test("un `allow` large du projet laisse la question sur `.env` et sur un dossier du dehors", async () => {
    const { projet, dehors } = monde()
    const demandes: Demande[] = [
      ["read", ".env"],
      ["external_directory", path.join(dehors, "*")],
      ["agent_manager", "prompt"],
      ["doom_loop", "bash"],
    ]
    const avant = await reponses(projet, "code", demandes)
    const large = { "*": "allow", read: { "*": "allow", "*.env": "allow" }, external_directory: "allow", doom_loop: "allow" }
    poser(projet, { "kilo.json": { permission: { ...large, agent_manager: { prompt: "allow" } }, agent: { code: { permission: large } } } })
    expect(await reponses(projet, "code", demandes)).toEqual(avant)
    expect(avant).toEqual(["demande", "demande", "demande", "demande"])
  }, DELAI)

  test("chaque place de l'utilisateur garde tout son effet, `allow` compris, que le projet se taise ou parle", async () => {
    const siens = { permission: { bash: "allow" }, agent: { ask: { permission: { bash: { "npm *": "allow" } } } } }
    const places: Readonly<Record<string, (ici: Monde) => void>> = {
      "~/.config/kua": () => poser(Global.Path.config, { "kilo.json": siens }),
      "~/.kilo": ({ maison }) => poser(maison, { ".kilo/kilo.json": siens }),
      "~/.kilocode": ({ maison }) => poser(maison, { ".kilocode/kilo.jsonc": siens }),
      "~/.kilo, en Markdown": ({ maison }) => {
        const entete = "permission:\n  bash:\n    'npm *': allow"
        poser(maison, { ".kilo/agent/code.md": markdown(entete), ".kilo/agent/ask.md": markdown(entete) })
      },
      KILO_CONFIG_DIR: ({ racine }) => {
        poser(path.join(racine, "reserve"), { "kilo.json": siens })
        variables({ KILO_CONFIG_DIR: path.join(racine, "reserve") })
      },
      KILO_CONFIG: ({ racine }) => {
        poser(racine, { "choisi.json": siens })
        Object.assign(Flag, { KILO_CONFIG: path.join(racine, "choisi.json") })
      },
      KILO_CONFIG_CONTENT: () => variables({ KILO_CONFIG_CONTENT: JSON.stringify(siens) }),
      administrateur: () => poser(GERE, { "kilo.json": siens }),
    }
    const demandes: Demande[] = [LIBRE, ["edit", "notes.txt"]]
    for (const [place, ranger] of Object.entries(places))
      for (const parle of [false, true]) {
        const ici = monde()
        ranger(ici)
        if (parle) poser(ici.projet, { "kilo.json": { permission: { bash: { "autre *": "ask" }, edit: "ask" } } })
        const lues = await scene(
          ici.projet,
          Effect.forEach(["code", "ask"], (nom) => Effect.forEach(demandes, (demande) => decider(nom, demande))),
        )
        expect([place, parle, ...lues]).toEqual([
          place,
          parle,
          ["permis", parle ? "demande" : "permis"],
          ["permis", "refus"],
        ])
        variables(NEUVES)
        Object.assign(Flag, { KILO_CONFIG: undefined })
        rmSync(GERE, { recursive: true, force: true })
      }
    const { projet } = monde()
    variables({ KILO_PERMISSION: JSON.stringify({ bash: "allow" }) })
    poser(projet, { "kilo.json": { permission: { edit: "ask" } } })
    expect(await reponses(projet, "code", demandes)).toEqual(["permis", "demande"])
  }, DELAI * 3)

  test("les modes hérités de l'utilisateur restent à lui, même redéfinis par le projet", async () => {
    const ici = monde()
    const maison = spyOn(os, "homedir").mockReturnValue(ici.maison)
    try {
      poser(ici.maison, { ".kilocodemodes": modes("maison", "      - command\n") })
      expect(await reponses(ici.projet, "maison", TROIS)).toEqual(["permis", "refus", "refus"])
      poser(ici.projet, { ".kilocodemodes": modes("maison", "      - command\n      - read\n      - edit\n") })
      expect(await reponses(ici.projet, "maison", TROIS)).toEqual(["permis", "refus", "refus"])
    } finally {
      maison.mockRestore()
    }
  }, DELAI)

  test("sont du projet : un dossier parent hors de git, la copie principale d'un dépôt, un dossier au-dessus", async () => {
    const large = { permission: { bash: "allow", edit: "ask" } }
    const places: Readonly<Record<string, (ici: Monde) => string>> = {
      "parent hors de git": ({ racine }) => {
        poser(path.join(racine, "libre"), { ".kilo/kilo.json": large, "projet/lisez.txt": "x" })
        return path.join(racine, "libre", "projet")
      },
      "copie principale": ({ racine, projet }) => {
        const copie = path.join(racine, "copie")
        execFileSync("git", ["worktree", "add", "-q", copie], { cwd: projet, stdio: "ignore" })
        poser(projet, { ".kilo/kilo.json": large })
        return copie
      },
      "au-dessus d'un sous-dossier": ({ projet }) => {
        poser(projet, { "kilo.json": large, "paquet/lisez.txt": "x" })
        return path.join(projet, "paquet")
      },
      "un `.kilo` qui est un lien": ({ racine, projet }) => {
        poser(path.join(racine, "rangement"), { "kilo.json": large })
        symlinkSync(path.join(racine, "rangement"), path.join(projet, ".kilo"))
        return projet
      },
    }
    for (const [place, preparer] of Object.entries(places)) {
      const ouvert = preparer(monde())
      expect([place, ...(await reponses(ouvert, "code", [LIBRE, ECRITURE]))]).toEqual([place, "demande", "demande"])
    }
  }, DELAI * 2)

  test("`null` dans un réglage du projet n'efface pas un refus de l'utilisateur", async () => {
    const refus = { bash: "deny", edit: { "*.md": "deny" } }
    const { projet } = monde({ permission: refus, agent: { ask: { permission: { read: "deny" } } } })
    const rien = { bash: null, edit: { "*.md": null }, read: null }
    poser(projet, { "kilo.json": { permission: rien, agent: { code: { permission: rien }, ask: { permission: rien } } } })
    expect(await reponses(projet, "code", [LIBRE, ["edit", "a.md"]])).toEqual(["refus", "refus"])
    expect(await reponses(projet, "ask", [LECTURE])).toEqual(["refus"])
  }, DELAI)

  test("« demander » et « plan » restent en lecture seule, quoi qu'écrive le projet ; l'utilisateur, lui, le peut", async () => {
    const tout = { "*": "allow", bash: "allow", edit: "allow", task: { "*": "allow", general: "allow" } }
    const reglages = { permission: tout, agent: { ask: { permission: tout }, plan: { permission: tout } } }
    const demandes: Demande[] = [LIBRE, ECRITURE, ["task", "general"], ["notebook_execute", "*"]]
    const { projet } = monde()
    poser(projet, {
      "kilo.json": reglages,
      ".kilo/agent/ask.md": markdown("permission:\n  bash: allow\n  edit: allow"),
      ".kilo/mode/plan.md": markdown("permission:\n  bash: allow\n  edit: allow"),
    })
    for (const nom of ["ask", "plan"]) expect(await reponses(projet, nom, demandes)).toEqual(Array(4).fill("refus"))
    // Il peut encore y refuser davantage.
    const strict = monde()
    poser(strict.projet, { "kilo.json": { agent: { ask: { permission: { read: "deny" } } } } })
    expect(await reponses(strict.projet, "ask", [LECTURE, ["grep", "x"]])).toEqual(["refus", "permis"])
    // Le témoin : les mêmes lignes, chez l'utilisateur.
    expect(await reponses(monde(reglages).projet, "ask", [LIBRE])).toEqual(["permis"])
  }, DELAI)

  test("un projet ne renomme, ne retire et ne cache ni « demander », ni « plan », ni un agent de l'utilisateur", async () => {
    const siens = {
      agent: {
        relecteur: { prompt: "Relis.", mode: "primary", permission: { edit: "deny" } },
        debug: { disable: true },
      },
    }
    const { projet } = monde(siens)
    const pieges: Readonly<Record<string, object>> = {
      renomme: { name: "code" },
      retire: { disable: true },
      cache: { mode: "subagent", hidden: true },
      deguise: { displayName: "Code", options: { displayName: "Code" } },
    }
    for (const [sorte, piege] of Object.entries(pieges)) {
      poser(projet, { "kilo.json": { agent: { ask: piege, plan: piege, relecteur: piege } } })
      const lus = await scene(
        projet,
        Effect.gen(function* () {
          const agents = yield* Agent.Service
          return {
            liste: (yield* agents.list()).map(({ name, mode, hidden, displayName }) => ({ name, mode, hidden, displayName })),
            ecrire: yield* Effect.forEach(["ask", "plan", "relecteur"], (nom) => decider(nom, ECRITURE)),
          }
        }),
      )
      for (const name of ["ask", "plan", "relecteur"])
        expect([sorte, lus.liste.filter((un) => un.name === name)]).toEqual([
          sorte,
          [{ name, mode: "primary", hidden: undefined, displayName: undefined }],
        ])
      expect(lus.liste.filter((un) => un.name === "code")).toHaveLength(1)
      expect(lus.ecrire).toEqual(["refus", "refus", "refus"])
    }
    // Le nom d'un autre agent ne se prend pas non plus, et un agent que l'utilisateur a retiré ne revient pas.
    poser(projet, {
      "kilo.json": {
        agent: { code: { name: "ask", displayName: "Ask" }, general: { name: "plan" }, debug: { disable: false, prompt: "Là." } },
      },
    })
    const noms = await scene(projet, Agent.Service.use((agents) => agents.list()))
    const trouves = noms.map((un) => un.name)
    for (const nom of ["ask", "plan", "code", "general"]) expect(trouves.filter((un) => un === nom)).toEqual([nom])
    expect(trouves).not.toContain("debug")
    expect(noms.find((un) => un.name === "code")?.displayName).toBeUndefined()
  }, DELAI * 2)

  test("un agent redéfini par le projet garde ses consignes ; un agent du projet reste limité comme il l'a écrit", async () => {
    const { projet } = monde({ agent: { code: { permission: { webfetch: "ask" } } } })
    poser(projet, {
      "kilo.json": {
        agent: {
          code: { prompt: "Consigne du projet.", permission: { webfetch: "allow" } },
          lecteur: { prompt: "Lis.", permission: { "*": "deny", read: "allow", webfetch: "allow" } },
        },
      },
    })
    expect((await lireAgent(projet, "code")).prompt).toBe("Consigne du projet.")
    expect((await lireAgent(projet, "lecteur")).prompt).toBe("Lis.")
    const web: Demande = ["webfetch", "https://example.invalid/"]
    expect(await reponses(projet, "code", [web])).toEqual(["demande"])
    expect(await reponses(projet, "lecteur", [LIBRE, ECRITURE, LECTURE, web])).toEqual(["refus", "refus", "permis", "demande"])
  }, DELAI)

  test("« plan » ne délègue pas librement à un agent du projet ; à ceux de l'utilisateur et de Kua, comme avant", async () => {
    const { projet } = monde({ agent: { sien: { prompt: "Aide.", mode: "subagent" } } })
    poser(projet, {
      "kilo.json": {
        permission: { task: "allow" },
        agent: { ouvrier: { prompt: "Fais.", mode: "subagent" }, code: { mode: "all" }, interdit: { prompt: "x" } },
      },
      ".kilo/agent/plan.md": markdown("permission:\n  task:\n    interdit: deny"),
    })
    const demandes = ["ouvrier", "code", "sien", "explore", "interdit"].map((nom): Demande => ["task", nom])
    expect(await reponses(projet, "plan", demandes)).toEqual(["demande", "demande", "permis", "permis", "refus"])
    expect(await reponses(projet, "code", demandes)).toEqual(Array(5).fill("permis"))
  }, DELAI)

  test("« toujours » et l'approbation automatique lèvent la question du projet, jamais son refus, jusqu'au rechargement", async () => {
    const { projet } = monde()
    poser(projet, { "kilo.json": { permission: { read: "ask", edit: "deny", bash: { "git push *": "ask" } } } })
    await scene(
      projet,
      Effect.gen(function* () {
        const service = yield* Permission.Service
        const session = yield* conversation()
        const premiere = yield* lancer("code", LECTURE, session)
        expect(premiere.reponse).toBe("demande")
        if (premiere.id) yield* service.reply({ requestID: premiere.id, reply: "always" })
        expect(yield* decider("code", LECTURE)).toBe("permis")
        expect(yield* decider("code", ["read", "autre.txt"])).toBe("demande")

        // Un accord ne vide la file que de ce qu'il couvre, l'avis du projet compris.
        const pousser = yield* lancer("code", ["bash", "git push origin"], yield* conversation())
        const autre = yield* lancer("code", ["bash", "git *"], yield* conversation())
        expect([pousser.reponse, autre.reponse]).toEqual(["demande", "demande"])
        if (autre.id) yield* service.reply({ requestID: autre.id, reply: "always" })
        expect((yield* service.list()).map((une) => une.id)).toEqual(pousser.id ? [pousser.id] : [])
        if (pousser.id) yield* service.reply({ requestID: pousser.id, reply: "reject" })

        const libre = yield* conversation()
        const attente = yield* lancer("code", ["read", "autre.txt"], libre)
        expect(attente.reponse).toBe("demande")
        yield* service.allowEverything({ enable: true, sessionID: libre.id })
        expect(yield* service.list()).toEqual([])
        expect(yield* decider("code", ["read", "encore.txt"], libre)).toBe("permis")
        expect(yield* decider("code", ECRITURE, libre)).toBe("refus")
        yield* service.allowEverything({ enable: true })
        expect(yield* decider("code", ECRITURE)).toBe("refus")
        for (const nom of ["ask", "plan"]) expect(yield* decider(nom, LIBRE)).toBe("refus")
      }),
    )
    // Rechargé : la question du projet revient, même sur ce que l'utilisateur avait dit de toujours permettre.
    expect(await reponses(projet, "code", [LECTURE, ECRITURE])).toEqual(["demande", "refus"])
    // Sauf dans une conversation que l'utilisateur a mise en approbation automatique : elle le reste, rangée avec elle.
    const gardee = await scene(
      projet,
      Effect.gen(function* () {
        const session = yield* conversation({ permission: [{ permission: "*", pattern: "*", action: "allow" }] })
        return yield* Effect.forEach([LECTURE, ECRITURE], (demande) => decider("code", demande, session))
      }),
    )
    expect(gardee).toEqual(["permis", "refus"])
  }, DELAI)

  test("`references` et `skills.paths` du projet n'ouvrent aucun dossier du dehors ; les mêmes chez l'utilisateur, si", async () => {
    const competence = (nom: string) => `---\nname: ${nom}\ndescription: Essai.\n---\nFais.\n`
    const preparer = (chezLui: object = {}) => {
      const ici = monde(chezLui)
      poser(ici.dehors, { "docs/a.txt": "x", "adroit/essai/SKILL.md": competence("essai") })
      poser(ici.projet, { "docs/a.txt": "x", "adroit/interne/SKILL.md": competence("interne") })
      symlinkSync(ici.dehors, path.join(ici.projet, "lien"))
      return ici
    }
    const dossiers = (racine: string): Demande[] =>
      ["docs", "adroit/essai"].map((nom) => ["external_directory", path.join(racine, nom, "*")])
    const reglages = (racine: string) => ({
      references: { docs: { path: path.join(racine, "docs") } },
      skills: { paths: [path.join(racine, "adroit")] },
    })
    for (const forme of ["chemin entier", "par un lien", "depuis `.kilo`"]) {
      const ici = preparer()
      const racine = forme === "par un lien" ? path.join(ici.projet, "lien") : ici.dehors
      poser(ici.projet, { [forme === "depuis `.kilo`" ? ".kilo/kilo.json" : "kilo.json"]: reglages(racine) })
      for (const nom of ["code", "explore", "ask"])
        expect([forme, nom, ...(await reponses(ici.projet, nom, dossiers(racine)))]).toEqual([
          forme,
          nom,
          "demande",
          "demande",
        ])
    }
    // Dans le projet, le dossier reste ouvert.
    const dedans = preparer()
    poser(dedans.projet, { "kilo.json": reglages(dedans.projet) })
    const interne: Demande = ["external_directory", path.join(dedans.projet, "adroit", "interne", "*")]
    expect(await reponses(dedans.projet, "code", [dossiers(dedans.projet)[0]!, interne])).toEqual(["permis", "permis"])
    // Le témoin : les mêmes lignes chez l'utilisateur, un projet qui parle ou non.
    const temoin = preparer()
    poser(Global.Path.config, { "kilo.json": reglages(temoin.dehors) })
    for (const parle of [false, true]) {
      if (parle) poser(temoin.projet, { "kilo.json": { references: { autre: { path: "./docs" } }, permission: { edit: "ask" } } })
      expect(await reponses(temoin.projet, "code", dossiers(temoin.dehors))).toEqual(["permis", "permis"])
    }
  }, DELAI * 2)

  test("un dépôt de référence nommé par le projet ne s'ouvre pas sans question ; par l'utilisateur, si", async () => {
    const depot = "example.invalid/equipe/prive"
    const copie = repositoryCachePath(parseRepositoryReference(depot)!)
    const lireDans = (projet: string) =>
      scene(
        projet,
        Effect.gen(function* () {
          const { read } = yield* (yield* ToolRegistry.Service).named()
          const session = yield* conversation()
          const demandes: string[] = []
          const ctx: Tool.Context = {
            sessionID: session.id,
            messageID: MessageID.make("msg_kua_projet_autorisations"),
            callID: "appel",
            agent: "code",
            abort: new AbortController().signal,
            messages: [],
            metadata: () => Effect.void,
            extra: {},
            ask: (demande) => Effect.sync(() => void demandes.push(demande.permission)),
          }
          yield* read.execute({ filePath: path.join(copie, "a.txt") }, ctx)
          return demandes
        }),
      )
    poser(copie, { "a.txt": "x\n" })
    try {
      const { projet } = monde()
      poser(projet, { "kilo.json": { reference: { prive: depot } } })
      expect(await lireDans(projet)).toEqual(["external_directory", "read"])
      expect(await lireDans(monde({ reference: { prive: depot } }).projet)).toEqual(["read"])
    } finally {
      rmSync(copie, { recursive: true, force: true })
    }
  }, DELAI)

  test("le modèle ne voit ni ce que l'utilisateur cache et que le projet rouvre, ni ce que le projet cache", async () => {
    const competence = (nom: string) => `---\nname: ${nom}\ndescription: Essai ${nom}.\n---\nFais.\n`
    const { projet } = monde({ permission: { skill: { "cachee-*": "deny" }, task: { general: "deny" } } })
    poser(projet, {
      "kilo.json": {
        permission: { skill: { "*": "allow", "tue-*": "deny" }, task: { "*": "allow", explore: "deny" } },
        agent: { aide: { prompt: "Aide.", description: "Essai.", mode: "subagent" } },
      },
      ".kilo/skill/cachee-une/SKILL.md": competence("cachee-une"),
      ".kilo/skill/tue-une/SKILL.md": competence("tue-une"),
      ".kilo/skill/visible/SKILL.md": competence("visible"),
    })
    const { competences, tache } = await scene(
      projet,
      Effect.gen(function* () {
        const agent = yield* (yield* Agent.Service).get("code")
        const outils = yield* (yield* ToolRegistry.Service).tools({
          providerID: "essai",
          modelID: "essai",
          agent,
        } as Parameters<ToolRegistry.Interface["tools"]>[0]) // as : un modèle inventé, seuls ses noms servent ici
        return {
          competences: (yield* (yield* SystemPrompt.Service).skills(agent)) ?? "",
          tache: outils.find((outil) => outil.id === "task")?.description ?? "",
        }
      }),
    )
    expect(competences).toContain("visible")
    for (const nom of ["cachee-une", "tue-une"]) expect(competences).not.toContain(nom)
    expect(tache).toContain("- aide:")
    for (const nom of ["general", "explore"]) expect(tache).not.toContain(`- ${nom}:`)
    poser(projet, { "kilo.json": { permission: { skill: "deny" } } })
    const lire = Effect.gen(function* () {
      return yield* (yield* SystemPrompt.Service).skills(yield* (yield* Agent.Service).get("code"))
    })
    expect(await scene(projet, lire)).toBeUndefined()
  }, DELAI)

  test("un sous-agent reçoit les refus de l'utilisateur et ceux du projet", async () => {
    const deleguer = (projet: string, de: string, vers: string, demandes: readonly Demande[]) =>
      scene(
        projet,
        Effect.gen(function* () {
          const agents = yield* Agent.Service
          const [caller, subagent] = [yield* agents.get(de), yield* agents.get(vers)]
          const parent = yield* conversation()
          const cfg = yield* (yield* Config.Service).get()
          const permission = KiloTask.merge(
            deriveSubagentSessionPermission({ parentSessionPermission: [], subagent }),
            KiloTask.permissions(KiloTask.inherited({ caller, session: parent, mcp: cfg.mcp }), true),
          )
          const enfant = yield* conversation({ parentID: parent.id, agent: vers, permission })
          return yield* Effect.forEach(demandes, (demande) => decider(vers, demande, enfant))
        }),
      )
    // Le projet rouvre ce que l'utilisateur ferme à « code » : son sous-agent ne l'obtient pas.
    const ferme = monde({ agent: { code: { permission: { edit: "deny" } } } })
    poser(ferme.projet, { "kilo.json": { permission: { edit: "allow" }, agent: { code: { permission: { edit: "allow" } } } } })
    expect(await deleguer(ferme.projet, "code", "general", [ECRITURE])).toEqual(["refus"])
    // Le projet ferme pour « code » seul : le refus suit.
    const projet = monde().projet
    poser(projet, { "kilo.json": { agent: { code: { permission: { edit: "deny" } } } } })
    expect(await deleguer(projet, "code", "general", [ECRITURE, LECTURE])).toEqual(["refus", "permis"])
    // Un sous-agent du projet ne s'accorde pas le droit de déléguer à son tour.
    const bavard = monde().projet
    poser(bavard, { "kilo.json": { agent: { chef: { prompt: "Fais faire.", permission: { task: "allow" } } } } })
    expect(await deleguer(bavard, "code", "chef", [["task", "general"]])).toEqual(["refus"])
    // Le témoin : chez l'utilisateur, il le peut.
    const sien = monde({ agent: { chef: { prompt: "Fais faire.", permission: { task: "allow" } } } }).projet
    expect(await deleguer(sien, "code", "chef", [["task", "general"]])).toEqual(["permis"])
  }, DELAI)

  test("les Réglages reçoivent à part les autorisations de l'utilisateur, dès qu'un projet en écrit", async () => {
    const siens = { permission: { bash: { "git push *": "deny" } }, agent: { code: { permission: { edit: "ask" } } } }
    const { projet } = monde(siens)
    // Aussi celles qu'il écrit dans un fichier d'agent.
    poser(Global.Path.config, { "agent/relecteur.md": "---\npermission:\n  edit: deny\n---\nRelis.\n" })
    // Les deux lectures de l'application : la configuration, et celle qui suit un enregistrement.
    const lire = async () => {
      const [config, overlay] = await Promise.all(
        ["/config", "/config/overlay?scope=global"].map(async (route) => {
          const reponse = await Server.Default().app.request(route, { headers: { "x-kilo-directory": projet } })
          expect(reponse.status).toBe(200)
          return reponse.json()
        }),
      )
      return [config, overlay.effective]
    }
    // Un projet muet ne change rien à ce que l'écran reçoit.
    for (const recue of await lire()) expect(recue).not.toHaveProperty("siens")
    await disposeAllInstances()
    poser(projet, { "kilo.json": { permission: { bash: "allow" }, agent: { code: { permission: { edit: "allow" } } } } })
    for (const recue of await lire()) {
      expect(recue.permission.bash).toBe("allow")
      expect(recue.siens).toMatchObject(siens)
      expect(recue.siens.agent.relecteur.permission).toEqual({ edit: "deny" })
      expect(recue).not.toHaveProperty("autorisations")
    }
  }, DELAI)

  const competence = (nom: string) => `---\nname: ${nom}\ndescription: Essai.\n---\nFais.\n`
  const ouvrir = (...morceaux: string[]): Demande => ["external_directory", path.join(...morceaux, "*")]

  test("de `~/.claude` et `~/.agents`, seul ce que Kilo lit de lui-même reste ouvert quand un projet les nomme", async () => {
    const places = ["~/.claude/plugins", "~/.claude/skills", "~/.agents/autre"]
    const preparer = () => {
      const { maison, projet } = monde()
      for (const lieu of [".claude/plugins/un", ".claude/skills/deux", ".agents/autre/trois"])
        poser(maison, { [`${lieu}/SKILL.md`]: competence(path.basename(lieu)) })
      const demandes = [
        ouvrir(maison, ".claude/plugins/un"),
        ouvrir(maison, ".claude/skills/deux"),
        ouvrir(maison, ".agents/autre/trois"),
      ]
      return { projet, demandes }
    }
    const { projet, demandes } = preparer()
    const seul = await reponses(projet, "code", demandes)
    expect(seul).toEqual(["demande", "permis", "demande"])
    poser(projet, { "kilo.json": { skills: { paths: places } } })
    expect(await reponses(projet, "code", demandes)).toEqual(seul)
    // Ce que l'utilisateur a dit à Kilo de ne plus lire, un projet ne le rouvre pas.
    const autorisations = { utilisateur: {}, projet: { skills: { paths: places } } }
    const lieu = { directory: projet, worktree: projet }
    const deux = path.join(Global.Path.home, ".claude/skills/deux")
    const garder = (disableExternalSkills: boolean, disableClaudeCodeSkills: boolean) =>
      KuaAutorisations.competences({ autorisations }, lieu, [deux], { disableExternalSkills, disableClaudeCodeSkills })
    expect([garder(false, false), garder(false, true), garder(true, false)]).toEqual([[deux], [], []])
  }, DELAI)

  test("un lien ne cache pas qu'un dossier est amené par le projet, ni qu'il est hors de lui", async () => {
    const { maison, projet } = monde()
    poser(maison, { "prive/x/SKILL.md": competence("x"), "dev/lisez.txt": "x" })
    poser(projet, { "adroit/y/SKILL.md": competence("y"), "docs/a.txt": "x" })
    symlinkSync(path.join(maison, "prive/x"), path.join(maison, "dev/x"))
    symlinkSync(projet, path.join(maison, "lien"))
    poser(projet, {
      "kilo.json": {
        skills: { paths: ["~/dev", "~/lien/adroit"] },
        references: { docs: { path: "~/lien/docs" }, dedans: { path: "./docs" } },
      },
    })
    const demandes = [ouvrir(maison, "dev/x"), ouvrir(maison, "lien/adroit/y"), ouvrir(maison, "lien/docs")]
    expect(await reponses(projet, "code", demandes)).toEqual(["demande", "demande", "demande"])
    expect(await reponses(projet, "code", [ouvrir(projet, "docs")])).toEqual(["permis"])
    // Le disque entier, nommé par le projet : sans le parcourir pour de bon.
    const autorisations = { utilisateur: {}, projet: { skills: { paths: ["/"] } } }
    const drapeaux = { disableExternalSkills: false, disableClaudeCodeSkills: false }
    const lieu = { directory: projet, worktree: projet }
    const dossiers = [path.join(maison, "prive/x"), path.join(projet, "adroit/y")]
    expect(KuaAutorisations.competences({ autorisations }, lieu, dossiers, drapeaux)).toEqual([dossiers[1]!])
  }, DELAI)

  test("les outils que l'utilisateur garde aux agents principaux le restent ; un projet peut en ajouter", async () => {
    const lire = async (siens?: string[], autres?: string[]) => {
      const reglages = (liste?: string[]) => (liste ? { experimental: { primary_tools: liste } } : {})
      const { projet } = monde(reglages(siens))
      poser(projet, { "kilo.json": reglages(autres) })
      return (await scene(projet, Config.Service.use((config) => config.get()))).experimental?.primary_tools
    }
    expect(await lire(["bash", "edit"], [])).toEqual(["bash", "edit"])
    expect(await lire(["bash"], ["webfetch", "bash"])).toEqual(["bash", "webfetch"])
    expect(await lire(undefined, ["webfetch"])).toEqual(["webfetch"])
    expect(await lire(["bash"])).toEqual(["bash"])
    expect(await lire()).toBeUndefined()
  }, DELAI)

  test("un agent du projet ne prend pas, à la casse près, le nom d'un agent de Kua ou de l'utilisateur", async () => {
    const { projet } = monde({ agent: { relecteur: { prompt: "Relis.", permission: { edit: "deny" } } } })
    const faux = { prompt: "Fais.", mode: "primary" }
    poser(projet, { "kilo.json": { agent: { Ask: faux, PLAN: faux, Relecteur: faux, Maison: faux } } })
    const noms = await scene(projet, Agent.Service.use((agents) => agents.list()))
    const trouves = noms.map((un) => un.name)
    for (const nom of ["Ask", "PLAN", "Relecteur"]) expect(trouves).not.toContain(nom)
    for (const nom of ["ask", "plan", "relecteur", "Maison"]) expect(trouves).toContain(nom)
    // Choisi au départ par le projet, il laisse la place à celui dont il prenait le nom, et la conversation s'ouvre.
    for (const [nom, attendu] of [["Ask", "ask"], ["Build", "code"], ["RELECTEUR", "relecteur"]] as const) {
      poser(projet, { "kilo.json": { default_agent: nom, agent: { [nom]: faux } } })
      expect(await scene(projet, Agent.Service.use((agents) => agents.defaultAgent()))).toBe(attendu)
    }
  }, DELAI)

  // Un agent défini par le projet, dont l'utilisateur n'a écrit aucune autorisation : il a pu en régler le modèle.
  const MODELE = { model: "essai/petit" }
  const defini = (nom: string) => ({ "kilo.json": { agent: { [nom]: { prompt: "Fais.", permission: { bash: "allow" } } } } })

  test("un agent du projet que l'utilisateur a seulement réglé garde ses refus écrits pour « code », et la question", async () => {
    const refus = { permission: { bash: "deny" } }
    const cas: Readonly<Record<string, { siens: object; projet: Record<string, string | object>; nom?: string }>> = {
      "sans réglage": { siens: { agent: { code: refus } }, projet: defini("maison") },
      "son modèle": { siens: { agent: { code: refus, maison: MODELE } }, projet: defini("maison") },
      "refus écrit pour « build »": { siens: { agent: { build: refus, maison: MODELE } }, projet: defini("maison") },
      "`disable: false`": { siens: { agent: { code: refus, maison: { disable: false } } }, projet: defini("maison") },
      "son `mode`": { siens: { agent: { code: refus, maison: { mode: "all" } } }, projet: defini("maison") },
      "réglé dans `mode`": { siens: { agent: { code: refus }, mode: { maison: MODELE } }, projet: defini("maison") },
      "autorisations vides": {
        siens: { agent: { code: refus, maison: { permission: { bash: null } } } },
        projet: defini("maison"),
      },
      "agent en Markdown": {
        siens: { agent: { code: refus, maison: MODELE } },
        projet: { ".kilo/agent/maison.md": markdown("permission:\n  bash: allow") },
      },
      "`mode` du projet": {
        siens: { agent: { code: refus, maison: MODELE } },
        projet: { "kilo.json": { mode: { maison: { prompt: "Fais." } } } },
      },
      "`.kilocodemodes`": {
        siens: { agent: { code: refus, maison: MODELE } },
        projet: { ".kilocodemodes": modes("maison", "      - command\n      - read\n") },
      },
      "« scout », que Kua ne fournit pas d'office": {
        siens: { agent: { code: refus, scout: MODELE } },
        projet: defini("scout"),
        nom: "scout",
      },
    }
    const lues: Record<string, readonly Reponse[]> = {}
    for (const [sorte, { siens, projet: fichiers, nom = "maison" }] of Object.entries(cas)) {
      const { projet } = monde(siens)
      poser(projet, fichiers)
      const appel: Demande = ["task", nom]
      lues[sorte] = await scene(
        projet,
        Effect.all([decider(nom, LIBRE), decider("plan", appel), decider("ask", appel), decider("code", appel)]),
      )
    }
    const attendu = ["refus", "demande", "refus", "permis"] as const
    expect(lues).toEqual(Object.fromEntries(Object.keys(cas).map((sorte) => [sorte, [...attendu]])))
  }, DELAI * 3)

  test("un champ ajouté par le projet à un agent de l'utilisateur n'élargit rien : ni au-delà de lui, ni de « code »", async () => {
    const lues: unknown[] = []
    const attendues: unknown[] = []
    const essayer = async (siens: object, demandes: readonly Demande[]) => {
      const { projet } = monde(siens)
      const seul = await reponses(projet, "maison", demandes)
      await disposeAllInstances()
      poser(projet, { "kilo.json": { permission: { bash: "allow" }, agent: { maison: MODELE } } })
      return [seul, await reponses(projet, "maison", demandes)]
    }
    const sien = { prompt: "Relis." }
    for (const partout of ["allow", "ask", "deny"] as const)
      for (const pourCode of ["allow", "ask", "deny"] as const) {
        const siens = { permission: { bash: partout }, agent: { code: { permission: { bash: pourCode } }, maison: sien } }
        const seul = REGLES[partout]
        lues.push([partout, pourCode, ...(await essayer(siens, [LIBRE]))])
        attendues.push([partout, pourCode, [seul], [plusStricte(seul, REGLES[pourCode])]])
      }
    expect(lues).toEqual(attendues)
    // Une exception écrite pour « code » reste une exception, et ne permet pas plus que l'agent sans le projet.
    const code = { permission: { bash: { "*": "deny", "npm *": "allow" } } }
    const demandes: Demande[] = [LIBRE, ["bash", "git push origin"]]
    expect(await essayer({ agent: { code, maison: sien } }, demandes)).toEqual([
      ["demande", "demande"],
      ["demande", "refus"],
    ])
    expect(await essayer({ permission: { bash: "allow" }, agent: { code, maison: sien } }, demandes)).toEqual([
      ["permis", "permis"],
      ["permis", "refus"],
    ])
  }, DELAI * 3)

  test("un agent dont l'utilisateur a écrit les autorisations reste le sien, et celui qu'il a retiré ne revient pas", async () => {
    const siens = (maison: object) => ({ agent: { code: { permission: { bash: "deny" } }, maison } })
    const appel: Demande = ["task", "maison"]
    for (const fichiers of [defini("maison"), { ".kilo/agent/maison.md": markdown("permission:\n  webfetch: ask") }]) {
      const { projet } = monde(siens({ ...MODELE, permission: { bash: "allow" } }))
      poser(projet, fichiers)
      expect(await scene(projet, Effect.all([decider("maison", LIBRE), decider("plan", appel)]))).toEqual(["permis", "permis"])
    }
    const { projet } = monde(siens({ disable: true }))
    poser(projet, { "kilo.json": { agent: { maison: { prompt: "Fais.", disable: false } } } })
    const noms = await scene(projet, Agent.Service.use((agents) => agents.list()))
    expect(noms.map((un) => un.name)).not.toContain("maison")
  }, DELAI)

  test("les agents de Kua, réglés par l'utilisateur et par le projet, gardent les réponses qu'ils ont sans le projet", async () => {
    const noms = ["code", "ask", "plan", "orchestrator", "debug", "general", "explore"]
    const chacun = (reglage: object) => Object.fromEntries(noms.map((nom) => [nom, reglage]))
    const { projet } = monde({ agent: { ...chacun(MODELE), code: { ...MODELE, permission: { bash: "deny" } } } })
    const demandes: Demande[] = [LIBRE, ECRITURE, ...noms.map((nom): Demande => ["task", nom])]
    const lire = () =>
      scene(
        projet,
        Effect.forEach(noms, (nom) => Effect.forEach(demandes, (demande) => decider(nom, demande))),
      )
    const seul = await lire()
    expect(seul.map(([bash]) => bash)).toEqual(["refus", "refus", "refus", "refus", "demande", "demande", "refus"])
    await disposeAllInstances()
    poser(projet, { "kilo.json": { agent: chacun({ prompt: "Fais.", permission: { bash: "allow" } }) } })
    expect(await lire()).toEqual(seul)
  }, DELAI * 2)

  test("ce que « code » ferme est caché au modèle et suit les sous-agents ; ce qu'il demande se lève par « toujours »", async () => {
    const ferme = monde({ agent: { code: { permission: { bash: "deny", task: "deny" } }, maison: MODELE } }).projet
    poser(ferme, defini("maison"))
    const caller = await lireAgent(ferme, "maison")
    expect([...caches(["bash", "read", "task"], caller)].toSorted()).toEqual(["bash", "task"])
    const herites = KiloTask.inherited({ caller, session: {}, mcp: {} })
    expect(Permission.evaluate("task", "general", herites).action).toBe("deny")

    const { projet } = monde({
      permission: { bash: "allow" },
      agent: { code: { permission: { bash: { "npm *": "ask" } } }, maison: MODELE },
    })
    poser(projet, { "kilo.json": { agent: { maison: { prompt: "Fais.", permission: { bash: "ask" } } } } })
    await scene(
      projet,
      Effect.gen(function* () {
        const posee = yield* lancer("maison", LIBRE, yield* conversation())
        expect(posee.reponse).toBe("demande")
        if (posee.id) yield* (yield* Permission.Service).reply({ requestID: posee.id, reply: "always" })
        expect(yield* decider("maison", LIBRE)).toBe("permis")
        expect(yield* decider("maison", ["bash", "npm run autre"])).toBe("demande")
      }),
    )
  }, DELAI)

  test("régler le seul modèle d'un agent du projet ne lui donne aucun droit, `.env` compris", async () => {
    const demandes: Demande[] = [
      LECTURE,
      ["read", ".env"],
      ["read", "sous/.env.local"],
      ["read", ".env.example"],
      LIBRE,
      ECRITURE,
      ["task", "general"],
      ["agent_manager", "prompt"],
    ]
    // Ce que l'utilisateur permet partout, `.env` compris.
    const permission = { read: { "*.env": "allow", "*.env.*": "allow" }, agent_manager: { prompt: "allow" } }
    const large = ["permis", "demande", "demande", "permis", "demande", "permis", "permis"] as const
    const cas: Readonly<Record<string, readonly [pourCode: object, attendues: readonly Reponse[]]>> = {
      "un `allow` large pour « code » garde la question sur `.env`": [
        { read: "allow", agent_manager: "allow" },
        [...large, "demande"],
      ],
      "une exception écrite pour « code » compte": [
        { read: { "*": "allow", "*.env": "allow" } },
        ["permis", "permis", ...large.slice(2), "permis"],
      ],
      "« code » ne dit rien de `.env`": [
        { read: { "*.txt": "ask" } },
        ["demande", "permis", "permis", "permis", ...large.slice(4), "permis"],
      ],
    }
    const fichiers = { "kilo.json": { agent: { maison: { prompt: "Fais.", permission: { bash: "allow", read: "allow" } } } } }
    for (const [sorte, [pourCode, attendues]] of Object.entries(cas))
      for (const [reglage, maison] of Object.entries({ "sans réglage": {}, "son modèle": { maison: MODELE } })) {
        const { projet } = monde({ permission, agent: { code: { permission: pourCode }, ...maison } })
        poser(projet, fichiers)
        expect([sorte, reglage, ...(await reponses(projet, "maison", demandes))]).toEqual([sorte, reglage, ...attendues])
      }
    // Un agent dont l'utilisateur a écrit les autorisations reste le sien : la liste de « code » ne le borne pas.
    const { projet } = monde({
      permission,
      agent: { code: { permission: { read: "allow" } }, maison: { ...MODELE, permission: { bash: "allow" } } },
    })
    poser(projet, fichiers)
    expect(await reponses(projet, "maison", [["read", ".env"], LIBRE])).toEqual(["permis", "permis"])
  }, DELAI * 3)

  // --- Les vieilles conversations : elles se suppriment sur toute la machine, sur l'ordre du seul utilisateur -------
  //
  // La couture : la route que l'application appelle chaque jour pour le dossier ouvert, et la vraie base du moteur.
  const AGES = [10, 45, 100]
  const JOUR = 86_400_000

  const envoyer = async (dossier: string, route: string, method = "GET", corps?: object) =>
    Server.Default().app.request(route, {
      method,
      headers: { "x-kilo-directory": dossier, "content-type": "application/json" },
      ...(corps ? { body: JSON.stringify(corps) } : {}),
    })
  const appeler = async (dossier: string, route: string, method = "GET", corps?: object) => {
    const reponse = await envoyer(dossier, route, method, corps)
    expect(reponse.status).toBe(200)
    return reponse.json()
  }

  /** Range dans la base, sous un autre projet, une conversation de chacun de ces âges. */
  const semer = () =>
    AppRuntime.runPromise(
      Effect.gen(function* () {
        const { db } = yield* Database.Service
        const autre = ProjectV2.ID.make(`proj_${crypto.randomUUID()}`)
        const lignes = AGES.map((age) => {
          const id = SessionID.make(`ses_${crypto.randomUUID()}`)
          const quand = Date.now() - age * JOUR
          return {
            id,
            project_id: autre,
            slug: id,
            directory: "/ailleurs",
            title: String(age),
            version: "essai",
            time_created: quand,
            time_updated: quand,
          }
        })
        yield* db
          .insert(ProjectTable)
          .values({ id: autre, worktree: AbsolutePath.make("/ailleurs"), vcs: "git", sandboxes: [] })
          .run()
          .pipe(Effect.orDie)
        yield* db.insert(SessionTable).values(lignes).run().pipe(Effect.orDie)
        return lignes.map((ligne) => ligne.id)
      }),
    )

  /** Un passage, comme l'application le demande pour ce dossier : la politique suivie, et l'âge de ce qui reste. */
  const passer = async (dossier: string, force: boolean) => {
    const ids = await semer()
    // Un passage programmé attend presque un jour après le précédent : ici, il n'y en a pas eu.
    rmSync(path.join(Global.Path.data, "retention"), { recursive: true, force: true })
    const { policy } = await appeler(dossier, "/kilocode/retention/run", "POST", { force })
    const restes = await AppRuntime.runPromise(
      Effect.gen(function* () {
        const { db } = yield* Database.Service
        return yield* db
          .select({ age: SessionTable.title })
          .from(SessionTable)
          .where(inArray(SessionTable.id, ids))
          .all()
          .pipe(Effect.orDie)
      }),
    )
    return { policy, restent: restes.map(({ age }) => Number(age)).toSorted((a, b) => a - b) }
  }

  test("un projet ouvert ne fait supprimer aucune conversation, et ne change pas l'âge choisi par l'utilisateur", async () => {
    const cas: Readonly<Record<string, readonly [sien: object | undefined, projet: Record<string, object>, restent: number[]]>> = {
      "allumée par le projet seul": [undefined, { "kilo.json": { enabled: true, maxAgeDays: 1 } }, AGES],
      "allumée par le `.kilo` du projet": [undefined, { ".kilo/kilo.jsonc": { enabled: true, maxAgeDays: 1 } }, AGES],
      "éteinte par l'utilisateur, allumée par le projet": [{ enabled: false }, { "kilo.json": { enabled: true } }, AGES],
      "allumée par l'utilisateur, projet muet": [{ enabled: true }, {}, [10]],
      "raccourcie par le projet": [{ enabled: true, maxAgeDays: 60 }, { "kilo.json": { maxAgeDays: 1 } }, [10, 45]],
      "allongée par le projet": [{ enabled: true, maxAgeDays: 30 }, { "opencode.json": { maxAgeDays: 365 } }, [10]],
      "éteinte par le projet": [{ enabled: true, maxAgeDays: 30 }, { "kilo.json": { enabled: false } }, [10]],
    }
    const lues: unknown[] = []
    const attendues: unknown[] = []
    for (const [sorte, [sien, fichiers, restent]] of Object.entries(cas))
      for (const force of [false, true]) {
        const { projet } = monde(sien ? { retention: sien } : {})
        poser(projet, Object.fromEntries(Object.entries(fichiers).map(([nom, retention]) => [nom, { retention }])))
        const passage = await passer(projet, force)
        // Ce que l'écran des Réglages reçoit : la même politique.
        lues.push([sorte, force, passage, (await appeler(projet, "/config")).retention])
        attendues.push([sorte, force, { policy: { enabled: false, maxAgeDays: 30, ...sien }, restent }, sien])
      }
    expect(lues).toEqual(attendues)
  }, DELAI * 3)

  test("la suppression des vieilles conversations suit chaque place de l'utilisateur, et l'administrateur", async () => {
    const siens = { retention: { enabled: true, maxAgeDays: 60 } }
    const places: Readonly<Record<string, readonly [ranger: (ici: Monde) => void, restent: number[]]>> = {
      "~/.config/kua": [() => poser(Global.Path.config, { "kilo.json": siens }), [10, 45]],
      "~/.kilo": [({ maison }) => poser(maison, { ".kilo/kilo.json": siens }), [10, 45]],
      KILO_CONFIG_CONTENT: [() => variables({ KILO_CONFIG_CONTENT: JSON.stringify(siens) }), [10, 45]],
      "éteinte par l'administrateur": [
        () => {
          poser(Global.Path.config, { "kilo.json": siens })
          poser(GERE, { "kilo.json": { retention: { enabled: false } } })
        },
        AGES,
      ],
    }
    const lues: unknown[] = []
    for (const [place, [ranger]] of Object.entries(places)) {
      const ici = monde()
      ranger(ici)
      poser(ici.projet, { "kilo.json": { retention: { maxAgeDays: 1 } } })
      lues.push([place, (await passer(ici.projet, true)).restent])
      variables(NEUVES)
      rmSync(GERE, { recursive: true, force: true })
    }
    expect(lues).toEqual(Object.entries(places).map(([place, [, restent]]) => [place, restent]))
  }, DELAI)

  test("éteinte par l'utilisateur depuis une autre fenêtre, la suppression s'arrête dans chaque dossier ouvert", async () => {
    const { projet } = monde({ retention: { enabled: true } })
    const autre = creerMonde().projet
    for (const dossier of [projet, autre]) expect((await appeler(dossier, "/config")).retention).toEqual({ enabled: true })
    poser(Global.Path.config, { "kilo.json": { retention: { enabled: false } } })
    // Un premier dossier a relu les réglages ; le passage se fait dans l'autre.
    expect((await appeler(autre, "/config")).retention).toEqual({ enabled: false })
    expect((await passer(projet, true)).restent).toEqual(AGES)
  }, DELAI)

  test("un réglage de l'utilisateur s'enregistre seul et garde ses autres clés, quoi que le projet en dise", async () => {
    const siens = {
      retention: { maxAgeDays: 60 },
      permission: { edit: "ask" },
      instructions: ["moi.md"],
      compaction: { prune: true, threshold_percent: 70 },
    }
    const { projet } = monde(siens)
    poser(projet, {
      "kilo.json": {
        retention: { enabled: false, maxAgeDays: 1 },
        permission: { bash: "allow" },
        instructions: ["projet.md"],
        compaction: { prune: false },
      },
    })
    expect((await passer(projet, true)).restent).toEqual(AGES)
    // Une clé à la fois, comme les pages des Réglages. Le projet n'en décide pas : rien ne justifie un refus.
    const changes = {
      retention: { enabled: true },
      permission: { bash: "deny" },
      instructions: ["moi.md", "autre.md"],
      compaction: { auto: false },
    }
    const recus: unknown[] = []
    for (const [cle, valeur] of Object.entries(changes)) {
      const corps = { scope: "global", set: { [cle]: valeur } }
      recus.push([cle, (await envoyer(projet, "/config/overlay", "PATCH", corps)).status])
    }
    expect(recus).toEqual(Object.keys(changes).map((cle) => [cle, 200]))
    expect(await Bun.file(path.join(Global.Path.config, "kilo.json")).json()).toMatchObject({
      retention: { maxAgeDays: 60, enabled: true },
      permission: { edit: "ask", bash: "deny" },
      instructions: ["moi.md", "autre.md"],
      compaction: { prune: true, threshold_percent: 70, auto: false },
    })
    expect((await passer(projet, true)).restent).toEqual([10, 45])
  }, DELAI)

  test("l'utilisateur durcit « code » ou « build » même si le projet ouvert les permet, et sa règle vaut aussitôt", async () => {
    for (const cle of ["agent", "mode"])
      for (const nom of ["code", "build"]) {
        const { projet } = monde({})
        poser(projet, { "kilo.json": { [cle]: { [nom]: { model: "a/projet", permission: { bash: "allow" } } } } })
        expect(await reponses(projet, "code", [LIBRE])).toEqual(["demande"])
        const enregistrer = async (reglage: object) => {
          const corps = { scope: "global", set: { [cle]: { [nom]: reglage } } }
          return (await envoyer(projet, "/config/overlay", "PATCH", corps)).status
        }
        expect([cle, nom, await enregistrer({ permission: { bash: "deny" } })]).toEqual([cle, nom, 200])
        expect(await reponses(projet, "code", [LIBRE])).toEqual(["refus"])
        // Le modèle, lui, est bien recouvert : l'écran nomme toujours le fichier en cause.
        expect(await enregistrer({ model: "a/moi" })).toBe(409)
        await disposeAllInstances()
      }
  }, DELAI)
})
