// kua_change: essais de Kua. Un fichier de réglages de l'utilisateur mal écrit, refusé ou illisible n'emporte que lui : sa
// dernière version correcte reste en vigueur ; sans elle, l'agent ne peut que lire. Aucune erreur ne recopie ce qu'il
// contient. La couture : de vrais fichiers, et la vraie décision (`KiloSessionPrompt.askPermission`, puis le service des
// permissions). Chaque `scene` part de zéro, comme Kua qui redémarre.
import { afterAll, afterEach, beforeAll, describe, expect, test } from "bun:test"
import {
  chmodSync,
  closeSync,
  existsSync,
  lstatSync,
  openSync,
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
import { FSUtil } from "@opencode-ai/core/fs-util"
import { Global } from "@opencode-ai/core/global"
import { SessionProjector } from "@opencode-ai/core/session/projector"
import { Agent } from "@/agent/agent"
import { GlobalBus, type GlobalEvent } from "@/bus/global"
import { Config } from "@/config/config"
import { migrateTuiConfig } from "@/config/tui-migrate"
import * as AgentsDeKilo from "@/kilocode/agent"
import { ConfigValidation } from "@/kilocode/config-validation"
import { KilocodeConfigOverlay } from "@/kilocode/config/overlay"
import { KilocodeConfigSources } from "@/kilocode/config/sources"
import { KilocodeConfigWriter } from "@/kilocode/config/writer"
import { patchPlugin } from "@/kilocode/marketplace/plugin-config"
import { KilocodeTuiConfig } from "@/kilocode/tui/config"
import { SandboxPreference } from "@/kilocode/sandbox/preference"
import { KiloSessionPrompt } from "@/kilocode/session/prompt"
import { Permission } from "@/permission"
import { InstanceStore } from "@/project/instance-store"
import { Server } from "@/server/server"
import { Session } from "@/session/session"
import { disposeAllInstances, provideInstance, seedProject, testInstanceStoreLayer } from "../fixture/fixture"
import { creerMonde, detruireMondes } from "./decor-bac"
import { poser } from "./decor-projet"

const DELAI = 60_000
const SECRET = "SECRET-A-NE-PAS-MONTRER"
/** Le détail des avis, reconnu par l'application. */
const COPIE = "kua:reglages:copie"
const PERDU = "kua:reglages:perdu"
const VIDE = "kua:reglages:vide"
/** Suivi du fichier visé. */
const REFERENCE = "kua:reglages:reference:"
/** Kilo n'écrit qu'une fois `bash: allow` chez un ancien utilisateur ; ce témoin le retient. */
const TEMOIN = ".bash-permission-migrated"
/** Où Kua garde les dernières versions correctes. */
const COFFRE = path.join(SandboxPreference.root, "reglages-corrects")

// L'indexation d'un moteur laissé en marche relit les réglages après coup : l'essai suivant verrait son annonce.
const INDEXATION = "KILO_DISABLE_CODEBASE_INDEXING"
const avant = process.env[INDEXATION]
beforeAll(() => {
  process.env[INDEXATION] = "vscode-no-workspace"
})
afterAll(() => {
  if (avant === undefined) delete process.env[INDEXATION]
  else process.env[INDEXATION] = avant
})

afterEach(async () => {
  delete process.env.KILO_TEST_HOME
  delete process.env.KUA_ESSAI_CHEMIN
  await disposeAllInstances()
  for (const nom of readdirSync(Global.Path.config)) rmSync(path.join(Global.Path.config, nom), { recursive: true, force: true })
  rmSync(COFFRE, { recursive: true, force: true })
  detruireMondes()
})

const fichier = (nom: string) => path.join(Global.Path.config, nom)

/** Un projet neuf, et les fichiers de l'utilisateur à leur place. */
function monde(fichiers: Record<string, string | object>, options?: Parameters<typeof creerMonde>[0]) {
  const neuf = creerMonde(options)
  process.env.KILO_TEST_HOME = neuf.maison
  poser(Global.Path.config, { ...fichiers, [TEMOIN]: "" })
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

/** Ce que montre la page des Réglages de l'utilisateur. */
const pageServeurs = Effect.fnUntraced(function* (projet: string) {
  const config = yield* Config.Service
  const [effective, global] = [yield* config.get(), yield* config.getGlobal()]
  return yield* Effect.promise(async () => {
    const { sources } = await KilocodeConfigSources.list({ directory: projet })
    return KilocodeConfigOverlay.resolve({ directory: projet, scope: "global", effective, global, sources })
  })
})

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
          lus.push(["ressource MCP", (yield* demander("read", "mcp:serveur:*")).issue])
          return lus
        }),
      )
      expect(issues.filter(([, issue]) => issue !== "permis").map(([outil, issue]) => `${outil} ${issue}`)).toEqual(
        ["bash", "edit", "webfetch", "websearch", "notebook_execute", "agent_manager", "serveur_outil", "ressource MCP"].map(
          (outil) => `${outil} refus`,
        ),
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

  essai("sans version correcte : le refus écrit « ~/ » pour un fichier du dossier personnel", async () => {
    const projet = premier(PANNES["mal écrit"]!)
    process.env.KILO_TEST_HOME = path.dirname(Global.Path.config)
    const { texte } = await scene(projet, demander("edit", "lisez.txt"))
    expect(texte).toContain(JSON.stringify(`~/${path.basename(Global.Path.config)}/kilo.jsonc`))
    expect(texte).not.toContain(Global.Path.config)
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

  // Un vrai `{}` est une version correcte. Des commentaires seuls ressemblent à un fichier coupé après son en-tête.
  for (const [geste, faire, ensuite] of [
    ["supprimé", (ou: string) => unlinkSync(ou), PERDU],
    ["réduit à des commentaires", (ou: string) => writeFileSync(ou, "// plus rien ici\n/* ni là */\n"), PERDU],
    ["réduit à {}", (ou: string) => writeFileSync(ou, "{}\n"), COPIE],
  ] as const)
    essai(`${geste} exprès : ses anciens réglages ne reviennent pas, même s'il est abîmé plus tard`, async () => {
      const projet = await abime(faire)
      const [lus, dits] = await scene(projet, Effect.all([reglages, avis]))
      expect([lus.username === "avant", lus.model, dits]).toEqual([false, "test/model", []])
      writeFileSync(fichier("kilo.jsonc"), CASSE)
      expect((await scene(projet, reglages)).username).not.toBe("avant")
      expect((await scene(projet, avis)).map((un) => un.detail)).toEqual([ensuite])
      expect(await scene(projet, commande("ls -la"))).toBe(ensuite === PERDU ? "refus" : "permis")
    })

  /** Kua a créé lui-même le fichier de ce nouvel utilisateur. */
  const nouveau = async () => {
    const { projet } = monde({})
    await scene(projet, reglages)
    expect(readFileSync(fichier("kilo.jsonc"), "utf8")).toBe("{}")
    return projet
  }

  essai("nouvel utilisateur, une faute dès sa première retouche : {} sert, l'avis le dit, l'agent travaille", async () => {
    const projet = await nouveau()
    writeFileSync(fichier("kilo.jsonc"), CASSE)
    await scene(
      projet,
      Effect.gen(function* () {
        expect((yield* avis).map((un) => [un.path, un.detail])).toEqual([[fichier("kilo.jsonc"), COPIE]])
        expect([(yield* reglages).username === SECRET, yield* commande("ls -la")]).toEqual([false, "permis"])
        // La faute est toujours là : rien ne s'enregistre par-dessus.
        expect(Exit.isFailure(yield* enregistrer({ username: "moi" }))).toBe(true)
        expect(readFileSync(fichier("kilo.jsonc"), "utf8")).toBe(CASSE)
      }),
    )
  })

  essai("nouvel utilisateur, fichier vidé : {} ne disait rien, donc rien n'est bloqué ni dit, et il s'enregistre", async () => {
    for (const texte of ["", " \n"]) {
      const projet = await nouveau()
      writeFileSync(fichier("kilo.jsonc"), texte)
      await scene(
        projet,
        Effect.gen(function* () {
          expect([yield* avis, yield* commande("ls -la")]).toEqual([[], "permis"])
          expect(Exit.isSuccess(yield* enregistrer({ username: "moi" }))).toBe(true)
          expect((yield* reglages).username).toBe("moi")
        }),
      )
      unlinkSync(fichier("kilo.jsonc"))
    }
  })

  for (const [nom, texte] of [
    ["0 octet", ""],
    ["des espaces seulement", " \n\n"],
  ] as const) {
    essai(`${nom}, avec une version correcte : une écriture interrompue ne lève aucune interdiction`, async () => {
      const projet = await abime((ou) => writeFileSync(ou, texte))
      await scene(
        projet,
        Effect.gen(function* () {
          expect((yield* reglages).username).toBe("avant")
          expect(yield* commande("curl x")).toBe("refus")
          expect(yield* commande("ls -la")).toBe("permis")
          expect((yield* avis).map((un) => [un.path, un.detail])).toEqual([[fichier("kilo.jsonc"), VIDE]])
          expect(Exit.isFailure(yield* enregistrer({ username: "moi" }))).toBe(true)
          expect(readFileSync(fichier("kilo.jsonc"), "utf8")).toBe(texte)
          // La façon de repartir de zéro que dit l'avis.
          writeFileSync(fichier("kilo.jsonc"), "{}")
          yield* recharger(projet)
          expect([(yield* reglages).username === "avant", yield* avis]).toEqual([false, []])
        }),
      )
    })

    essai(`${nom}, sans version correcte : rien de bloqué, pas d'avis, et il s'enregistre`, async () => {
      const { projet } = monde({ "kilo.jsonc": texte })
      await scene(
        projet,
        Effect.gen(function* () {
          expect([yield* avis, yield* commande("ls -la")]).toEqual([[], "permis"])
          expect(Exit.isSuccess(yield* enregistrer({ username: "moi" }))).toBe(true)
          expect((yield* reglages).username).toBe("moi")
        }),
      )
    })
  }

  essai("vide ou réduit à des commentaires : la page des Réglages y écrit aussi, et les commentaires restent", async () => {
    const note = "// mes notes\n"
    for (const depart of ["", note]) {
      const ou = fichier("kilo.jsonc")
      const { projet } = monde({ "kilo.jsonc": depart })
      const ecrit = await KilocodeConfigWriter.write({ directory: projet, scope: "global", set: { username: "moi" } })
      expect(ecrit).toMatchObject({ ok: true, changed: true })
      expect(readFileSync(ou, "utf8")).toContain(depart.trim())
      expect((await scene(projet, reglages)).username).toBe("moi")
      writeFileSync(ou, depart)
      rmSync(COFFRE, { recursive: true, force: true })
      expect(Exit.isSuccess(await scene(projet, enregistrer({ username: "encore" })))).toBe(true)
      expect(readFileSync(ou, "utf8")).toContain(depart.trim())
      expect((await scene(projet, reglages)).username).toBe("encore")
    }
  })

  essai("un fichier qui commence par une marque d'ordre des octets se lit et s'enregistre", async () => {
    const mien = { mien: { type: "local", command: ["absent"], enabled: false } }
    const { projet } = monde({ "kilo.jsonc": "\uFEFF" + JSON.stringify({ permission: { bash: { "curl *": "deny" } }, mcp: mien }) })
    await scene(
      projet,
      Effect.gen(function* () {
        expect([yield* avis, yield* commande("curl x")]).toEqual([[], "refus"])
        expect((yield* pageServeurs(projet)).collections.mcp).toMatchObject([{ key: "mien", editable: true }])
        expect(Exit.isSuccess(yield* enregistrer({ username: "moi" }))).toBe(true)
        expect([(yield* reglages).username, yield* commande("curl x")]).toEqual(["moi", "refus"])
      }),
    )
  })

  /** Deux références qui ne mènent à rien ; le chemin de la seconde vient d'une variable, donc d'une valeur. */
  const AVEC_REFERENCES = {
    model: "{file:{env:KUA_ESSAI_CHEMIN}}",
    permission: { bash: { "curl *": "deny" } },
    mcp: { mien: { type: "local", command: ["absent"], environment: { CLE: "{file:./cle.txt}" }, enabled: false } },
  }
  const detailsReferences = () => [REFERENCE, REFERENCE + fichier("cle.txt")]

  essai("référence {file:…} introuvable : le reste s'applique et s'enregistre, l'avis nomme le fichier visé, sans valeur", async () => {
    process.env.KUA_ESSAI_CHEMIN = `/nulle-part/${SECRET}`
    const { projet } = monde({ "kilo.jsonc": AVEC_REFERENCES })
    await scene(
      projet,
      Effect.gen(function* () {
        expect([yield* commande("curl x"), yield* commande("ls -la")]).toEqual(["refus", "permis"])
        const lus = yield* avis
        expect(lus.map((un) => un.path)).toEqual([fichier("kilo.jsonc"), fichier("kilo.jsonc")])
        expect(lus.map((un) => un.detail).toSorted()).toEqual(detailsReferences())
        expect(JSON.stringify(lus)).not.toContain(SECRET)
        expect((yield* pageServeurs(projet)).collections.mcp).toMatchObject([{ key: "mien", editable: true }])
        expect(Exit.isSuccess(yield* enregistrer({ username: "moi" }))).toBe(true)
        expect(readFileSync(fichier("kilo.jsonc"), "utf8")).toContain("{file:./cle.txt}")
      }),
    )
  })

  essai("abîmé, et sa version correcte vise un fichier introuvable : elle sert quand même", async () => {
    const cle = fichier("cle.txt")
    process.env.KUA_ESSAI_CHEMIN = cle
    const { projet } = monde({ "kilo.jsonc": AVEC_REFERENCES, "cle.txt": "test/model" })
    await scene(projet, reglages)
    unlinkSync(cle)
    writeFileSync(fichier("kilo.jsonc"), CASSE)
    await scene(
      projet,
      Effect.gen(function* () {
        expect([yield* commande("curl x"), yield* commande("ls -la")]).toEqual(["refus", "permis"])
        expect((yield* avis).map((un) => un.detail).toSorted()).toEqual([COPIE, ...detailsReferences()])
      }),
    )
  })

  essai("« toujours » qui ne s'enregistre pas ne vaut pas pour la suite", async () => {
    const { projet } = monde({ "kilo.json": { permission: { bash: { "make *": "ask" } } }, "kilo.jsonc": AVANT })
    await scene(projet, reglages)
    writeFileSync(fichier("kilo.jsonc"), CASSE)
    await scene(
      projet,
      Effect.gen(function* () {
        const service = yield* Permission.Service
        const session = yield* Session.Service.use((sessions) => sessions.create({ title: "Essai" }))
        const demande = { sessionID: session.id, permission: "bash", patterns: ["make x"], always: ["make x"], metadata: {} }
        const ruleset = [{ permission: "bash", pattern: "*", action: "ask" as const }]
        yield* service.ask({ ...demande, ruleset }).pipe(Effect.exit, Effect.forkScoped)
        while ((yield* service.list()).length === 0) yield* Effect.sleep("5 millis")
        const [posee] = yield* service.list()
        if (!posee) throw new Error("la demande devait attendre une réponse")
        const garder = yield* Effect.exit(service.saveAlwaysRules({ requestID: posee.id, approvedAlways: ["make x"] }))
        expect(Exit.isFailure(garder)).toBe(true)
        yield* service.reply({ requestID: posee.id, reply: "reject" })
        expect(yield* commande("make x")).toBe("demande")
      }),
    )
  })

  for (const nom of ["d'un mauvais type", "illisible", "au bout d'un lien rompu"])
    essai(`${nom} : l'ancienne autorisation « bash » ne s'écrit nulle part avant qu'il soit corrigé`, async () => {
      const { projet } = monde({ "kilo.json": { model: "test/model" } })
      unlinkSync(fichier(TEMOIN))
      const ou = fichier("kilo.jsonc")
      if (nom === "d'un mauvais type") writeFileSync(ou, JSON.stringify({ instructions: SECRET }))
      else PANNES[nom]!(ou)
      const etat = () => [
        readFileSync(fichier("kilo.json"), "utf8"),
        lstatSync(ou).isSymbolicLink() ? "lien" : lireQuandMeme(ou),
        existsSync(fichier(TEMOIN)),
      ]
      const avant = etat()
      await scene(projet, reglages)
      expect(etat()).toEqual(avant)
      unlinkSync(ou)
      writeFileSync(ou, "{}")
      expect((await scene(projet, reglages)).permission).toEqual({ bash: "allow" })
      expect(existsSync(fichier(TEMOIN))).toBe(true)
    })

  // Chaque geste réécrit un fichier sain (le témoin), et laisse intact le même fichier avec une valeur d'un mauvais type.
  for (const [geste, nom, faire] of [
    [
      "retirer un agent",
      "kilo.jsonc",
      (projet: string) =>
        // as : le retrait ne lit que `native`, `source` et `options`
        AgentsDeKilo.remove({ name: "mien", agent: { name: "mien", options: {} } as never, dirs: [], directory: projet, scope: "global" }),
    ],
    ["ranger le thème à part", "kilo.jsonc", (projet: string) => migrateTuiConfig({ cwd: projet, directories: [] })],
    [
      "installer un greffon",
      "opencode.jsonc",
      async (projet: string) => {
        const fait = await patchPlugin({ spec: "greffon-factice", targets: [{ kind: "server" }], global: true, worktree: projet, directory: projet })
        if (!fait.success) throw new Error(fait.error)
      },
    ],
  ] as const)
    essai(`${geste} ne réécrit pas un fichier abîmé`, async () => {
      for (const abimer of [false, true]) {
        const contenu = { agent: { mien: { prompt: "moi" } }, theme: "essai", ...(abimer ? { instructions: SECRET } : {}) }
        const { projet } = monde({ [nom]: contenu })
        const avant = readFileSync(fichier(nom), "utf8")
        await faire(projet).catch((err) => {
          if (!abimer) throw err
        })
        expect(readFileSync(fichier(nom), "utf8") === avant).toBe(abimer)
        expect(existsSync(fichier("tui.json"))).toBe(!abimer && geste === "ranger le thème à part")
        rmSync(fichier("tui.json"), { force: true })
      }
    })

  // Un dépôt peut relier son fichier de réglages à celui de l'utilisateur : le suivre le changerait, le remplacer le recopierait.
  const CELUI_VISE = JSON.stringify({ username: "moi", agent: { mien: { prompt: "moi" } } })
  const modifier = (patch: object) => (projet: string) =>
    // as : `null` efface un réglage, ce que le type ne dit pas
    scene(projet, Config.Service.use((config) => config.update(patch as Config.Info)))
  for (const [geste, nom, contenu, faire] of [
    ["changer un réglage du projet", ".kilo/kilo.jsonc", CELUI_VISE, modifier({ username: "autre" })],
    ["changer un réglage du projet, sans commentaires permis", ".kilo/kilo.json", CELUI_VISE, modifier({ username: "autre" })],
    ["retirer un réglage écrit aussi ailleurs", "kilo.jsonc", CELUI_VISE, modifier({ agent: { mien: null } })],
    [
      "changer un réglage du terminal",
      ".kilo/tui.json",
      JSON.stringify({ theme: "essai" }),
      (projet: string) => KilocodeTuiConfig.update({ directory: projet, scope: "project", patch: { theme: "autre" } }),
    ],
  ] as const)
    essai(`${geste} : un lien fourni par le projet ne laisse rien écrire`, async () => {
      const { projet } = monde({ "ailleurs/vise": contenu })
      if (nom === "kilo.jsonc") poser(projet, { ".kilo/kilo.jsonc": CELUI_VISE })
      else poser(projet, { ".kilo/lisez.txt": "" })
      const lien = path.join(projet, nom)
      symlinkSync(fichier("ailleurs/vise"), lien)
      // Sans le lien, le même geste écrit : c'est bien lui qui l'arrête.
      const vu = () => [readFileSync(fichier("ailleurs/vise"), "utf8"), lstatSync(lien).isSymbolicLink()]
      const fait = await Promise.resolve(faire(projet)).then(
        () => "fait",
        () => "refusé",
      )
      expect([...vu(), fait]).toEqual([contenu, true, "refusé"])
      unlinkSync(lien)
      writeFileSync(lien, contenu)
      await faire(projet)
      expect(readFileSync(lien, "utf8")).not.toBe(contenu)
    })

  const MIEN = { agent: { mien: { prompt: "moi" } } }
  const CHANGER = modifier({ username: "autre" })
  for (const [geste, nom, sien, faire] of [
    ["changer un réglage", "kilo.jsonc", MIEN, CHANGER],
    ["changer un réglage, celui de l'utilisateur étant abîmé", "kilo.jsonc", { instructions: SECRET }, CHANGER],
    ["retirer un agent que l'utilisateur a aussi", "kilo.jsonc", MIEN, modifier({ agent: { mien: null } })],
    [
      "enregistrer depuis la page des Réglages",
      "kilo.jsonc",
      MIEN,
      async (projet: string) =>
        expect(
          await KilocodeConfigWriter.write({ directory: projet, worktree: "/", scope: "project", set: { username: "autre" } }),
        ).toMatchObject({ ok: true, changed: true }),
    ],
    [
      "changer un réglage du terminal",
      "tui.json",
      { theme: "essai" },
      (projet: string) => KilocodeTuiConfig.update({ directory: projet, scope: "project", patch: { theme: "autre" } }),
    ],
  ] as const)
    essai(`${geste}, pour un projet sans dépôt : c'est écrit dans ce projet, jamais chez l'utilisateur`, async () => {
      const { projet, maison } = monde({}, { projet: "maison/recu" })
      // Sans dépôt, la recherche des réglages remonte jusqu'au dossier personnel.
      rmSync(path.join(projet, ".git"), { recursive: true })
      const [chezLui, duProjet] = [path.join(maison, ".kilo", nom), path.join(projet, ".kilo", nom)]
      poser(maison, { [`.kilo/${nom}`]: JSON.stringify(sien) })
      const retrait = geste.startsWith("retirer")
      if (retrait) poser(projet, { [`.kilo/${nom}`]: JSON.stringify(sien) })
      await faire(projet)
      expect(readFileSync(chezLui, "utf8")).toBe(JSON.stringify(sien))
      if (retrait) expect(readFileSync(duProjet, "utf8")).not.toContain("moi")
      else expect(readFileSync(duProjet, "utf8")).toContain("autre")
    })

  essai("retirer l'agent d'un projet sans dépôt laisse celui de l'utilisateur qui porte le même nom", async () => {
    const { projet, maison } = monde({}, { projet: "maison/recu" })
    rmSync(path.join(projet, ".git"), { recursive: true })
    const agent = { "agents/mien.md": "---\ndescription: essai\n---\nmoi\n", "kilo.jsonc": JSON.stringify(MIEN) }
    const places = [projet, maison].map((ou) => path.join(ou, ".kilo"))
    for (const place of places) poser(place, agent)
    // as : le retrait ne lit que `native`, `source` et `options`
    const demande = { name: "mien", agent: { name: "mien", options: {} } as never, dirs: places, directory: projet }
    await AgentsDeKilo.remove({ ...demande, worktree: "/", scope: "project" })
    const reste = places.map((place) => [
      existsSync(path.join(place, "agents", "mien.md")),
      readFileSync(path.join(place, "kilo.jsonc"), "utf8").includes("moi"),
    ])
    expect(reste).toEqual([
      [false, false],
      [true, true],
    ])
  })

  essai("la page dit quel fichier de l'utilisateur l'emporte sur un réglage que le projet n'a pas encore écrit", async () => {
    const { projet, maison } = monde({}, { projet: "maison/recu" })
    rmSync(path.join(projet, ".git"), { recursive: true })
    poser(maison, { ".kilo/kilo.jsonc": JSON.stringify({ model: "un/modele" }) })
    const lieu = { scope: "project", directory: projet, worktree: "/" } as const
    const cache = await KilocodeConfigOverlay.shadow({ ...lieu, patch: { model: "autre/modele" } })
    expect(cache?.path).toBe(path.join(maison, ".kilo", "kilo.jsonc"))
    expect(await KilocodeConfigOverlay.shadow({ ...lieu, patch: { username: "autre" } })).toBeUndefined()
  })

  essai("les consignes d'un projet s'enregistrent même si l'utilisateur a les siennes : les deux listes comptent", async () => {
    const { projet, maison } = monde({}, { projet: "maison/recu" })
    poser(maison, { ".kilo/kilo.jsonc": JSON.stringify({ instructions: ["a-moi.md"] }) })
    const patch = { instructions: ["du-projet.md"] }
    const lieu = { scope: "project", directory: projet, worktree: projet } as const
    expect(await KilocodeConfigOverlay.shadow({ ...lieu, patch })).toBeUndefined()
    expect(await KilocodeConfigWriter.write({ ...lieu, set: patch })).toMatchObject({ ok: true, changed: true })
    const effectif = await scene(projet, Config.Service.use((config) => config.get()))
    expect(effectif.instructions).toEqual(expect.arrayContaining(["a-moi.md", "du-projet.md"]))
  })

  essai("un enregistrement remplace le fichier d'un coup, sans changer ses droits ni défaire un lien", async () => {
    const { projet } = monde({ "ailleurs/vrai.jsonc": AVANT })
    const vrai = fichier("ailleurs/vrai.jsonc")
    chmodSync(vrai, 0o640)
    symlinkSync(vrai, fichier("kilo.jsonc"))
    // Un lecteur déjà ouvert : écrit sur place, le fichier lui arriverait changé, ou à moitié.
    const ouvert = openSync(vrai, "r")
    try {
      expect(Exit.isSuccess(await scene(projet, enregistrer({ username: "moi" })))).toBe(true)
      expect(readFileSync(ouvert, "utf8")).toBe(AVANT)
    } finally {
      closeSync(ouvert)
    }
    expect(JSON.parse(readFileSync(vrai, "utf8")).username).toBe("moi")
    expect([lstatSync(fichier("kilo.jsonc")).isSymbolicLink(), statSync(vrai).mode & 0o777]).toEqual([true, 0o640])
    expect(readdirSync(path.dirname(vrai))).toEqual(["vrai.jsonc"])
  })

  essai("un fichier changé pendant sa lecture est relu à la demande suivante", async () => {
    const { projet } = monde({ "kilo.jsonc": AVANT })
    const ou = fichier("kilo.jsonc")
    // Changé dès que sa version lue est gardée, donc juste après la lecture qui sert à charger les réglages.
    const fait = { change: false }
    const disque = Layer.effect(
      FSUtil.Service,
      Effect.map(FSUtil.Service, (vrai) =>
        FSUtil.Service.of({
          ...vrai,
          readFileStringSafe: (chemin) =>
            Effect.suspend(() => {
              if (chemin === ou && !fait.change && existsSync(COFFRE)) {
                fait.change = true
                writeFileSync(ou, JSON.stringify({ username: "apres" }))
              }
              return vrai.readFileStringSafe(chemin)
            }),
        }),
      ),
    ).pipe(Layer.provide(FSUtil.defaultLayer))
    const lus = await Effect.runPromise(
      Config.Service.use((config) => Effect.all([config.getGlobal(), config.getGlobal()])).pipe(
        Effect.provide(AppNodeBuilder.build(Config.node, [[FSUtil.node, disque]])),
        Effect.scoped,
      ),
    )
    expect(lus.map((un) => un.username)).toEqual(["avant", "apres"])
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
      const vue = await scene(projet, pageServeurs(projet))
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

  /** Le moteur entier, qui reste en marche, comme dans l'application. */
  const demanderA = async (projet: string, chemin: string, method = "GET") => {
    const reponse = await Server.Default().app.request(chemin, { method, headers: { "x-kilo-directory": projet } })
    expect(reponse.status).toBe(200)
    return reponse.json()
  }
  /** Combien de fois, pendant ce geste, le moteur a dit à l'application que les réglages ont changé. */
  const annonces = async (geste: () => Promise<unknown>) => {
    const vus: GlobalEvent[] = []
    const noter = (un: GlobalEvent) => {
      if (un.payload?.type === "global.config.updated") vus.push(un)
    }
    GlobalBus.on("event", noter)
    await geste().finally(() => GlobalBus.off("event", noter))
    return vus.length
  }
  const details = async (projet: string) =>
    (await demanderA(projet, "/config/warnings")).map((un: Config.Warning) => un.detail)

  essai("abîmé pendant que Kua tourne : le moteur le dit dès qu'il a relu, une fois par changement", async () => {
    const { projet } = monde({ "kilo.jsonc": AVANT })
    const lire = () => demanderA(projet, "/config")
    const abimer = () => writeFileSync(fichier("kilo.jsonc"), CASSE)
    await lire()
    expect(await annonces(lire)).toBe(0)
    abimer()
    expect(await annonces(lire)).toBe(1)
    expect([await details(projet), await annonces(lire)]).toEqual([[COPIE], 0])
    writeFileSync(fichier("kilo.jsonc"), JSON.stringify({ username: "corrige" }))
    expect([await annonces(lire), await details(projet)]).toEqual([1, []])
    abimer()
    expect([await annonces(lire), await details(projet)]).toEqual([1, [COPIE]])
  })

  essai("abîmé pendant que Kua tourne : demander les avis suffit, même si un autre lecteur est passé avant", async () => {
    for (const passer of [async () => {}, (projet: string) => demanderA(projet, "/global/config")]) {
      const { projet } = monde({ "kilo.jsonc": AVANT })
      expect(await details(projet)).toEqual([])
      writeFileSync(fichier("kilo.jsonc"), CASSE)
      await passer(projet)
      expect(await details(projet)).toEqual([COPIE])
      expect((await demanderA(projet, "/config")).username).toBe("avant")
    }
  })

  essai("un enregistrement par Kua ne s'annonce qu'une fois", async () => {
    const { projet } = monde({ "kilo.jsonc": AVANT })
    const geste = () =>
      scene(
        projet,
        Effect.gen(function* () {
          yield* reglages
          expect(Exit.isSuccess(yield* enregistrer({ username: "moi" }))).toBe(true)
          expect((yield* reglages).username).toBe("moi")
        }),
      )
    expect(await annonces(geste)).toBe(1)
  })

  for (const [nom, panne, reparer, attendu] of [
    [
      "la référence remise en place",
      (ou: string) => writeFileSync(ou, JSON.stringify({ username: "{file:./nom.txt}" })),
      () => writeFileSync(fichier("nom.txt"), "revenu"),
      "revenu",
    ],
    ["le lien rompu supprimé", PANNES["au bout d'un lien rompu"]!, () => unlinkSync(fichier("kilo.jsonc")), "le lien rompu supprimé"],
    ["le droit de lecture rendu", PANNES.illisible!, () => chmodSync(fichier("kilo.jsonc"), 0o600), SECRET],
  ] as const)
    essai(`« Recharger » relit tout : ${nom}`, async () => {
      const { projet } = monde({ "kilo.json": { model: "test/model", username: nom } })
      panne(fichier("kilo.jsonc"))
      expect(await demanderA(projet, "/config/warnings")).toHaveLength(1)
      reparer()
      expect(await demanderA(projet, "/instance/reload", "POST")).toBe(true)
      expect(await demanderA(projet, "/config/warnings")).toEqual([])
      expect((await demanderA(projet, "/config")).username).toBe(attendu)
    })
})
