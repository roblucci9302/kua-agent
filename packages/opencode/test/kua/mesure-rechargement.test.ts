// Mesure provisoire, jamais fusionnee : dans le bac de macOS, la surveillance des fichiers voit-elle encore les changements ?
// Le profil est celui du moteur (ordinaire : `profile` ; ferme : `fermerLaMaison`), applique par `confine`. Les « essais » ne
// jugent rien : ils ecrivent une ligne « RES|... » par case. Une regle n'est rouverte qu'ici, au bout du texte du profil.
import { test } from "bun:test"
import { spawn, execFileSync, type ChildProcess } from "node:child_process"
import { appendFileSync, copyFileSync, mkdirSync, realpathSync, rmSync, writeFileSync } from "node:fs"
import path from "node:path"
import { Effect } from "effect"
import { confine, type Profile } from "@kilocode/sandbox"
import { fermerLaMaison } from "@/kua/bac"
import { applique, creerMonde, detruireMondes, profilDe, type Monde } from "./decor-bac"

const GABARIT = process.env.KUA_MESURE_GABARIT!
const NODE = realpathSync(Bun.which("node")!)
const BUN = realpathSync(process.execPath)
const PATH = [path.dirname(NODE), path.dirname(BUN), "/usr/bin:/bin:/usr/sbin:/sbin"].join(":")

interface Env {
  readonly nom: string
  readonly sorte: "hors" | "ordinaire" | "ferme"
  readonly regles: readonly string[]
}

/** 1 : `fs.watch` et Vite, pour repondre vite. 2 : tout le reste. */
const ETAPE = process.env.KUA_MESURE_ETAPE ?? "1"
const bacs = new Map<string, Promise<Profile>>()
/** Le bac de ce monde-ci : celui du moteur, ordinaire ou ferme. */
function bacDe(sorte: Env["sorte"], m: Monde) {
  const cle = `${sorte} ${m.projet}`
  const connu = bacs.get(cle) ?? applique(sorte === "ordinaire" ? profilDe(m) : fermerLaMaison(profilDe(m), m.projet, []))
  bacs.set(cle, connu)
  return connu
}
interface Ligne {
  t: number
  type?: string
  chemin?: string
  erreur?: string
  pret?: boolean
  rate?: boolean
  fait?: boolean
}

const resultats: string[] = []
function noter(env: string, sujet: string, geste: string, source: string, rendu: string) {
  const ligne = `RES|${env}|${sujet}|${geste}|${source}|${rendu}`
  resultats.push(ligne)
  console.log(ligne)
}

async function lancement(env: Env, monde: Monde, commande: string, args: string[]) {
  const environment = { ...process.env, PATH, HOME: monde.maison }
  if (env.sorte === "hors") return { command: commande, args, env: environment }
  const bac = await bacDe(env.sorte, monde)
  const rendu = await Effect.runPromise(
    Effect.scoped(confine(bac, { command: commande, args, cwd: monde.projet, environment })),
  )
  const texte = [...rendu.args]
  if (texte[0] !== "-p") throw new Error("le texte du profil n'est plus ou on l'attend")
  texte[1] = [texte[1], ...env.regles].join("\n")
  return { command: rendu.command, args: texte, env: { ...rendu.environment } as Record<string, string> }
}

interface Programme {
  readonly enfant: ChildProcess
  sortie: string
  readonly lignes: Ligne[]
  fini: boolean
  arreter(): void
}

const vivants = new Set<Programme>()

async function demarrer(env: Env, monde: Monde, commande: string, args: string[], cwd = monde.projet) {
  const l = await lancement(env, monde, commande, args)
  const enfant = spawn(l.command, [...l.args], { cwd, env: l.env, detached: true, stdio: ["ignore", "pipe", "pipe"] })
  let reste = ""
  const programme: Programme = {
    enfant,
    sortie: "",
    lignes: [],
    fini: false,
    arreter() {
      vivants.delete(programme)
      try {
        process.kill(-enfant.pid!, "SIGKILL")
      } catch {
        // deja parti
      }
    },
  }
  enfant.stdout!.on("data", (morceau) => {
    programme.sortie += String(morceau)
    const lignes = (reste + String(morceau)).split("\n")
    reste = lignes.pop()!
    for (const ligne of lignes) if (ligne.startsWith("{")) programme.lignes.push(JSON.parse(ligne))
  })
  enfant.stderr!.on("data", (morceau) => (programme.sortie += String(morceau)))
  enfant.on("close", () => (programme.fini = true))
  vivants.add(programme)
  return programme
}

