// kua_change: essais de Kua (M4b-1, « Kua répond par notre serveur ») : au démarrage du moteur, l'extension lit la liste des
// modèles, puis remet le jeton. Couture : le vrai ServerManager, qui lance un faux moteur (un vrai processus) et joint un
// faux serveur de Kua sur cette machine. La vérification du certificat est éprouvée sous Node, comme dans l'application.
import { afterEach, beforeEach, describe, expect, it, spyOn } from "bun:test"
import * as fs from "node:fs"
import * as http from "node:http"
import * as https from "node:https"
import type { AddressInfo } from "node:net"
import * as os from "node:os"
import * as path from "node:path"
import { build } from "esbuild"
import * as vscode from "vscode"
import { type ServerInstance, ServerManager, ServerStartupError } from "../../../src/services/cli-backend/server-manager"
import { coffreDuMac, poserAcces, type CoffreDuMac } from "./decor-coffre"

const JETON = `jeton-d-essai-${crypto.randomUUID()}`
/** Le jeton tel que les essais l'affichent s'ils échouent : même factice, il n'entre pas dans un journal. */
const MASQUE = "<jeton>"
const REMISE = JSON.stringify({ jeton: MASQUE })
const masquer = (texte: string) => texte.replaceAll(JETON, MASQUE)
const REFUS = "Kua couldn't set up access to its models. Restart Kua."
const VARIABLES = ["KUA_PASSERELLE_URL", "KILO_CONFIG_CONTENT", "ESSAI_MOTEUR", "ESSAI_JOURNAL", "ESSAI_REMISE"]

const MODELE = {
  fournisseur: "qwen",
  format: "chat",
  modele: "zorglub-9",
  nom: "Zorglub 9",
  role: "fort",
  sortieMax: 32_000,
  contexte: 300_000,
  outils: true,
  images: false,
  pdf: false,
  temperature: true,
  vitesse: 1,
}
const LISTE = JSON.stringify({ modeles: [MODELE] })

/** Le faux moteur : écrit son environnement et les demandes reçues, annonce son port, répond à la remise. */
const MOTEUR = `
import { appendFileSync } from "node:fs"
const noter = (entree) => appendFileSync(process.env.ESSAI_JOURNAL, JSON.stringify(entree) + "\\n")
noter({ env: process.env, pid: process.pid })
const remise = process.env.ESSAI_REMISE ?? "200"
const serveur = Bun.serve({
  hostname: "127.0.0.1",
  port: 0,
  async fetch(demande) {
    const { method: methode, headers } = demande
    noter({ methode, chemin: new URL(demande.url).pathname, autorisation: headers.get("authorization"), corps: await demande.text() })
    if (remise === "mort") process.exit(3)
    // Un autre texte sort pendant la remise : l'annonce du port est alors relue.
    console.log("autre texte")
    await Bun.sleep(300)
    noter({ repondu: true })
    return Response.json(remise === "200", { status: Number(remise) })
  },
})
console.log("kua server listening on http://127.0.0.1:" + serveur.port)
`

type Entree = {
  pid?: number
  env?: Record<string, string>
  methode?: string
  chemin?: string
  autorisation?: string
  corps?: string
  repondu?: boolean
}
type Repondre = (demande: http.IncomingMessage, reponse: http.ServerResponse) => void

let racine = ""
let coffre: CoffreDuMac
let avant: Record<string, string | undefined> = {}
let espace: Pick<typeof vscode.workspace, "workspaceFolders" | "getConfiguration">
let lances: ServerInstance[] = []
let fermer: (() => void)[] = []

beforeEach(() => {
  racine = fs.mkdtempSync(path.join(os.tmpdir(), "kua-acces-"))
  coffre = coffreDuMac()
  avant = Object.fromEntries(VARIABLES.map((nom) => [nom, process.env[nom]]))
  for (const nom of VARIABLES) delete process.env[nom]
  // Le double de vscode est commun à tous les essais, et certains y laissent leurs réglages : ici, ceux par défaut.
  const { workspaceFolders, getConfiguration } = vscode.workspace
  espace = { workspaceFolders, getConfiguration }
  Object.assign(vscode.workspace, {
    workspaceFolders: undefined,
    getConfiguration: () => ({ get: (_nom: string, defaut?: unknown) => defaut, inspect: () => ({}) }),
  })
  fs.mkdirSync(path.join(racine, "bin"))
  fs.writeFileSync(path.join(racine, "moteur.mjs"), MOTEUR)
  const executable = path.join(racine, "bin", "kua")
  fs.writeFileSync(executable, '#!/bin/sh\nexec bun "$ESSAI_MOTEUR" "$@"\n', { mode: 0o755 })
  process.env.ESSAI_MOTEUR = path.join(racine, "moteur.mjs")
  process.env.ESSAI_JOURNAL = path.join(racine, "moteur.jsonl")
})

