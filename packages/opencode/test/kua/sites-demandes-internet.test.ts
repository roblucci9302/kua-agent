// kua_change: les sites nommés accordés à une commande (`network_hosts`, M12c-2), devant de vrais sites. Ne tourne que sur Mac,
// à part des autres essais, avec reseau-filtre-internet.test.ts.
//
// La couture : `bash` dans la chaîne entière du moteur (decor-session.ts), le vrai bac du système et le relais du moteur, sans
// double. Trois réponses : un site qui ne répond pas non plus hors du bac n'est pas un défaut de l'accord, et se dit.
import { afterAll, beforeAll, describe, expect, test } from "bun:test"
import { disposeAllInstances } from "../fixture/fixture"
import { creerMonde, detruireMondes } from "./decor-bac"
import { CLIC, dialoguer, scene } from "./decor-session"

const DELAI = 120_000
const ATTENTE = 20_000
const { HOME, KILO_CLIENT } = process.env
const OUVERT = { sandbox: { enabled: true, network: "allow" } } as const
const PAS_PU = "pas pu vérifier : le site ne répond pas hors du bac"
const SITE = "example.com"
const AUTRE = "example.org"
const PAGE = "Example Domain"

beforeAll(() => {
  if (process.platform !== "darwin") throw new Error("cet essai prouve le bac de macOS : il ne tourne que sur Mac")
  process.env.KILO_CLIENT = "vscode"
})
afterAll(async () => {
  process.env.HOME = HOME
  if (KILO_CLIENT === undefined) delete process.env.KILO_CLIENT
  else process.env.KILO_CLIENT = KILO_CLIENT
  await disposeAllInstances()
  detruireMondes()
})

/** Joint cette adresse depuis l'essai, hors du bac et sans relais. */
async function joindreDehors(adresse: string) {
  const reponse = await fetch(adresse, { signal: AbortSignal.timeout(ATTENTE) }).catch((cause: unknown) => String(cause))
  if (typeof reponse === "string") throw new Error(`${PAS_PU} (${reponse})`)
  if (!reponse.ok || !(await reponse.text()).includes(PAGE)) throw new Error(`${PAS_PU} (code ${reponse.status})`)
}

let rang = 0
const lire = async (site: string, demande: Record<string, string> = {}) =>
  (
    await scene(
      creerMonde(),
      `sites_internet_${rang++}`,
      (outil) =>
        dialoguer(outil, { command: `/usr/bin/curl -sS -m 20 https://${site}/; true`, ...demande }, () =>
          demande.network_hosts ? [CLIC] : [],
        ),
      { reglages: OUVERT },
    )
  ).texte

describe("kua sites demandes internet", () => {
  test("un site muet hors du bac se dit « pas pu vérifier », pas « défaut de l'accord »", async () => {
    // Rien n'écoute sur ce port de la machine.
    await expect(joindreDehors("http://127.0.0.1:1/")).rejects.toThrow(PAS_PU)
  }, DELAI)

  test("un vrai site répond avec l'accord, est refusé sans ; un second reste refusé", async () => {
    await joindreDehors(`https://${SITE}/`)
    expect(await lire(SITE)).toContain(`Kua refused: ${SITE}:443.`)
    const accorde = await lire(SITE, { network_hosts: SITE })
    expect(accorde).toContain(PAGE)
    expect(accorde).not.toContain("Kua refused:")
    const second = await lire(AUTRE, { network_hosts: SITE })
    expect(second).toContain(`Kua refused: ${AUTRE}:443.`)
    expect(second).not.toContain(PAGE)
  }, DELAI)
})
