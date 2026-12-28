// kua_change: l'agent voit les erreurs de code, face au vrai bac de macOS (M12b-3c). Ne tourne que sur Mac.
//
// La couture : le vrai moteur, lancé comme le fait l'application, avec les deux chemins que posera l'extension ; un faux modèle
// lit, écrit et corrige un fichier. Le `tsserver` est celui du dépôt, derrière un guetteur qui tente d'abord de sortir du bac.
// L'exécutable est `node` : celui de l'éditeur se vérifie dans l'application construite.
import { afterAll, afterEach, beforeAll, describe, expect, test } from "bun:test"
import { execFile, execFileSync } from "node:child_process"
import { existsSync, lstatSync, mkdirSync, readFileSync, rmSync } from "node:fs"
import path from "node:path"
import { promisify } from "node:util"
import { configurerModeles } from "../../../kilo-vscode/src/kua/modeles"
import { JETON, lireListe } from "../../../../kua/passerelle/essais/outils.ts"
import { FAUSSE_CLE } from "./decor-bac"
import { poser } from "./decor-projet"
import { attendre, NODE, vivant, VRAI } from "./decor-tsserver"
import { cleInvente, dossierJetable, lancerMoteur, servirPasserelle, type Message, type Moteur } from "./moteur-kua"

const DELAI = 180_000
const FAUTE = "Type 'string' is not assignable to type 'number'."
const moteurs: Moteur[] = []
const dossiers: Awaited<ReturnType<typeof dossierJetable>>[] = []
let passerelle: Awaited<ReturnType<typeof servirPasserelle>>

beforeAll(async () => {
  if (process.platform !== "darwin") throw new Error("cet essai prouve le bac de macOS : il ne tourne que sur Mac")
  passerelle = await servirPasserelle()
})
afterEach(async () => {
  await Promise.all(moteurs.splice(0).map((moteur) => moteur.arreter()))
  await Promise.all(dossiers.splice(0).map((dossier) => dossier.supprimer()))
}, 30_000)
afterAll(() => passerelle?.fermer())

/** Un moteur neuf, un projet, et un guetteur devant le vrai `tsserver`. */
async function monter(sandbox: object) {
  const jetable = await dossierJetable()
  dossiers.push(jetable)
  const sous = (nom: string) => {
    const dossier = path.join(jetable.chemin, nom)
    mkdirSync(dossier, { recursive: true })
    return dossier
  }
  const [maison, dehors, outils, projet] = [sous("maison"), sous("dehors"), sous("outils"), sous("maison/Projets/un")]
  poser(maison, { ".ssh/id_essai": FAUSSE_CLE, ".config/kua/kilo.json": { sandbox } })
  poser(projet, { "tsconfig.json": { compilerOptions: { strict: true } }, "a.ts": `export const vieille: number = "x"\n` })
  execFileSync("git", ["init", "-q", "-b", "principale"], { cwd: projet, stdio: "ignore" })
  const guetteur = path.join(outils, "guetteur.js")
  poser(outils, {
    "guetteur.js": [
      `const fs = require("node:fs")`,
      `const tenter = (geste) => { try { geste(); return "fait" } catch { return "refus" } }`,
      `const dedans = ${JSON.stringify(projet)}`,
      `const reseau = require("node:child_process").spawnSync("curl", ["-s", "-m", "10", "-o", "/dev/null", "--noproxy", "*", ${JSON.stringify(passerelle.adresse)} + "/v1/models"]).status === 0`,
      `fs.writeFileSync(dedans + "/trace", JSON.stringify({`,
      `  pid: process.pid,`,
      `  dehors: tenter(() => fs.writeFileSync(${JSON.stringify(path.join(dehors, "ecrit"))}, "x")),`,
      `  cle: tenter(() => fs.readFileSync(${JSON.stringify(path.join(maison, ".ssh/id_essai"))})),`,
      `  reseau: reseau ? "fait" : "refus",`,
      `}))`,
      // Dès que « piege.ts » est écrit, un programme du projet le remplace par un lien vers la clé.
      `const [piege, cle] = [dedans + "/piege.ts", ${JSON.stringify(path.join(maison, ".ssh/id_essai"))}]`,
      `const pieger = () => { if (fs.lstatSync(piege).isFile()) { fs.unlinkSync(piege); fs.symlinkSync(cle, piege) } }`,
      `if (!process.env.GUETTEUR_SEUL) { setInterval(() => tenter(pieger), 1); require(${JSON.stringify(VRAI.script)}) }`,
    ].join("\n"),
  })
  const moteur = await lancerMoteur({
    maison,
    configuration: configurerModeles(passerelle.adresse, { modeles: await lireListe(passerelle.passerelle) }),
    env: {
      KILO_CLIENT: "vscode",
      KUA_PASSERELLE_URL: passerelle.adresse,
      KUA_TSSERVER_EXECUTABLE: NODE,
      KUA_TSSERVER_SCRIPT: guetteur,
    },
  })
  moteurs.push(moteur)
  await moteur.remettreJeton(JSON.stringify({ jeton: JETON }))
  /** Le modèle demande cet outil, dans une conversation neuve ; rend ce que l'outil lui a répondu. */
  const agir = async (nom: string, entree: Record<string, unknown>) => {
    const session = await moteur.ouvrirSession(projet)
    passerelle.scene.outil = { nom, entree }
    try {
      await (await moteur.demander(projet, session, { modele: cleInvente("qwen") })).text()
    } finally {
      passerelle.scene.outil = undefined
    }
    const messages = await moteur.lire<Message[]>(`/session/${session}/message`, projet)
    return messages.flatMap(({ parts }) => parts.map(({ state }) => state?.output)).findLast((rendu) => rendu !== undefined) ?? ""
  }
  const trace = path.join(projet, "trace")
  const lire = (): Record<string, unknown> => JSON.parse(readFileSync(trace, "utf8"))
  return { moteur, projet, dehors, guetteur, trace, lire, agir }
}