afterEach(() => {
  for (const { process: moteur } of lances) moteur.kill("SIGKILL")
  for (const f of fermer) f()
  lances = []
  fermer = []
  Object.assign(vscode.workspace, espace)
  for (const [nom, valeur] of Object.entries(avant)) {
    if (valeur === undefined) delete process.env[nom]
    else process.env[nom] = valeur
  }
  fs.rmSync(racine, { recursive: true, force: true })
})

/** Le faux serveur de Kua ; rend son adresse et les demandes qu'il a reçues. */
async function serveurKua(repondre: Repondre) {
  const demandes: { chemin?: string; autorisation?: string; moteurLance: boolean }[] = []
  const serveur = http.createServer((demande, reponse) => {
    const moteurLance = fs.existsSync(process.env.ESSAI_JOURNAL ?? "")
    demandes.push({ chemin: demande.url, autorisation: masquer(demande.headers.authorization ?? ""), moteurLance })
    repondre(demande, reponse)
  })
  await new Promise<void>((pret) => serveur.listen(0, "127.0.0.1", pret))
  fermer.push(() => {
    serveur.closeAllConnections()
    serveur.close()
  })
  return { adresse: `http://127.0.0.1:${(serveur.address() as AddressInfo).port}`, demandes }
}
const donner =
  (corps: string, statut = 200, entetes: Record<string, string> = {}): Repondre =>
  (_, reponse) =>
    void reponse.writeHead(statut, { "content-type": "application/json", ...entetes }).end(corps)

/** Kua déjà connecté à ce serveur. */
const poserJeton = (adresse: string) => poserAcces(coffre, adresse, JETON)

function gestionnaire() {
  const contexte = {
    extensionPath: racine,
    extensionMode: vscode.ExtensionMode.Production,
    globalStorageUri: { fsPath: path.join(racine, "stockage") },
    extension: { packageJSON: { version: "0.0.0" } },
    secrets: coffre.secrets,
  }
  return new ServerManager(contexte as unknown as vscode.ExtensionContext)
}
async function demarrer(manager = gestionnaire()) {
  const instance = await manager.getServer()
  lances.push(instance)
  return instance
}

const journal = (): Entree[] =>
  fs
    .readFileSync(path.join(racine, "moteur.jsonl"), "utf8")
    .split("\n")
    .filter(Boolean)
    .map((ligne) => JSON.parse(masquer(ligne)) as Entree)
const remises = () => journal().filter((entree) => entree.methode !== undefined)
const envMoteur = () => journal()[0]?.env ?? {}
const configuration = () =>
  JSON.parse(envMoteur().KILO_CONFIG_CONTENT ?? "") as {
    enabled_providers?: string[]
    model?: string | null
    provider?: { kua?: { whitelist?: string[] } }
  }
const modelesDonnes = () => configuration().provider?.kua?.whitelist

/** Démarre avec un jeton et ce serveur ; le moteur doit être lancé, et le jeton remis, quoi que réponde le serveur. */
async function demarrerAvec(repondre: Repondre) {
  const serveur = await serveurKua(repondre)
  process.env.KUA_PASSERELLE_URL = serveur.adresse
  await poserJeton(serveur.adresse)
  await demarrer()
  expect(remises().map((r) => r.corps)).toEqual([REMISE])
  return serveur
}

const vivant = (pid: number) => {
  try {
    process.kill(pid, 0)
    return true
  } catch {
    return false
  }
}

