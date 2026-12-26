// kua_change: essais de Kua. Un fichier de réglages de l'utilisateur mal écrit, refusé ou illisible n'emporte que lui : sa
// dernière version correcte reste en vigueur ; sans elle, l'agent ne peut que lire. Aucune erreur ne recopie ce qu'il
// contient. La couture : de vrais fichiers, et la vraie décision (`KiloSessionPrompt.askPermission`, puis le service des
// permissions). Chaque `scene` part de zéro, comme Kua qui redémarre.
import { afterEach, describe, expect, test } from "bun:test"
import {
  chmodSync,
  existsSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  symlinkSync,
  unlinkSync,
  writeFileSync,
} from "node:fs"
import path from "node:path"
import { Cause, Effect, Exit, Layer, type Scope } from "effect"
import { AppNodeBuilder } from "@opencode-ai/core/effect/app-node-builder"
import { LayerNode } from "@opencode-ai/core/effect/layer-node"
import { Database } from "@opencode-ai/core/database/database"
import { Global } from "@opencode-ai/core/global"
import { SessionProjector } from "@opencode-ai/core/session/projector"
import { Agent } from "@/agent/agent"
import { Config } from "@/config/config"
import { ConfigValidation } from "@/kilocode/config-validation"
import { KilocodeConfigOverlay } from "@/kilocode/config/overlay"
import { KilocodeConfigSources } from "@/kilocode/config/sources"
import { SandboxPreference } from "@/kilocode/sandbox/preference"
import { KiloSessionPrompt } from "@/kilocode/session/prompt"
import { Permission } from "@/permission"
import { InstanceStore } from "@/project/instance-store"
import { Session } from "@/session/session"
import { disposeAllInstances, provideInstance, seedProject, testInstanceStoreLayer } from "../fixture/fixture"
import { creerMonde, detruireMondes } from "./decor-bac"
import { poser } from "./decor-projet"

const DELAI = 60_000
const SECRET = "SECRET-A-NE-PAS-MONTRER"
/** Le détail des deux avis, reconnu par l'application. */
const COPIE = "kua:reglages:copie"
const PERDU = "kua:reglages:perdu"
/** Où Kua garde les dernières versions correctes. */
const COFFRE = path.join(SandboxPreference.root, "reglages-corrects")

afterEach(async () => {
  delete process.env.KILO_TEST_HOME
  await disposeAllInstances()
  for (const nom of readdirSync(Global.Path.config)) rmSync(path.join(Global.Path.config, nom), { recursive: true, force: true })
  rmSync(COFFRE, { recursive: true, force: true })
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

/** Ce que devient cette demande de l'agent « code » ; une question posée est refusée ensuite. */
const demander = Effect.fnUntraced(function* (permission: string, motif = "*", metadata = {}) {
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
    request: { sessionID: session.id, permission, patterns: [motif], always: [motif], metadata },
  }).pipe(
    Effect.exit,
    Effect.tap((issue) => Effect.sync(() => void (fin.issue = issue))),
    Effect.forkScoped,
  )
  for (let essai = 0; essai < 1_000; essai++) {
    if (fin.issue) {
      if (Exit.isSuccess(fin.issue)) return { issue: "permis", texte: "" }
      return { issue: "refus", texte: String(Cause.squash(fin.issue.cause)) }
    }
    const posee = (yield* service.list()).find((une) => une.sessionID === session.id)
    if (posee) {
      yield* service.reply({ requestID: posee.id, reply: "reject" })
      return { issue: "demande", texte: "" }
    }
    yield* Effect.sleep("5 millis")
  }
  return yield* Effect.die(new Error(`${permission} ${motif} : ni réponse ni question`))
})
const commande = (motif: string) => Effect.map(demander("bash", motif), ({ issue }) => issue)

const avis = Config.Service.use((config) => config.warnings())
const reglages = Config.Service.use((config) => config.get())
const enregistrer = (patch: Config.Info) =>
  Effect.exit(Config.Service.use((config) => config.updateGlobal(patch, { dispose: false })))
