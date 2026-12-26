// kua_change: mesure temporaire (branche d'essai) : faisabilité de tsserver dans le bac. Aucun code de produit.
import { execFileSync } from "node:child_process"
import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, unlinkSync, writeFileSync } from "node:fs"
import os from "node:os"
import path from "node:path"
import { ARGS, TS, bacDe, confiner, executant, lancer, type Diag, type Executant } from "./serveur"

const BASE = path.join(os.homedir(), "mesure-ts")
const DEPOT = path.resolve(import.meta.dir, "../../../..")
const OPENCODE = path.join(DEPOT, "packages/opencode")
const dire = (quoi: string, valeur: unknown) => console.log(`MESURE|${quoi}|${JSON.stringify(valeur)}`)
const dodo = (ms: number) => Bun.sleep(ms)
const ms = (n: number) => Math.round(n)
const stats = (v: number[]) => {
  const t = [...v].sort((a, b) => a - b)
  return { n: t.length, min: ms(t[0]!), med: ms((t[Math.floor((t.length - 1) / 2)]! + t[Math.ceil((t.length - 1) / 2)]!) / 2), max: ms(t.at(-1)!) }
}
const court = (d: Diag[]) => d.map((x) => `${x.code}@${x.line}:${x.text.slice(0, 90)}`)
const codes = (d: Diag[]) => d.map((x) => x.code).sort()

let numero = 0
function projet(fichiers: Record<string, string>) {
  const racine = path.join(BASE, `p${++numero}`)
  rmSync(racine, { recursive: true, force: true })
  mkdirSync(racine, { recursive: true })
  for (const [nom, texte] of Object.entries(fichiers)) poser(path.join(racine, nom), texte)
  return racine
}
function poser(chemin: string, texte: string) {
  mkdirSync(path.dirname(chemin), { recursive: true })
  writeFileSync(chemin, texte)
}

const TSCONFIG = JSON.stringify({ compilerOptions: { strict: true, module: "esnext", moduleResolution: "bundler", target: "es2022" }, include: ["src"] })
const PETIT = {
  "tsconfig.json": TSCONFIG,
  "src/a.ts": "export interface A { nom: string; age: number }\n",
  "src/b.ts": 'import type { A } from "./a"\nexport const saluer = (a: A) => `${a.nom} ${a.age.toFixed(0)}`\n',
  "src/c.ts": 'import { saluer } from "./b"\nexport const tous = ["x"].map((nom) => saluer({ nom, age: 1 }))\n',
  "src/d.ts": 'import { tous } from "./c"\nexport const table = new Map(tous.map((t, i) => [i, t]))\n',
  "src/e.ts": 'import { table } from "./d"\nexport async function lire(i: number) { return table.get(i)?.toUpperCase() }\n',
}

/** Un essai raté n'arrête pas les autres : il est dit. */
async function essai(nom: string, f: () => Promise<void>) {
  console.log(`--- ${nom} (${new Date().toISOString()})`)
  try {
    await f()
  } catch (e) {
    dire(`ECHEC ${nom}`, String(e).slice(0, 2500))
  }
}

/** Ce que le bac ferme : sinon « rien dehors » ne prouverait rien. */
async function temoinDuBac() {
  const p = projet({})
  const c = confiner(await bacDe(p), "/bin/sh", ["-c", `echo x > '${os.homedir()}/hors-bac' 2>/dev/null && echo ECRIT || echo refuse; curl -s -m 8 -o /dev/null https://registry.npmjs.org/ && echo RESEAU || echo coupe; echo x > dedans && echo dedans-ok`], p, process.env)
  dire("bac temoin", execFileSync(c.command, c.args, { cwd: p, env: c.environment, encoding: "utf8" }).trim().split("\n"))
}

async function froid(exe: Executant, racine: string, file: string, texte: string, n: number, quoi: string) {
  const totaux: number[] = []
  const memoires: number[] = []
  const parts: any[] = []
  for (let i = 0; i < n; i++) {
    const s = await lancer({ projet: racine, exe })
    const pret = performance.now()
    await s.ouvrir([{ file, texte }])
    const ouvert = performance.now()
    const d = await s.diags(file)
    const fin = performance.now()
    totaux.push(fin - s.depart)
    parts.push({ pret: ms(pret - s.depart), ouvrir: ms(ouvert - pret), diags: ms(fin - ouvert), erreurs: d.length })
    await s.memoire()
    memoires.push(s.pic())
    await s.arreter()
  }
  dire(`${quoi} froid ms`, { ...stats(totaux), premier: ms(totaux[0]!), parts })
  dire(`${quoi} froid memoire Mo`, stats(memoires))
}

