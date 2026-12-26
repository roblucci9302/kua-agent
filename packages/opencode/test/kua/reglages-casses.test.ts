// kua_change: essais de Kua. Un fichier de réglages de l'utilisateur mal écrit, refusé ou illisible n'emporte que lui ;
// tant qu'il en reste un, les commandes de l'agent demandent ; et aucune erreur ne recopie ce qu'il contient. La couture :
// de vrais fichiers, et la vraie décision (`KiloSessionPrompt.askPermission`, puis le service des permissions).
import { afterEach, describe, expect, test } from "bun:test"
import { chmodSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import path from "node:path"
import { Cause, Effect, Exit, Layer, type Scope } from "effect"
import { AppNodeBuilder } from "@opencode-ai/core/effect/app-node-builder"
import { LayerNode } from "@opencode-ai/core/effect/layer-node"
import { Database } from "@opencode-ai/core/database/database"
import { Global } from "@opencode-ai/core/global"
import { SessionProjector } from "@opencode-ai/core/session/projector"
import { Agent } from "@/agent/agent"
import { Config } from "@/config/config"
import { KiloSessionPrompt } from "@/kilocode/session/prompt"
import { Permission } from "@/permission"
import { InstanceStore } from "@/project/instance-store"
import { Session } from "@/session/session"
import { disposeAllInstances, provideInstance, seedProject, testInstanceStoreLayer } from "../fixture/fixture"
import { creerMonde, detruireMondes } from "./decor-bac"
import { poser } from "./decor-projet"

const DELAI = 60_000
const SECRET = "SECRET-A-NE-PAS-MONTRER"
const MARQUE = "kua:reglages"

afterEach(async () => {
  delete process.env.KILO_TEST_HOME
  await disposeAllInstances()
  for (const nom of readdirSync(Global.Path.config)) rmSync(path.join(Global.Path.config, nom), { recursive: true, force: true })
  detruireMondes()
})

const fichier = (nom: string) => path.join(Global.Path.config, nom)

/** Un projet neuf, et les fichiers de l'utilisateur à leur place. */
function monde(fichiers: Record<string, string | object>) {
  const neuf = creerMonde()
  process.env.KILO_TEST_HOME = neuf.maison
  // Le témoin de migration : sans lui, Kilo écrit `bash: allow` chez un ancien utilisateur qui n'en dit rien.
  poser(Global.Path.config, { ...fichiers, ".bash-permission-migrated": "" })
  return neuf
}

const complete = Layer.mergeAll(
  testInstanceStoreLayer,
  AppNodeBuilder.build(
    LayerNode.group([Agent.node, Config.node, Database.node, Permission.node, Session.node, SessionProjector.node]),
  ),
)
type Tout = Layer.Success<typeof complete>

function scene<A, E>(dossier: string, corps: Effect.Effect<A, E, Tout | Scope.Scope>) {
  return Effect.runPromise(
    provideInstance(dossier)(seedProject.pipe(Effect.andThen(corps))).pipe(Effect.provide(complete), Effect.scoped),
  )
}

/** Ce que devient cette commande de l'agent « code » ; une question posée est refusée ensuite. */
const commande = Effect.fnUntraced(function* (motif: string) {
  const agents = yield* Agent.Service
  const sessions = yield* Session.Service
  const service = yield* Permission.Service
  const session = yield* sessions.create({ title: "Essai" })
  const fin: { issue?: Exit.Exit<unknown, unknown> } = {}
  yield* KiloSessionPrompt.askPermission({
    permission: service,
    agents,
    sessions,
    agent: yield* agents.get("code"),
    session,
    request: { sessionID: session.id, permission: "bash", patterns: [motif], always: [motif], metadata: {} },
  }).pipe(
    Effect.exit,
    Effect.tap((issue) => Effect.sync(() => void (fin.issue = issue))),
    Effect.forkScoped,
  )
  for (let essai = 0; essai < 1_000; essai++) {
    if (fin.issue) return Exit.isSuccess(fin.issue) ? "permis" : "refus"
    const posee = (yield* service.list()).find((une) => une.sessionID === session.id)
    if (posee) {
      yield* service.reply({ requestID: posee.id, reply: "reject" })
      return "demande"
    }
    yield* Effect.sleep("5 millis")
  }
  return yield* Effect.die(new Error(`${motif} : ni réponse ni question`))
})

const avis = Config.Service.use((config) => config.warnings())
const reglages = Config.Service.use((config) => config.get())
const enregistrer = (patch: Config.Info) =>
  Effect.exit(Config.Service.use((config) => config.updateGlobal(patch, { dispose: false })))

const SAIN = { model: "test/model", permission: { bash: { "rm *": "deny" } } }
/** Il manque une virgule. */
const CASSE = `{\n  "permission": { "bash": { "rm *": "deny" } }\n  "username": "${SECRET}"\n}\n`
const MAUVAIS_TYPE = JSON.stringify({ permission: { bash: { "curl *": "deny" } }, instructions: SECRET })

describe("kua reglages : fichier casse", () => {
  const casse = () => monde({ "kilo.json": SAIN, "kilo.jsonc": CASSE })
  const refuse = () => monde({ "kilo.json": SAIN, "kilo.jsonc": MAUVAIS_TYPE })
  /** Sans droit de lecture : le moteur ne doit pas le prendre pour un fichier absent. */
  const illisible = () => {
    const neuf = monde({ "kilo.json": SAIN, "kilo.jsonc": { permission: { bash: { "curl *": "deny" } } } })
    chmodSync(fichier("kilo.jsonc"), 0o000)
    // Sous un compte qui lit tout, cet essai ne prouverait rien.
    expect(() => readFileSync(fichier("kilo.jsonc"))).toThrow()
    return neuf
  }
  const essai = (nom: string, jouer: () => Promise<void>) => test(nom, jouer, DELAI)
  const modele = (dossier: string) => scene(dossier, Effect.map(reglages, (lus) => lus.model))
  const signales = async (dossier: string) => {
    const lus = await scene(dossier, avis)
    expect(lus.map((un) => [un.path, un.detail])).toEqual([[fichier("kilo.jsonc"), MARQUE]])
    expect(JSON.stringify(lus)).not.toContain(SECRET)
  }

  essai("le fichier sain garde ses réglages", async () => {
    expect(await modele(casse().projet)).toBe("test/model")
  })

  essai("le fichier sain garde ses interdictions", async () => {
    expect(await scene(casse().projet, commande("rm notes.txt"))).toBe("refus")
  })

  essai("une commande permise d'origine demande", async () => {
    expect(await scene(casse().projet, commande("ls -la"))).toBe("demande")
  })

  essai("l'avis nomme le fichier de l'utilisateur, sans son contenu", () => signales(casse().projet))

  essai("la lecture des seuls réglages de l'utilisateur répond", async () => {
    const lus = await scene(casse().projet, Config.Service.use((config) => config.getGlobal()))
    expect(lus.model).toBe("test/model")
  })

  essai("un autre fichier qui permet tout ne rouvre pas ce que le cassé interdisait", async () => {
    const { projet } = monde({ "kilo.json": { permission: { bash: "allow" } }, "kilo.jsonc": CASSE })
    expect(await scene(projet, commande("rm notes.txt"))).toBe("demande")
  })

  essai("seul et cassé : une commande permise d'origine demande", async () => {
    const { projet } = monde({ "kilo.jsonc": CASSE })
    expect(await scene(projet, commande("ls -la"))).toBe("demande")
  })

  essai("valeur d'un mauvais type : le fichier sain garde ses réglages", async () => {
    expect(await modele(refuse().projet)).toBe("test/model")
  })

  essai("valeur d'un mauvais type : les commandes demandent", async () => {
    expect(await scene(refuse().projet, commande("ls -la"))).toBe("demande")
  })

  essai("valeur d'un mauvais type : l'avis, sans la valeur", () => signales(refuse().projet))

  essai("illisible : un avis le dit", () => signales(illisible().projet))

  essai("illisible : les commandes demandent", async () => {
    expect(await scene(illisible().projet, commande("ls -la"))).toBe("demande")
  })

  essai("un enregistrement n'écrit pas par-dessus le fichier cassé", async () => {
    const issue = await scene(casse().projet, enregistrer({ username: "moi" }))
    expect(Exit.isFailure(issue)).toBe(true)
    expect(readFileSync(fichier("kilo.jsonc"), "utf8")).toBe(CASSE)
  })

  essai("l'erreur d'un enregistrement ne recopie pas le fichier", async () => {
    const issue = await scene(
      casse().projet,
      enregistrer({ provider: { essai: { options: { apiKey: "cle-factice" } } } }),
    )
    if (!Exit.isFailure(issue)) throw new Error("l'enregistrement devait échouer")
    // Ce qui part vers la réponse, l'écran et les journaux.
    expect(JSON.stringify(Cause.squash(issue.cause)) + Cause.pretty(issue.cause)).not.toContain(SECRET)
  })

  essai("l'erreur d'une valeur refusée ne la recopie pas", async () => {
    const { projet } = monde({ "kilo.jsonc": MAUVAIS_TYPE })
    const issue = await scene(projet, enregistrer({ username: "moi" }))
    if (!Exit.isFailure(issue)) throw new Error("l'enregistrement devait échouer")
    expect(JSON.stringify(Cause.squash(issue.cause)) + Cause.pretty(issue.cause)).not.toContain(SECRET)
  })

  essai("retirer un réglage ne réécrit pas un autre fichier cassé", async () => {
    const abime = `{\n  "model": "test/ancien"\n  "username": "moi"\n}\n`
    const { projet } = monde({ "kilo.json": abime, "kilo.jsonc": { model: "test/model" } })
    // as : `null` retire un réglage, ce que le type des réglages lus ne dit pas
    await scene(projet, enregistrer({ model: null } as unknown as Config.Info))
    expect(readFileSync(fichier("kilo.json"), "utf8")).toBe(abime)
  })

  essai("corrigé puis rechargé : tout revient", async () => {
    const { projet } = casse()
    await scene(
      projet,
      Effect.gen(function* () {
        expect(yield* commande("ls -la")).toBe("demande")
        writeFileSync(fichier("kilo.jsonc"), JSON.stringify({ username: "corrige" }))
        yield* (yield* InstanceStore.Service).reload({ directory: projet })
        expect((yield* reglages).username).toBe("corrige")
        expect(yield* avis).toEqual([])
        expect(yield* commande("ls -la")).toBe("permis")
        expect(yield* commande("rm notes.txt")).toBe("refus")
      }),
    )
  })
})
