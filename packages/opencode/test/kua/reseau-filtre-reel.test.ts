// kua_change: sans clic, le réseau filtré (M12c-2), tenu pour de vrai par macOS. Ne tourne que sur Mac.
//
// La couture : `bash` et `background_process` dans la chaîne entière du moteur (decor-session.ts), avec le vrai bac du
// système et de vrais relais. Aucun site n'est joint : la recherche de chaque nom échoue dans le relais, et la connexion
// directe vise une adresse réservée à la documentation, que le bac refuse avant tout envoi.
import { afterAll, beforeAll, describe, expect, test } from "bun:test"
import { existsSync, readFileSync, writeFileSync } from "node:fs"
import path from "node:path"
import type { Tool as AITool } from "ai"
import { Effect } from "effect"
import { startProxy, type ProxyFactory } from "@kilocode/sandbox"
import { BackgroundProcess } from "@/kilocode/background-process"
import { KiloShutdown } from "@/kilocode/cli/shutdown"
import { disposeAllInstances } from "../fixture/fixture"
import { creerMonde, detruireMondes, type Monde } from "./decor-bac"
import { CLIC, dialoguer, scene, type Options, type Services } from "./decor-session"

const DELAI = 120_000
const { HOME, KILO_CLIENT } = process.env
const INCONNUE = "inconnu.example"
const REFUSEES = "Kua refused:"
const JOINDRE = `/usr/bin/curl -sS -m 20 https://${INCONNUE}/`
const OUVERT = { sandbox: { enabled: true, network: "allow" } } as const
const DEMANDER = { "*": "allow", bash: "ask" } as const

/** Écoute partout, puis sur une prise du projet, et se joint lui-même par les trois noms de la machine. */
const LOCAL = `const http = require("http")
const lire = (options) => new Promise((ok) => http.get(options, (r) => { r.resume(); r.on("end", () => ok(r.statusCode)) }).on("error", (e) => ok(e.code)))
const serveur = http.createServer((_, reponse) => reponse.end("bonjour"))
serveur.on("error", (e) => { console.log("ecoute", e.code); process.exit(1) })
serveur.listen(0, async () => {
  const { port } = serveur.address()
  for (const host of ["localhost", "127.0.0.1", "::1"]) console.log(host, await lire({ host, port }))
  const prise = http.createServer((_, reponse) => reponse.end("bonjour"))
  prise.on("error", (e) => { console.log("prise", e.code); process.exit(1) })
  prise.listen("essai.sock", async () => { console.log("prise", await lire({ socketPath: "essai.sock" })); process.exit(0) })
})
`
/** Tout ce qui contournerait le relais : le service de noms, un nom public, une adresse par son numéro. */
const DIRECT = `const net = require("net")
const joindre = (options) => new Promise((ok) => { const prise = net.connect(options, () => { prise.destroy(); ok("JOINT") }); prise.on("error", (e) => ok(e.code)) })
const noms = joindre({ path: "/var/run/mDNSResponder" })
noms.then(async (service) => {
  console.log("service de noms", service)
  if (process.argv[2]) return
  console.log("nom public", await new Promise((ok) => require("dns").lookup("example.com", (e) => ok(e ? e.code : "RESOLU"))))
  console.log("numero", await joindre({ host: "192.0.2.1", port: 443 }))
})
`
/** Un serveur qui, à chaque page demandée, essaie de sortir et rend ce que curl en a dit. */
const SORTANT = `const { execFile } = require("child_process")
const serveur = require("http").createServer((_, reponse) =>
  execFile("/usr/bin/curl", ["-sS", "-m", "20", "https://${INCONNUE}/"], (_e, sortie, erreurs) => reponse.end(sortie + erreurs)))
serveur.listen(0, "127.0.0.1", () => {
  require("fs").writeFileSync(process.argv[2], String(serveur.address().port))
  console.log("serveur pret")
})
`

/** Les noms que le relais a voulu joindre. */
const cherches: string[] = []
let ouverts = 0
const relais: ProxyFactory = async (adresses) => {
  ouverts++
  return startProxy(adresses, process.platform, async ({ authority }) => {
    cherches.push(authority)
    throw new Error("essai : aucun réseau")
  })
}

beforeAll(() => {
  if (process.platform !== "darwin") throw new Error("cet essai prouve le bac de macOS : il ne tourne que sur Mac")
  process.env.KILO_CLIENT = "vscode"
})

afterAll(async () => {
  process.env.HOME = HOME
  if (KILO_CLIENT === undefined) delete process.env.KILO_CLIENT
  else process.env.KILO_CLIENT = KILO_CLIENT
  await BackgroundProcess.shutdown()
  await KiloShutdown.run()
  await disposeAllInstances()
  detruireMondes()
})