async function protocole(exe: Executant) {
  const racine = projet(PETIT)
  const file = path.join(racine, "src/neuf.ts") // jamais ouvert, pas encore sur le disque au lancement
  const s = await lancer({ projet: racine, exe })
  const ecrire = async (texte: string) => {
    poser(file, texte)
    await s.ouvrir([{ file, texte }])
    return s.diags(file)
  }
  const faux = await ecrire('export const n: number = "texte"\n')
  const juste = await ecrire("export const n: number = 1\n")
  dire(`${exe.nom} protocole faux puis juste`, { faux: court(faux), juste: court(juste) })
  let bons = 0
  for (let i = 1; i <= 10; i++) {
    const d = await ecrire(`${"\n".repeat(i)}export const n: number = absent_${i}\n`)
    if (d.length === 1 && d[0]!.code === 2304 && d[0]!.text.includes(`absent_${i}'`) && d[0]!.line === i + 1) bons++
  }
  dire(`${exe.nom} protocole dix reecritures justes sur 10`, bons)
  dire(`${exe.nom} protocole syntaxe`, court(await ecrire("export const n = (\n")))
  const nom = (await s.demander("projectInfo", { file, needFileNameList: false })).body?.configFileName
  dire(`${exe.nom} protocole projet`, path.relative(racine, nom ?? ""))
  await s.arreter()
}

/** Ce que le serveur voit d'un changement fait sur le disque sans le lui dire. */
async function fraicheur(exe: Executant) {
  const racine = projet({
    "tsconfig.json": TSCONFIG,
    "src/dep.ts": "export const valeur = 1\n",
    "src/a.ts": 'import { valeur } from "./dep"\nexport const x: number = valeur\n',
  })
  const a = path.join(racine, "src/a.ts")
  const dep = path.join(racine, "src/dep.ts")
  const s = await lancer({ projet: racine, exe })
  const texte = readFileSync(a, "utf8")
  let n = 0
  const voir = async () => (await s.ouvrir([{ file: a, texte: texte + `// ${++n}\n` }]), codes(await s.diags(a)))
  const suivre = async (quoi: string, attendu: (c: number[]) => boolean) => {
    const debut = performance.now()
    let dernier: number[] = []
    while (performance.now() - debut < 8000) {
      dernier = await voir()
      if (attendu(dernier)) return dire(`${exe.nom} fraicheur ${quoi}`, { vu: true, apres_ms: ms(performance.now() - debut), codes: dernier })
      await dodo(100)
    }
    dire(`${exe.nom} fraicheur ${quoi}`, { vu: false, apres_ms: 8000, codes: dernier })
  }
  await voir()
  writeFileSync(dep, 'export const valeur = "texte"\n')
  await suivre("dependance fermee modifiee", (c) => c.includes(2322))
  writeFileSync(dep, "export const valeur = 1\n")
  await suivre("dependance fermee corrigee", (c) => c.length === 0)
  // Ouverte par le serveur puis changée par une commande : le texte donné au serveur l'emporte-t-il ?
  await s.ouvrir([{ file: dep, texte: "export const valeur = 1\n" }])
  writeFileSync(dep, 'export const valeur = "texte"\n')
  await dodo(1500)
  dire(`${exe.nom} fraicheur fichier reste ouvert puis change sur disque`, { codes: await voir(), attendu: [2322] })
  await s.ouvrir([], [dep])
  await suivre("apres fermeture", (c) => c.includes(2322))
  writeFileSync(dep, "export const valeur = 1\n")
  await suivre("retour", (c) => c.length === 0)
  poser(path.join(racine, "src/nouveau.ts"), "export const autre = 2\n")
  const b = 'import { autre } from "./nouveau"\nexport const y: number = autre\n'
  await s.ouvrir([{ file: a, texte: b }])
  dire(`${exe.nom} fraicheur nouveau fichier importe tout de suite`, codes(await s.diags(a)))
  const c = 'import { p } from "tardif"\nexport const z: number = p\n'
  await s.ouvrir([{ file: a, texte: c }])
  dire(`${exe.nom} fraicheur paquet absent`, codes(await s.diags(a)))
  poser(path.join(racine, "node_modules/tardif/package.json"), '{"name":"tardif","types":"index.d.ts"}')
  poser(path.join(racine, "node_modules/tardif/index.d.ts"), "export declare const p: number\n")
  for (const attente of [500, 3000]) {
    await dodo(attente)
    await s.ouvrir([{ file: a, texte: c + `// ${attente}\n` }])
    dire(`${exe.nom} fraicheur paquet installe apres ${attente} ms`, codes(await s.diags(a)))
  }
  s.notifier("reloadProjects", {})
  await s.ouvrir([{ file: a, texte: c + "// r\n" }])
  dire(`${exe.nom} fraicheur paquet apres reloadProjects`, codes(await s.diags(a)))
  await s.arreter()
}

async function chaudPetit(exe: Executant) {
  const racine = projet(PETIT)
  const s = await lancer({ projet: racine, exe })
  const noms = ["b", "c", "d", "e"].map((n) => path.join(racine, `src/${n}.ts`))
  const textes = noms.map((f) => readFileSync(f, "utf8"))
  await s.ouvrir([{ file: noms[0]!, texte: textes[0]! }])
  await s.diags(noms[0]!)
  const durees: number[] = []
  let justes = 0
  for (let i = 0; i < 40; i++) {
    const k = i % noms.length
    const texte = `${textes[k]}export const faute_${i}: number = absent_${i}\n`
    const t = performance.now()
    poser(noms[k]!, texte)
    await s.ouvrir([{ file: noms[k]!, texte }])
    const d = await s.diags(noms[k]!)
    durees.push(performance.now() - t)
    if (d.length === 1 && d[0]!.text.includes(`absent_${i}'`)) justes++
    poser(noms[k]!, textes[k]!)
    await s.ouvrir([{ file: noms[k]!, texte: textes[k]! }])
  }
  await s.memoire()
  dire(`${exe.nom} petit chaud ms`, { ...stats(durees), justes })
  dire(`${exe.nom} petit memoire apres 40 ecritures Mo`, { fin: await s.memoire(), pic: s.pic() })
  await dodo(5000)
  dire(`${exe.nom} petit memoire au repos Mo`, await s.memoire())
  await s.arreter()
}