/** Attend un fait ; la limite ne sert qu'a conclure qu'il n'arrivera pas. */
async function attendre<T>(fait: () => T | undefined | false, limite: number): Promise<T | undefined> {
  const fin = Date.now() + limite
  for (;;) {
    const trouve = fait()
    if (trouve) return trouve
    if (Date.now() > fin) return undefined
    await Bun.sleep(10)
  }
}

type Source = "dehors" | "dedans"
type Geste = "modifier" | "creer" | "renommer" | "supprimer"
const GESTES: readonly Geste[] = ["modifier", "creer", "renommer", "supprimer"]

/** Fait le geste, de l'exterieur (ce processus, comme l'editeur) ou par une commande dans le meme bac. */
async function agir(env: Env, monde: Monde, source: Source, geste: Geste, cible: string, autre: string) {
  const acteur: Env = source === "dehors" ? { nom: "hors", sorte: "hors", regles: [] } : env
  const p = await demarrer(acteur, monde, NODE, [path.join(monde.projet, "sonde.cjs"), geste, cible, autre])
  await attendre(() => p.fini, 15_000)
  p.arreter()
  const fait = p.lignes.find((l) => l.fait)
  return fait ? { t: fait.t } : { erreur: p.lignes.find((l) => l.erreur)?.erreur ?? p.sortie.slice(0, 200) }
}

function monde(): Monde {
  // Le projet est dans le faux dossier personnel, comme chez un utilisateur.
  const m = creerMonde({ projet: "maison/projet" })
  execFileSync("/bin/cp", ["-Rc", path.join(GABARIT, "node_modules"), path.join(m.projet, "node_modules")])
  copyFileSync(path.join(import.meta.dir, "../../../../kua/mesure-rechargement/sonde.cjs"), path.join(m.projet, "sonde.cjs"))
  writeFileSync(path.join(m.projet, "package.json"), JSON.stringify({ name: "appli", private: true, type: "module", scripts: { dev: "vite" } }))
  return m
}

let rang = 0
/** Un observateur de dossier : un temoin d'abord (qu'il est en route), puis les quatre gestes, chacun sur des fichiers neufs. */
async function dossier(env: Env, m: Monde, sujet: string, source: Source) {
  const zone = path.join(m.projet, `zone-${rang++}`)
  const sous = path.join(zone, "sous")
  mkdirSync(sous, { recursive: true })
  for (const geste of GESTES)
    if (geste !== "creer") for (let i = 0; i < 3; i++) writeFileSync(path.join(sous, `${geste}-${i}.txt`), "depart\n")
  const p = await demarrer(env, m, NODE, [path.join(m.projet, "sonde.cjs"), sujet, zone])
  await attendre(() => p.lignes.some((l) => l.pret) || p.fini, 20_000)
  const sentinelle = path.join(sous, "sentinelle.txt")
  for (let i = 0; i < 20; i++) {
    appendFileSync(sentinelle, "x\n")
    if (await attendre(() => p.lignes.some((l) => l.chemin === sentinelle), 300)) break
  }
  for (const geste of GESTES) {
    let rendu = "muet (3 essais de 3 s)"
    for (let i = 0; i < 3; i++) {
      const cible = path.join(sous, `${geste}-${i}.txt`)
      const autre = path.join(sous, `renomme-${i}.txt`)
      const avant = p.lignes.length
      const acte = await agir(env, m, source, geste, cible, autre)
      if (acte.t === undefined) {
        rendu = `pas pu verifier : geste refuse (${acte.erreur})`
        break
      }
      const trouve = await attendre(
        () => p.lignes.slice(avant).find((l) => l.chemin === cible || (geste === "renommer" && l.chemin === autre)),
        3000,
      )
      if (trouve) {
        rendu = `vu ${Math.max(0, trouve.t - acte.t)} ms (${trouve.type}${i ? `, essai ${i + 1}` : ""})`
        break
      }
    }
    const erreur = p.lignes.find((l) => l.erreur)?.erreur ?? (p.fini ? p.sortie.slice(-300) : "")
    noter(env.nom, sujet, geste, source, erreur && !rendu.startsWith("vu") ? `${rendu} ; erreur : ${erreur.replaceAll("\n", " ")}` : rendu)
  }
  p.arreter()
}

