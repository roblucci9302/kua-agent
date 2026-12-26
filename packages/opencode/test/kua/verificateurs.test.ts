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
import { Server } from "@/server/server"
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

  /** Un moteur réglé à la page « Protection », et des projets : `libres` nomme ceux dont un vérificateur partirait dehors. */
  function regler() {
    const { projet } = monde({ enabled: true })
    const [fini, enCours] = [projet, creerMonde().projet]
    const envoyer = async (route: string, method = "GET", corps?: object) => {
      const reponse = await Server.Default().app.request(route, {
        method,
        headers: { "x-kilo-directory": projet, "content-type": "application/json" },
        ...(corps ? { body: JSON.stringify(corps) } : {}),
      })
      expect([route, reponse.status]).toEqual([route, 200])
    }
    return {
      fini,
      enCours,
      /** Le moteur relit les réglages de l'utilisateur. */
      relire: () => envoyer("/config"),
      enregistrer: (set: object, scope = "global") => envoyer("/config/overlay", "PATCH", { scope, set }),
      /** Le fichier de l'utilisateur, changé à la main. */
      ecrire: (nom: string, contenu: object | string) => poser(Global.Path.config, { [nom]: contenu }),
      libres: async () => {
        const gardes = await Promise.all(
          [fini, enCours].map((dossier) => Postes.garder({ directory: dossier, worktree: dossier }, Postes.LIBRE)),
        )
        return ["fini", "en cours"].filter((_, rang) => gardes[rang])
      },
    }
  }

  test("seul l'enregistrement qui éteint le bac de l'utilisateur oublie ce qu'un outil fini y a écrit ; aucune lecture ne l'oublie", async () => {
    const { fini, enCours, relire, enregistrer, ecrire, libres } = regler()
    const vus: Record<string, string[]> = { "au départ": await libres() }
    const noter = async (quoi: string, geste: () => unknown) => {
      await geste()
      await relire()
      vus[quoi] = await libres()
    }
    Postes.tenir([fini]).lacher()
    const outil = Postes.tenir([enCours])
    await noter("relu", () => {})
    await noter("un autre réglage", () => enregistrer({ username: "essai" }))
    await noter("le réseau", () => enregistrer({ sandbox: { enabled: true, network: "allow" } }))
    await noter("éteint par le projet", () => enregistrer({ sandbox: { enabled: false } }, "project"))
    rmSync(path.join(fini, ".kilo"), { recursive: true, force: true })
    await noter("éteint à la main", () => ecrire("kilo.json", { sandbox: { enabled: false } }))
    await noter("enregistré, déjà éteint", () => enregistrer({ sandbox: { enabled: false, network: "deny" } }))
    // Le fichier est lu pendant qu'on le réécrit : vide, il ferait croire le bac allumé.
    ecrire("opencode.json", { username: "essai" })
    await noter("surpris vide", () => ecrire("kilo.json", ""))
    await noter("surpris vide, puis relu", () => ecrire("kilo.json", { sandbox: { enabled: false } }))
    await noter("allumé", () => enregistrer({ sandbox: { enabled: true } }))
    ecrire("opencode.json", "")
    await noter("éteint, un réglage illisible à côté", () => enregistrer({ sandbox: { enabled: false } }))
    ecrire("opencode.json", {})
    await noter("rallumé", () => enregistrer({ sandbox: { enabled: true } }))
    await noter("éteint par l'utilisateur", () => enregistrer({ sandbox: { enabled: false } }))
    outil.lacher()
    await noter("une conversation au bouton resté allumé", () => Postes.tenir([fini]).lacher())
    await enregistrer({ sandbox: { enabled: true } })
    await noter("éteint une seconde fois, plus rien en cours", () => enregistrer({ sandbox: { enabled: false } }))
    expect(vus).toEqual({
      "au départ": ["fini", "en cours"],
      relu: [],
      "un autre réglage": [],
      "le réseau": [],
      "éteint par le projet": [],
      "éteint à la main": [],
      "enregistré, déjà éteint": [],
      "surpris vide": [],
      "surpris vide, puis relu": [],
      allumé: [],
      "éteint, un réglage illisible à côté": [],
      rallumé: [],
      "éteint par l'utilisateur": ["fini"],
      "une conversation au bouton resté allumé": [],
      "éteint une seconde fois, plus rien en cours": ["fini", "en cours"],
    })
  }, DELAI)

  test("éteindre le bac n'oublie pas un serveur persistant encore en vie, même repris d'un autre moteur", async () => {
    const { fini, enCours, enregistrer, libres } = regler()
    const fiches = path.join(Global.Path.state, "background-process", "scope-essai")
    const processus = spawn("sleep", ["100"], { stdio: "ignore" })
    const mort = spawn("true", { stdio: "ignore" })
    await once(mort, "exit")
    /** Ce que laisse libre le réglage éteint, quand cette fiche est sur le disque. */
    const avec = async (fiche: object | string) => {
      rmSync(fiches, { recursive: true, force: true })
      poser(fiches, { "bgp_essai.json": fiche })
      Postes.tenir([fini, enCours]).lacher()
      await enregistrer({ sandbox: { enabled: true } })
      await enregistrer({ sandbox: { enabled: false } })
      return libres()
    }
    const { pid } = processus
    try {
      expect({
        "dit où il écrit": await avec({ bac: true, dossiers: [enCours], info: { pid } }),
        "fiche ancienne": await avec({ bac: true, info: { pid } }),
        "fiche illisible": await avec("{"),
        mort: await avec({ bac: true, dossiers: [enCours], info: { pid: mort.pid } }),
        "parti sans bac": await avec({ info: { pid } }),
      }).toEqual({
        "dit où il écrit": ["fini"],
        "fiche ancienne": [],
        "fiche illisible": [],
        mort: ["fini", "en cours"],
        "parti sans bac": ["fini", "en cours"],
      })
    } finally {
      processus.kill()
      rmSync(fiches, { recursive: true, force: true })
    }
  }, DELAI)

  test("un serveur du bac attend, pour partir, que les vérificateurs de dehors soient arrêtés", async () => {
    const { projet } = creerMonde()
    const ordre: string[] = []
    const quitter = Postes.ouvrir({ directory: projet, worktree: projet }, async () => {
      await Bun.sleep(300)
      ordre.push("vérificateurs arrêtés")
    })
    await Postes.garder({ directory: projet, worktree: projet }, Postes.LIBRE)
    const bac: Profile = {
      filesystem: { allowWrite: [{ path: projet, kind: "subtree" }], denyWrite: [], denyNames: [] },
      network: { mode: "deny", allowedHosts: [] },
      environment: { deny: [], set: {} },
    }
    const serveur = await tenirPendant(bac, async () => {
      ordre.push("serveur parti")
      return spawn("true", { stdio: "ignore" })
    })
    expect(serveur.pid).toBeGreaterThan(0)
    expect(ordre).toEqual(["vérificateurs arrêtés", "serveur parti"])
    await quitter()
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