const GROS = ["src/tool/write.ts", "src/tool/edit.ts", "src/session/prompt.ts", "src/lsp/lsp.ts", "src/kua/verificateurs.ts"]
const DIX = [...GROS, "src/tool/read.ts", "src/session/processor.ts", "src/lsp/client.ts", "src/util/process.ts", "src/config/config.ts"]

async function gros(exe: Executant) {
  const chemins = DIX.map((f) => path.join(OPENCODE, f)).filter(existsSync)
  const textes = new Map(chemins.map((f) => [f, readFileSync(f, "utf8")]))
  const file = chemins[0]!
  await froid(exe, DEPOT, file, textes.get(file)!, 3, `${exe.nom} gros`)
  const s = await lancer({ projet: DEPOT, exe })
  try {
    // Les fichiers tels quels : ce que TypeScript 6.0.3 reproche à un projet sain serait du bruit.
    const premiers: Record<string, unknown> = {}
    for (const f of chemins.slice(0, 5)) {
      const t = performance.now()
      await s.ouvrir([{ file: f, texte: textes.get(f)! }])
      const d = await s.diags(f)
      premiers[path.relative(OPENCODE, f)] = { ms: ms(performance.now() - t), erreurs_fichier_sain: court(d).slice(0, 4), n: d.length }
    }
    dire(`${exe.nom} gros premiere visite`, premiers)
    const info = (await s.demander("projectInfo", { file, needFileNameList: true })).body
    dire(`${exe.nom} gros projet`, { config: path.relative(DEPOT, info.configFileName), fichiers: info.fileNames.length })
    dire(`${exe.nom} gros erreurs d'options`, (await s.demander("compilerOptionsDiagnostics-full", { projectFileName: info.configFileName })).body?.map((d: any) => `${d.code}:${String(d.messageText?.messageText ?? d.messageText).slice(0, 120)}`) ?? [])
    for (const fermeture of [false, true]) {
      const durees: number[] = []
      const par: Record<string, number[]> = {}
      let justes = 0
      for (let i = 0; i < 30; i++) {
        const f = chemins[i % 5]!
        const texte = `${textes.get(f)}\nexport const faute_${fermeture}_${i}: number = absent_${i}\n`
        const t = performance.now()
        poser(f, texte)
        await s.ouvrir([{ file: f, texte }])
        const d = await s.diags(f)
        if (fermeture) await s.ouvrir([], [f])
        const duree = performance.now() - t
        durees.push(duree)
        ;(par[path.basename(f)] ??= []).push(duree)
        if (d.some((x) => x.text.includes(`absent_${i}'`))) justes++
        poser(f, textes.get(f)!)
        if (!fermeture) await s.ouvrir([{ file: f, texte: textes.get(f)! }])
      }
      const quoi = `${exe.nom} gros chaud${fermeture ? " (ferme apres reponse)" : ""}`
      dire(`${quoi} ms`, { ...stats(durees), justes })
      dire(`${quoi} par fichier ms`, Object.fromEntries(Object.entries(par).map(([k, v]) => [k, stats(v)])))
    }
    const lots: number[] = []
    for (let i = 0; i < 6; i++) {
      const lot = chemins.map((f) => ({ file: f, texte: `${textes.get(f)}\nexport const lot_${i}: number = absent_${i}\n` }))
      const t = performance.now()
      await s.ouvrir(lot)
      const d = await Promise.all(lot.map((f) => s.diags(f.file)))
      lots.push(performance.now() - t)
      if (i === 0) dire(`${exe.nom} gros lot justes`, `${d.filter((x) => x.some((y) => y.text.includes("absent_0'"))).length}/${lot.length}`)
    }
    dire(`${exe.nom} gros lot de ${chemins.length} fichiers ms (le premier a part)`, { premier: ms(lots[0]!), suivants: stats(lots.slice(1)) })
    await s.memoire()
    dire(`${exe.nom} gros memoire Mo`, { fin: await s.memoire(), pic: s.pic() })
    await s.ouvrir([], chemins)
    const t = performance.now()
    s.notifier("reloadProjects", {})
    await s.ouvrir([{ file, texte: textes.get(file)! }])
    await s.diags(file)
    dire(`${exe.nom} gros reloadProjects puis diagnostics ms`, ms(performance.now() - t))
  } finally {
    await s.arreter()
    for (const [f, t] of textes) writeFileSync(f, t)
  }
}