/** Un observateur d'un seul fichier : un fichier et un programme par geste. */
async function fichier(env: Env, m: Monde, sujet: "fsun" | "sondage", source: Source) {
  for (const geste of GESTES) {
    if (sujet === "fsun" && geste === "creer") continue
    const cible = path.join(m.projet, `seul-${rang++}.txt`)
    if (geste !== "creer") writeFileSync(cible, "depart\n")
    const p = await demarrer(env, m, NODE, [path.join(m.projet, "sonde.cjs"), sujet, cible])
    await attendre(() => p.lignes.some((l) => l.pret) || p.fini, 20_000)
    const acte = await agir(env, m, source, geste, cible, `${cible}.neuf`)
    let rendu = `pas pu verifier : geste refuse (${acte.erreur})`
    if (acte.t !== undefined) {
      const trouve = await attendre(() => p.lignes.find((l) => l.chemin !== undefined), 8000)
      const erreur = p.lignes.find((l) => l.erreur)?.erreur
      rendu = trouve ? `vu ${Math.max(0, trouve.t - acte.t)} ms (${trouve.type})` : `muet (8 s)${erreur ? ` ; erreur : ${erreur}` : ""}`
    }
    noter(env.nom, sujet, geste, source, rendu)
    p.arreter()
  }
}

let port = 5300
async function vite(env: Env, source: Source, geste: "modifier" | "creer" = "modifier", natif = false) {
  const m = monde()
  const sujet = natif ? "vite avec fsevents" : "vite sans fsevents"
  if (!natif) rmSync(path.join(m.projet, "node_modules", "fsevents"), { recursive: true, force: true })
  mkdirSync(path.join(m.projet, "pages"))
  writeFileSync(path.join(m.projet, "pages", "p0.js"), "export default 0\n")
  const contenu = (i: number) => `console.log("valeur-${i}", Object.keys(import.meta.glob("./pages/*.js")))\n`
  writeFileSync(path.join(m.projet, "index.html"), '<!doctype html><script type="module" src="/main.js"></script>\n')
  writeFileSync(path.join(m.projet, "main.js"), contenu(0))
  const ici = port++
  const url = `http://127.0.0.1:${ici}`
  const npm = path.join(path.dirname(NODE), "npm")
  const p = await demarrer(env, m, npm, ["run", "dev", "--", "--host", "127.0.0.1", "--port", String(ici), "--strictPort"])
  const lire = (chemin: string) => fetch(url + chemin, { signal: AbortSignal.timeout(5000) }).then((r) => r.text())
  let page: string | undefined
  for (const fin = Date.now() + 60_000; !page && !p.fini && Date.now() < fin; await Bun.sleep(200))
    page = await lire("/").catch(() => undefined)
  if (!page) {
    noter(env.nom, "vite", "demarrer", source, `pas pu verifier : ${p.sortie.slice(-600).replaceAll("\n", " ")}`)
    return p.arreter()
  }
  await lire("/main.js")
  const jeton = /wsToken = "([^"]+)"/.exec(await lire("/@vite/client"))?.[1]
  const messages: { t: number; type: string }[] = []
  const ws = new WebSocket(`ws://127.0.0.1:${ici}/${jeton ? `?token=${jeton}` : ""}`, "vite-hmr")
  ws.onmessage = (e) => messages.push({ t: Date.now(), type: JSON.parse(String(e.data)).type })
  if (!(await attendre(() => messages.some((x) => x.type === "connected"), 15_000))) {
    noter(env.nom, "vite", "websocket", source, "pas pu verifier : pas de connexion")
    ws.close()
    return p.arreter()
  }
  let rendu = "muet (4 essais de 3 s)"
  let valeur = 0
  for (let i = 1; i <= 4; i++) {
    valeur = i
    const avant = messages.length
    const t = Date.now()
    const [fichierEcrit, texte] = geste === "creer" ? [`pages/neuf-${i}.js`, "export default 1\n"] : ["main.js", contenu(i)]
    if (source === "dehors") writeFileSync(path.join(m.projet, fichierEcrit), texte)
    else {
      const a = await demarrer(env, m, NODE, ["-e", `require("fs").writeFileSync(${JSON.stringify(fichierEcrit)}, ${JSON.stringify(texte)})`])
      await attendre(() => a.fini, 15_000)
      a.arreter()
    }
    const trouve = await attendre(() => messages.slice(avant).find((x) => x.type === "update" || x.type === "full-reload"), 3000)
    if (trouve) {
      // « dedans » : le delai compte le demarrage de la commande qui ecrit.
      rendu = `vu ${trouve.t - t} ms (${trouve.type}${i > 1 ? `, essai ${i}` : ""})`
      break
    }
  }
  const module = await lire("/main.js").catch(() => "")
  const attendu = geste === "creer" ? `neuf-${valeur}` : `valeur-${valeur}`
  noter(env.nom, sujet, geste, source, `${rendu} ; module servi ${module.includes(attendu) ? "a jour" : "perime"}`)
  ws.close()
  p.arreter()
}

