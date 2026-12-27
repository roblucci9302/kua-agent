// kua_change: demander à sortir du bac, une commande à la fois (M12a, partie F).
//
// La couture : le vrai outil `bash`, dans le profil du bac de Kua, et le vrai service des permissions. Le bac de macOS
// ne tourne pas ici : ce qu'une commande acceptée peut faire et ce que la suivante ne peut plus est prouvé sur Mac
// (bac-sortie-reel.test.ts). Chaque refus se lit sur le disque : la commande n'a pas tourné.
import { afterAll, afterEach, describe, expect, test } from "bun:test"
import { execFileSync } from "node:child_process"
import { existsSync, mkdirSync, readFileSync } from "node:fs"
import path from "node:path"
import { Cause, Effect, Exit, Fiber, Layer, type Scope } from "effect"
import { AppNodeBuilder } from "@opencode-ai/core/effect/app-node-builder"
import { LayerNode } from "@opencode-ai/core/effect/layer-node"
import { Database } from "@opencode-ai/core/database/database"
import { SessionProjector } from "@opencode-ai/core/session/projector"
import type { PermissionV1 } from "@opencode-ai/core/v1/permission"
import { run } from "@kilocode/sandbox"
import { InstanceState } from "@/effect/instance-state"
import { KiloHeadless } from "@/kilocode/permission/headless"
import { profile } from "@/kilocode/sandbox/policy"
import { LieuxCourants } from "@/kua/bac"
import { CAS_CONNUS, consignesDeLArrierePlan, consignesDuShell } from "@/kua/bac-consignes"
import { parametresDuShell } from "@/kua/bac-sortie"
import { Permission } from "@/permission"
import { Session } from "@/session/session"
import { MessageID, SessionID } from "@/session/schema"
import { ShellTool } from "@/tool/shell"
import { Parameters as Herites } from "@/tool/shell/prompt"
import type * as Tool from "@/tool/tool"
import { disposeAllInstances, provideInstance, seedProject } from "../fixture/fixture"
import { creerMonde, detruireMondes, type Monde } from "./decor-bac"
import { couche } from "./decor-outils"

const DELAI = 60_000
const MAC = { plateforme: "darwin", client: "vscode" } as const
const SESSION = SessionID.make("ses_kua_bac_sortie")
const RAISON = "Le bac refuse d'écrire dans l'autre dossier."

// Un seul groupe : le service des permissions et les sessions partagent la même base.
const complete = Layer.mergeAll(
  couche,
  AppNodeBuilder.build(LayerNode.group([Permission.node, Session.node, SessionProjector.node, Database.node])),
)
type Tout = Layer.Success<typeof complete>
type Demande = Parameters<Tool.Context["ask"]>[0]
type Appel = { command: string; workdir?: string; outside_sandbox?: string }

afterEach(() => detruireMondes())
afterAll(() => disposeAllInstances())

function contexteDe(ask: Tool.Context["ask"], extra: Record<string, unknown>): Tool.Context {
  return {
    sessionID: SESSION,
    messageID: MessageID.make("msg_kua_bac_sortie"),
    callID: "appel",
    agent: "code",
    abort: new AbortController().signal,
    messages: [],
    metadata: () => Effect.void,
    extra,
    ask,
  }
}

/** L'utilisateur est remplacé par `clic` : vrai si la demande de sortie est acceptée à la main. */
function contexteSimple(clic: boolean, demandes: Demande[], extra: Record<string, unknown> = {}) {
  const etat: Record<string, unknown> = { sandboxed: true, sandboxEscalation: false, ...extra }
  return contexteDe(
    (demande) =>
      Effect.sync(() => {
        demandes.push(demande)
        if (demande.permission === "sandbox_escalation" && clic) etat["sandboxEscalation"] = true
      }),
    etat,
  )
}