/** Un module d'extension déclaré par le projet : il ne doit pas s'exécuter. Le témoin prouve qu'il le pourrait. */
async function modules(exe: Executant) {
  const temoin = (nom: string) => ({
    [`node_modules/${nom}/package.json`]: `{"name":"${nom}","main":"index.js"}`,
    [`node_modules/${nom}/index.js`]: `require("fs").writeFileSync(require("path").join(__dirname, "..", "..", "temoin-${nom}"), "charge")\nmodule.exports = () => ({ create: (info) => info.languageService })\n`,
  })
  const cas = async (quoi: string, args: string[], tsDansLeProjet = false) => {
    const racine = projet({
      "tsconfig.json": JSON.stringify({ compilerOptions: { strict: true, plugins: [{ name: "kua-temoin" }, { name: "./node_modules/kua-temoin" }] }, include: ["src"] }),
      "src/a.ts": "export const a: number = 1\n",
      ...temoin("kua-temoin"),
    })
    let ts = TS
    if (tsDansLeProjet) {
      ts = path.join(racine, "node_modules/typescript")
      cpSync(TS, ts, { recursive: true })
    }
    const file = path.join(racine, "src/a.ts")
    const s = await lancer({ projet: racine, exe, args, ts })
    await s.ouvrir([{ file, texte: readFileSync(file, "utf8") }])
    await s.diags(file)
    await dodo(1500)
    await s.arreter()
    dire(`${exe.nom} module ${quoi}`, { execute: existsSync(path.join(racine, "temoin-kua-temoin")) })
  }
  await cas("reglages retenus", ARGS)
  await cas("temoin avec --allowLocalPluginLoads", [...ARGS, "--allowLocalPluginLoads"])
  await cas("temoin TypeScript pris dans le projet", ARGS, true)
}

/** Bun lit `bunfig.toml` du dossier de lancement : un projet ne doit pas y faire exécuter son code. */
async function prechargement(exe: Executant) {
  const fichiers = {
    "bunfig.toml": 'preload = ["./pre.js"]\n',
    "pre.js": 'require("fs").writeFileSync(require("path").join(__dirname, "temoin-bunfig"), "charge")\n',
    ".env": "KUA_TEMOIN_ENV=1\n",
    "tsconfig.json": TSCONFIG,
    "src/a.ts": "export const a: number = 1\n",
  }
  const neutre = path.join(BASE, "neutre")
  mkdirSync(neutre, { recursive: true })
  for (const [quoi, cwd, avant] of [
    ["cwd = projet", undefined, exe.avant],
    ["cwd = projet, sans --no-install ni --no-env-file", undefined, []],
    ["cwd = dossier neutre", neutre, exe.avant],
    ["cwd = projet, --config=/dev/null", undefined, ["--config=/dev/null", ...exe.avant]],
  ] as const) {
    const racine = projet(fichiers)
    const file = path.join(racine, "src/a.ts")
    try {
      const s = await lancer({ projet: racine, exe: { ...exe, avant: [...avant] }, cwd })
      await s.ouvrir([{ file, texte: "export const a: number = 1\n" }])
      const d = await s.diags(file)
      await s.arreter()
      dire(`${exe.nom} bunfig ${quoi}`, { execute: existsSync(path.join(racine, "temoin-bunfig")), diags: d.length })
    } catch (e) {
      dire(`${exe.nom} bunfig ${quoi}`, { execute: existsSync(path.join(racine, "temoin-bunfig")), echec: String(e).slice(0, 300) })
    }
  }
}

