// kua_change: les vérificateurs de code allumés par l'utilisateur (M12b-3b, lot C). Tourne aussi hors d'un Mac.
//
// La couture : le vrai service des serveurs de langage, à qui l'on signale un fichier, et les avertissements du moteur. Le
// moteur se croit sur Mac, dans l'application ; ici aucun système ne tient le bac : un vérificateur doit donc être refusé et
// dit, jamais lancé dehors. Le bac tenu pour de vrai : `verificateurs-reel.test.ts`.
import { afterAll, afterEach, beforeAll, describe, expect, spyOn, test } from "bun:test"
import { spawn } from "node:child_process"
import { once } from "node:events"
import { chmodSync, readdirSync, rmSync } from "node:fs"
import path from "node:path"
import { Effect } from "effect"
import type { Profile } from "@kilocode/sandbox"
import { Global } from "@opencode-ai/core/global"
import { Npm } from "@opencode-ai/core/npm"
import { Config } from "@/config/config"
import { RuntimeFlags } from "@/effect/runtime-flags"
import { InstanceState } from "@/effect/instance-state"
import { LieuxCourants } from "@/kua/bac"
import { tenirPendant } from "@/kua/bac-arriere-plan"
import { LSP } from "@/lsp/lsp"
import * as LSPServer from "@/lsp/server"
import * as Postes from "@/kua/verificateurs-postes"
import { disposeAllInstances, provideInstance } from "../fixture/fixture"
import { creerMonde, detruireMondes, sansBac, type Monde } from "./decor-bac"
import { couche } from "./decor-outils"
import { poser } from "./decor-projet"

const DELAI = 120_000
const SERVEUR = path.resolve(import.meta.dir, "../fixture/lsp/fake-lsp-server.js")
const systeme = Object.getOwnPropertyDescriptor(process, "platform")
const client = process.env.KILO_CLIENT

beforeAll(() => {
  if (systeme) Object.defineProperty(process, "platform", { ...systeme, value: "darwin" })
  process.env.KILO_CLIENT = "vscode"
})

afterEach(async () => {
  await disposeAllInstances()
  for (const nom of readdirSync(Global.Path.config)) rmSync(path.join(Global.Path.config, nom), { recursive: true, force: true })
})

afterAll(() => {
  if (systeme) Object.defineProperty(process, "platform", systeme)
  if (client === undefined) delete process.env.KILO_CLIENT
  else process.env.KILO_CLIENT = client
  detruireMondes()
})

/** Un projet qui range son `tsc` ; un serveur de l'utilisateur ; chacun note son départ dans `dehors`. */
function monde(sandbox: object): Monde {
  const neuf = creerMonde()
  const noter = (nom: string) => `echo x >> '${path.join(neuf.dehors, nom)}'`
  const command = ["/bin/sh", "-c", `${noter("mien")}; exec '${process.execPath}' '${SERVEUR}'`]
  poser(Global.Path.config, { "kilo.json": { sandbox, lsp: { mien: { command, extensions: [".mien"] } } } })
  poser(neuf.projet, { "node_modules/typescript/bin/tsc": `#!/bin/sh\n${noter("tsc")}\n`, "a.ts": "x", "a.mien": "x" })
  chmodSync(path.join(neuf.projet, "node_modules/typescript/bin/tsc"), 0o755)
  return neuf
}

/** Signale ces deux fichiers, deux fois, puis rend ce qui a tourné et ce que Kua en dit. */
function reveiller({ projet, dehors, lieux }: Monde) {
  const scene = Effect.gen(function* () {
    const lsp = yield* LSP.Service
    for (const nom of ["a.ts", "a.mien", "a.ts", "a.mien"]) yield* lsp.touchFile(path.join(projet, nom), "document")
    yield* Effect.sleep(1_000)
    const avis = yield* (yield* Config.Service).warnings()
    return { partis: readdirSync(dehors).sort(), avis: avis.map(({ message }) => message) }
  })
  return Effect.runPromise(provideInstance(projet)(scene).pipe(Effect.provideService(LieuxCourants, lieux), Effect.provide(couche)))
}

