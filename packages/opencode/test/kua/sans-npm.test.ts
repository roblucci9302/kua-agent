// kua : npm coupé pour les fournisseurs non embarqués et les extensions de l'agent (décision 13
// du plan). Couture : les points d'installation de Kilo eux-mêmes (Provider.getLanguage,
// resolvePluginTarget, installLocalPluginDependency), Npm.add et Npm.Service simulés : aucun
// téléchargement, même sans la variable.
import { afterEach, describe, expect, spyOn, test } from "bun:test"
import { LayerNode } from "@opencode-ai/core/effect/layer-node"
import { Npm } from "@opencode-ai/core/npm"
import { ModelV2 } from "@opencode-ai/core/model"
import { ProviderV2 } from "@opencode-ai/core/provider"
import { Effect, Fiber } from "effect"
import { Env } from "../../src/env"
import { Plugin } from "../../src/plugin/index"
import { Provider } from "@/provider/provider"
import { resolvePluginTarget } from "@/plugin/shared"
import { installLocalPluginDependency } from "@/kilocode/config/plugin-deps"
import { KuaSansNpm } from "@/kua/sans-npm"
import { disposeAllInstances } from "../fixture/fixture"
import { testEffect } from "../lib/effect"

const VARIABLE = "KUA_SANS_NPM"
const REFUS = "Kua n'installe pas de paquets depuis npm"
const PAQUET_FOURNISSEUR = "@kua-essai/fournisseur-absent"
const FOURNISSEUR = ProviderV2.ID.make("essai-kua")
const MODELE = ModelV2.ID.make("modele-essai")

const GARDEES = [VARIABLE, "ANTHROPIC_API_KEY"]
const avant = new Map(GARDEES.map((nom) => [nom, process.env[nom]]))

afterEach(async () => {
  for (const [nom, valeur] of avant) {
    if (valeur === undefined) delete process.env[nom]
    else process.env[nom] = valeur
  }
  await disposeAllInstances()
})

const it = testEffect(LayerNode.compile(LayerNode.group([Provider.node, Env.node, Plugin.node])))

/** Fournisseur déclaré par l'utilisateur dont le SDK n'est pas embarqué : il faudrait npm. */
const configNonEmbarque = {
  config: {
    provider: {
      [FOURNISSEUR]: {
        name: "Fournisseur d'essai",
        npm: PAQUET_FOURNISSEUR,
        api: "http://127.0.0.1:9/v1",
        models: { [MODELE]: { name: "Modèle d'essai" } },
        options: { apiKey: "cle-essai" },
      },
    },
  },
}

const langage = Effect.gen(function* () {
  const provider = yield* Provider.Service
  const model = yield* provider.getModel(FOURNISSEUR, MODELE)
  return yield* provider.getLanguage(model).pipe(Effect.exit)
})

/** Npm.Service simulé : note chaque appel à install, ne télécharge rien. */
function fauxNpm() {
  const demandes: string[] = []
  const npm: Npm.Interface = {
    add: (pkg) => Effect.sync(() => ({ directory: pkg })),
    install: (dir) => {
      demandes.push(dir)
      return Effect.void
    },
    which: () => Effect.succeed(undefined),
  }
  return { npm, demandes }
}