/** Ce que le serveur touche hors du projet et de TypeScript, relevé par un module chargé avant lui. */
async function traces(exe: Executant) {
  const racine = projet(PETIT)
  const journal = path.join(racine, "traces.txt")
  const sonde = path.join(BASE, "sonde.cjs")
  writeFileSync(sonde, `const fs = require("fs"), cp = require("child_process")
const sortie = process.env.MESURE_TRACES, add = fs.appendFileSync.bind(fs), vus = new Set()
const noter = (quoi, p) => { const l = quoi + " " + String(p); if (!vus.has(l)) { vus.add(l); add(sortie, l + "\\n") } }
for (const nom of ["openSync","readFileSync","writeFileSync","appendFileSync","mkdirSync","statSync","lstatSync","existsSync","readdirSync","realpathSync","watch","watchFile","unlinkSync","rmSync","renameSync","writeFile","open","mkdir","createWriteStream"]) {
  const origine = fs[nom]; if (!origine) continue
  fs[nom] = function (p, ...r) {
    if (typeof p === "string") { const ecrit = /write|append|mkdir|unlink|rm|rename|createWrite/i.test(nom) || (/^open/.test(nom) && /[wa+]/.test(String(r[0] ?? "r"))); noter(ecrit ? "ECRIT" : /watch/.test(nom) ? "SURVEILLE" : "LIT", p) }
    return origine.call(this, p, ...r)
  }
  Object.assign(fs[nom], origine)
}
for (const nom of ["spawn","fork","exec","execFile","spawnSync","execSync","execFileSync"]) { const o = cp[nom]; cp[nom] = function (...a) { noter("LANCE", a.slice(0, 2).join(" ")); return o.apply(this, a) } }
`)
  const avant = exe.nom.startsWith("moteur") ? ["--preload", sonde] : ["--require", sonde]
  const marque = path.join(BASE, "marque")
  writeFileSync(marque, "")
  await dodo(1100)
  const file = path.join(racine, "src/b.ts")
  process.env.MESURE_TRACES = journal
  const s = await lancer({ projet: racine, exe: { ...exe, avant: [...exe.avant, ...avant] } })
  await s.ouvrir([{ file, texte: readFileSync(file, "utf8") }])
  await s.diags(file)
  await dodo(2000)
  await s.arreter()
  delete process.env.MESURE_TRACES
  const lignes = existsSync(journal) ? readFileSync(journal, "utf8").split("\n").filter(Boolean) : []
  const dehors = lignes.filter((l) => !l.includes(racine) && !l.includes(TS))
  const reduire = (l: string) => l.replace(/^(\S+ \/(?:[^/]+\/){0,3}[^/]+).*$/, "$1")
  dire(`${exe.nom} traces n`, { total: lignes.length, hors_projet_et_ts: dehors.length })
  dire(`${exe.nom} traces lit ou surveille hors projet`, [...new Set(dehors.filter((l) => !l.startsWith("ECRIT") && !l.startsWith("LANCE")).map(reduire))].slice(0, 60))
  dire(`${exe.nom} traces ecrit hors projet`, dehors.filter((l) => l.startsWith("ECRIT")).slice(0, 40))
  dire(`${exe.nom} traces lance`, lignes.filter((l) => l.startsWith("LANCE")))
  // Le bac laisse écrire dans ses temporaires et ses caches : ce qui y est né pendant ce lancement.
  const tmp = (await bacDe(racine)).filesystem.temporaryDirectory
  const nes = execFileSync("/bin/sh", ["-c", `find "$HOME/Library/Caches" "$HOME/.cache" "$HOME/.local/share/kua" "${tmp}" /private/tmp -newer "${marque}" -type f 2>/dev/null | head -40; true`], { encoding: "utf8" })
  dire(`${exe.nom} traces fichiers nes dans les temporaires et caches`, { tmp, fichiers: nes.split("\n").filter(Boolean) })
}

/** Téléchargement automatique de types : avec et sans l'option, hors du bac (témoin) puis dedans. */
async function acquisition(exe: Executant) {
  const cache = path.join(os.homedir(), "Library/Caches/typescript")
  for (const [quoi, dehors, args] of [
    ["temoin hors bac sans l'option", true, ARGS.slice(1)],
    ["hors bac avec l'option", true, ARGS],
    ["dans le bac sans l'option", false, ARGS.slice(1)],
    ["dans le bac avec l'option", false, ARGS],
  ] as const) {
    rmSync(cache, { recursive: true, force: true })
    const racine = projet({
      "package.json": '{"name":"p","dependencies":{"lodash":"4.17.21"}}',
      "node_modules/lodash/package.json": '{"name":"lodash","version":"4.17.21","main":"lodash.js"}',
      "node_modules/lodash/lodash.js": "module.exports = {}\n",
      "a.js": 'const _ = require("lodash")\n_.chunk([1], 1)\n',
    })
    const file = path.join(racine, "a.js")
    const s = await lancer({ projet: racine, exe, args: [...args], dehors })
    await s.ouvrir([{ file, texte: readFileSync(file, "utf8") }])
    await s.diags(file)
    let enfants: string[] = []
    for (let i = 0; i < 100; i++) {
      await dodo(200)
      try {
        const liste = execFileSync("/usr/bin/pgrep", ["-lf", "-P", String(s.pid)], { encoding: "utf8" })
        if (liste.includes("typingsInstaller")) enfants = ["typingsInstaller"]
      } catch {}
    }
    await s.arreter()
    const types = existsSync(cache) ? execFileSync("/bin/sh", ["-c", `find "${cache}" -name '*.d.ts' | head -5; find "${cache}" -type f | wc -l`], { encoding: "utf8" }).trim().split("\n") : []
    dire(`${exe.nom} acquisition ${quoi}`, { processus: enfants, cache: existsSync(cache), fichiers: types.map((t) => t.replace(os.homedir(), "~")), evenements: [...new Set(s.evenements)] })
  }
}

