// kua_change: un programme qui surveille un dossier, dans le vrai bac de macOS. Ne tourne que sur le Mac de GitHub.
//
// La couture : le texte et les variables que le moteur donne au bac d'une commande acceptée d'un clic (ordinaire) et à
// celui d'une commande que personne n'a acceptée (fermé). Les programmes sont vrais ; le workflow les installe d'abord
// (kua/surveillance/) et aucun essai ne joint un site.
// Chaque chose est d'abord jouée hors du bac : muette là aussi, l'essai n'a rien pu vérifier.
import { afterAll, afterEach, beforeAll, describe, expect, test } from "bun:test"
import { execFileSync, spawn } from "node:child_process"
import { mkdirSync, realpathSync, writeFileSync } from "node:fs"
import path from "node:path"
import { Effect } from "effect"
import { confine } from "@kilocode/sandbox"
import { fermerLaMaison } from "@/kua/bac"
import { applique, creerMonde, detruireMondes, profilDe, type Monde } from "./decor-bac"

const DELAI = 180_000
/** Au-delà, un fait attendu ne viendra plus. */
const LIMITE = 60_000
/** Le temps laissé à un changement pour être vu avant d'en faire un autre : l'observateur peut n'être pas encore en route. */
const ENTRE_DEUX = 1500
const BACS = ["ordinaire", "ferme"] as const
type Bac = (typeof BACS)[number]
type Lieu = "hors" | Bac
const { KILO_CLIENT, KUA_ESSAI_PAQUETS } = process.env
const NODE = Bun.which("node")

const PROGRAMMES = {
  // Demande les changements au service du système, sans repli.
  "service.cjs": `const dire = (mot) => console.log(mot)
require("@parcel/watcher")
  .subscribe(process.argv[2], (e, vus) => (e ? dire("ERREUR " + e.message) : vus.forEach((x) => dire("VU " + x.path))))
  .then(() => dire("PRET"), (e) => dire("ERREUR " + e.message))
setInterval(() => {}, 1000)
`,
  "chokidar.cjs": `import("chokidar").then(({ watch }) => watch(process.argv[2], { ignoreInitial: true })
  .on("all", (_, chemin) => console.log("VU " + chemin)).on("error", (e) => console.log("ERREUR " + e.message)))
`,
  // L'observateur de webpack et de `next dev --webpack`.
  "watchpack.cjs": `const observateur = new (require("watchpack"))({ aggregateTimeout: 20 })
observateur.on("change", (chemin) => console.log("VU " + chemin))
observateur.watch({ files: [], directories: [process.argv[2]], startTime: Date.now() })
setInterval(() => {}, 1000)
`,
  // Comme chokidar 3 et Vite : le module est facultatif.
  "module.cjs": `let natif
try { natif = require("fsevents") } catch {}
console.log(natif ? "CHARGE" : "ABSENT")
console.log("LU " + (require("fs").readFileSync(require.resolve("fsevents/fsevents.node")).length > 0))
`,
}

interface Programme {
  sortie: string
  code: number | null | undefined
}

const arrets: Array<() => void> = []

beforeAll(() => {
  if (process.platform !== "darwin" || !KUA_ESSAI_PAQUETS || !NODE)
    throw new Error("pas pu vérifier : il faut un Mac, Node et les paquets de kua/surveillance (KUA_ESSAI_PAQUETS)")
  process.env.KILO_CLIENT = "vscode"
})

afterEach(() => {
  for (const arreter of arrets.splice(0)) arreter()
})

afterAll(() => {
  if (KILO_CLIENT === undefined) delete process.env.KILO_CLIENT
  else process.env.KILO_CLIENT = KILO_CLIENT
  detruireMondes()
})

async function attendre(fait: () => boolean, limite = LIMITE) {
  for (const fin = Date.now() + limite; Date.now() < fin; await Bun.sleep(20)) if (fait()) return true
  return fait()
}

/** Refait le geste, à neuf à chaque fois, jusqu'à ce qu'il soit vu ; faux s'il ne l'est jamais. */
async function jusquaVu(geste: (rang: number) => unknown, vu: (rang: number) => boolean, essais = 10) {
  for (let rang = 1; rang <= essais; rang++) {
    await geste(rang)
    if (await attendre(() => vu(rang), ENTRE_DEUX)) return true
  }
  return false
}

function exiger(vu: boolean, quoi: string) {
  if (!vu) throw new Error(`pas pu vérifier : ${quoi}`)
}