describe("kua/sans-npm : installation refusée sans accès réseau", () => {
  it.instance(
    "fournisseur non embarqué : refusé avec le message, npm jamais appelé",
    () =>
      Effect.gen(function* () {
        process.env[VARIABLE] = "1"
        const add = spyOn(Npm, "add").mockRejectedValue(new Error("npm simulé : ne devait pas être appelé"))
        try {
          const exit = yield* langage
          expect(exit._tag).toBe("Failure")
          expect(String(exit)).toContain(`${REFUS} : le fournisseur ${FOURNISSEUR}`)
          expect(String(exit)).toContain(PAQUET_FOURNISSEUR)
          expect(add).not.toHaveBeenCalled()
        } finally {
          add.mockRestore()
        }
      }),
    configNonEmbarque,
  )

  it.instance(
    "fournisseur non embarqué sans la variable : le chemin de Kilo demande le paquet à npm (simulé)",
    () =>
      Effect.gen(function* () {
        delete process.env[VARIABLE]
        const add = spyOn(Npm, "add").mockRejectedValue(new Error("npm simulé"))
        try {
          const exit = yield* langage
          expect(exit._tag).toBe("Failure")
          expect(String(exit)).not.toContain(REFUS)
          expect(add.mock.calls).toEqual([[PAQUET_FOURNISSEUR]])
        } finally {
          add.mockRestore()
        }
      }),
    configNonEmbarque,
  )

  it.instance("fournisseur embarqué : aucun refus, npm jamais appelé", () =>
    Effect.gen(function* () {
      process.env[VARIABLE] = "1"
      process.env.ANTHROPIC_API_KEY = "cle-essai"
      const add = spyOn(Npm, "add").mockRejectedValue(new Error("npm simulé : ne devait pas être appelé"))
      try {
        const provider = yield* Provider.Service
        const model = yield* provider.getModel(ProviderV2.ID.anthropic, ModelV2.ID.make("claude-sonnet-4-6"))
        const exit = yield* provider.getLanguage(model).pipe(Effect.exit)
        expect(exit._tag).toBe("Success")
        expect(add).not.toHaveBeenCalled()
      } finally {
        add.mockRestore()
      }
    }),
  )

  test("extension depuis npm : refusée avec le message, npm jamais appelé", async () => {
    process.env[VARIABLE] = "1"
    const add = spyOn(Npm, "add").mockRejectedValue(new Error("npm simulé : ne devait pas être appelé"))
    try {
      const erreur = await resolvePluginTarget("acme-plugin").then(
        () => undefined,
        (e: unknown) => e,
      )
      expect(erreur).toBeInstanceOf(Error)
      expect((erreur as Error).message).toBe(`${REFUS} : l'extension acme-plugin n'est pas embarquée.`) // as : vérifié la ligne au-dessus
      expect(add).not.toHaveBeenCalled()
    } finally {
      add.mockRestore()
    }
  })

  test("extension sans la variable : le chemin de Kilo demande le paquet à npm (simulé)", async () => {
    delete process.env[VARIABLE]
    const add = spyOn(Npm, "add").mockResolvedValue({ directory: "/essai/acme-plugin", entrypoint: undefined })
    try {
      expect(await resolvePluginTarget("acme-plugin")).toBe("/essai/acme-plugin")
      expect(add.mock.calls).toEqual([["acme-plugin@latest"]])
    } finally {
      add.mockRestore()
    }
  })

  test("dépendance des extensions locales (@kilocode/plugin) : non installée", async () => {
    process.env[VARIABLE] = "1"
    const { npm, demandes } = fauxNpm()
    await Effect.runPromise(
      installLocalPluginDependency(npm, "/essai/config", "7.8.40", false).pipe(Effect.flatMap(Fiber.join)),
    )
    expect(demandes).toEqual([])
  })

  test("dépendance des extensions locales sans la variable : installée comme chez Kilo (simulé)", async () => {
    delete process.env[VARIABLE]
    const { npm, demandes } = fauxNpm()
    await Effect.runPromise(
      installLocalPluginDependency(npm, "/essai/config", "7.8.40", false).pipe(Effect.flatMap(Fiber.join)),
    )
    expect(demandes).toEqual(["/essai/config"])
  })

  test("refus de la dépendance : échec RefusNpm, avec le message", async () => {
    const exit = await Effect.runPromiseExit(
      KuaSansNpm.garder("extension", "@kilocode/plugin", () => Effect.void, { [VARIABLE]: "1" }),
    )
    expect(exit._tag).toBe("Failure")
    expect(String(exit)).toContain(`${REFUS} : l'extension @kilocode/plugin n'est pas embarquée.`)
  })

  test("seule la valeur 1 coupe npm", () => {
    expect(KuaSansNpm.coupe({ [VARIABLE]: "1" })).toBe(true)
    expect(KuaSansNpm.coupe({})).toBe(false)
    expect(KuaSansNpm.coupe({ [VARIABLE]: "" })).toBe(false)
    expect(KuaSansNpm.coupe({ [VARIABLE]: "0" })).toBe(false)
    expect(() => KuaSansNpm.verifier("extension", "x", {})).not.toThrow()
  })
})
