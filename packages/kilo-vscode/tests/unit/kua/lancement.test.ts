// Essais de Kua (chantier « lancement rapide ») : ce que l'activation ne charge plus, la page qui n'attend plus le
// moteur, et la taille de la page. Le paquet est construit puis chargé pour de vrai, par Node.
import { describe, expect, it } from "bun:test"
import fs from "node:fs"
import os from "node:os"
import path from "node:path"
import { build } from "esbuild"
import * as vscode from "vscode"
import { handleWorkStyleMessage } from "../../../src/kilo-provider/work-style"
import { accueil } from "../../../webview-ui/src/kua/accueil"

const RACINE = path.resolve(import.meta.dir, "../../..")
/** Tailles en production, au niveau atteint : à baisser avec elles, jamais à relever sans raison. */
const LIMITE_PAGE = 7_150_000
const LIMITE_EXTENSION = 5_097_000

let construit: boolean | undefined
/** Le relevé de ce qui pèse dans extension.js, écrit par la construction. */
let releveDesPoids: string[] = []
/** Le paquet livré, construit une fois pour tout le fichier. */
function paquet() {
  if (!construit) {
    const lu = Bun.spawnSync(["node", "esbuild.js", "--production"], { cwd: RACINE, stdout: "pipe", stderr: "pipe" })
    expect(lu.exitCode, lu.stdout.toString() + lu.stderr.toString()).toBe(0)
    // Le relevé de ce qui pèse dans extension.js reste lisible dans le journal des essais.
    releveDesPoids = lu.stdout.toString().split("\n").filter((ligne) => ligne.startsWith("[kua-poids]"))
    console.log(releveDesPoids.join("\n"))
    construit = true
  }
  return path.join(RACINE, "dist")
}

// Joué par Node avant le module chargé : un `vscode` qui accepte tout, les chargements de playwright-core notés (et
// remplacés par un faux), et le décodage des grandes tables, que seul le tokeniseur fait, compté.
const DECOR = `
const Module = require("node:module")
const releve = { playwright: 0, tables: 0, lancements: 0 }
const tout = () => {
  const vus = new Map()
  const cible = function () {}
  return new Proxy(cible, {
    get: (c, nom) => {
      if (nom === "then") return undefined
      if (nom === "prototype") return c.prototype
      if (typeof nom === "symbol") return nom === Symbol.toPrimitive ? () => "" : undefined
      if (!vus.has(nom)) vus.set(nom, tout())
      return vus.get(nom)
    },
    apply: () => tout(),
    construct: () => tout(),
  })
}
const faux = { chromium: { launch: async () => { releve.lancements += 1; throw new Error("faux chromium") } } }
const vrai = Module._load
Module._load = function (demande, ...reste) {
  // Par le prototype : le paquet recopie les noms d'un module externe, un objet relais n'en a aucun en propre.
  if (demande === "vscode") return Object.create(tout())
  if (/^playwright-core($|\\/)/.test(demande)) { releve.playwright += 1; return faux }
  return vrai.call(this, demande, ...reste)
}
const decoder = globalThis.atob
globalThis.atob = (texte) => { if (texte.length > 100000) releve.tables += 1; return decoder(texte) }
`

function jouer(suite: string, module: string): Record<string, number> {
  const script = `${DECOR}\n;(async () => {\n${suite}\nprocess.stdout.write("\\nRELEVE " + JSON.stringify(releve)); process.exit(0)\n})()`
  const lu = Bun.spawnSync(["node", "-e", script, module], { cwd: RACINE, stdout: "pipe", stderr: "pipe" })
  const sortie = lu.stdout.toString()
  expect(lu.exitCode, sortie + lu.stderr.toString()).toBe(0)
  return JSON.parse(sortie.slice(sortie.lastIndexOf("RELEVE ") + 7))
}

async function isole<T>(source: string, essai: (module: string) => T): Promise<T> {
  const dossier = fs.mkdtempSync(path.join(os.tmpdir(), "kua-lancement-"))
  const module = path.join(dossier, "module.js")
  try {
    await build({
      entryPoints: [path.join(RACINE, source)],
      outfile: module,
      bundle: true,
      format: "cjs",
      platform: "node",
      external: ["vscode", "playwright-core"],
      logLevel: "silent",
    })
    return essai(module)
  } finally {
    fs.rmSync(dossier, { recursive: true, force: true })
  }
}

/** Remplace le temps d'un essai les réglages de l'éditeur : le style choisi et ce qui est écrit. */
function reglages(style?: string) {
  const etat = { style, ecrits: [] as unknown[] }
  const avant = vscode.workspace.getConfiguration
  Object.assign(vscode.workspace, {
    getConfiguration: () => ({
      get: (_nom: string, defaut?: unknown) => etat.style ?? defaut,
      inspect: () => ({ globalValue: etat.style }),
      update: async (_nom: string, valeur: string) => {
        etat.ecrits.push(valeur)
        etat.style = valeur
      },
    }),
  })
  const remettre = () => void Object.assign(vscode.workspace, { getConfiguration: avant })
  return { etat, remettre }
}

/** Un moteur qui ne répond que quand l'essai le dit. */
function moteur(conversations: number) {
  const porte = Promise.withResolvers<void>()
  let demandes = 0
  const client = { experimental: { session: { list: async () => ({ data: Array(conversations).fill({}) }) } } }
  const connection = {
    getClientAsync: async () => {
      demandes += 1
      await porte.promise
      return client
    },
  }
  return { connection: connection as never, ouvrir: () => porte.resolve(), demandes: () => demandes }
}