function poser(dossier: string, fichiers: Record<string, string>) {
  mkdirSync(dossier, { recursive: true })
  for (const [nom, contenu] of Object.entries(fichiers)) writeFileSync(path.join(dossier, nom), contenu)
}

/** Un projet dans le faux dossier personnel, comme chez un utilisateur, avec ses paquets installés. */
function appli() {
  const monde = creerMonde({ projet: "maison/projet" })
  execFileSync("/bin/cp", ["-Rc", path.join(KUA_ESSAI_PAQUETS!, "node_modules"), monde.projet])
  poser(monde.projet, PROGRAMMES)
  return monde
}

async function preparer(monde: Monde, lieu: Lieu, command: string, args: string[]) {
  const lancement = { command, args, cwd: monde.projet, environment: { ...process.env, HOME: monde.maison } }
  if (lieu === "hors") return lancement
  const bac = lieu === "ordinaire" ? profilDe(monde) : fermerLaMaison(profilDe(monde), monde.projet, [])
  return Effect.runPromise(Effect.scoped(confine(await applique(bac), lancement)))
}

async function lancer(monde: Monde, lieu: Lieu, commande: string, args: string[]) {
  const { command, args: suite, environment } = await preparer(monde, lieu, commande, args)
  const enfant = spawn(command, [...suite], {
    cwd: monde.projet,
    env: { ...environment },
    detached: true,
    stdio: ["ignore", "pipe", "pipe"],
  })
  const programme: Programme = { sortie: "", code: undefined }
  for (const flux of [enfant.stdout, enfant.stderr]) flux.on("data", (morceau) => (programme.sortie += String(morceau)))
  enfant.on("error", (e) => (programme.sortie += e.message))
  enfant.on("close", (code) => (programme.code = code))
  arrets.push(() => {
    try {
      if (enfant.pid) process.kill(-enfant.pid, "SIGKILL")
    } catch {
      // déjà parti
    }
  })
  return programme
}

const node = (monde: Monde, lieu: Lieu, ...args: string[]) => lancer(monde, lieu, realpathSync(NODE!), args)

/** Les deux mains qui changent un fichier du projet : l'éditeur, hors du bac, et une commande, dans le bac observé. */
const MAINS = {
  editeur: async (monde: Monde, _: Lieu, nom: string, contenu: string) => writeFileSync(path.join(monde.projet, nom), contenu),
  commande: async (monde: Monde, lieu: Lieu, nom: string, contenu: string) => {
    const ecrit = await lancer(monde, lieu, "/bin/sh", ["-c", 'printf %s "$1" > "$2"', "sh", contenu, nom])
    await attendre(() => ecrit.code !== undefined)
    exiger(ecrit.code === 0, `la commande n'a pas écrit : ${ecrit.sortie}`)
  },
}

/** Un vrai site Vite, une page reliée à lui, et le nombre de rechargements qu'elle a reçus. */
async function site(monde: Monde, lieu: Lieu) {
  poser(monde.projet, { "index.html": '<script type="module" src="/main.js"></script>', "main.js": "console.log(0)" })
  const serveur = await node(monde, lieu, "node_modules/vite/bin/vite.js", "--host", "127.0.0.1", "--port", "0")
  // Vite écrit son adresse en couleurs.
  const adresse = () => /http:\/\/127\.0\.0\.1:\d+/.exec(Bun.stripANSI(serveur.sortie))?.[0]
  await attendre(() => !!adresse() || serveur.code !== undefined)
  const url = adresse()
  if (!url) throw new Error(`Vite n'a pas démarré (${lieu}) : ${serveur.sortie}`)
  const lire = (nom: string) => fetch(url + nom, { signal: AbortSignal.timeout(LIMITE) }).then((r) => r.text())
  // Comme un navigateur : sans module déjà chargé, Vite n'a rien à recharger.
  await lire("/")
  await lire("/main.js")
  const jeton = /wsToken = "([^"]+)"/.exec(await lire("/@vite/client"))?.[1]
  const recus: string[] = []
  const liaison = new WebSocket(`${url.replace("http", "ws")}/?token=${jeton}`, "vite-hmr")
  liaison.onmessage = (message) => recus.push(JSON.parse(String(message.data)).type)
  arrets.push(() => liaison.close())
  exiger(await attendre(() => recus.includes("connected")), "la page n'a pas pu se relier à Vite")
  return { lire, compter: () => recus.filter((type) => type === "full-reload" || type === "update").length }
}