describe("kua verificateurs", () => {
  test("un Mac qui ne sait pas tenir le bac : aucun ne part, chacun est dit une fois ; bac éteint par écrit, ils partent", () => sansBac(async () => {
    for (const sandbox of [{ enabled: true }, {}]) {
      const { partis, avis } = await reveiller(monde(sandbox))
      expect(partis).toEqual([])
      expect(avis).toHaveLength(2)
      for (const nom of ["mien", "typescript"]) expect(avis.filter((un) => un.includes(nom) && un.includes("sandbox"))).toHaveLength(1)
    }
    const eteint = await reveiller(monde({ enabled: false }))
    expect(eteint).toEqual({ partis: ["mien", "tsc"], avis: [] })
  }), DELAI)

  test("la règle change pendant qu'un vérificateur va partir : il part sous la nouvelle, au lieu de rester arrêté", async () => {
    const { garder } = Postes
    let demandes = 0
    const change = spyOn(Postes, "garder").mockImplementation(async (projet, regle) => {
      if (demandes++ > 0) return garder(projet, regle)
      const ancienne = await garder(projet, { sorte: "refus", raison: "essai" })
      await garder(projet, regle)
      return ancienne
    })
    try {
      expect(await reveiller(monde({ enabled: false }))).toEqual({ partis: ["mien", "tsc"], avis: [] })
    } finally {
      change.mockRestore()
    }
  }, DELAI)

  test("éteindre le réglage du bac oublie ce qu'un outil fini y a écrit ; rien d'autre ne l'oublie", async () => {
    const { projet } = monde({ enabled: false })
    const [fini, enCours, serveur] = [projet, creerMonde().projet, creerMonde().projet]
    // Un serveur que l'agent a lancé dans son bac, et qui survit à l'outil.
    const processus = spawn("sleep", ["100"], { stdio: "ignore" })
    const bac: Profile = {
      filesystem: { allowWrite: [{ path: serveur, kind: "subtree" }], denyWrite: [], denyNames: [] },
      network: { mode: "deny", allowedHosts: [] },
      environment: { deny: [], set: {} },
    }
    const scene = Effect.gen(function* () {
      const config = yield* Config.Service
      const { worktree } = yield* InstanceState.context
      /** Les projets dont les vérificateurs partiraient dehors, réglage lu éteint. */
      const libres = Effect.fnUntraced(function* () {
        yield* config.get()
        const gardes = yield* Effect.promise(() =>
          Promise.all([
            Postes.garder({ directory: fini, worktree }, Postes.LIBRE),
            Postes.garder({ directory: enCours, worktree: enCours }, Postes.LIBRE),
            Postes.garder({ directory: serveur, worktree: serveur }, Postes.LIBRE),
          ]),
        )
        return ["fini", "en cours", "serveur"].filter((_, rang) => gardes[rang])
      })
      const servir = (dossier: string) => Effect.sync(() => Postes.tenir([dossier]))
      const vus: Record<string, string[]> = { "moteur parti éteint": yield* libres() }

      ;(yield* servir(fini)).lacher()
      const outil = yield* servir(enCours)
      tenirPendant(bac, processus)
      vus["une conversation au bouton allumé"] = yield* libres()
      yield* config.invalidate()
      vus["relu, toujours éteint"] = yield* libres()
      yield* config.updateGlobal({ sandbox: { enabled: true } })
      vus["allumé"] = yield* libres()
      yield* config.updateGlobal({ username: "essai" })
      vus["un autre réglage"] = yield* libres()
      yield* config.update({ sandbox: { enabled: false } })
      vus["éteint par le projet"] = yield* libres()
      yield* config.updateGlobal({ sandbox: { enabled: false } })
      vus["éteint par l'utilisateur"] = yield* libres()
      outil.lacher()
      const mort = once(processus, "exit")
      processus.kill()
      yield* Effect.promise(() => mort)
      ;(yield* servir(fini)).lacher()
      vus["une conversation au bouton resté allumé"] = yield* libres()
      yield* config.updateGlobal({ sandbox: { enabled: true } })
      yield* config.get()
      yield* config.updateGlobal({ sandbox: { enabled: false } })
      vus["éteint une seconde fois, plus rien en cours"] = yield* libres()
      return vus
    })
    const vus = await Effect.runPromise(provideInstance(projet)(scene).pipe(Effect.provide(couche))).finally(() => processus.kill())
    expect(vus).toEqual({
      "moteur parti éteint": ["fini", "en cours", "serveur"],
      "une conversation au bouton allumé": [],
      "relu, toujours éteint": [],
      allumé: [],
      "un autre réglage": [],
      "éteint par le projet": [],
      "éteint par l'utilisateur": ["fini"],
      "une conversation au bouton resté allumé": [],
      "éteint une seconde fois, plus rien en cours": ["fini", "en cours", "serveur"],
    })
  }, DELAI)

  test("un paquet `biome` rangé dans le projet ne fait rien télécharger", async () => {
    const { projet } = monde({ enabled: true })
    poser(projet, { "node_modules/biome/package.json": { name: "biome", main: "index.js" }, "node_modules/biome/index.js": "" })
    const npm = spyOn(Npm, "which").mockResolvedValue(undefined)
    const chemins = process.env.PATH
    process.env.PATH = "" // un `biome` de la machine masquerait la question
    try {
      const lancer = (disableLspDownload: boolean) =>
        Effect.gen(function* () {
          const flags = { ...(yield* RuntimeFlags.Service), disableLspDownload }
          const ctx = yield* InstanceState.context
          return yield* Effect.promise(() => LSPServer.Biome.spawn(projet, ctx, flags))
        })
      const jouer = (coupe: boolean) => Effect.runPromise(provideInstance(projet)(lancer(coupe)).pipe(Effect.provide(couche)))
      expect(await jouer(true)).toBeUndefined()
      expect(npm).not.toHaveBeenCalled()
      await jouer(false)
      expect(npm).toHaveBeenCalledTimes(1)
    } finally {
      process.env.PATH = chemins
      npm.mockRestore()
    }
  }, DELAI)
})