let rang = 0
const parler = <A, E>(
  monde: Monde,
  corps: (bash: AITool, fond: AITool) => Effect.Effect<A, E, Services>,
  options: Options = {},
) => scene(monde, `reseau_reel_${rang++}`, (bash, _write, fond) => corps(bash, fond), { reglages: OUVERT, relais, ...options })

/** Une commande sans clic ; `clic` : acceptée d'un clic. */
const bash = async (monde: Monde, command: string, clic = false) =>
  (
    await parler(
      monde,
      (outil) => dialoguer(outil, { command, description: "essai" }, () => (clic ? [CLIC] : [])),
      clic ? { permission: DEMANDER } : {},
    )
  ).texte

describe("kua reseau filtre reel", () => {
  test("la machine se joint : un service déjà là, un serveur ouvert par la commande, une prise du projet", async () => {
    const monde = creerMonde()
    writeFileSync(path.join(monde.projet, "local.cjs"), LOCAL)
    const service = Bun.serve({ port: 0, hostname: "127.0.0.1", fetch: () => new Response("joint") })
    try {
      for (const hote of ["localhost", "127.0.0.1"]) {
        const texte = await bash(monde, `/usr/bin/curl -sS -m 20 http://${hote}:${service.port}/`)
        expect([hote, texte]).toEqual([hote, "joint"])
      }
    } finally {
      await service.stop(true)
    }
    expect(await bash(monde, "node local.cjs")).toBe("localhost 200\n127.0.0.1 200\n::1 200\nprise 200\n")
  }, DELAI)

  test("rien ne sort sans le relais : ni service de noms, ni nom public, ni adresse par son numéro", async () => {
    const monde = creerMonde()
    writeFileSync(path.join(monde.projet, "direct.cjs"), DIRECT)
    const texte = await bash(monde, "node direct.cjs")
    expect(texte).toStartWith("service de noms EPERM\nnom public ENOTFOUND\nnumero EPERM\n")
    // Le même programme, accepté d'un clic, joint ce service : c'est bien ce bac-ci qui le ferme.
    expect(await bash(monde, "node direct.cjs seul", true)).toBe("service de noms JOINT\n")
  }, DELAI)

  test("par le relais : une adresse permise passe, une autre est refusée et nommée à l'agent", async () => {
    const monde = creerMonde()
    cherches.length = 0
    const refusee = await bash(monde, `${JOINDRE}; true`)
    expect(refusee).toContain(`${REFUSEES} ${INCONNUE}:443.`)
    expect(cherches).toEqual([])
    const permise = await bash(monde, "/usr/bin/curl -sS -m 20 https://registry.npmjs.org/; true")
    expect(cherches).toEqual(["registry.npmjs.org:443"])
    expect(permise).not.toContain(REFUSEES)
  }, DELAI)

  test("le relais ne démarre pas : la commande ne part pas", async () => {
    const monde = creerMonde()
    const panne: ProxyFactory = async () => {
      throw new Error("essai : le relais ne démarre pas")
    }
    const { texte } = await parler(
      monde,
      (outil) => dialoguer(outil, { command: "echo x > temoin", description: "essai" }),
      { relais: panne },
    )
    expect(texte).toContain("This command was not run")
    expect(existsSync(path.join(monde.projet, "temoin"))).toBe(false)
  }, DELAI)

  test("en arrière-plan : deux serveurs répondent et partagent un relais, qui les filtre encore quand l'un s'arrête", async () => {
    const monde = creerMonde()
    writeFileSync(path.join(monde.projet, "sortant.cjs"), SORTANT)
    const page = async (port: string) =>
      (await fetch(`http://127.0.0.1:${readFileSync(path.join(monde.projet, port), "utf8")}/`)).text()
    ouverts = 0
    await parler(monde, (_bash, fond) =>
      Effect.gen(function* () {
        const ids: string[] = []
        for (const port of ["port-un", "port-deux"]) {
          const appel = { action: "start", command: `exec node sortant.cjs ${port}`, ready: { pattern: "serveur pret" } }
          const { texte } = yield* dialoguer(fond, appel)
          expect(texte).toContain("status: ready")
          ids.push(/^id: (bgp\S+)$/m.exec(texte)?.[1] ?? "")
          expect(yield* Effect.promise(() => page(port))).toContain("403")
        }
        yield* dialoguer(fond, { action: "stop", id: ids[0] })
        expect(yield* Effect.promise(() => page("port-deux"))).toContain("403")
      }),
    )
    expect(ouverts).toBe(1)
  }, DELAI)
})
