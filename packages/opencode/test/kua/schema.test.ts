// kua_change: essais de Kua. Le moteur n'écrit plus l'adresse d'un schéma de Kilo dans les fichiers de l'utilisateur ;
// un `$schema` qui y est déjà reste tel quel, et un fichier vide ou sans schéma se lit et s'enregistre.
import { afterEach, describe, expect } from "bun:test"
import { LayerNode } from "@opencode-ai/core/effect/layer-node"
import { httpClient } from "@opencode-ai/core/effect/app-node-platform"
import { CrossSpawnSpawner } from "@opencode-ai/core/cross-spawn-spawner"
import { FSUtil } from "@opencode-ai/core/fs-util"
import { Global } from "@opencode-ai/core/global"
import { Effect, Layer } from "effect"
import { HttpClient } from "effect/unstable/http"
import path from "path"
import { Account } from "../../src/account/account"
import { Auth } from "../../src/auth"
import { Config } from "@/config/config"
import { migrateTuiConfig } from "@/config/tui-migrate"
import { Env } from "../../src/env"
import { Npm } from "@opencode-ai/core/npm"
import { AccountTest } from "../fake/account"
import { AuthTest } from "../fake/auth"
import { NpmTest } from "../fake/npm"
import {
  disposeAllInstances,
  provideInstanceEffect,
  TestInstance,
  testInstanceStoreLayer,
  tmpdirScoped,
} from "../fixture/fixture"
import { testEffect } from "../lib/effect"

const reseau = HttpClient.make((request) => Effect.die(`aucun réseau attendu : ${request.url}`))
const it = testEffect(
  LayerNode.compile(LayerNode.group([Config.node, FSUtil.node, Env.node, CrossSpawnSpawner.node]), [
    [Auth.node, AuthTest.empty],
    [Account.node, AccountTest.empty],
    [Npm.node, NpmTest.noop],
    [httpClient, Layer.succeed(HttpClient.HttpClient, reseau)],
  ]),
)

afterEach(async () => {
  await disposeAllInstances()
})

const lire = (fichier: string) => FSUtil.use.readFileString(fichier)
const ecrire = (fichier: string, texte: string) => FSUtil.use.writeWithDirs(fichier, texte)

/** Les réglages de l'utilisateur dans un dossier neuf, où `fichiers` sont posés avant la lecture. */
const chezLui = <A, E, R>(fichiers: Record<string, string>, suite: (dossier: string) => Effect.Effect<A, E, R>) =>
  Effect.gen(function* () {
    const dossier = yield* tmpdirScoped()
    for (const [nom, texte] of Object.entries(fichiers)) yield* ecrire(path.join(dossier, nom), texte)
    return yield* Effect.acquireUseRelease(
      Effect.gen(function* () {
        const avant = Global.Path.config
        ;(Global.Path as { config: string }).config = dossier // as : la constante que les essais de Kilo déplacent aussi
        yield* Config.use.invalidate()
        return avant
      }),
      () => suite(dossier),
      (avant) =>
        Effect.gen(function* () {
          ;(Global.Path as { config: string }).config = avant // as : remise en place
          yield* Config.use.invalidate()
        }),
    )
  })

const charger = (dossier: string) =>
  Config.use
    .get()
    .pipe(
      provideInstanceEffect(dossier),
      Effect.provide(testInstanceStoreLayer),
      Effect.provide(LayerNode.compile(CrossSpawnSpawner.node)),
    )

describe("kua schema", () => {
  it.effect("le fichier créé à la première ouverture ne nomme aucune adresse", () =>
    chezLui({}, (dossier) =>
      Effect.gen(function* () {
        yield* charger(dossier)
        const texte = yield* lire(path.join(dossier, "kilo.jsonc"))
        expect(JSON.parse(texte)).toEqual({})
      }),
    ),
  )

  it.instance("un fichier sans schéma n'est pas réécrit", () =>
    Effect.gen(function* () {
      const { directory } = yield* TestInstance
      const simple = JSON.stringify({ username: "moi" })
      const commente = '// à moi\n{\n  "model": "test/model"\n}\n'
      yield* ecrire(path.join(directory, "kilo.json"), simple)
      yield* ecrire(path.join(directory, ".kilo", "kilo.jsonc"), commente)
      const config = yield* Config.use.get()
      expect(config.username).toBe("moi")
      expect(config.model).toBe("test/model")
      expect(config.$schema).toBeUndefined()
      expect(yield* lire(path.join(directory, "kilo.json"))).toBe(simple)
      expect(yield* lire(path.join(directory, ".kilo", "kilo.jsonc"))).toBe(commente)
    }),
  )

  it.instance("un schéma déjà écrit reste tel quel : le fichier est à l'utilisateur", () =>
    Effect.gen(function* () {
      const { directory } = yield* TestInstance
      const texte = '{\n  "$schema": "https://app.kilo.ai/config.json",\n  "username": "moi"\n}\n'
      yield* ecrire(path.join(directory, "kilo.jsonc"), texte)
      expect((yield* Config.use.get()).$schema).toBe("https://app.kilo.ai/config.json")
      expect(yield* lire(path.join(directory, "kilo.jsonc"))).toBe(texte)
    }),
  )

  for (const nom of ["kilo.jsonc", "kilo.json"]) {
    it.effect(`un fichier ${nom} vide se lit, puis s'enregistre`, () =>
      chezLui({ [nom]: "" }, (dossier) =>
        Effect.gen(function* () {
          yield* charger(dossier)
          yield* Config.use.updateGlobal({ username: "moi" })
          const texte = yield* lire(path.join(dossier, nom))
          expect(JSON.parse(texte)).toEqual({ username: "moi" })
        }),
      ),
    )
  }

  it.effect("les anciens réglages au format TOML sont repris sans adresse", () =>
    chezLui({ config: 'provider = "test"\nmodel = "model"\n' }, (dossier) =>
      Effect.gen(function* () {
        yield* charger(dossier)
        const texte = yield* lire(path.join(dossier, "config.json"))
        expect(texte).toContain("test/model")
        expect(texte).not.toContain("$schema")
      }),
    ),
  )

  it.effect("le thème sorti d'un ancien fichier ne porte aucune adresse", () =>
    Effect.gen(function* () {
      const dossier = yield* tmpdirScoped()
      yield* ecrire(path.join(dossier, "kilo.json"), JSON.stringify({ theme: "sombre" }))
      yield* Effect.promise(() => migrateTuiConfig({ cwd: dossier, directories: [dossier] }))
      expect(JSON.parse(yield* lire(path.join(dossier, "tui.json")))).toEqual({ theme: "sombre" })
    }),
  )
})
