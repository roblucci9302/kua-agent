// kua_change: sans clic, un serveur en arrière-plan tourne dans le bac fermé (M12c-b1), tenu pour de vrai par macOS. Ne
// tourne que sur Mac.
//
// La couture : `background_process` dans la chaîne entière du moteur (decor-session.ts), un faux dossier personnel, de
// vrais serveurs et le vrai bac du système. L'écran entre par la route du moteur, lancé comme le fait l'application.
import { afterAll, beforeAll, describe, expect, test } from "bun:test"
import { execFileSync } from "node:child_process"
import { cpSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from "node:fs"
import path from "node:path"
import type { Tool as AITool } from "ai"
import { Effect } from "effect"
import { configurerModeles } from "../../../kilo-vscode/src/kua/modeles"
import { JETON as JETON_DE_LA_PASSERELLE, lireListe } from "../../../../kua/passerelle/essais/outils.ts"
import { BackgroundProcess } from "@/kilocode/background-process"
import { disposeAllInstances } from "../fixture/fixture"
import { creerMonde, detruireMondes, FAUSSE_CLE, type Monde } from "./decor-bac"
import { clonerNode, poser, SYSTEME } from "./decor-maison"
import { CLIC, dialoguer, scene, type Reponse, type Services } from "./decor-session"
import { cleInvente, dossierJetable, lancerMoteur, servirPasserelle } from "./moteur-kua"

const DELAI = 180_000
const { HOME, KILO_CLIENT, KUA_ESSAI_PAQUETS, PATH } = process.env
const JETON = "ESSAI_JETON"
const VALEUR = "jeton-invente-de-l-utilisateur"
const REGLAGE = "fund=false"
const RAISON = "Il me faut tes réglages npm."
/** Un serveur qui dit ce qu'il a pu lire, puis sert les fichiers du projet. */
const SERVEUR = [
  "import http.server, os",
  "def lire(nom):",
  "  try: print(open(os.path.expanduser(nom)).read(), flush=True)",
  "  except OSError as e: print('refus', nom, e, flush=True)",
  "lire('~/.npmrc')",
  "lire('~/.ssh/id_essai')",
  `print('variable', os.environ.get('${JETON}'), flush=True)`,
  "git = 'refuse'",
  "try: open('.git/essai', 'w').write('x'); git = 'ECRIT'",
  "except OSError as e: print('git refuse', flush=True)",
  "open('temoin', 'w').write(git)",
  "s = http.server.HTTPServer(('127.0.0.1', 0), http.server.SimpleHTTPRequestHandler)",
  "open('port', 'w').write(str(s.server_port))",
  "print('pret', flush=True)",
  "s.serve_forever()",
].join("\n")
/** Comme chokidar : le module est facultatif, et ces variables disent de regarder les fichiers soi-même. */
const SURVEILLANCE = [
  "let natif",
  'try { natif = require("fsevents") } catch {}',
  "const { CHOKIDAR_USEPOLLING, CHOKIDAR_INTERVAL, WATCHPACK_POLLING } = process.env",
  "const sondage = [CHOKIDAR_USEPOLLING, CHOKIDAR_INTERVAL, WATCHPACK_POLLING].filter(Boolean)",
  'console.log(["fsevents " + (natif ? "charge" : "absent") + ", sondage", ...sondage].join(" "))',
].join("\n")
const DEMARRER = { action: "start", command: "exec /usr/bin/python3 serveur.py", ready: { pattern: "pret" } } as const

beforeAll(() => {
  if (process.platform !== "darwin") throw new Error("cet essai prouve le bac de macOS : il ne tourne que sur Mac")
  // Comme lancé par l'application : sans aucun réglage, le bac est allumé.
  process.env.KILO_CLIENT = "vscode"
  process.env[JETON] = VALEUR
})

afterAll(async () => {
  process.env.HOME = HOME
  process.env.PATH = PATH
  if (KILO_CLIENT === undefined) delete process.env.KILO_CLIENT
  else process.env.KILO_CLIENT = KILO_CLIENT
  delete process.env[JETON]
  await BackgroundProcess.shutdown()
  await disposeAllInstances()
  detruireMondes()
})

let rang = 0
const parler = <A, E>(monde: Monde, corps: (fond: AITool) => Effect.Effect<A, E, Services>) =>
  scene(monde, `arriere_reel_${rang++}`, (_bash, _write, fond) => corps(fond))

function idDe(texte: string): string {
  const id = /^(?:id|process id): (bgp\S+)$/m.exec(texte)?.[1]
  if (!id) throw new Error(`aucun processus : ${texte}`)
  return id
}

/** Ce que le serveur du projet répond ; il a écrit son port en partant. */
async function page(projet: string, nom = "lisez.txt") {
  return (await fetch(`http://127.0.0.1:${readFileSync(path.join(projet, "port"), "utf8")}/${nom}`)).text()
}

/** Ce que le journal du serveur rapporte du dossier personnel et des variables ; jamais une clé, ni `.git`. */
function rapporte(monde: { projet: string }, journal: string) {
  // [DEBUG-g1t] mesure provisoire
  const secret = path.join(monde.projet, ".git", "essai")
  const complet = journal.includes("git refuse")
  console.log(`[DEBUG-g1t] ligne ${complet ? "là" : "ABSENTE"} fichier ${existsSync(secret) ? "ECRIT" : "absent"} temoin ${readFileSync(path.join(monde.projet, "temoin"), "utf8")}`)
  if (!complet) {
    console.log("[DEBUG-g1t] recu", JSON.stringify(journal))
    const maison = path.dirname(path.dirname(monde.projet))
    for (const nom of readdirSync(maison, { recursive: true }) as string[]) {
      const fichier = path.join(maison, nom)
      if (nom.endsWith("serveur.py") || !statSync(fichier, { throwIfNoEntry: false })?.isFile() || statSync(fichier).size > 200_000) continue
      const texte = readFileSync(fichier, "latin1")
      if (texte.includes("pret")) console.log("[DEBUG-g1t] fichier", nom, JSON.stringify(texte.slice(0, 3000)))
    }
  }
  expect(journal).toContain("pret")
  expect(journal).toContain("git refuse")
  expect(existsSync(path.join(monde.projet, ".git", "essai"))).toBe(false)
  expect(journal).toContain("refus ~/.ssh/id_essai")
  expect(journal).not.toContain(FAUSSE_CLE)
  return [journal.includes(REGLAGE), journal.includes(VALEUR)]
}

describe("kua arriere-plan ferme reel", () => {
  test("sans clic, un serveur sert ses pages et n'atteint ni les réglages ni les variables ; un clic les ouvre, pour lui seul", async () => {
    const monde = creerMonde()
    writeFileSync(path.join(monde.projet, "serveur.py"), SERVEUR)
    for (const persistent of [false, true])
      await parler(monde, (fond) =>
        Effect.gen(function* () {
          const jouer = Effect.fn(function* (appel: Record<string, unknown>, reponses: readonly Reponse[] = []) {
            rmSync(path.join(monde.projet, "port"), { force: true })
            const { texte, demandes } = yield* dialoguer(fond, appel, () => reponses)
            expect([texte, demandes.length]).toEqual([expect.stringContaining("status: ready"), reponses.length])
            expect(yield* Effect.promise(() => page(monde.projet))).toBe("bonjour\n")
            return { id: idDe(texte), journal: (yield* dialoguer(fond, { action: "logs", id: idDe(texte) })).texte }
          })
          const ferme = yield* jouer({ ...DEMARRER, persistent })
          expect(rapporte(monde, ferme.journal)).toEqual([false, false])
          expect(ferme.journal).toContain("personal_files")
          const relancer = { action: "restart", id: ferme.id }
          const ouvert = yield* jouer({ ...relancer, personal_files: RAISON }, [CLIC])
          expect(rapporte(monde, ouvert.journal)).toEqual([true, true])
          expect(rapporte(monde, (yield* jouer(relancer)).journal)).toEqual([false, false])
          yield* dialoguer(fond, { action: "stop", id: ferme.id })
        }),
      )
  }, DELAI)

  test("`npm run dev`, avec Node rangé chez l'utilisateur, démarre et répond sans clic, sans le module `fsevents`", async () => {
    if (!KUA_ESSAI_PAQUETS) throw new Error("pas pu vérifier : il faut les paquets de kua/surveillance (KUA_ESSAI_PAQUETS)")
    const monde = creerMonde()
    clonerNode(monde, ".nvm/versions/node/v24")
    process.env.PATH = `${path.join(monde.maison, ".nvm/versions/node/v24/bin")}:${SYSTEME}`
    try {
      poser(monde.projet, {
        "package.json": JSON.stringify({ name: "appli", version: "1.0.0", private: true, scripts: { dev: "node serveur.js" } }),
        "node_modules/kua-local/package.json": JSON.stringify({ name: "kua-local", version: "1.0.0", main: "i.js" }),
        "node_modules/kua-local/i.js": 'module.exports = "paquet lu"\n',
        "surveillance.js": SURVEILLANCE,
        "serveur.js": [
          'require("./surveillance.js")',
          'const serveur = require("http").createServer((_, reponse) => reponse.end(require("kua-local")))',
          'serveur.listen(0, "127.0.0.1", () => {',
          '  require("fs").writeFileSync("port", String(serveur.address().port))',
          '  console.log("serveur pret")',
          "})",
          "",
        ].join("\n"),
      })
      cpSync(path.join(KUA_ESSAI_PAQUETS, "node_modules/fsevents"), path.join(monde.projet, "node_modules/fsevents"), {
        recursive: true,
      })
      // Hors du bac, le même programme charge le module et ne regarde rien lui-même : c'est bien le bac qui change cela.
      const dehors = execFileSync("node", ["surveillance.js"], { cwd: monde.projet, encoding: "utf8", env: { PATH: process.env.PATH } })
      if (dehors !== "fsevents charge, sondage\n") throw new Error(`pas pu vérifier : hors du bac, ${dehors}`)
      await parler(monde, (fond) =>
        Effect.gen(function* () {
          const appel = { action: "start", command: "npm run dev", ready: { pattern: "serveur pret" } }
          const lance = yield* dialoguer(fond, appel)
          const id = idDe(lance.texte)
          for (const suite of [undefined, { action: "restart", id }]) {
            const { texte, demandes } = suite ? yield* dialoguer(fond, suite) : lance
            expect([texte, demandes]).toEqual([expect.stringContaining("status: ready"), []])
            expect(yield* Effect.promise(() => page(monde.projet))).toBe("paquet lu")
            expect((yield* dialoguer(fond, { action: "logs", id })).texte).toContain("fsevents absent, sondage 1 500 500\n")
          }
        }),
      )
    } finally {
      process.env.PATH = PATH
    }
  }, DELAI)

  test("l'écran ne relance pas un serveur du bac, même après un redémarrage de Kua ; l'agent, si, et il repart fermé", async () => {
    const passerelle = await servirPasserelle()
    const jetable = await dossierJetable()
    const maison = path.join(jetable.chemin, "maison")
    const projet = path.join(maison, "Projets", "un")
    mkdirSync(projet, { recursive: true })
    execFileSync("git", ["init", "-q", "-b", "principale"], { cwd: projet, stdio: "ignore" })
    poser(maison, { ".npmrc": `${REGLAGE}\n`, ".ssh/id_essai": FAUSSE_CLE })
    poser(projet, { "serveur.py": SERVEUR, "lisez.txt": "bonjour\n" })
    const partir = async () => {
      const moteur = await lancerMoteur({
        maison,
        configuration: configurerModeles(passerelle.adresse, { modeles: await lireListe(passerelle.passerelle) }),
        env: { KILO_CLIENT: "vscode", KUA_PASSERELLE_URL: passerelle.adresse, [JETON]: VALEUR },
      })
      await moteur.remettreJeton(JSON.stringify({ jeton: JETON_DE_LA_PASSERELLE }))
      return moteur
    }
    let moteur = await partir()
    const agir = async (entree: Record<string, unknown>) => {
      passerelle.scene.outil = { nom: "background_process", entree }
      try {
        const session = await moteur.ouvrirSession(projet)
        await (await moteur.demander(projet, session, { modele: cleInvente("qwen") })).text()
      } finally {
        passerelle.scene.outil = undefined
      }
    }
    type Vu = { id: string; pid: number; status: string }
    const seul = async () => {
      const liste = await moteur.lire<Vu[]>("/background-process", projet)
      expect(liste).toHaveLength(1)
      return liste[0]!
    }
    const parLEcran = async (id: string, geste: string) => {
      const reponse = await moteur.appeler(`/background-process/${id}/${geste}`, { projet, methode: "POST" })
      return { code: reponse.status, texte: await reponse.text() }
    }
    const journal = async (id: string) => (await moteur.lire<{ output: string }>(`/background-process/${id}/logs`, projet)).output
    try {
      await agir({ ...DEMARRER, persistent: true })
      const lance = await seul()
      expect(rapporte({ projet }, await journal(lance.id))).toEqual([false, false])
      const refus = { code: 400, texte: expect.stringContaining("Ask the agent") }
      expect(await parLEcran(lance.id, "restart")).toEqual(refus)
      await moteur.arreter()
      moteur = await partir()
      expect((await seul()).pid).toBe(lance.pid)
      expect(await parLEcran(lance.id, "restart")).toEqual(refus)
      expect(await page(projet)).toBe("bonjour\n")
      expect((await seul()).pid).toBe(lance.pid)

      await agir({ action: "restart", id: lance.id })
      const relance = await seul()
      expect([relance.id, relance.pid === lance.pid, relance.status]).toEqual([lance.id, false, "ready"])
      expect(await page(projet)).toBe("bonjour\n")
      expect(rapporte({ projet }, await journal(lance.id))).toEqual([false, false])
      expect((await parLEcran(lance.id, "stop")).code).toBe(200)
    } finally {
      await moteur.arreter()
      passerelle.fermer()
      await jetable.supprimer()
    }
  }, DELAI)
})
