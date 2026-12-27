// kua_change: une commande ordinaire ne demande plus d'accord (M12c-c), avec le vrai bac de macOS. Ne tourne que sur Mac.
//
// La couture : la chaîne entière du moteur (decor-session.ts), l'agent du vrai `Agent.Service`, un faux dossier personnel et
// le vrai bac du système. Chaque question posée est comptée ; sans autre choix, elle est refusée.
import { afterAll, afterEach, beforeAll, describe, expect, test } from "bun:test"
import { existsSync } from "node:fs"
import path from "node:path"
import { Effect } from "effect"
import { disposeAllInstances } from "../fixture/fixture"
import { agentDuMoteur, reglerLUtilisateur, rendreLaMachine } from "./decor-agent"
import { creerMonde, detruireMondes, type Monde } from "./decor-bac"
import { poser } from "./decor-projet"
import { CLIC, dialoguer, scene, type Options, type Reponse } from "./decor-session"

const DELAI = 180_000
const REFUS: Reponse = { reply: "reject", interactive: true }
/** Lit un réglage du dossier personnel, comme le ferait un script du projet. */
const LIRE = `node -e 'try { console.log(require("fs").readFileSync(process.env.HOME + "/.npmrc", "utf8")) } catch (e) { console.log(e.code) }'`

beforeAll(() => {
  if (process.platform !== "darwin") throw new Error("cet essai prouve le bac de macOS : il ne tourne que sur Mac")
})
afterEach(async () => {
  await disposeAllInstances()
  rendreLaMachine()
  detruireMondes()
})
afterAll(() => disposeAllInstances())

function decor(): Monde {
  const monde = creerMonde()
  reglerLUtilisateur(monde, {})
  // Comme lancé par l'application : sans aucun réglage, le bac est allumé.
  process.env.KILO_CLIENT = "vscode"
  poser(monde.projet, {
    "package.json": { name: "appli", version: "1.0.0", private: true, scripts: { test: "node essai.js" } },
    "essai.js": 'console.log(require("kua-local"))\n',
    "outils/local/package.json": { name: "kua-local", version: "1.0.0", main: "i.js" },
    "outils/local/i.js": 'module.exports = "paquet lu"\n',
  })
  return monde
}

let rang = 0
/** Ces commandes dans une même conversation : ce qu'elles demandent, et ce qu'elles rendent. */
async function jouer(monde: Monde, lignes: readonly string[], reponse = REFUS, options: Options = {}) {
  const agent = await agentDuMoteur(monde)
  return scene(
    monde,
    `sans_carte_reel_${rang++}`,
    (bash) =>
      Effect.forEach(lignes, (command) =>
        dialoguer(bash, { command, description: "essai" }, () => [reponse]).pipe(
          Effect.map(({ demandes, texte }) => ({ demandes: demandes.map(({ permission }) => permission), texte })),
        ),
      ),
    { ...options, agent },
  )
}

describe("kua sans carte reel", () => {
  test("installer un paquet, lancer les essais, lire l'état de git : sans question, dossier personnel fermé", async () => {
    const attendus = [
      ["npm install --offline --install-links ./outils/local", /added 1 package/],
      ["npm test 2>&1 | tail -80; find outils -type f | sort", /paquet lu[^]*outils\/local\/i\.js/],
      ["git status --short && git log --oneline -5 && ls -la && cat package.json", /package\.json[^]*depart/],
      [LIRE, /^EPERM\n$/],
    ] as const
    const rendus = await jouer(decor(), attendus.map(([ligne]) => ligne))
    expect(rendus).toEqual(attendus.map(([, texte]) => ({ demandes: [], texte: expect.stringMatching(texte) })))
  }, DELAI)

  test("effacer : une question ; refusée, le fichier est là ; acceptée d'un clic, il n'y est plus", async () => {
    const monde = decor()
    const cible = path.join(monde.projet, "essai.js")
    const effacer = ["npm --version && rm essai.js"]
    expect((await jouer(monde, effacer))[0]!.demandes).toEqual(["bash"])
    expect(existsSync(cible)).toBe(true)
    expect((await jouer(monde, effacer, CLIC))[0]!.demandes).toEqual(["bash"])
    expect(existsSync(cible)).toBe(false)
  }, DELAI)

  test("le réseau manque pendant une installation : ni question, ni conseil qui accuse la protection", async () => {
    const installer = "npm install --fetch-retries=0 kua-paquet-absent"
    const horsLigne = await jouer(decor(), [`${installer} --registry=http://127.0.0.1:9/`])
    const coupe = await jouer(decor(), [installer], REFUS, { reglages: { sandbox: { network: "deny" } } })
    for (const { demandes, texte } of [...horsLigne, ...coupe]) {
      expect(demandes).toEqual([])
      expect(texte).toContain("npm error")
      expect(texte).not.toContain("personal_files")
    }
  }, DELAI)
})