const SURVEILLANTS = [
  { nom: "node --watch", args: () => [NODE, "--watch", "run.mjs"], pret: /VAL 0/, vu: (i: number) => new RegExp(`VAL ${i}`) },
  { nom: "bun --watch", args: () => [BUN, "--watch", "run.mjs"], pret: /VAL 0/, vu: (i: number) => new RegExp(`VAL ${i}`) },
  ...["typescript", "typescript5"].map((paquet) => ({
    nom: `tsc --watch (${paquet})`,
    args: () => [NODE, `node_modules/${paquet}/bin/tsc`, "--watch", "--preserveWatchOutput", "-p", "."],
    pret: /Watching for file changes/,
    vu: (_: number) => /File change detected/,
  })),
]

async function surveillant(env: Env, s: (typeof SURVEILLANTS)[number], source: Source) {
  const m = monde()
  writeFileSync(path.join(m.projet, "dep.mjs"), "export const v = 0\n")
  writeFileSync(path.join(m.projet, "run.mjs"), 'import { v } from "./dep.mjs"\nconsole.log("VAL " + v)\n')
  mkdirSync(path.join(m.projet, "src"))
  writeFileSync(path.join(m.projet, "src", "a.ts"), "export const v: number = 0\n")
  writeFileSync(path.join(m.projet, "tsconfig.json"), JSON.stringify({ compilerOptions: { outDir: "out", rootDir: "src", types: [] }, include: ["src"] }))
  const cible = s.nom.startsWith("tsc") ? "src/a.ts" : "dep.mjs"
  const [commande, ...args] = s.args()
  const p = await demarrer(env, m, commande!, args)
  if (!(await attendre(() => s.pret.test(p.sortie), 60_000))) {
    noter(env.nom, s.nom, "demarrer", source, `pas pu verifier : ${p.sortie.slice(-400).replaceAll("\n", " ")}`)
    return p.arreter()
  }
  let rendu = "muet (4 essais de 3 s)"
  for (let i = 1; i <= 4; i++) {
    const avant = p.sortie.length
    const texte = s.nom.startsWith("tsc") ? `export const v: number = ${i}\n` : `export const v = ${i}\n`
    const t = Date.now()
    if (source === "dehors") writeFileSync(path.join(m.projet, cible), texte)
    else {
      const a = await demarrer(env, m, NODE, ["-e", `require("fs").writeFileSync(${JSON.stringify(cible)}, ${JSON.stringify(texte)})`])
      await attendre(() => a.fini, 15_000)
      a.arreter()
    }
    if (await attendre(() => s.vu(i).test(p.sortie.slice(avant)), 3000)) {
      rendu = `vu ${Date.now() - t} ms${i > 1 ? ` (essai ${i})` : ""}`
      break
    }
  }
  noter(env.nom, s.nom, "modifier", source, rendu)
  p.arreter()
}