const recharger = (directory: string) => InstanceStore.Service.use((store) => store.reload({ directory }))

const SAIN = { model: "test/model", permission: { bash: { "rm *": "deny" } } }
/** Ce que `kilo.jsonc` disait avant d'être abîmé. */
const AVANT = JSON.stringify({ username: "avant", permission: { bash: { "curl *": "deny" } } })
/** Il manque une virgule. */
const CASSE = `{\n  "permission": { "bash": { "rm *": "deny" } }\n  "username": "${SECRET}"\n}\n`
const MAUVAIS_TYPE = JSON.stringify({ permission: { bash: { "wget *": "deny" } }, instructions: SECRET })

/** Les façons d'abîmer un fichier ; chacune y laisse le secret, sauf le lien, qui ne mène à rien. */
const PANNES: Record<string, (ou: string) => void> = {
  "mal écrit": (ou) => writeFileSync(ou, CASSE),
  "d'un mauvais type": (ou) => writeFileSync(ou, MAUVAIS_TYPE),
  // Sans droit de lecture : le moteur ne doit pas le prendre pour un fichier absent.
  illisible: (ou) => {
    writeFileSync(ou, JSON.stringify({ username: SECRET }))
    chmodSync(ou, 0o000)
    // Sous un compte qui lit tout, cet essai ne prouverait rien.
    expect(() => readFileSync(ou)).toThrow()
  },
  "au bout d'un lien rompu": (ou) => {
    rmSync(ou, { force: true })
    symlinkSync(path.join(Global.Path.config, "nulle-part"), ou)
  },
}