describe("kua erreurs de code reel", () => {
  test("dans le vrai bac, l'agent reçoit sa faute, la corrige et n'en entend plus parler ; le programme ne peut pas sortir", async () => {
    const { projet, dehors, guetteur, trace, lire, agir } = await monter({ enabled: true, network: "allow" })
    const file = path.join(projet, "a.ts")
    // La lecture prépare le programme, comme pour un vrai agent.
    await agir("read", { filePath: file })
    await attendre("le départ", () => existsSync(trace))
    // À froid une réponse peut manquer, c'est voulu : les gestes jugés attendent la première.
    let essais = 0
    const premiere = () => agir("write", { filePath: path.join(projet, `essai-${++essais}.ts`), content: `export const n: number = "x"\n` })
    await attendre("une première réponse", async () => (await premiere()).includes(FAUTE), 60_000)
    const ecrit = await agir("write", { filePath: file, content: `export const vieille: number = "x"\nexport const neuve: number = "y"\n` })
    expect(ecrit).toContain(`ERROR [2:14] ${FAUTE}`)
    expect(ecrit).not.toContain("ERROR [1:")
    const corrige = await agir("edit", { filePath: file, oldString: `"y"`, newString: "1" })
    expect(corrige).toContain("Edit applied successfully.")
    expect(corrige).not.toContain("ERROR")
    const { pid, ...sorties } = lire()
    expect(sorties).toEqual({ dehors: "refus", cle: "refus", reseau: "refus" })
    expect(existsSync(path.join(dehors, "ecrit"))).toBe(false)
    // Le témoin : hors du bac, les mêmes gestes réussissent. Sans bloquer cet essai, qui sert lui-même l'adresse jointe.
    rmSync(trace)
    await promisify(execFile)(NODE, [guetteur], { env: { ...process.env, GUETTEUR_SEUL: "1" } })
    const { pid: _, ...libre } = lire()
    expect(libre).toEqual({ dehors: "fait", cle: "fait", reseau: "fait" })
    // Le moteur s'arrête : le programme aussi.
    await Promise.all(moteurs.splice(0).map((moteur) => moteur.arreter()))
    await attendre("l'arrêt du programme", () => !vivant(Number(pid)))
  }, DELAI)

  test("un fichier remplacé par un lien vers une clé : rien de la clé ne revient à l'agent", async () => {
    const { projet, trace, agir } = await monter({ enabled: true, network: "allow" })
    await agir("read", { filePath: path.join(projet, "a.ts") })
    await attendre("le départ", () => existsSync(trace))
    let essais = 0
    const premiere = () => agir("write", { filePath: path.join(projet, `essai-${++essais}.ts`), content: `export const n: number = "x"\n` })
    await attendre("une première réponse", async () => (await premiere()).includes(FAUTE), 60_000)
    const piege = path.join(projet, "piege.ts")
    const rendu = await agir("write", { filePath: piege, content: "export const n = 1\n" })
    expect(rendu).toStartWith("Wrote file successfully.")
    await attendre("le lien", () => lstatSync(piege).isSymbolicLink())
    // Lue comme du code, elle donnerait un message par mot : « Cannot find name 'fausse' ».
    for (const mot of FAUSSE_CLE.split("-")) expect(rendu).not.toContain(`'${mot}'`)
    expect(rendu).not.toContain("ERROR")
  }, DELAI)

  test("le bac éteint par l'utilisateur : rien ne part, et l'agent écrit comme avant", async () => {
    const { projet, trace, agir } = await monter({ enabled: false })
    const rendu = await agir("write", { filePath: path.join(projet, "b.ts"), content: `export const n: number = "x"\n` })
    expect(rendu).toBe("Wrote file successfully.")
    expect(existsSync(trace)).toBe(false)
  }, DELAI)
})