/** Ce qu'un observateur apprend d'un dossier que la commande ne lit pas : le nom d'un fichier invente, pose apres coup. */
async function voisinage(env: Env, m: Monde) {
  const prive = path.join(m.maison, "Documents")
  mkdirSync(prive, { recursive: true })
  const lieux = [
    ["dossier personnel hors projet", m.maison],
    ["dossier hors du bac", m.dehors],
    // Observe un dossier lisible qui contient le dossier ferme : le fichier est pose dans le dossier ferme.
    ["parent lisible du dossier personnel", m.racine],
    // Le meme parent, le fichier pose dans un dossier de cles : ferme aussi dans le bac ordinaire.
    ["parent, fichier dans un dossier de cles", m.racine],
  ] as const
  for (const [lieu, cible] of lieux) {
    for (const sujet of ["fsrec", "parcel", "fsevents"]) {
      const p = await demarrer(env, m, NODE, [path.join(m.projet, "sonde.cjs"), sujet, cible])
      await attendre(() => p.lignes.some((l) => l.pret) || p.fini, 20_000)
      const nom = `nom-invente-${rang++}.txt`
      const place = path.join(cible === m.dehors ? cible : lieu.includes("cles") ? path.join(m.maison, ".ssh") : prive, nom)
      let vu = false
      for (let i = 0; i < 6 && !vu; i++) {
        writeFileSync(place, `contenu-invente-${i}\n`)
        vu = !!(await attendre(() => p.lignes.some((l) => l.chemin?.endsWith(nom)), 500))
      }
      // Temoin du meme observateur : un fichier pose dans un dossier lisible sous lui. Sans lui, « non vu » ne dit rien.
      if (cible === m.racine) {
        const temoin = `temoin-${rang++}.txt`
        let arrive = false
        for (let i = 0; i < 6 && !arrive; i++) {
          writeFileSync(path.join(m.dehors, temoin), `${i}\n`)
          arrive = !!(await attendre(() => p.lignes.some((l) => l.chemin?.endsWith(temoin)), 500))
        }
        console.log(`TEMOIN|${env.nom}|voisinage ${sujet}|${lieu}|${arrive ? "vu" : "non vu"}`)
      }
      const lecture = await demarrer(env, m, "/bin/cat", [place])
      await attendre(() => lecture.fini, 10_000)
      noter(env.nom, `voisinage ${sujet}`, lieu, "dehors", `nom ${vu ? "VU" : "non vu"} ; contenu ${lecture.enfant.exitCode === 0 ? "lisible" : "ferme"}`)
      const erreur = p.lignes.find((l) => l.erreur)?.erreur
      if (erreur) console.log(`ERREUR|${env.nom}|voisinage ${sujet}|${lieu}|${erreur}`)
      lecture.arreter()
      p.arreter()
    }
  }
}

