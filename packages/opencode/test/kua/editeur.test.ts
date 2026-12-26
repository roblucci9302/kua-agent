// kua_change: les réglages de l'éditeur (`.vscode`, `*.code-workspace`) ne changent jamais en silence (M12b-3b, lot A).
//
// La couture : les vrais outils `write`, `edit` et `apply_patch`, et le vrai service des permissions, avec un agent à qui
// tout est permis. Chaque refus se lit sur le disque. Le bac de macOS ne tourne pas ici : ce qu'il refuse pour de vrai aux
// commandes est prouvé sur Mac (bac-reel.test.ts) ; ici, seulement ses décisions.
import { afterAll, afterEach, describe, expect, test } from "bun:test"
import { existsSync, mkdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs"
import path from "node:path"
import { Cause, Effect, Exit, Fiber, Layer, type Scope } from "effect"
import { AppNodeBuilder } from "@opencode-ai/core/effect/app-node-builder"
import { LayerNode } from "@opencode-ai/core/effect/layer-node"
import { Database } from "@opencode-ai/core/database/database"
import { SessionProjector } from "@opencode-ai/core/session/projector"
import { current, indeplacable, interdit, run, type Profile } from "@kilocode/sandbox"
import { pourOutil, reglesFichiers } from "../../../kilo-sandbox/src/kua"
import { motifDuChemin } from "../../../kilo-sandbox/src/kua-casse"
import { Agent } from "@/agent/agent"
import { ConfigProtection } from "@/kilocode/permission/config-paths"
import { KiloSessionPrompt } from "@/kilocode/session/prompt"
import { elargirPourGit } from "@/kua/bac"
import { accorderLEditeur } from "@/kua/editeur"
import { Permission } from "@/permission"
import { MessageID, SessionID } from "@/session/schema"
import { Session } from "@/session/session"
import { ApplyPatchTool } from "@/tool/apply_patch"
import { EditTool } from "@/tool/edit"
import type * as Tool from "@/tool/tool"
import { WriteTool } from "@/tool/write"
import { disposeAllInstances, provideInstance, seedProject } from "../fixture/fixture"
import { applique, contexte, creerMonde, detruireMondes, ecrit, profilDe, type Monde } from "./decor-bac"
import { couche } from "./decor-outils"

const DELAI = 60_000
const REGLAGES = path.join(".vscode", "settings.json")
const TOUT_PERMIS = Permission.fromConfig({ "*": "allow", edit: "allow" })

const complete = Layer.mergeAll(
  couche,
  AppNodeBuilder.build(LayerNode.group([Permission.node, Session.node, SessionProjector.node, Database.node])),
)
type Tout = Layer.Success<typeof complete>

afterEach(() => detruireMondes())
afterAll(() => disposeAllInstances())

function scene<A, E>(monde: Monde, corps: Effect.Effect<A, E, Tout | Scope.Scope>) {
  return Effect.runPromise(provideInstance(monde.projet)(corps).pipe(Effect.provide(complete), Effect.scoped))
}

/** Une conversation où tout est permis ; `sousAgent` : une session enfant, comme en ouvre l'outil `task`. */
const contexteReel = Effect.fn(function* (sousAgent = false) {
  yield* seedProject
  const permission = yield* Permission.Service
  const sessions = yield* Session.Service
  const agent = { ...(yield* (yield* Agent.Service).get("general"))!, permission: TOUT_PERMIS }
  const racine = yield* sessions.create({ title: "Racine", permission: TOUT_PERMIS })
  const session = sousAgent
    ? yield* sessions.create({ parentID: racine.id, title: "Sous-agent", permission: TOUT_PERMIS })
    : racine
  return accorderLEditeur({
    sessionID: session.id,
    messageID: MessageID.make("msg_kua_editeur"),
    callID: "appel",
    agent: agent.name,
    abort: new AbortController().signal,
    messages: [],
    metadata: () => Effect.void,
    ask: (demande) =>
      KiloSessionPrompt.askPermission({
        permission,
        agents: { get: () => Effect.succeed(agent) },
        sessions,
        agent,
        session,
        request: { ...demande, sessionID: session.id },
      }).pipe(Effect.asVoid, Effect.orDie),
  })
})

/** Le contexte d'un outil dont chaque question est acceptée ; `pendant` se joue le temps de la question. */
function contexteAccepte(demandes: Demande[], pendant = () => {}): Tool.Context {
  return accorderLEditeur({
    sessionID: SessionID.make("ses_kua_editeur"),
    messageID: MessageID.make("msg_kua_editeur"),
    agent: "code",
    abort: new AbortController().signal,
    messages: [],
    metadata: () => Effect.void,
    ask: (demande) =>
      Effect.sync(() => {
        demandes.push(demande)
        pendant()
      }),
  })
}
type Demande = Parameters<Tool.Context["ask"]>[0]

/** Le bac de cet outil, tel qu'il est après la question sur ce fichier. */
function apresAccord(monde: Monde, filepath: string, demandes: Demande[], pendant?: () => void): Promise<Profile> {
  const demander = Effect.gen(function* () {
    const ctx = contexteAccepte(demandes, pendant)
    yield* ctx.ask({ permission: "edit", patterns: [path.relative(monde.projet, filepath)], always: ["*"], metadata: { filepath } })
    return (yield* current)!
  })
  return scene(monde, run(profilDe(monde), demander))
}

const enAttente = Effect.fn(function* (nombre: number) {
  const permission = yield* Permission.Service
  for (let essai = 0; essai < 250; essai++) {
    const liste = yield* permission.list()
    if (liste.length === nombre) return liste
    yield* Effect.sleep("20 millis")
  }
  return yield* Effect.die(new Error(`jamais ${nombre} demande(s) en attente`))
})

const message = (issue: Exit.Exit<unknown, unknown>) =>
  Exit.isFailure(issue) ? String(Cause.squash(issue.cause)) : "réussi"

const ecrire = Effect.fn(function* (ctx: Tool.Context, filePath: string, content = "neuf") {
  const outil = yield* (yield* WriteTool).init()
  return yield* outil.execute({ filePath, content }, ctx)
})

const editer = Effect.fn(function* (ctx: Tool.Context, filePath: string) {
  const outil = yield* (yield* EditTool).init()
  return yield* outil.execute({ filePath, oldString: "avant", newString: "neuf" }, ctx)
})

const rapiecer = Effect.fn(function* (ctx: Tool.Context, lignes: string[]) {
  const outil = yield* (yield* ApplyPatchTool).init()
  return yield* outil.execute({ patchText: ["*** Begin Patch", ...lignes, "*** End Patch"].join("\n") }, ctx)
})

/** Un projet avec un `.vscode/settings.json` déjà là. */
function mondeRegle() {
  const monde = creerMonde()
  mkdirSync(path.join(monde.projet, ".vscode"))
  writeFileSync(path.join(monde.projet, REGLAGES), "avant\n")
  return monde
}

const demande = (chemin: string) =>
  ConfigProtection.isRequest({ permission: "edit", patterns: [], metadata: { filepath: chemin } })

describe("kua editeur", () => {
  test("les réglages de l'éditeur sont protégés, à toute profondeur et dans toutes les casses ; leurs voisins non", () => {
    for (const nom of [
      ".vscode/settings.json",
      ".vscode/mcp.json",
      ".vscode/sous/x.json",
      ".VSCode/tasks.json",
      ".v\u017fcode/settings.json", // le s long, que le disque d'un Mac lit « s »
      "paquet/.vscode/settings.json",
      "projet.code-workspace",
      "sous/Projet.CODE-WORKSPACE",
    ]) {
      expect([nom, ConfigProtection.isRequest({ permission: "edit", patterns: [nom] })]).toEqual([nom, true])
      expect([nom, demande(path.join("/nulle-part", nom))]).toEqual([nom, true])
      const files = [{ filePath: "/nulle-part/a.txt", movePath: path.join("/nulle-part", nom) }]
      expect([nom, ConfigProtection.isRequest({ permission: "edit", patterns: [], metadata: { files } })]).toEqual([nom, true])
      expect([nom, ConfigProtection.isRequest({ permission: "read", patterns: [nom] })]).toEqual([nom, false])
    }
    for (const nom of [".vscodeignore", "vscode/settings.json", ".vscode-test/x", "src/code-workspace.ts", "a.code-workspace.md"]) {
      expect([nom, ConfigProtection.isRequest({ permission: "edit", patterns: [nom] })]).toEqual([nom, false])
      expect([nom, demande(path.join("/nulle-part", nom))]).toEqual([nom, false])
    }
    // Les deux questions que pose aussi la vérification des réglages de l'agent (config-validation.ts) ne changent pas.
    expect(ConfigProtection.isRelative(REGLAGES)).toBe(false)
    expect(ConfigProtection.isAbsolute(path.join("/nulle-part", REGLAGES))).toBe(false)
  })

  test("un lien qui y mène compte, même vers un fichier qui n'existe pas encore", () => {
    const { projet } = mondeRegle()
    symlinkSync(".vscode", path.join(projet, "raccourci"))
    symlinkSync(".vscode", path.join(projet, "un, deux"))
    symlinkSync(path.join(".vscode", "mcp.json"), path.join(projet, "pas-encore.json"))
    symlinkSync("src", path.join(projet, "ordinaire"))
    for (const nom of ["raccourci/settings.json", "raccourci/neuf.json", "un, deux/settings.json", "pas-encore.json"])
      expect([nom, demande(path.join(projet, nom))]).toEqual([nom, true])
    expect(demande(path.join(projet, "ordinaire", "a.ts"))).toBe(false)
  })

  test("`write`, `edit` et `apply_patch` attendent un clic, tout permis ou non, et réussissent après lui", async () => {
    const patch = (nom: string) => [`*** Update File: ${nom}`, "@@", "-avant", "+neuf"]
    const outils: ReadonlyArray<readonly [string, (ctx: Tool.Context, monde: Monde) => Effect.Effect<unknown, unknown, Tout>]> = [
      ["write", (ctx, monde) => ecrire(ctx, path.join(monde.projet, REGLAGES))],
      ["edit", (ctx, monde) => editer(ctx, path.join(monde.projet, REGLAGES))],
      ["apply_patch", (ctx) => rapiecer(ctx, patch(".vscode/settings.json"))],
      ["lien", (ctx, monde) => ecrire(ctx, path.join(monde.projet, "raccourci", "settings.json"))],
    ]
    for (const [nom, lancer] of outils) {
      const monde = mondeRegle()
      symlinkSync(".vscode", path.join(monde.projet, "raccourci"))
      const lire = () => readFileSync(path.join(monde.projet, REGLAGES), "utf8").trim()
      await scene(
        monde,
        Effect.gen(function* () {
          const permission = yield* Permission.Service
          const ctx = yield* contexteReel()
          const refusee = yield* lancer(ctx, monde).pipe(Effect.exit, Effect.forkScoped)
          const premiere = (yield* enAttente(1))[0]!
          expect([nom, premiere.permission, premiere.metadata.disableAlways]).toEqual([nom, "edit", true])
          expect([nom, premiere.metadata.editorSettings]).toEqual([nom, true]) // lue par la carte
          expect([nom, lire()]).toEqual([nom, "avant"])
          yield* permission.reply({ requestID: premiere.id, reply: "reject", interactive: true })
          expect([nom, message(yield* Fiber.join(refusee))]).toEqual([nom, expect.stringContaining("rejected permission")])
          expect([nom, lire()]).toEqual([nom, "avant"])
          const acceptee = yield* lancer(ctx, monde).pipe(Effect.exit, Effect.forkScoped)
          const seconde = (yield* enAttente(1))[0]!
          yield* permission.reply({ requestID: seconde.id, reply: "once", interactive: true })
          expect([nom, message(yield* Fiber.join(acceptee))]).toEqual([nom, "réussi"])
          expect([nom, lire()]).toEqual([nom, "neuf"])
        }),
      )
    }
  }, DELAI * 2)

  test("ni l'approbation automatique, ni « toujours » n'y répondent, pour un sous-agent non plus", async () => {
    for (const sousAgent of [false, true]) {
      const monde = mondeRegle()
      const cible = path.join(monde.projet, REGLAGES)
      await scene(
        monde,
        Effect.gen(function* () {
          const permission = yield* Permission.Service
          yield* permission.allowEverything({ enable: true })
          const ctx = yield* contexteReel(sousAgent)
          const premiere = yield* ecrire(ctx, cible, "un").pipe(Effect.exit, Effect.forkScoped)
          const demandee = (yield* enAttente(1))[0]!
          yield* permission.allowEverything({ enable: true, requestID: demandee.id, sessionID: ctx.sessionID })
          yield* permission.saveAlwaysRules({ requestID: demandee.id, approvedAlways: ["*", ".vscode/settings.json"] })
          yield* permission.reply({ requestID: demandee.id, reply: "once" })
          yield* permission.reply({ requestID: demandee.id, reply: "always" })
          expect(yield* enAttente(1)).toHaveLength(1)
          expect(readFileSync(cible, "utf8")).toBe("avant\n")
          // Un clic, même « toujours », ne vaut que cette fois.
          yield* permission.reply({ requestID: demandee.id, reply: "always", interactive: true })
          expect(message(yield* Fiber.join(premiere))).toBe("réussi")
          expect(readFileSync(cible, "utf8")).toBe("un")
          const seconde = yield* ecrire(ctx, cible, "deux").pipe(Effect.exit, Effect.forkScoped)
          const suivante = (yield* enAttente(1))[0]!
          yield* permission.reply({ requestID: suivante.id, reply: "reject" })
          expect(message(yield* Fiber.join(seconde))).toContain("rejected permission")
          expect(readFileSync(cible, "utf8")).toBe("un")
          // Témoin : un fichier ordinaire s'écrit sans question.
          yield* ecrire(ctx, path.join(monde.projet, "ordinaire.txt"))
          expect(existsSync(path.join(monde.projet, "ordinaire.txt"))).toBe(true)
        }),
      )
    }
  }, DELAI * 2)

  test("un outil qui demande autrement (carnet, image) attend le même clic, même tout approuvé", async () => {
    for (const permission of ["notebook_edit", "write"]) {
      const monde = mondeRegle()
      await scene(
        monde,
        Effect.gen(function* () {
          const service = yield* Permission.Service
          yield* service.allowEverything({ enable: true })
          const ctx = yield* contexteReel()
          const poser = (nom: string) => ctx.ask({ permission, patterns: [nom], always: [nom], metadata: {} })
          const refusee = yield* poser(".vscode/a.ipynb").pipe(Effect.exit, Effect.forkScoped)
          const demandee = (yield* enAttente(1))[0]!
          expect([permission, demandee.metadata.editorSettings]).toEqual([permission, true])
          yield* service.reply({ requestID: demandee.id, reply: "once" })
          expect(yield* enAttente(1)).toHaveLength(1)
          yield* service.reply({ requestID: demandee.id, reply: "reject", interactive: true })
          expect([permission, message(yield* Fiber.join(refusee))]).toEqual([
            permission,
            expect.stringContaining("rejected permission"),
          ])
          // Témoin : ailleurs, rien ne change.
          yield* poser("a.ipynb")
        }),
      )
    }
  }, DELAI * 2)

  test("le bac : `.vscode` fermé aux commandes à la racine de chaque dossier ouvert, ouvert plus bas", async () => {
    const monde = creerMonde()
    const sous = path.join(monde.projet, "app")
    mkdirSync(sous)
    const bac = await applique(profilDe(monde, contexte(sous, monde.projet)))
    for (const nom of [".vscode", REGLAGES, ".VSCODE/mcp.json", ".v\u017fcode/x", "app/.vscode/tasks.json"])
      expect([nom, ecrit(bac, path.join(monde.projet, nom))]).toEqual([nom, false])
    for (const nom of ["node_modules/a/.vscode/settings.json", "autre/.vscode/x", ".vscodeignore", ".vscode-test/x"])
      expect([nom, ecrit(bac, path.join(monde.projet, nom))]).toEqual([nom, true])
    // Un `.vscode` qui est un lien, ou dont un fichier en est un : ce vers quoi il mène aussi.
    const lie = creerMonde()
    mkdirSync(path.join(lie.projet, "conf"))
    symlinkSync("conf", path.join(lie.projet, ".vscode"))
    expect(ecrit(await applique(profilDe(lie)), path.join(lie.projet, "conf", "settings.json"))).toBe(false)
    const fichier = mondeRegle()
    writeFileSync(path.join(fichier.projet, "taches.json"), "{}")
    symlinkSync(path.join("..", "taches.json"), path.join(fichier.projet, ".vscode", "tasks.json"))
    const ferme = await applique(profilDe(fichier))
    expect(ecrit(ferme, path.join(fichier.projet, "taches.json"))).toBe(false)
    expect(ecrit(ferme, path.join(fichier.projet, "autre.json"))).toBe(true)
  })

  test("un accord ouvre le bac de cet outil au fichier accepté, à lui seul, et jamais aux commandes", async () => {
    const monde = mondeRegle()
    const cible = path.join(monde.projet, REGLAGES)
    const demandes: Demande[] = []
    const bac = await apresAccord(monde, cible, demandes)
    expect(demandes.map((demande) => demande.metadata.editorSettings)).toEqual([true])
    expect(interdit(bac, cible)).toBe(false)
    expect(interdit(bac, path.join(monde.projet, ".vscode"), "makeDirectory")).toBe(false)
    expect(interdit(bac, path.join(monde.projet, ".vscode"), "remove")).toBe(true)
    expect(interdit(bac, path.join(monde.projet, ".vscode", "mcp.json"))).toBe(true)
    // Le texte lu par macOS : le même refus pour une commande et pour un outil, sauf le fichier accepté.
    const refus = (profil: Profile) => {
      const { value, params } = reglesFichiers(profil)
      const ici = params.filter((param) => param.value.startsWith(monde.projet)).map(({ key }) => `(param "${key}")`)
      return value.filter(
        (ligne) =>
          ligne.startsWith("(deny file-write* ") && ligne.includes("(v|V)") && ici.some((param) => ligne.includes(param)),
      )
    }
    expect(refus(bac)).toEqual([expect.not.stringContaining("require-not")])
    expect(refus(pourOutil(bac))).toEqual([expect.stringContaining("require-not (literal")])
    const parametres = (profil: Profile) => reglesFichiers(profil).params.map(({ value }) => value)
    expect(parametres(bac)).not.toContain(cible)
    expect(parametres(pourOutil(bac))).toContain(cible)
    // Un nouvel appel repart d'un bac sans accord.
    expect(ecrit(await applique(profilDe(monde)), cible)).toBe(false)
  })

  test("un dossier ordinaire remplacé par un lien pendant la question ne donne rien", async () => {
    const monde = mondeRegle()
    const dossier = path.join(monde.projet, "dossier")
    mkdirSync(dossier)
    const demandes: Demande[] = []
    const bac = await apresAccord(monde, path.join(dossier, "settings.json"), demandes, () => {
      rmSync(dossier, { recursive: true })
      symlinkSync(".vscode", dossier)
    })
    expect(demandes[0]?.metadata).not.toHaveProperty("editorSettings")
    expect(interdit(bac, path.join(monde.projet, REGLAGES))).toBe(true)
  })

  test("un `.vscode` qui est un lien : l'outil demande aussi quand on lui nomme ce que vise le lien", async () => {
    const monde = creerMonde()
    mkdirSync(path.join(monde.projet, "conf"))
    symlinkSync("conf", path.join(monde.projet, ".vscode"))
    const cible = path.join(monde.projet, "conf", "settings.json")
    const demandes: Demande[] = []
    const bac = await apresAccord(monde, cible, demandes)
    expect(demandes[0]?.metadata.editorSettings).toBe(true)
    expect(interdit(bac, cible)).toBe(false)
    expect(interdit(bac, path.join(monde.projet, "conf", "tasks.json"))).toBe(true)
  })

  test("chaque étape d'un lien de `.vscode` est fermée, et l'outil demande avant d'y toucher", async () => {
    const monde = creerMonde()
    const ici = (...noms: string[]) => path.join(monde.projet, ...noms)
    mkdirSync(ici("conf"))
    symlinkSync("relais", ici(".vscode"))
    symlinkSync("conf", ici("relais"))
    symlinkSync(path.join("..", "absent", "sous", "mcp.json"), ici("conf", "mcp.json"))
    symlinkSync("boucle-b", ici("boucle-a"))
    symlinkSync("boucle-a", ici("boucle-b"))
    symlinkSync(path.join("..", "boucle-a"), ici("conf", "launch.json"))
    mkdirSync(ici("detour"))
    symlinkSync("../detour/../taches.json", ici("conf", "tasks.json")) // `path.join` effacerait le détour
    const bac = await applique(profilDe(monde))
    for (const nom of ["relais", "conf/settings.json", "absent", "absent/sous", "absent/sous/mcp.json", "boucle-a", "boucle-b"])
      expect([nom, ecrit(bac, ici(nom))]).toEqual([nom, false])
    for (const nom of ["autre", "relais2", "sous/absent"]) expect([nom, ecrit(bac, ici(nom))]).toEqual([nom, true])
    // Un dossier que le chemin traverse s'écrit, mais ne se remplace pas.
    expect([ecrit(bac, ici("detour", "a")), indeplacable(bac, ici("detour"))]).toEqual([true, true])
    expect(indeplacable(bac, ici("autre"))).toBe(false)
    const demandes: Demande[] = []
    const accorde = await apresAccord(monde, ici("absent", "sous", "mcp.json"), demandes)
    expect(demandes[0]?.metadata.editorSettings).toBe(true)
    expect(interdit(accorde, ici("absent"), "makeDirectory")).toBe(false)
    expect(interdit(accorde, ici("absent", "sous", "mcp.json"))).toBe(false)
    expect(interdit(accorde, ici("absent", "sous", "autre.json"))).toBe(true)
    const etape: Demande[] = []
    await apresAccord(monde, ici("relais"), etape)
    expect(etape[0]?.metadata.editorSettings).toBe(true)
  })

  test("la cible d'un lien qui n'existe pas encore compte dans toutes les casses, pour l'outil et pour le bac", async () => {
    const monde = creerMonde()
    symlinkSync("Conf\u00e9", path.join(monde.projet, ".vscode"))
    for (const nom of ["Conf\u00e9", "conf\u00e9", "CONFE\u0301"]) {
      const cible = path.join(monde.projet, nom, "settings.json")
      expect([nom, ecrit(await applique(profilDe(monde)), cible)]).toEqual([nom, false])
      const demandes: Demande[] = []
      const bac = await apresAccord(monde, cible, demandes)
      expect([nom, demandes[0]?.metadata.editorSettings]).toEqual([nom, true])
      expect([nom, interdit(bac, path.join(monde.projet, nom), "makeDirectory"), interdit(bac, cible)]).toEqual([nom, false, false])
    }
    // La règle lue par macOS désigne les mêmes noms que la comparaison du moteur.
    for (const [nom, autre, pareil] of [
      ["R\u00e9glages.json", "re\u0301GLAGES.json", true],
      ["config-st", "CON\ufb01G-\ufb06", true],
      ["masse", "ma\u00dfe", true],
      ["ma\u1e9ee", "MASSE", true],
      ["\u1ebf", "E\u0302\u0301", true],
      ["\u1ebf", "e\u0301\u0302", false], // ces deux accents-là ne s'échangent pas
      ["\u1ead", "a\u0302\u0323", true],
      ["R\u00e9glages.json", "reglages.json", false],
      ["masse", "mase", false],
      ["a.json", "axjson", false],
    ] as const)
      expect([nom, autre, new RegExp(`^${motifDuChemin(nom)}$`).test(autre)]).toEqual([nom, autre, pareil])
    const voisin: Demande[] = []
    await apresAccord(monde, path.join(monde.projet, "confe", "settings.json"), voisin)
    expect(voisin[0]?.metadata).not.toHaveProperty("editorSettings")
  })

  test("le `.vscode` de tout projet ouvert que ce bac laisse écrire est fermé, pas celui d'un dossier jamais ouvert", async () => {
    const monde = creerMonde()
    const [ouvert, jamais] = [creerMonde(), creerMonde()]
    profilDe(ouvert)
    const bac = await applique(profilDe(monde, contexte(monde.projet), [ouvert.projet, jamais.projet]))
    expect(ecrit(bac, path.join(ouvert.projet, REGLAGES))).toBe(false)
    expect(ecrit(bac, path.join(ouvert.projet, "a.ts"))).toBe(true)
    expect(ecrit(bac, path.join(jamais.projet, REGLAGES))).toBe(true)
  })

  test("après un accord git, `.vscode` se rouvre dans ce bac, et rien d'autre", async () => {
    const monde = creerMonde()
    const large = await applique(elargirPourGit(profilDe(monde)))
    expect(ecrit(large, path.join(monde.projet, REGLAGES))).toBe(true)
    expect(ecrit(large, path.join(monde.projet, ".kilo", "kilo.json"))).toBe(false)
  })
})
