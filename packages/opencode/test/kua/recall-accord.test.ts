// kua : fouiller les anciennes conversations passe par les autorisations. Couture : l'outil tel que l'agent l'appelle, avec
// une réponse à la demande d'accord, et les règles d'origine de l'agent.
import { afterEach, describe, expect, test } from "bun:test"
import { Effect, Exit } from "effect"
import { PermissionV1 } from "@opencode-ai/core/v1/permission"
import { Agent } from "@/agent/agent"
import { AppRuntime } from "@/effect/app-runtime"
import { Permission } from "@/permission"
import { MessageID, SessionID } from "@/session/schema"
import { RecallTool } from "@/tool/recall"
import { CronCreateTool } from "@/kilocode/tool/cron"
import { Wakeup } from "@/kilocode/wakeup"
import type { Tool } from "@/tool/tool"
import { resetDatabase } from "../fixture/db"
import { provideTestInstance, tmpdir } from "../fixture/fixture"

afterEach(async () => {
  await resetDatabase()
})

// Dans douze heures environ : le moteur rejette une tâche dont le premier départ est à plus de sept jours, donc une date fixe
// ne vaudrait que quelques jours par an.
const HORAIRE = `0 ${(new Date().getHours() + 12) % 24} * * *`
const TACHE = "Relis les essais, corrige ceux qui échouent, puis écris un compte rendu détaillé de tout ce qui a changé. FIN-DU-TEXTE"

/** Un outil appelé par l'agent, et les demandes d'accord qu'il a posées. */
async function appeler(
  directory: string,
  lancer: (ctx: Tool.Context) => Promise<Exit.Exit<Tool.ExecuteResult, unknown>>,
  repondre: Effect.Effect<void>,
) {
  const demandes: { permission: string; patterns: readonly string[] }[] = []
  const cartes: { always: readonly string[]; description: unknown }[] = []
  const ctx: Tool.Context = {
    sessionID: SessionID.make("ses_test"),
    messageID: MessageID.make("msg_test"),
    callID: "call_test",
    agent: "code",
    abort: AbortSignal.any([]),
    messages: [],
    metadata: () => Effect.void,
    ask: ({ permission, patterns, always, metadata }) =>
      Effect.sync(() => {
        demandes.push({ permission, patterns })
        cartes.push({ always, description: metadata?.description })
      }).pipe(Effect.andThen(repondre)),
  }
  return { issue: await provideTestInstance({ directory, fn: () => lancer(ctx) }), demandes, cartes }
}

const chercher = (directory: string, repondre: Effect.Effect<void>) =>
  appeler(
    directory,
    async (ctx) => {
      const tool = await AppRuntime.runPromise(RecallTool.pipe(Effect.flatMap((info) => info.init())))
      return AppRuntime.runPromiseExit(tool.execute({ mode: "search", query: "girafe" }, ctx))
    },
    repondre,
  )

const programmer = (directory: string, quand: { cron: string } | { delay: string }, repondre: Effect.Effect<void>) =>
  appeler(
    directory,
    async (ctx) => {
      const tool = await AppRuntime.runPromise(CronCreateTool.pipe(Effect.flatMap((info) => info.init())))
      return AppRuntime.runPromiseExit(tool.execute({ prompt: TACHE, ...quand }, ctx))
    },
    repondre,
  )

/** Les tâches programmées de la conversation d'essai, rendues puis effacées. */
const vider = (directory: string) =>
  provideTestInstance({
    directory,
    fn: () =>
      AppRuntime.runPromise(
        Wakeup.Service.use((reveils) =>
          Effect.gen(function* () {
            const taches = yield* reveils.cronList({ sessionID: SessionID.make("ses_test") })
            yield* reveils.cancelSession(SessionID.make("ses_test"))
            return taches.map(({ schedule }) => schedule)
          }),
        ),
      ),
  })

describe("kua recherche de l'agent dans les conversations", () => {
  test("elle demande l'accord avant de chercher", async () => {
    await using dossier = await tmpdir({ git: true })
    const { issue, demandes } = await chercher(dossier.path, Effect.void)
    expect(demandes).toEqual([{ permission: "recall", patterns: ["search"] }])
    expect(Exit.isSuccess(issue)).toBe(true)
  })

  test("refusée, elle ne cherche pas", async () => {
    await using dossier = await tmpdir({ git: true })
    const { issue } = await chercher(dossier.path, Effect.die(new PermissionV1.RejectedError()))
    expect(Exit.isFailure(issue)).toBe(true)
  })

  test("d'origine : libre dans ce projet, sur demande pour lire celle d'un autre", async () => {
    await using dossier = await tmpdir({ git: true })
    const regles = await provideTestInstance({
      directory: dossier.path,
      fn: async () => (await AppRuntime.runPromise(Agent.Service.use((agents) => agents.get("code"))))?.permission,
    })
    if (!regles) throw new Error("agent « code » absent")
    expect(Permission.evaluate("recall", "search", regles).action).toBe("allow")
    expect(Permission.evaluate("recall", "/un/autre/projet", regles).action).toBe("ask")
  })
})

describe("kua tâche répétée de l'agent", () => {
  test("elle demande l'accord avant d'être programmée, en disant quand", async () => {
    await using dossier = await tmpdir({ git: true })
    const { demandes } = await programmer(dossier.path, { cron: HORAIRE }, Effect.void)
    expect(demandes).toEqual([{ permission: "cron_create", patterns: [HORAIRE] }])
    expect(await vider(dossier.path)).toEqual([HORAIRE])
  })

  test("la carte montre le texte entier, et n'offre pas « toujours »", async () => {
    await using dossier = await tmpdir({ git: true })
    const { cartes } = await programmer(dossier.path, { cron: HORAIRE }, Effect.void)
    await vider(dossier.path)
    expect(cartes).toEqual([{ always: [], description: TACHE }])
  })

  test("refusée, elle n'est pas programmée", async () => {
    await using dossier = await tmpdir({ git: true })
    const { issue } = await programmer(dossier.path, { cron: HORAIRE }, Effect.die(new PermissionV1.RejectedError()))
    expect(Exit.isFailure(issue)).toBe(true)
    expect(await vider(dossier.path)).toEqual([])
  })

  test("un seul départ, plus tard, ne demande rien", async () => {
    await using dossier = await tmpdir({ git: true })
    const { issue, demandes } = await programmer(dossier.path, { delay: "2h" }, Effect.void)
    expect(Exit.isSuccess(issue)).toBe(true)
    expect(demandes).toEqual([])
    expect((await vider(dossier.path)).length).toBe(1)
  })

  test("d'origine, la règle est de demander", async () => {
    await using dossier = await tmpdir({ git: true })
    const regles = await provideTestInstance({
      directory: dossier.path,
      fn: async () => (await AppRuntime.runPromise(Agent.Service.use((agents) => agents.get("code"))))?.permission,
    })
    if (!regles) throw new Error("agent « code » absent")
    expect(Permission.evaluate("cron_create", HORAIRE, regles).action).toBe("ask")
  })
})