type Recu = { type: string; style?: string }

function demander(connection: never) {
  const recus: Recu[] = []
  const fini = handleWorkStyleMessage({
    message: { type: "requestWorkStyle" },
    connection,
    directory: "/projet",
    post: (message) => void recus.push(message as Recu),
  })
  return { recus, fini }
}

const LU = (style: string) => ({ type: "workStyleLoaded", style })

describe("kua lancement", () => {
  it("l'activation ne charge ni playwright-core ni le tokeniseur", () => {
    const releve = jouer("require(process.argv[1])", path.join(paquet(), "extension.js"))
    expect(releve).toEqual({ playwright: 0, tables: 0, lancements: 0 })
  }, 300_000)

  it("le navigateur se charge à son premier usage, et se lance", async () => {
    const suite = `
      const { BrowserBroker } = require(process.argv[1])
      const broker = new BrowserBroker({ log: () => {} })
      await broker.env()
      if (releve.playwright !== 0) throw new Error("chargé avant tout usage")
      await broker.ensureBrowser().catch((e) => { if (!String(e.cause ?? e.message).includes("faux chromium")) throw e })
      await broker.disposeAsync()`
    const releve = await isole("src/services/browser-automation/browser-broker.ts", (module) => jouer(suite, module))
    expect(releve).toEqual({ playwright: 1, tables: 0, lancements: 1 })
  }, 60_000)

  it("le tokeniseur se construit à son premier usage, une seule fois", async () => {
    const suite = `
      const { countTokens } = require(process.argv[1])
      if (releve.tables !== 0) throw new Error("construit à la lecture du module")
      if (!(countTokens("bonjour le monde") > 0)) throw new Error("rien compté")
      const premier = releve.tables
      countTokens("encore")
      if (premier === 0 || releve.tables !== premier) throw new Error("construit " + releve.tables + " fois")`
    const source = "src/services/autocomplete/continuedev/core/llm/countTokens.ts"
    const releve = await isole(source, (module) => jouer(suite, module))
    expect(releve.tables).toBe(2)
  }, 60_000)

  it("la page est prévenue sans attendre le moteur", async () => {
    const { remettre } = reglages()
    const { connection, ouvrir } = moteur(0)
    try {
      const { recus, fini } = demander(connection)
      expect(recus).toEqual([{ type: "workStylePending" }])
      ouvrir()
      await fini
      expect(recus.slice(1)).toEqual([LU("unset")])
    } finally {
      remettre()
    }
  })

  it("le choix déjà fait est rendu tel quel, sans moteur et sans écriture", async () => {
    const { etat, remettre } = reglages("autonomous")
    const { connection, demandes } = moteur(0)
    try {
      const { recus, fini } = demander(connection)
      await fini
      expect(recus).toEqual([LU("autonomous")])
      expect(demandes()).toBe(0)
      expect(etat.ecrits).toEqual([])
    } finally {
      remettre()
    }
  })

  it("un choix fait pendant l'attente n'est pas écrasé", async () => {
    const { etat, remettre } = reglages()
    const { connection, ouvrir } = moteur(1)
    try {
      const { recus, fini } = demander(connection)
      etat.style = "human-in-the-loop"
      ouvrir()
      await fini
      expect(etat.ecrits).toEqual([])
      expect(recus.at(-1)).toEqual(LU("human-in-the-loop"))
    } finally {
      remettre()
    }
  })

  it("une conversation découverte ensuite donne le même résultat qu'avant", async () => {
    const { etat, remettre } = reglages()
    const { connection, ouvrir } = moteur(1)
    try {
      const { recus, fini } = demander(connection)
      ouvrir()
      await fini
      expect(etat.ecrits).toEqual(["skipped"])
      expect(recus.at(-1)).toEqual(LU("skipped"))
    } finally {
      remettre()
    }
  })

  it("l'accueil paraît pendant l'attente, et le choix du style seulement après la réponse", () => {
    expect(accueil({ loading: true, pending: false, onboarding: false })).toBe("attente")
    expect(accueil({ loading: true, pending: true, onboarding: false })).toBe("cadre")
    expect(accueil({ loading: false, pending: true, onboarding: true })).toBe("choix")
    expect(accueil({ loading: false, pending: true, onboarding: false })).toBe("accueil")
  })

  it("extension.js n'embarque qu'un zod", () => {
    paquet()
    expect(releveDesPoids.some((ligne) => / paquet \d+ zod$/.test(ligne))).toBe(true)
    expect(releveDesPoids.filter((ligne) => / double zod /.test(ligne))).toEqual([])
  }, 300_000)

  it("webview.js ne grossit pas", () => {
    const octets = fs.statSync(path.join(paquet(), "webview.js")).size
    console.log(`webview.js : ${octets} octets`)
    expect(octets).toBeLessThanOrEqual(LIMITE_PAGE)
  }, 300_000)

  it("extension.js ne grossit pas", () => {
    const octets = fs.statSync(path.join(paquet(), "extension.js")).size
    console.log(`extension.js : ${octets} octets`)
    expect(octets).toBeLessThanOrEqual(LIMITE_EXTENSION)
  }, 300_000)
})