/** Projets difficiles : les codes rendus, sur des fichiers justes et avec une vraie faute plantée. */
async function difficiles(exe: Executant) {
  const nodeTs = 'import express from "express"\nimport { join } from "node:path"\nimport { local } from "./local"\nconst port = process.env.PORT\nconst app = express()\napp.get("/", (req, res) => res.send(join(__dirname, String(port), local)))\nrequire("fs")\nexport const faute: number = "vraie"\n'
  const tsx = 'import { useState } from "react"\nexport function C({ titre }: { titre: string }) {\n  const [n, setN] = useState(0)\n  return <div onClick={(e) => setN(n + 1)}>{titre}{n}</div>\n}\nexport const faute: number = "vraie"\n'
  const js = 'const x = require("express")\nconst n = 1\nn.toUpperCase()\nfunction f(a) { return a.b }\nmodule.exports = { x, f, y: inconnu }\n'
  const local = { "local.ts": 'export const local = "l"\n' }
  const TS5 = JSON.stringify({ compilerOptions: { target: "es2020", module: "commonjs" } })
  const faux = {
    "node_modules/@types/node/package.json": '{"name":"@types/node","version":"1.0.0","types":"index.d.ts"}',
    "node_modules/@types/node/index.d.ts": "declare var process: { env: Record<string, string | undefined> }\ndeclare var __dirname: string\n",
  }
  const sain = "export function f(a) { return a }\nexport const p = process.env.A\nexport const d = __dirname\nexport let u: string\nexport class K { n: string }\n"
  const cas: [string, Record<string, string>, string, object?][] = [
    ["sans tsconfig, ts, sans node_modules", local, "a.ts"],
    ["avec tsconfig strict, ts, sans node_modules", { ...local, "tsconfig.json": TSCONFIG.replace('["src"]', '["."]') }, "a.ts"],
    ["sans tsconfig, tsx, sans node_modules", {}, "c.tsx"],
    ["tsconfig react-jsx, tsx, sans node_modules", { "tsconfig.json": '{"compilerOptions":{"jsx":"react-jsx","strict":true}}' }, "c.tsx"],
    ["sans tsconfig, js", {}, "j.js"],
    ["sans tsconfig, js avec @ts-check", {}, "k.js"],
    ["sans tsconfig, js syntaxe fausse", {}, "s.js"],
    ["sans tsconfig, ts, options inferees proposees", local, "a.ts", { module: "esnext", moduleResolution: "bundler", target: "es2022", jsx: "react-jsx", allowJs: true, checkJs: false, strict: false, skipLibCheck: true }],
    ["sans tsconfig, tsx, options inferees proposees", {}, "c.tsx", { module: "esnext", moduleResolution: "bundler", target: "es2022", jsx: "react-jsx", allowJs: true, strict: false }],
    ["tsconfig a la TS5 sans strict ni types, @types present", { "tsconfig.json": TS5, ...faux }, "t.ts"],
    ["sans tsconfig, @types present", faux, "t.ts"],
    ["tsconfig moduleResolution node10 et baseUrl", { "tsconfig.json": '{"compilerOptions":{"moduleResolution":"node10","baseUrl":".","module":"commonjs","strict":true}}', ...local }, "d.ts"],
    ["tsconfig solution a references (modele vite)", { "tsconfig.json": '{"files":[],"references":[{"path":"./tsconfig.app.json"}]}', "tsconfig.app.json": '{"compilerOptions":{"strict":true,"composite":true},"include":["src"]}' }, "src/d.ts"],
    ["tsconfig illisible", { "tsconfig.json": "{ pas du json" }, "d.ts"],
  ]
  const textes: Record<string, string> = { "a.ts": nodeTs, "c.tsx": tsx, "j.js": js, "k.js": "// @ts-check\n" + js, "s.js": "const = (\n", "t.ts": sain, "d.ts": 'export const faute: number = "vraie"\n', "src/d.ts": 'export const faute: number = "vraie"\n' }
  for (const [quoi, fichiers, nom, inferees] of cas) {
    const racine = projet({ "package.json": '{"name":"p","dependencies":{"express":"4","react":"19"}}', ...fichiers })
    const file = path.join(racine, nom)
    poser(file, textes[nom]!)
    const s = await lancer({ projet: racine, exe })
    if (inferees) await s.demander("compilerOptionsForInferredProjects", { options: inferees, projectRootPath: racine })
    await s.ouvrir([{ file, texte: textes[nom]! }])
    const d = await s.diags(file)
    dire(`${exe.nom} difficile ${quoi}`, d.map((x) => `${x.code}@${x.line} ${x.text.slice(0, 70)}`))
    await s.arreter()
  }
}

dire("machine", { cpu: os.cpus()[0]?.model, coeurs: os.cpus().length, go: ms(os.totalmem() / 2 ** 30), arch: process.arch, macos: execFileSync("/usr/bin/sw_vers", ["-productVersion"], { encoding: "utf8" }).trim() })
dire("versions", {
  typescript: JSON.parse(readFileSync(path.join(TS, "package.json"), "utf8")).version,
  node: execFileSync(process.env.MESURE_NODE!, ["-v"], { encoding: "utf8" }).trim(),
  moteur: execFileSync(process.env.MESURE_MOTEUR!, ["--version"], { encoding: "utf8", env: { ...process.env, BUN_BE_BUN: "1" } }).trim(),
  moteur_nature: process.env.MESURE_MOTEUR_NATURE,
})
mkdirSync(BASE, { recursive: true })
await essai("bac", temoinDuBac)


