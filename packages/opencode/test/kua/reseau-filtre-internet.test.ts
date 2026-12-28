// kua_change: sans clic, le réseau filtré (M12c-2) devant de vrais sites. Ne tourne que sur Mac, à part des autres essais : le
// seul à joindre internet.
//
// La couture : `bash` dans la chaîne entière du moteur (decor-session.ts), le vrai bac du système et le relais du moteur, sans
// double. Trois réponses : un registre qui ne répond pas non plus hors du bac n'est pas un défaut du filtre, et se dit.
import { afterAll, beforeAll, describe, expect, test } from "bun:test"
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs"
import path from "node:path"
import { disposeAllInstances } from "../fixture/fixture"
import { creerMonde, detruireMondes, type Monde } from "./decor-bac"
import { dialoguer, scene } from "./decor-session"

const DELAI = 120_000
const ATTENTE = 20_000
const { HOME, KILO_CLIENT } = process.env
const OUVERT = { sandbox: { enabled: true, network: "allow" } } as const
const REFUSEES = "Kua refused:"
const PAS_PU = "pas pu vérifier : le registre ne répond pas hors du bac"
/** Un paquet sans dépendance, à sa version et à son empreinte figées. */
const PAQUET = {
  nom: "is-number",
  version: "7.0.0",
  empreinte: "sha512-41Cifkg6e8TylSpdtTpeLVMqvSBEVzTttHvERD741+pnZ8ANv0004MRL43QKPDlK9cGvNp6NZWZUBlbGXYxxng==",
}
const REGISTRE = `https://registry.npmjs.org/${PAQUET.nom}/${PAQUET.version}`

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
  if (!reponse.ok) throw new Error(`${PAS_PU} (code ${reponse.status})`)
}

let rang = 0
/** Une commande sans clic. */
const bash = async (monde: Monde, command: string) =>
  (
    await scene(monde, `reseau_internet_${rang++}`, (outil) => dialoguer(outil, { command, description: "essai" }), {
      reglages: OUVERT,
    })
  ).texte

const lire = (fichier: string, sinon: string) => {
  expect(existsSync(fichier), sinon).toBe(true)
  return readFileSync(fichier, "utf8")
}

describe("kua reseau filtre internet", () => {
  test("un registre muet hors du bac se dit « pas pu vérifier », pas « défaut du filtre »", async () => {
    // Rien n'écoute sur ce port de la machine.
    await expect(joindreDehors("http://127.0.0.1:1/")).rejects.toThrow(PAS_PU)
  }, DELAI)

  test("un paquet npm s'installe sans clic, par le relais, depuis le vrai registre", async () => {
    await joindreDehors(REGISTRE)
    const monde = creerMonde()
    const neuf = path.join(monde.projet, "neuf")
    mkdirSync(neuf)
    writeFileSync(path.join(neuf, "package.json"), '{ "private": true }\n')
    const texte = await bash(
      monde,
      `cd neuf && npm install ${PAQUET.nom}@${PAQUET.version} --ignore-scripts --no-audit --no-fund --fetch-retries=0`,
    )
    expect(texte).not.toContain(REFUSEES)
    expect(JSON.parse(lire(path.join(neuf, "node_modules", PAQUET.nom, "package.json"), texte))).toMatchObject({
      name: PAQUET.nom,
      version: PAQUET.version,
    })
    expect(lire(path.join(neuf, "package-lock.json"), texte)).toContain(PAQUET.empreinte)
  }, DELAI)

  test("un vrai site hors de la liste est refusé et nommé", async () => {
    const texte = await bash(creerMonde(), "/usr/bin/curl -sS -m 20 https://example.com/; true")
    expect(texte).toContain("403")
    expect(texte).toContain(`${REFUSEES} example.com:443.`)
    expect(texte).not.toContain("<html")
  }, DELAI)
})