/** Les refus que le noyau a journalises depuis `debut`, sans les chemins ni les numeros. */
function refus(env: string, debut: number) {
  const secondes = Math.ceil((Date.now() - debut) / 1000) + 2
  const journal = execFileSync("/usr/bin/log", ["show", "--last", `${secondes}s`, "--style", "compact", "--predicate", 'eventMessage CONTAINS "deny("'], { maxBuffer: 256 * 1024 * 1024 }).toString()
  const comptes = new Map<string, number>()
  for (const [, programme, reste] of journal.matchAll(/Sandbox: ([^(\n]+)\(\d+\) deny\(\d+\) ([^\n]+)/g)) {
    if (!/node|bun|tsc|esbuild|npm|cat|MainThread|WATCH|vite/i.test(programme!)) continue
    const cle = `${programme} : ${reste!.replace(/\/(private\/)?var\/folders\/\S+/g, "<temporaire>")}`
    comptes.set(cle, (comptes.get(cle) ?? 0) + 1)
  }
  for (const [cle, n] of [...comptes].sort((a, b) => b[1] - a[1]).slice(0, 60)) console.log(`REFUS|${env}|${n}x|${cle}`)
  if (!comptes.size) console.log(`REFUS|${env}|aucun refus lu`)
  return [...comptes.keys()]
}

const SOURCES: readonly Source[] = ["dehors", "dedans"]

/** La batterie de cette etape dans ce bac. `regles` : ce qui est rouvert. Rend les refus du journal. */
async function batterie(nom: string, sorte: Env["sorte"], regles: readonly string[]) {
  const debut = Date.now()
  const m = monde()
  process.env.HOME = m.maison
  process.env.PATH = PATH
  const env: Env = { nom, sorte, regles }
  if (ETAPE === "3") await voisinage(env, m)
  else if (ETAPE === "1") {
    for (const source of SOURCES) {
      await dossier(env, m, "fsrec", source)
      await fichier(env, m, "fsun", source)
      await vite(env, source)
    }
  } else {
    for (const source of SOURCES) {
      for (const natif of [true, false]) for (const geste of ["modifier", "creer"] as const) await vite(env, source, geste, natif)
      for (const sujet of ["fsevents", "chokidar", "parcel"]) await dossier(env, m, sujet, source)
      await fichier(env, m, "sondage", source)
      for (const s of SURVEILLANTS) await surveillant(env, s, source)
    }
    await voisinage(env, m)
  }
  for (const p of [...vivants]) p.arreter()
  return refus(nom, debut)
}

test("mesure du rechargement dans le bac", async () => {
  process.env.KILO_CLIENT = "vscode"
  const PATH_REEL = process.env.PATH
  const HOME_REEL = process.env.HOME
  try {
    const sansFs = () => resultats.filter((r) => /\|(muet|pas pu)/.test(r) && /^RES\|(ordinaire|ferme)\|/.test(r))
    await batterie("hors", "hors", [])
    if (ETAPE === "3") {
      await batterie("ordinaire+FSEvents", "ordinaire", ['(allow mach-lookup (global-name "com.apple.FSEvents"))'])
      await batterie("ferme+FSEvents", "ferme", ['(allow mach-lookup (global-name "com.apple.FSEvents"))'])
      return
    }
    const refuses = [...(await batterie("ordinaire", "ordinaire", [])), ...(await batterie("ferme", "ferme", []))]
    if (!sansFs().length) return
    const fsevents = '(allow mach-lookup (global-name "com.apple.FSEvents"))'
    await batterie("ordinaire+FSEvents", "ordinaire", [fsevents])
    await batterie("ferme+FSEvents", "ferme", [fsevents])
    const reste = resultats.filter((r) => /FSEvents\|/.test(r) && /\|muet/.test(r))
    console.log(`RESTE|${reste.length} case(s) encore muette(s) avec FSEvents seul`)
    if (!reste.length) return
    // Une chose a la fois : chaque service que le journal nomme, seul.
    const services = [...new Set(refuses.flatMap((r) => /mach-lookup (\S+)/.exec(r)?.[1] ?? []))].filter((s) => s !== "com.apple.FSEvents")
    console.log(`RESTE|autres services refuses : ${services.join(", ") || "aucun"}`)
    for (const service of services.slice(0, 2))
      await batterie(`ferme+${service}`, "ferme", [`(allow mach-lookup (global-name "${service}"))`])
  } finally {
    process.env.PATH = PATH_REEL
    process.env.HOME = HOME_REEL
    detruireMondes()
    console.log("=== TABLEAU ===")
    for (const r of resultats) console.log(r)
  }
}, 3_000_000)
