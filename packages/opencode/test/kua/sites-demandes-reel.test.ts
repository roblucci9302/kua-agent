// kua_change: les sites nommés accordés à une commande (`network_hosts`, M12c-2), tenus pour de vrai par macOS. Ne tourne que
// sur Mac.
//
// La couture : `bash` dans la chaîne entière du moteur (decor-session.ts), avec le vrai bac du système et de vrais relais.
// Aucun site n'est joint : la recherche de chaque nom échoue dans le relais, qui note celui qu'il a voulu joindre.
import { afterAll, beforeAll, beforeEach, describe, expect, test } from "bun:test"
import { execFileSync } from "node:child_process"
import { startProxy, type ProxyFactory } from "@kilocode/sandbox"
import { disposeAllInstances } from "../fixture/fixture"
import { creerMonde, detruireMondes, type Monde } from "./decor-bac"
import { CLIC, dialoguer, scene } from "./decor-session"

const DELAI = 120_000
const { HOME, KILO_CLIENT } = process.env
const SITE = "un.example"
const AUTRE = "deux.example"
const OUVERT = { sandbox: { enabled: true, network: "allow" } } as const
const joindre = (site: string) => `/usr/bin/curl -sS -m 20 https://${site}/`
const chercher = (site: string) => `node -e 'fetch("https://${site}/").catch(() => console.log("fini"))'`

/** Les noms que le relais a voulu joindre. */
const cherches: string[] = []
const relais: ProxyFactory = (adresses) =>
  startProxy(adresses, process.platform, async ({ authority }) => {
    cherches.push(authority)
    throw new Error("essai : aucun réseau")
  })

beforeAll(() => {
  if (process.platform !== "darwin") throw new Error("cet essai prouve le bac de macOS : il ne tourne que sur Mac")
  process.env.KILO_CLIENT = "vscode"
})
beforeEach(() => void cherches.splice(0))
afterAll(async () => {
  process.env.HOME = HOME
  if (KILO_CLIENT === undefined) delete process.env.KILO_CLIENT
  else process.env.KILO_CLIENT = KILO_CLIENT
  await disposeAllInstances()
  detruireMondes()
})

let rang = 0
/** Une commande acceptée d'un clic, avec ce qu'elle demande. */
const accordee = async (monde: Monde, command: string, demande: Record<string, string> = { network_hosts: SITE }) =>
  (
    await scene(monde, `sites_reel_${rang++}`, (outil) => dialoguer(outil, { command, ...demande }, () => [CLIC]), {
      reglages: OUVERT,
      relais,
    })
  ).texte

describe("kua sites demandes reel", () => {
  test("le site accordé est cherché, un autre est refusé et nommé", async () => {
    const texte = await accordee(creerMonde(), `${joindre(SITE)}; ${joindre(AUTRE)}; true`)
    expect(cherches).toEqual([`${SITE}:443`])
    expect(texte).toContain(`Kua refused: ${AUTRE}:443.`)
    expect(texte).toContain(`\`network_hosts\` set to "${SITE}, ${AUTRE}"`)
  }, DELAI)

  test("le dossier personnel reste illisible après cet accord", async () => {
    const monde = creerMonde()
    const lire = 'cat "$HOME/.npmrc"'
    const texte = await accordee(monde, lire)
    expect(texte).toContain("Operation not permitted")
    expect(texte).not.toContain("fund=false")
    // La même commande, avec l'accord qui l'ouvre, le lit : c'est bien celui des sites qui ne suffit pas.
    expect(await accordee(monde, lire, { personal_files: "Lire ton réglage npm." })).toContain("fund=false")
  }, DELAI)

  test("le `fetch` de Node suit le relais : le site accordé est cherché, un autre non", async () => {
    const connue = execFileSync("node", ["-p", 'process.allowedNodeEnvironmentFlags.has("--use-env-proxy")'], { encoding: "utf8" })
    if (connue.trim() !== "true") throw new Error("pas pu vérifier : ce Node ne sait pas suivre un relais")
    const texte = await accordee(creerMonde(), `${chercher(SITE)}; ${chercher(AUTRE)}`)
    expect(texte.match(/^fini$/gm)).toHaveLength(2)
    expect(cherches).toEqual([`${SITE}:443`])
    expect(texte).toContain(`Kua refused: ${AUTRE}:443.`)
  }, DELAI)
})