/** Que faut-il faire pour qu'un changement fait par une commande soit vu ? */
async function remedes(exe: Executant, dehors: boolean) {
  for (const remede of ["rien", "fermer apres chaque reponse", "reloadProjects avant de demander", "rouvrir la dependance avec le texte du disque"] as const) {
    const racine = projet({ "tsconfig.json": TSCONFIG, "src/dep.ts": "export const valeur = 1\n", "src/a.ts": "export {}\n" })
    const a = path.join(racine, "src/a.ts")
    const dep = path.join(racine, "src/dep.ts")
    const s = await lancer({ projet: racine, exe, dehors })
    let n = 0
    const voir = async () => {
      if (remede === "reloadProjects avant de demander") s.notifier("reloadProjects", {})
      await s.ouvrir([{ file: a, texte: `import { valeur } from "./dep"\nexport const x: number = valeur // ${++n}\n` }])
      const d = codes(await s.diags(a))
      if (remede === "fermer apres chaque reponse") await s.ouvrir([], [a])
      return d
    }
    // La dependance a d'abord ete ecrite par l'agent : ouverte avec son texte.
    await s.ouvrir([{ file: dep, texte: "export const valeur = 1\n" }])
    await s.diags(dep)
    if (remede === "fermer apres chaque reponse") await s.ouvrir([], [dep])
    await voir()
    writeFileSync(dep, 'export const valeur = "texte"\n')
    await dodo(1500)
    if (remede === "rouvrir la dependance avec le texte du disque") await s.ouvrir([{ file: dep, texte: readFileSync(dep, "utf8") }])
    const t = performance.now()
    const d = await voir()
    dire(`${exe.nom} remede${dehors ? " HORS bac" : ""} : ${remede}`, { vu: d.includes(2322), ms: ms(performance.now() - t) })
    await s.arreter()
  }
}

/** Un projet reel : froid, puis des ecritures, syntaxe et types chronometres a part. */
async function reel(exe: Executant, quoi: string, racine: string, fichiers: string[], tours: number, args = ARGS) {
  const chemins = fichiers.map((f) => path.join(racine, f)).filter(existsSync)
  const textes = new Map(chemins.map((f) => [f, readFileSync(f, "utf8")]))
  const syntaxeSeule = args.includes("syntactic")
  const s = await lancer({ projet: racine, exe, args })
  const voir = async (file: string) => {
    const t = performance.now()
    const syn = (await s.demander("syntacticDiagnosticsSync", { file })).body
    const milieu = performance.now()
    const sem = syntaxeSeule ? [] : (await s.demander("semanticDiagnosticsSync", { file })).body
    return { syn, sem, tSyn: milieu - t, tSem: performance.now() - milieu }
  }
  try {
    const t = performance.now()
    await s.ouvrir([{ file: chemins[0]!, texte: textes.get(chemins[0]!)! }])
    const ouvert = performance.now()
    const premier = await voir(chemins[0]!)
    dire(`${quoi} froid ms`, { depuis_lancement: ms(performance.now() - s.depart), ouvrir: ms(ouvert - t), syntaxe: ms(premier.tSyn), types: ms(premier.tSem) })
    for (const f of chemins.slice(1)) {
      await s.ouvrir([{ file: f, texte: textes.get(f)! }])
      const r = await voir(f)
      dire(`${quoi} premiere visite ${path.basename(f)} ms`, { types: ms(r.tSem), erreurs_fichier_sain: r.sem.length })
    }
    const ouvrir: number[] = [], syn: number[] = [], sem: number[] = [], total: number[] = []
    let justes = 0
    for (let i = 0; i < tours; i++) {
      const f = chemins[i % chemins.length]!
      const texte = `${textes.get(f)}\nexport const faute_${i}: number = absent_${i}\n${syntaxeSeule ? "const = (\n" : ""}`
      const debut = performance.now()
      poser(f, texte)
      await s.ouvrir([{ file: f, texte }])
      const apres = performance.now()
      const r = await voir(f)
      ouvrir.push(apres - debut)
      syn.push(r.tSyn)
      sem.push(r.tSem)
      total.push(performance.now() - debut)
      if (syntaxeSeule ? r.syn.length > 0 : r.sem.some((d: any) => d.text.includes(`absent_${i}'`))) justes++
      poser(f, textes.get(f)!)
      await s.ouvrir([{ file: f, texte: textes.get(f)! }])
    }
    const info = syntaxeSeule ? undefined : (await s.demander("projectInfo", { file: chemins[0], needFileNameList: true })).body
    await s.memoire()
    dire(`${quoi} chaud ms`, { fichiers_du_projet: info?.fileNames.length, justes, ouvrir: stats(ouvrir), syntaxe: stats(syn), types: stats(sem), total: stats(total) })
    dire(`${quoi} memoire Mo`, { fin: await s.memoire(), pic: s.pic() })
  } finally {
    await s.arreter()
    for (const [f, t] of textes) writeFileSync(f, t)
  }
}

const sources = (racine: string) =>
  (readdirSync(path.join(racine, "src"), { recursive: true }) as string[])
    .filter((f) => f.endsWith(".ts") && !f.endsWith(".d.ts"))
    .sort()
    .slice(0, 4)
    .map((f) => `src/${f}`)