describe("kua acces du moteur", () => {
  it("lit la liste avec le jeton, lance le moteur avec elle, et ne le dit prêt qu'une fois le jeton remis", async () => {
    const lignes: unknown[][] = []
    const espions = (["log", "warn", "error"] as const).map((nom) =>
      spyOn(console, nom).mockImplementation((...ligne: unknown[]) => void lignes.push(ligne)),
    )
    const serveur = await serveurKua(donner(LISTE))
    process.env.KUA_PASSERELLE_URL = `${serveur.adresse}/base/`
    await poserJeton(`${serveur.adresse}/base`)
    const instance = await demarrer().finally(() => espions.forEach((espion) => espion.mockRestore()))

    expect(serveur.demandes).toEqual([
      { chemin: "/base/v1/modeles", autorisation: `Bearer ${MASQUE}`, moteurLance: false },
    ])
    expect(envMoteur().KUA_PASSERELLE_URL).toBe(`${serveur.adresse}/base`)
    expect(configuration().enabled_providers).toEqual(["kua"])
    expect(configuration().model).toBe("kua/qwen/zorglub-9")
    expect(modelesDonnes()).toEqual(["qwen/zorglub-9"])
    const mots = Buffer.from(`kilo:${instance.password}`).toString("base64")
    expect(remises()).toEqual([
      { methode: "PUT", chemin: "/kua/jeton", autorisation: `Basic ${mots}`, corps: REMISE },
    ])
    expect(journal().at(-1)).toEqual({ repondu: true })
    expect(lignes.length).toBeGreaterThan(0)
    expect(JSON.stringify(lignes).includes(JETON)).toBe(false)
  })

  it("le jeton n'est pas dans l'environnement du moteur, et il sert encore après une relance", async () => {
    const serveur = await serveurKua(donner(LISTE))
    process.env.KUA_PASSERELLE_URL = serveur.adresse
    await poserJeton(serveur.adresse)
    const manager = gestionnaire()
    await demarrer(manager)
    expect(JSON.stringify(envMoteur()).includes(MASQUE)).toBe(false)
    expect(Object.keys(envMoteur()).filter((nom) => /JETON/i.test(nom))).toEqual([])

    manager.dispose()
    await demarrer(manager)
    expect(serveur.demandes).toHaveLength(2)
    expect(remises().map((r) => r.corps)).toEqual([REMISE, REMISE])
  })

  it("remise refusée : le démarrage échoue avec une phrase claire, et le moteur est arrêté", async () => {
    process.env.ESSAI_REMISE = "401"
    const serveur = await serveurKua(donner(LISTE))
    process.env.KUA_PASSERELLE_URL = serveur.adresse
    await poserJeton(serveur.adresse)
    const erreur = await demarrer().then(
      () => undefined,
      (echec: unknown) => echec,
    )
    expect(erreur).toBeInstanceOf(ServerStartupError)
    const { userMessage, userDetails } = erreur as ServerStartupError
    expect(userMessage).toBe(REFUS)
    expect(userDetails.includes(JETON)).toBe(false)
    const pid = journal()[0]?.pid ?? 0
    expect(pid).toBeGreaterThan(0)
    for (let essai = 0; essai < 50 && vivant(pid); essai++) await Bun.sleep(100)
    expect(vivant(pid)).toBe(false)
  })

  it("moteur mort pendant la remise : le démarrage échoue au lieu d'attendre", async () => {
    process.env.ESSAI_REMISE = "mort"
    const serveur = await serveurKua(donner(LISTE))
    process.env.KUA_PASSERELLE_URL = serveur.adresse
    await poserJeton(serveur.adresse)
    await expect(demarrer()).rejects.toBeInstanceOf(ServerStartupError)
  })

  for (const [nom, adresse] of [
    ["sans adresse", undefined],
    ["adresse en clair vers une autre machine", "http://kua.invalid"],
  ] as const) {
    it(`${nom} : le moteur démarre sans modèle, et le jeton ne part nulle part`, async () => {
      if (adresse) process.env.KUA_PASSERELLE_URL = adresse
      await poserJeton(adresse ?? "https://kua.invalid")
      await demarrer()
      expect(coffre.scene.lectures).toBe(0)
      expect("KUA_PASSERELLE_URL" in envMoteur()).toBe(false)
      expect(modelesDonnes()).toEqual([])
      expect(configuration().model).toBeNull()
      expect(remises()).toEqual([])
    })
  }

  it("sans jeton : le moteur démarre sans modèle, et rien n'est demandé au serveur", async () => {
    const serveur = await serveurKua(donner(LISTE))
    process.env.KUA_PASSERELLE_URL = serveur.adresse
    await demarrer()
    expect(serveur.demandes).toEqual([])
    expect(modelesDonnes()).toEqual([])
    expect(remises()).toEqual([])
  })

  it("serveur injoignable : le moteur démarre sans modèle", async () => {
    const serveur = await serveurKua(donner(LISTE))
    fermer.splice(0).forEach((f) => f())
    process.env.KUA_PASSERELLE_URL = serveur.adresse
    await poserJeton(serveur.adresse)
    await demarrer()
    expect(modelesDonnes()).toEqual([])
    expect(remises()).toHaveLength(1)
  })

  it("jeton refusé par le serveur : le moteur démarre sans modèle, même si la réponse en porte", async () => {
    await demarrerAvec(donner(LISTE, 401))
    expect(modelesDonnes()).toEqual([])
  })

  it("réponse illisible : le moteur démarre sans modèle", async () => {
    await demarrerAvec(donner(`${LISTE}!`))
    expect(modelesDonnes()).toEqual([])
  })

  it("redirection : elle n'est pas suivie, le jeton ne part pas ailleurs", async () => {
    const ailleurs = await serveurKua(donner(LISTE))
    await demarrerAvec(donner(LISTE, 302, { location: `${ailleurs.adresse}/v1/modeles` }))
    expect(ailleurs.demandes).toEqual([])
    expect(modelesDonnes()).toEqual([])
  })

  it("réponse de plus de 256 Ko : écartée, alors que la même, juste dessous, est lue", async () => {
    await demarrerAvec(donner(LISTE.padEnd(256 * 1024 + 1)))
    expect(modelesDonnes()).toEqual([])
    fs.rmSync(path.join(racine, "moteur.jsonl"))
    await demarrerAvec(donner(LISTE.padEnd(256 * 1024)))
    expect(modelesDonnes()).toEqual(["qwen/zorglub-9"])
  })

  it("corps qui traîne : abandonné au bout de 3 s, le moteur démarre sans modèle", async () => {
    const debut = performance.now()
    let lancement = 0
    await demarrerAvec((_, reponse) => {
      reponse.writeHead(200, { "content-type": "application/json" })
      reponse.write(LISTE)
      // Un espace par demi-seconde : la réponse serait entière, et bonne, au bout de 10 s.
      const rythme = setInterval(() => reponse.write(" "), 500)
      const fin = setTimeout(() => reponse.end(), 10_000)
      reponse.on("close", () => {
        lancement = performance.now() - debut
        clearInterval(rythme)
        clearTimeout(fin)
      })
    })
    expect(modelesDonnes()).toEqual([])
    expect(lancement).toBeGreaterThan(2_500)
    expect(lancement).toBeLessThan(5_000)
  }, 20_000)

  it("certificat non reconnu : la liste n'est pas lue, même si la vérification est coupée pour toute la machine", async () => {
    const [cle, certificat] = [path.join(racine, "serveur.cle"), path.join(racine, "serveur.crt")]
    // Fabriqués pour cet essai, jamais commités.
    const openssl = Bun.spawnSync([
      "openssl",
      ...["req", "-x509", "-newkey", "rsa:2048", "-nodes", "-days", "1", "-subj", "/CN=localhost"],
      ...["-addext", "subjectAltName=DNS:localhost", "-keyout", cle, "-out", certificat],
    ])
    expect(openssl.exitCode).toBe(0)
    const chemins: string[] = []
    const serveur = https.createServer({ key: fs.readFileSync(cle), cert: fs.readFileSync(certificat) }, (demande, reponse) => {
      chemins.push(demande.url ?? "")
      reponse.end(LISTE)
    })
    await new Promise<void>((pret) => serveur.listen(0, "localhost", pret))
    fermer.push(() => serveur.close())
    const adresse = `https://localhost:${(serveur.address() as AddressInfo).port}`

    const module = path.join(racine, "acces.mjs")
    const { outputFiles } = await build({
      entryPoints: [path.resolve(import.meta.dir, "../../../src/kua/acces.ts")],
      bundle: true,
      format: "esm",
      platform: "node",
      write: false,
    })
    fs.writeFileSync(module, outputFiles[0]!.contents)
    await poserJeton(adresse)
    const garde = await Promise.all(coffre.cles().map(async (cle) => [cle, await coffre.secrets.get(cle)]))
    const code = `
      const { creerAcces } = await import(${JSON.stringify(module)})
      const temoin = await fetch(${JSON.stringify(`${adresse}/temoin`)}).then(() => "parti", () => "refus")
      const garde = new Map(${JSON.stringify(garde)})
      const secrets = { get: async (cle) => garde.get(cle), store: async () => {}, onDidChange: () => ({ dispose() {} }) }
      const { modeles } = await creerAcces(() => secrets).preparer()
      console.log(JSON.stringify([temoin, modeles.provider.kua.whitelist]))`
    const lire = async (env: Record<string, string>) => {
      const enfant = Bun.spawn(["node", "--no-warnings", "--input-type=module", "-e", code], {
        env: { PATH: process.env.PATH ?? "", KUA_PASSERELLE_URL: adresse, ...env },
        stdout: "pipe",
        stderr: "pipe",
      })
      const [lu, plainte] = await Promise.all([new Response(enfant.stdout).text(), new Response(enfant.stderr).text()])
      expect(plainte).toBe("")
      return JSON.parse(lu) as unknown
    }

    // Le témoin passe : c'est bien notre lecture, et non la machine, qui refuse.
    expect(await lire({ NODE_TLS_REJECT_UNAUTHORIZED: "0" })).toEqual(["parti", []])
    expect(chemins).toEqual(["/temoin"])
    expect(await lire({ NODE_EXTRA_CA_CERTS: certificat })).toEqual(["parti", ["qwen/zorglub-9"]])
  }, 20_000)
})