/** Le vrai service, branché comme dans session/tools.ts : seule une réponse donnée à l'écran passe le drapeau. */
const contexteReel = Effect.fn(function* (regles: PermissionV1.Ruleset, session: SessionID = SESSION) {
  const permission = yield* Permission.Service
  const etat: Record<string, unknown> = { sandboxed: true, sandboxEscalation: false }
  return contexteDe(
    (demande) =>
      permission.ask({ ...demande, sessionID: session, ruleset: regles }).pipe(
        Effect.tap((issue) =>
          Effect.sync(() => {
            if (demande.metadata?.["sandboxEscalation"] === true && issue.manual) etat["sandboxEscalation"] = true
          }),
        ),
        Effect.asVoid,
        Effect.orDie,
      ),
    etat,
  )
})

function scene<A, E>(monde: Monde, corps: Effect.Effect<A, E, Tout | Scope.Scope>) {
  return Effect.runPromise(
    provideInstance(monde.projet)(corps).pipe(
      Effect.provideService(LieuxCourants, monde.lieux),
      Effect.provide(complete),
      Effect.scoped,
    ),
  )
}

/** Un appel de l'outil comme le modèle le fait, dans le bac de Kua, ou sans bac. */
const appeler = Effect.fn(function* (monde: Monde, appel: Appel, ctx: Tool.Context, bac = true) {
  const outil = yield* (yield* ShellTool).init()
  const effet = outil.execute({ ...appel, description: "essai" }, ctx)
  if (!bac) return yield* effet
  return yield* run(profile(yield* InstanceState.context, "allow", [], [], monde.lieux), effet)
})

function message(issue: Exit.Exit<unknown, unknown>) {
  return Exit.isFailure(issue) ? String(Cause.squash(issue.cause)) : "réussi"
}

const enAttente = Effect.fn(function* (nombre: number) {
  const permission = yield* Permission.Service
  for (let essai = 0; essai < 500; essai++) {
    const liste = yield* permission.list()
    if (liste.length === nombre) return liste
    yield* Effect.sleep("20 millis")
  }
  return yield* Effect.die(new Error(`jamais ${nombre} demande(s) en attente`))
})

const TOUT_PERMIS = Permission.fromConfig({ "*": "allow", bash: "allow", sandbox_escalation: "allow" })