if (process.env.MESURE_PARTIE === "3") {
  const editeur: Executant = { nom: "editeur", bin: process.env.MESURE_EDITEUR!, avant: [], env: { ELECTRON_RUN_AS_NODE: "1" } }
  dire("editeur", execFileSync(editeur.bin, ["-p", "JSON.stringify({node: process.versions.node, electron: process.versions.electron, tas_Mo: Math.round(require('v8').getHeapStatistics().heap_size_limit / 1048576)})"], { env: { ...process.env, ...editeur.env }, encoding: "utf8" }).trim())
  await essai("editeur protocole", () => protocole(editeur))
  await essai("editeur petit froid", async () => {
    const racine = projet(PETIT)
    const file = path.join(racine, "src/b.ts")
    await froid(editeur, racine, file, readFileSync(file, "utf8"), 7, "editeur petit")
  })
  await essai("editeur petit chaud", () => chaudPetit(editeur))
  await essai("editeur remedes", () => remedes(editeur, false))
  await essai("editeur fraicheur", () => fraicheur(editeur))
  await essai("editeur modules", () => modules(editeur))
  await essai("editeur traces", () => traces(editeur))
  await essai("editeur acquisition", () => acquisition(editeur))
  const scrute: Executant = { ...executant("moteur"), nom: "moteur-scrutation", env: { BUN_BE_BUN: "1", TSC_WATCHFILE: "PriorityPollingInterval", TSC_WATCHDIRECTORY: "DynamicPriorityPolling" } }
  await essai("moteur scrutation remedes", () => remedes(scrute, false))
  await essai("moteur scrutation fraicheur", () => fraicheur(scrute))
  for (const paquet of ["kilo-sandbox", "core"]) {
    const racine = path.join(DEPOT, "packages", paquet)
    await essai(`editeur moyen ${paquet}`, () => reel(editeur, `editeur moyen ${paquet}`, racine, sources(racine), 20))
  }
  const gros5 = DIX.slice(0, 5).map((f) => `packages/opencode/${f}`)
  await essai("editeur gros", () => reel(editeur, "editeur gros", DEPOT, gros5, 30))
  await essai("editeur gros 4 Go", () => reel({ ...editeur, avant: ["--max-old-space-size=4096"] }, "editeur gros 4 Go", DEPOT, gros5, 30))
  process.exit(0)
}

if (process.env.MESURE_PARTIE === "2") {
  const moteur = executant("moteur")
  const node = executant("node")
  for (const exe of [moteur, node]) {
    await essai(`${exe.nom} difficiles`, () => difficiles(exe))
    await essai(`${exe.nom} remedes`, () => remedes(exe, false))
  }
  await essai("moteur remedes hors bac", () => remedes(moteur, true))
  await essai("moteur fraicheur", () => fraicheur(moteur))
  for (const exe of [moteur, node]) await essai(`${exe.nom} modules`, () => modules(exe))
  await essai("moteur traces", () => traces(moteur))
  await essai("moteur bunfig", () => prechargement(moteur))
  for (const paquet of ["kilo-sandbox", "core"]) {
    const racine = path.join(DEPOT, "packages", paquet)
    for (const exe of [moteur, node]) await essai(`${exe.nom} moyen ${paquet}`, () => reel(exe, `${exe.nom} moyen ${paquet}`, racine, sources(racine), 20))
  }
  const syntaxe = [...ARGS, "--serverMode", "syntactic"]
  for (const exe of [moteur, node]) await essai(`${exe.nom} gros syntaxe seule`, () => reel(exe, `${exe.nom} gros syntaxe seule`, OPENCODE, GROS, 20, syntaxe))
  for (const exe of [moteur, node]) await essai(`${exe.nom} acquisition`, () => acquisition(exe))
  const large = executant("node", ["--max-old-space-size=6144"])
  if (process.arch === "x64") await essai("node gros 6 Go", () => reel(large, "node gros 6 Go", DEPOT, DIX.slice(0, 5).map((f) => `packages/opencode/${f}`), 10))
  process.exit(0)
}

const exes = [executant("moteur"), executant("node")]
const smol = { ...executant("moteur", ["--smol"]), nom: "moteur-smol" }
for (const exe of exes) {
  await essai(`${exe.nom} protocole`, () => protocole(exe))
  await essai(`${exe.nom} petit froid`, async () => {
    const racine = projet(PETIT)
    const file = path.join(racine, "src/b.ts")
    await froid(exe, racine, file, readFileSync(file, "utf8"), 7, `${exe.nom} petit`)
  })
  await essai(`${exe.nom} petit chaud`, () => chaudPetit(exe))
}
await essai("moteur-smol petit", () => chaudPetit(smol))
for (const exe of exes) await essai(`${exe.nom} gros`, () => gros(exe))
await essai("moteur-smol gros", () => gros(smol))
for (const exe of exes) {
  await essai(`${exe.nom} modules`, () => modules(exe))
  await essai(`${exe.nom} traces`, () => traces(exe))
  await essai(`${exe.nom} fraicheur`, () => fraicheur(exe))
}
await essai("moteur bunfig", () => prechargement(executant("moteur")))
await essai("moteur acquisition", () => acquisition(executant("moteur")))
await essai("node acquisition", () => acquisition(executant("node")))
await essai("moteur difficiles", () => difficiles(executant("moteur")))
await essai("node difficiles", () => difficiles(executant("node")))
process.exit(0)