describe("kua reglages : fichier casse", () => {
  const essai = (nom: string, jouer: () => Promise<void>) => test(nom, jouer, DELAI)

  /** `kilo.jsonc` a été lu une fois correct, Kua s'est arrêté, puis le fichier a été abîmé. */
  const abime = async (panne: (ou: string) => void) => {
    const { projet } = monde({ "kilo.json": SAIN, "kilo.jsonc": AVANT })
    await scene(projet, reglages)
    panne(fichier("kilo.jsonc"))
    return projet
  }
  /** `kilo.jsonc` est abîmé dès la première lecture ; `voisin` : un autre fichier de l'utilisateur, sain. */
  const premier = (panne: (ou: string) => void, voisin: object = SAIN) => {
    const { projet } = monde({ "kilo.json": voisin })
    panne(fichier("kilo.jsonc"))
    return projet
  }

  for (const [nom, panne] of Object.entries(PANNES)) {
    essai(`${nom} : la dernière version correcte reste en vigueur, interdictions comprises`, async () => {
      await scene(
        await abime(panne),
        Effect.gen(function* () {
          const lus = yield* reglages
          expect([lus.username, lus.model]).toEqual(["avant", "test/model"])
          expect(yield* commande("curl x")).toBe("refus")
          expect(yield* commande("rm notes.txt")).toBe("refus")
          expect(yield* commande("ls -la")).toBe("permis")
        }),
      )
    })

    essai(`${nom} : l'avis dit que la dernière version correcte sert, sans le contenu`, async () => {
      const lus = await scene(await abime(panne), avis)
      expect(lus.map((un) => [un.path, un.detail])).toEqual([[fichier("kilo.jsonc"), COPIE]])
      expect(JSON.stringify(lus)).not.toContain(SECRET)
    })

    essai(`${nom}, sans version correcte : ce qui modifie, exécute ou sort est refusé sans carte, lire reste permis`, async () => {
      const issues = await scene(
        premier(panne),
        Effect.gen(function* () {
          expect((yield* reglages).model).toBe("test/model")
          const lus: string[][] = []
          for (const outil of ["bash", "edit", "webfetch", "websearch", "notebook_execute", "agent_manager", "serveur_outil"])
            lus.push([outil, (yield* demander(outil, "ls -la")).issue])
          for (const outil of ["read", "glob", "grep", "list", "todowrite", "task"])
            lus.push([outil, (yield* demander(outil, "lisez.txt")).issue])
          return lus
        }),
      )
      expect(issues.filter(([, issue]) => issue !== "permis").map(([outil, issue]) => `${outil} ${issue}`)).toEqual(
        ["bash", "edit", "webfetch", "websearch", "notebook_execute", "agent_manager", "serveur_outil"].map((outil) => `${outil} refus`),
      )
    })

    essai(`${nom}, sans version correcte : l'avis le dit, sans le contenu`, async () => {
      const lus = await scene(premier(panne), avis)
      expect(lus.map((un) => [un.path, un.detail])).toEqual([[fichier("kilo.jsonc"), PERDU]])
      expect(JSON.stringify(lus)).not.toContain(SECRET)
    })

    essai(`${nom} : un enregistrement échoue et n'écrit rien, ni là ni dans les autres fichiers`, async () => {
      const projet = await abime(panne)
      const etat = () => (nom.includes("lien") ? existsSync(fichier("kilo.jsonc")) : lireQuandMeme(fichier("kilo.jsonc")))
      // Écrire resterait possible : seul Kua doit retenir sa main.
      if (nom === "illisible") chmodSync(fichier("kilo.jsonc"), 0o200)
      const avant = [etat(), readFileSync(fichier("kilo.json"), "utf8")]
      // Un lien rompu n'est pas choisi comme fichier principal quand un autre existe.
      if (nom.includes("lien")) unlinkSync(fichier("kilo.json"))
      // as : `null` retire un réglage, ce que le type des réglages lus ne dit pas
      const issue = await scene(projet, enregistrer({ username: "moi", model: null } as unknown as Config.Info))
      expect(Exit.isFailure(issue)).toBe(true)
      expect(etat()).toBe(avant[0]!)
      if (!nom.includes("lien")) expect(readFileSync(fichier("kilo.json"), "utf8")).toBe(String(avant[1]))
    })
  }

  /** Lit malgré les droits, puis les remet. */
  const lireQuandMeme = (ou: string) => {
    const mode = statSync(ou).mode & 0o777
    chmodSync(ou, 0o600)
    const texte = readFileSync(ou, "utf8")
    chmodSync(ou, mode)
    return texte
  }

  essai("la lecture des seuls réglages de l'utilisateur répond", async () => {
    const lus = await scene(await abime(PANNES["mal écrit"]!), Config.Service.use((config) => config.getGlobal()))
    expect([lus.model, lus.username]).toEqual(["test/model", "avant"])
  })

  essai("sans version correcte : ni un autre fichier qui permet tout, ni « tout autoriser » ne lèvent le refus", async () => {
    const projet = premier(PANNES["mal écrit"]!, { permission: { "*": "allow", bash: "allow" } })
    await scene(
      projet,
      Effect.gen(function* () {
        expect(yield* commande("rm notes.txt")).toBe("refus")
        yield* Permission.Service.use((service) => service.allowEverything({ enable: true }))
        expect(yield* commande("rm notes.txt")).toBe("refus")
      }),
    )
  })

  essai("sans version correcte : le refus nomme le fichier et dit comment en sortir, sans le contenu", async () => {
    const { texte } = await scene(premier(PANNES["mal écrit"]!), demander("edit", "lisez.txt"))
    for (const mot of [JSON.stringify(fichier("kilo.jsonc")), "read, list and search", "Reload"]) expect(texte).toContain(mot)
    expect(texte).not.toContain(SECRET)
  })

  essai("sans version correcte, hors du projet : lire suit la règle ordinaire, une commande est refusée sans carte", async () => {
    const issues = await scene(
      premier(PANNES["mal écrit"]!),
      Effect.all([
        demander("external_directory", "/ailleurs/*", { filepath: "/ailleurs/a.txt" }),
        demander("external_directory", "/ailleurs/*", { command: "cat /ailleurs/a.txt", access: "read" }),
      ]),
    )
    expect(issues.map(({ issue }) => issue)).toEqual(["demande", "refus"])
  })

  essai("corrigé sans recharger : le refus tient tant que ses interdictions ne sont pas relues", async () => {
    const projet = premier(PANNES["mal écrit"]!, { permission: { bash: "allow" } })
    await scene(
      projet,
      Effect.gen(function* () {
        expect(yield* commande("rm notes.txt")).toBe("refus")
        writeFileSync(fichier("kilo.jsonc"), JSON.stringify({ permission: { bash: { "rm *": "deny" } } }))
        // Ce que fait la page des Réglages, ou un autre dossier ouvert.
        yield* Config.Service.use((config) => config.getGlobal())
        expect(yield* commande("rm notes.txt")).toBe("refus")
      }),
    )
  })

  for (const [geste, faire] of [
    ["supprimé", (ou: string) => unlinkSync(ou)],
    ["vidé", (ou: string) => writeFileSync(ou, "")],
  ] as const)
    essai(`${geste} exprès : ses anciens réglages ne reviennent pas, même s'il est abîmé plus tard`, async () => {
      const projet = await abime(faire)
      const [lus, dits] = await scene(projet, Effect.all([reglages, avis]))
      expect([lus.username === "avant", lus.model, dits]).toEqual([false, "test/model", []])
      writeFileSync(fichier("kilo.jsonc"), CASSE)
      expect((await scene(projet, reglages)).username).not.toBe("avant")
      expect((await scene(projet, avis)).map((un) => un.detail)).toEqual([PERDU])
    })

  essai("la version gardée n'est lisible que par l'utilisateur, et suit chaque changement correct", async () => {
    const { projet } = monde({ "kilo.jsonc": AVANT })
    await scene(projet, reglages)
    const gardes = () => readdirSync(COFFRE).map((nom) => path.join(COFFRE, nom))
    expect(gardes().map((ou) => readFileSync(ou, "utf8"))).toEqual([AVANT])
    expect([statSync(COFFRE).mode & 0o777, ...gardes().map((ou) => statSync(ou).mode & 0o777)]).toEqual([0o700, 0o600])
    const apres = JSON.stringify({ username: "apres" })
    writeFileSync(fichier("kilo.jsonc"), apres)
    await scene(projet, reglages)
    expect(gardes().map((ou) => readFileSync(ou, "utf8"))).toEqual([apres])
  })

  essai("une version gardée elle-même abîmée ne sert pas", async () => {
    for (const abimee of ["", CASSE, MAUVAIS_TYPE]) {
      const projet = await abime(PANNES["mal écrit"]!)
      const gardes = readdirSync(COFFRE)
      expect(gardes.length).toBeGreaterThan(0)
      for (const nom of gardes) writeFileSync(path.join(COFFRE, nom), abimee)
      expect((await scene(projet, avis)).map((un) => [un.path, un.detail])).toContainEqual([fichier("kilo.jsonc"), PERDU])
      expect(await scene(projet, commande("ls -la"))).toBe("refus")
    }
  })

  for (const nom of ["mal écrit", "d'un mauvais type", "illisible"])
    essai(`${nom} : la page d'un serveur de l'utilisateur nomme son fichier, sa référence non remplacée, sans rien laisser modifier`, async () => {
      const serveur = { type: "local", command: ["absent"], environment: { CLE: "{env:KUA_ESSAI_ABSENTE}" }, enabled: false }
      const { projet } = monde({ "kilo.json": SAIN, "kilo.jsonc": { mcp: { mien: serveur } } })
      await scene(projet, reglages)
      PANNES[nom]!(fichier("kilo.jsonc"))
      const vue = await scene(
        projet,
        Effect.gen(function* () {
          const config = yield* Config.Service
          const [effective, global] = [yield* config.get(), yield* config.getGlobal()]
          return yield* Effect.promise(async () => {
            const { sources } = await KilocodeConfigSources.list({ directory: projet })
            return KilocodeConfigOverlay.resolve({ directory: projet, scope: "global", effective, global, sources })
          })
        }),
      )
      expect(vue.collections.mcp).toMatchObject([
        { key: "mien", source: "global", editable: false, reason: fichier("kilo.jsonc"), global: serveur },
      ])
    })

  essai("l'erreur d'un enregistrement ne recopie pas le fichier", async () => {
    const issue = await scene(
      premier(PANNES["mal écrit"]!),
      enregistrer({ provider: { essai: { options: { apiKey: "cle-factice" } } } }),
    )
    if (!Exit.isFailure(issue)) throw new Error("l'enregistrement devait échouer")
    // Ce qui part vers la réponse, l'écran et les journaux.
    expect(JSON.stringify(Cause.squash(issue.cause)) + Cause.pretty(issue.cause)).not.toContain(SECRET)
  })

  essai("l'erreur d'une valeur refusée ne la recopie pas", async () => {
    const issue = await scene(premier(PANNES["d'un mauvais type"]!), enregistrer({ username: "moi" }))
    if (!Exit.isFailure(issue)) throw new Error("l'enregistrement devait échouer")
    expect(JSON.stringify(Cause.squash(issue.cause)) + Cause.pretty(issue.cause)).not.toContain(SECRET)
  })

  essai("retirer un réglage ne réécrit pas un autre fichier abîmé", async () => {
    for (const texte of [
      `{\n  "model": "test/ancien"\n  "username": "moi"\n}\n`,
      JSON.stringify({ model: "test/ancien", instructions: "une valeur d'un mauvais type" }),
    ]) {
      const { projet } = monde({ "kilo.json": texte, "kilo.jsonc": { model: "test/model" } })
      // as : `null` retire un réglage, ce que le type des réglages lus ne dit pas
      const issue = await scene(projet, enregistrer({ model: null } as unknown as Config.Info))
      expect(Exit.isSuccess(issue)).toBe(true)
      expect(readFileSync(fichier("kilo.json"), "utf8")).toBe(texte)
    }
  })

  essai("les anciens réglages au format TOML s'appliquent sans réécrire un config.json abîmé", async () => {
    const { projet } = monde({ "config.json": CASSE, config: 'username = "ancien"\n' })
    expect((await scene(projet, reglages)).username).toBe("ancien")
    expect(readFileSync(fichier("config.json"), "utf8")).toBe(CASSE)
    expect(existsSync(fichier("config"))).toBe(true)
  })

  essai("après une écriture de l'agent, l'erreur dit la ligne et la colonne, jamais la ligne elle-même", async () => {
    monde({ "kilo.json": CASSE })
    const dit = await ConfigValidation.check(fichier("kilo.json"))
    expect(dit).toContain("at line 3, column 3")
    expect(dit).not.toContain(SECRET)
  })

  essai("corrigé puis rechargé : tout revient", async () => {
    for (const preparer of [() => abime(PANNES["mal écrit"]!), async () => premier(PANNES["mal écrit"]!)]) {
      rmSync(COFFRE, { recursive: true, force: true })
      const projet = await preparer()
      await scene(
        projet,
        Effect.gen(function* () {
          expect(yield* avis).toHaveLength(1)
          writeFileSync(fichier("kilo.jsonc"), JSON.stringify({ username: "corrige" }))
          yield* recharger(projet)
          expect((yield* reglages).username).toBe("corrige")
          expect(yield* avis).toEqual([])
          expect(yield* commande("ls -la")).toBe("permis")
          expect(yield* commande("curl x")).not.toBe("refus")
          expect(yield* commande("rm notes.txt")).toBe("refus")
        }),
      )
    }
  })
})