describe("kua surveillance reel", () => {
  test("un site Vite, `fsevents` installé, se recharge quand l'éditeur ou une commande change un fichier", async () => {
    for (const lieu of ["hors", ...BACS] as const) {
      const monde = appli()
      const { lire, compter } = await site(monde, lieu)
      for (const [main, ecrire] of Object.entries(MAINS)) {
        const avant = compter()
        const vu = await jusquaVu((rang) => ecrire(monde, lieu, "main.js", `console.log("${main}-${rang}")`), () => compter() > avant)
        if (lieu === "hors") exiger(vu, "même hors du bac, Vite n'a rien vu")
        expect([lieu, main, vu]).toEqual([lieu, main, true])
        expect([lieu, main, await lire("/main.js")]).toEqual([lieu, main, expect.stringContaining(`${main}-`)])
      }
    }
  }, DELAI)

  test("chokidar et watchpack (webpack) voient les mêmes changements", async () => {
    const monde = appli()
    // Un dossier à part : les paquets installés ne sont pas à surveiller.
    const source = path.join(monde.projet, "src")
    mkdirSync(source)
    for (const observateur of ["chokidar.cjs", "watchpack.cjs"]) {
      for (const lieu of ["hors", ...BACS] as const) {
        const programme = await node(monde, lieu, observateur, source)
        for (const [main, ecrire] of Object.entries(MAINS)) {
          const nom = (rang: number) => path.join("src", `${observateur}-${lieu}-${main}-${rang}.txt`)
          // Vu pendant un tour suivant, il est vu : une machine lente n'est pas un défaut.
          const deja = (rang: number): boolean => rang > 0 && (programme.sortie.includes(nom(rang)) || deja(rang - 1))
          const vu = await jusquaVu((rang) => ecrire(monde, lieu, nom(rang), "x"), deja)
          if (lieu === "hors") exiger(vu, `même hors du bac, ${observateur} n'a rien vu`)
          expect([observateur, lieu, main, vu]).toEqual([observateur, lieu, main, true])
        }
      }
    }
  }, DELAI)

  test("le service du système reste refusé : aucun nom d'un dossier fermé ne sort", async () => {
    const monde = appli()
    const temoin = await node(monde, "hors", "service.cjs", monde.racine)
    const refuses: Array<readonly [Bac, Programme]> = []
    for (const bac of BACS) refuses.push([bac, await node(monde, bac, "service.cjs", monde.racine)])
    for (const [bac, observateur] of refuses) {
      await attendre(() => observateur.sortie.includes("\n") || observateur.code !== undefined)
      expect([bac, observateur.sortie]).toEqual([bac, expect.stringMatching(/^ERREUR .*FSEvents/)])
    }
    for (const dossier of [".ssh", "Library/Keychains", "Documents"]) {
      const nom = (rang: number) => `ferme-${path.basename(dossier)}-${rang}`
      const vu = await jusquaVu(
        (rang) => poser(path.join(monde.maison, dossier), { [nom(rang)]: "x" }),
        (rang) => temoin.sortie.includes(nom(rang)),
      )
      exiger(vu, `même hors du bac, le service n'annonce rien de ${dossier}`)
    }
    for (const [bac, observateur] of refuses) expect([bac, observateur.sortie.includes("ferme-")]).toEqual([bac, false])
  }, DELAI)

  test("un programme qui demande le module `fsevents` tourne sans lui, et le fichier se lit toujours", async () => {
    const monde = appli()
    for (const lieu of ["hors", ...BACS] as const) {
      const programme = await node(monde, lieu, "module.cjs")
      await attendre(() => programme.code !== undefined)
      const { code, sortie } = programme
      if (lieu === "hors") exiger(code === 0 && sortie === "CHARGE\nLU true\n", `le module ne se charge pas ici : ${sortie}`)
      else expect([lieu, code, sortie]).toEqual([lieu, 0, "ABSENT\nLU true\n"])
    }
  }, DELAI)

  test("un témoin hors du bac qui ne voit rien se dit « pas pu vérifier »", async () => {
    const monde = appli()
    const ailleurs = await node(monde, "hors", "service.cjs", monde.dehors)
    exiger(await attendre(() => ailleurs.sortie.includes("PRET")), "le témoin n'a pas démarré")
    const vu = await jusquaVu((rang) => poser(monde.projet, { [`muet-${rang}`]: "x" }), () => ailleurs.sortie.includes("VU"), 2)
    expect(() => exiger(vu, "le témoin est muet")).toThrow("pas pu vérifier")
  }, DELAI)
})