describe("kua bac : sortie", () => {
  test("le paramètre n'existe que dans l'application, sur Mac", () => {
    for (const ici of [
      { ...MAC, plateforme: "linux" },
      { ...MAC, client: "cli" },
    ] as const)
      expect(parametresDuShell(Herites, ici)).toBe(Herites)
    expect(Object.keys(parametresDuShell(Herites, MAC).fields)).toEqual([
      ...Object.keys(Herites.fields),
      "outside_sandbox",
      "personal_files",
    ])
  })

  test("sans bac en vigueur, il ne change rien : la commande tourne, sans demande de sortie", async () => {
    const monde = creerMonde()
    const demandes: Demande[] = []
    const cible = path.join(monde.dehors, "sortie")
    const ctx = contexteSimple(false, demandes, { sandboxed: false })
    await scene(monde, appeler(monde, { command: `echo x > ${cible}`, outside_sandbox: RAISON }, ctx, false))
    expect(demandes.map((demande) => demande.permission)).toEqual(["bash"])
    expect(readFileSync(cible, "utf8")).toBe("x\n")
  }, DELAI)

  test("un champ vide ou un refus écrit en toutes lettres n'est pas une demande", async () => {
    const monde = creerMonde()
    const demandes: Demande[] = []
    for (const rien of ["", "  ", "false", "None", "null"]) {
      const ctx = contexteSimple(true, demandes)
      await scene(monde, appeler(monde, { command: "echo x", outside_sandbox: rien }, ctx).pipe(Effect.exit))
    }
    expect(demandes.map((demande) => demande.permission)).toEqual(Array(5).fill("bash"))
  }, DELAI)

  test("acceptée, la commande tourne dehors ; la demande porte la commande exacte, la raison et le dossier", async () => {
    const monde = creerMonde()
    const demandes: Demande[] = []
    const ailleurs = path.join(monde.projet, "sous")
    mkdirSync(ailleurs)
    const command = `echo x > ${monde.dehors}/sortie # \u202e  fin`
    await scene(monde, appeler(monde, { command, outside_sandbox: RAISON }, contexteSimple(true, demandes)))
    expect(readFileSync(path.join(monde.dehors, "sortie"), "utf8")).toBe("x\n")
    expect(demandes.map((demande) => demande.permission)).toEqual(["bash", "sandbox_escalation"])
    expect(demandes[1]).toEqual({
      permission: "sandbox_escalation",
      patterns: [command],
      always: [],
      metadata: { command, sandboxEscalation: true, horsDuBac: { raison: RAISON } },
    })
    const dansSous = { command: "echo x", workdir: ailleurs, outside_sandbox: RAISON }
    await scene(monde, appeler(monde, dansSous, contexteSimple(true, demandes)))
    expect(demandes.at(-1)?.metadata?.["horsDuBac"]).toEqual({ raison: RAISON, dossier: ailleurs })
  }, DELAI)

  test("sans clic, rien ne tourne, même si un accord traîne dans l'appel", async () => {
    const monde = creerMonde()
    const cible = path.join(monde.dehors, "sortie")
    const appel = { command: `echo x > ${cible}`, outside_sandbox: RAISON }
    for (const reste of [false, true]) {
      const ctx = contexteSimple(false, [], { sandboxEscalation: reste })
      const issue = await scene(monde, appeler(monde, appel, ctx).pipe(Effect.exit))
      expect(message(issue)).toContain("only the user can let a command leave the sandbox")
      expect(existsSync(cible)).toBe(false)
    }
  }, DELAI)

  test("une commande git ordinaire garde son bac élargi ; hors du bac, une seule question, la plus large", async () => {
    const monde = creerMonde()
    const command = "git commit --allow-empty -m essai"
    const demander = async (sortie?: string) => {
      const demandes: Demande[] = []
      const appel = { command, ...(sortie ? { outside_sandbox: sortie } : {}) }
      await scene(monde, appeler(monde, appel, contexteSimple(false, demandes)).pipe(Effect.exit))
      return demandes.filter((demande) => demande.permission === "sandbox_escalation")
    }
    const git = await demander()
    expect(git).toHaveLength(1)
    expect(git[0]?.metadata).not.toHaveProperty("horsDuBac")
    const sortie = await demander(RAISON)
    expect(sortie).toHaveLength(1)
    expect(sortie[0]?.metadata).toHaveProperty("horsDuBac")
  }, DELAI)

  test("un envoi git demande d'office la sortie, avec la raison de Kua ; refusé, il ne tourne pas", async () => {
    const monde = creerMonde()
    const nu = path.join(monde.dehors, "nu")
    execFileSync("git", ["init", "-q", "--bare", nu])
    const envois = () => execFileSync("git", ["for-each-ref"], { cwd: nu, encoding: "utf8" })
    const command = `git push ${nu} principale`
    const lancer = (clic: boolean, demandes: Demande[], raison?: string) =>
      scene(
        monde,
        appeler(
          monde,
          { command, ...(raison ? { outside_sandbox: raison } : {}) },
          contexteSimple(clic, demandes),
        ).pipe(Effect.exit),
      )
    const demandes: Demande[] = []
    expect(message(await lancer(false, demandes))).toContain("only the user can let a command leave the sandbox")
    expect(envois()).toBe("")
    expect(demandes.map((demande) => demande.permission)).toEqual(["bash", "sandbox_escalation"])
    expect(demandes[1]?.metadata).toEqual({
      command,
      sandboxEscalation: true,
      horsDuBac: { motif: "serveur" },
    })
    // L'agent l'a demandée lui-même : une seule question, qui garde sa raison.
    const siennes: Demande[] = []
    expect(message(await lancer(true, siennes, RAISON))).toBe("réussi")
    expect(siennes.map((demande) => demande.permission)).toEqual(["bash", "sandbox_escalation"])
    expect(siennes[1]?.metadata?.["horsDuBac"]).toEqual({ raison: RAISON, motif: "serveur" })
    expect(envois()).toContain("refs/heads/principale")
    // Sans bac en vigueur, il n'y a rien dont sortir.
    const libres: Demande[] = []
    await scene(monde, appeler(monde, { command }, contexteSimple(false, libres, { sandboxed: false }), false))
    expect(libres.map((demande) => demande.permission)).toEqual(["bash"])
  }, DELAI)

  test("ni un réglage allow, ni « toujours », ni l'approbation automatique ne l'accordent", async () => {
    const monde = creerMonde()
    const cible = path.join(monde.dehors, "sortie")
    const appel = { command: `echo x >> ${cible}`, outside_sandbox: RAISON }
    const lancer = Effect.gen(function* () {
      return yield* appeler(monde, appel, yield* contexteReel(TOUT_PERMIS)).pipe(Effect.exit, Effect.forkScoped)
    })
    await scene(
      monde,
      Effect.gen(function* () {
        const permission = yield* Permission.Service
        yield* permission.allowEverything({ enable: true })
        const premiere = yield* lancer
        const demande = (yield* enAttente(1))[0]!
        expect(demande.permission).toBe("sandbox_escalation")
        // Tout ce qui répond sans personne : la demande reste, la commande n'a pas tourné.
        yield* permission.allowEverything({ enable: true, requestID: demande.id, sessionID: SESSION })
        yield* permission.saveAlwaysRules({ requestID: demande.id, approvedAlways: [appel.command, "*"] })
        yield* permission.reply({ requestID: demande.id, reply: "once" })
        yield* permission.reply({ requestID: demande.id, reply: "always" })
        expect(yield* enAttente(1)).toHaveLength(1)
        expect(existsSync(cible)).toBe(false)
        // Un clic, même « toujours », ne vaut que cette fois.
        yield* permission.reply({ requestID: demande.id, reply: "always", interactive: true })
        expect(message(yield* Fiber.join(premiere))).toBe("réussi")
        expect(readFileSync(cible, "utf8")).toBe("x\n")
        const seconde = yield* lancer
        const suivante = (yield* enAttente(1))[0]!
        yield* permission.reply({ requestID: suivante.id, reply: "reject" })
        expect(message(yield* Fiber.join(seconde))).toContain("rejected permission")
        expect(readFileSync(cible, "utf8")).toBe("x\n")
      }),
    )
  }, DELAI)

  test("un réglage deny refuse, sans question", async () => {
    const monde = creerMonde()
    const cible = path.join(monde.dehors, "sortie")
    const regles = Permission.fromConfig({ "*": "allow", sandbox_escalation: "deny" })
    const issue = await scene(
      monde,
      Effect.gen(function* () {
        const ctx = yield* contexteReel(regles)
        return yield* appeler(monde, { command: `echo x > ${cible}`, outside_sandbox: RAISON }, ctx).pipe(Effect.exit)
      }),
    )
    expect(message(issue)).toContain("specified a rule which prevents")
    expect(existsSync(cible)).toBe(false)
  }, DELAI)

  test("personne pour répondre : le sous-agent est refusé tout de suite", async () => {
    const monde = creerMonde()
    const cible = path.join(monde.dehors, "sortie")
    const issue = await scene(
      monde,
      Effect.gen(function* () {
        yield* seedProject
        const sessions = yield* Session.Service
        const racine = yield* sessions.create({ title: "Racine" })
        const enfant = yield* sessions.create({ parentID: racine.id, title: "Sous-agent" })
        KiloHeadless.mark(racine.id)
        yield* Effect.addFinalizer(() => Effect.sync(() => KiloHeadless.clear(racine.id)))
        const ctx = yield* contexteReel(TOUT_PERMIS, enfant.id)
        const effet = appeler(monde, { command: `echo x > ${cible}`, outside_sandbox: RAISON }, ctx)
        return yield* effet.pipe(Effect.exit, Effect.timeout("20 seconds"))
      }),
    )
    expect(message(issue)).toContain("specified a rule which prevents")
    expect(existsSync(cible)).toBe(false)
  }, DELAI)

  test("deux appels en parallèle, même commande : l'accord de l'un ne sert pas à l'autre", async () => {
    const monde = creerMonde()
    const cible = path.join(monde.dehors, "sortie")
    const appel = { command: `echo x >> ${cible}`, outside_sandbox: RAISON }
    await scene(
      monde,
      Effect.gen(function* () {
        const permission = yield* Permission.Service
        const lancer = Effect.gen(function* () {
          return yield* appeler(monde, appel, yield* contexteReel(TOUT_PERMIS)).pipe(Effect.exit, Effect.forkScoped)
        })
        const appels = [yield* lancer, yield* lancer]
        const demandes = yield* enAttente(2)
        yield* permission.reply({ requestID: demandes[0]!.id, reply: "once", interactive: true })
        const premier = yield* Effect.raceAll(appels.map((appel) => Fiber.join(appel)))
        expect(message(premier)).toBe("réussi")
        expect(yield* enAttente(1)).toHaveLength(1)
        expect(readFileSync(cible, "utf8")).toBe("x\n")
        yield* permission.reply({ requestID: demandes[1]!.id, reply: "reject" })
        const issues = yield* Effect.forEach(appels, (appel) => Fiber.join(appel))
        expect(issues.filter(Exit.isSuccess)).toHaveLength(1)
        expect(readFileSync(cible, "utf8")).toBe("x\n")
      }),
    )
  }, DELAI)

  test("les consignes : le bac d'abord, la sortie pour les cas connus, jamais après un refus", () => {
    const shell = consignesDuShell("Run a command.", MAC)
    expect(shell).toContain("Always try in the sandbox first")
    expect(shell).toContain("never again after a refusal")
    expect(shell).toContain("The sandbox never gives them the user's credentials")
    expect(shell).not.toContain("do not get the user's credentials")
    for (const cas of CAS_CONNUS) expect(shell).toContain(cas)
    // Le dossier des réglages de l'éditeur a son propre chemin : l'outil d'écriture, et l'accord de l'utilisateur.
    for (const texte of [shell, consignesDeLArrierePlan("Run a process.", MAC)])
      expect(texte).toContain("To change it, use the file tools (`write`, `edit` or `apply_patch`)")
    for (const nom of ["git init", "git worktree add", "git revert", "/head", "signed commits", "Docker", "Homebrew", "Cargo"])
      expect(CAS_CONNUS.join("; ")).toContain(nom)
    // Ce qui ne voit pas les fichiers changer dans le bac a un remède nommé, jamais un silence.
    for (const texte of [shell, consignesDeLArrierePlan("Run a process.", MAC)])
      for (const remede of ["`next dev --webpack`", "`--poll`", "`nodemon`", "`tsc --noEmit`"]) expect(texte).toContain(remede)
    // Accepté une fois hors du bac, un programme qui se relance y ferait tourner chaque version suivante sans autre accord.
    expect(CAS_CONNUS.join("; ")).not.toMatch(/watch/)
    expect(shell).toContain("never use `outside_sandbox` for a watcher")
    expect(consignesDeLArrierePlan("Run a process.", MAC)).toContain("in their own terminal")
    expect(consignesDeLArrierePlan("Run a process.", MAC)).toContain("never leaves the sandbox")
    expect(consignesDuShell("Run a command.", { ...MAC, client: "cli" })).toBe("Run a command.")
  })
})
