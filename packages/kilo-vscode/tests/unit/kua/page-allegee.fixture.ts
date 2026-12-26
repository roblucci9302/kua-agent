// Essais de Kua (« page allégée ») : joués dans un processus à part, avec une page happy-dom à la place des globales,
// pour exécuter pour de vrai les fichiers construits. Usage : bun <ce fichier> paquet|diff. Résultat : une ligne JSON.
import fs from "node:fs"
import os from "node:os"
import path from "node:path"
import { build } from "esbuild"
import { Window } from "happy-dom"

const RACINE = path.resolve(import.meta.dir, "../../..")
const attendre = (ms: number) => new Promise((fin) => setTimeout(fin, ms))

type Balise = HTMLElement & { src: string; onload?: () => void; onerror?: () => void }
const balises: Balise[] = []

/** La page : ce que les fichiers construits attendent d'une vue de VS Code. `depart` : la balise du premier fichier. */
function ouvrir() {
  const fenetre = new Window({ url: "https://hote/dist/" }) as unknown as Record<string, any>
  const global = globalThis as unknown as Record<string, any>
  const noms = new Set<string>()
  for (let o: any = fenetre; o && o !== Object.prototype; o = Object.getPrototypeOf(o))
    Object.getOwnPropertyNames(o).forEach((nom) => noms.add(nom))
  for (const nom of noms) {
    if (nom in global && !/Event|Node|Element|Document|Mutation|Observer|StyleSheet|ShadowRoot|customElements|DOMParser/.test(nom))
      continue
    const valeur = fenetre[nom]
    global[nom] = typeof valeur === "function" && !/^[A-Z]/.test(nom) ? valeur.bind(fenetre) : valeur
  }
  const document = fenetre.document
  Object.assign(global, { window: global, self: global, document })
  // DOMPurify lit le nom du nœud sur `Node` : happy-dom le laisse vide sur les sous-classes.
  const nom = Object.getOwnPropertyDescriptor(fenetre.Node.prototype, "nodeName")!
  Object.defineProperty(fenetre.Node.prototype, "nodeName", {
    ...nom,
    get() {
      if (this instanceof fenetre.Element) return this.tagName
      if (this instanceof fenetre.Text) return "#text"
      return nom.get!.call(this)
    },
  })
  Object.defineProperty(document, "currentScript", {
    configurable: true,
    value: Object.assign(document.createElement("script"), { nonce: "jeton", src: "https://hote/dist/webview.js" }),
  })
  const ajouter = document.head.appendChild.bind(document.head)
  document.head.appendChild = (noeud: any) => (noeud.tagName === "SCRIPT" ? (balises.push(noeud), noeud) : ajouter(noeud))
  global.requestIdleCallback = (suite: () => void) => setTimeout(suite, 0)
  global.acquireVsCodeApi = () => ({ postMessage: () => {}, getState: () => undefined, setState: () => {} })
  document.body.innerHTML = `<div id="root"></div>`
}

const executer = (fichier: string) => (0, eval)(fs.readFileSync(fichier, "utf8"))

/** Exécute le fichier demandé par une balise, comme le ferait le navigateur. */
function livrer(dist: string, balise: Balise) {
  executer(path.join(dist, path.basename(new URL(balise.src).pathname)))
  balise.onload?.()
}

/** Le vrai paquet construit : DOMPurify rangé par le premier fichier, mermaid et un dictionnaire sortis des suivants. */
async function paquet() {
  const dist = path.join(RACINE, "dist")
  ouvrir()
  const global = globalThis as unknown as Record<string, any>
  executer(path.join(dist, "webview.js"))
  const purify = global.__kuaPartage.dompurify
  let passages = 0
  const nettoyer = purify.sanitize
  purify.sanitize = (...tout: unknown[]) => (passages++, nettoyer.apply(purify, tout))

  executer(path.join(dist, "kua-suite.js"))
  const cle = (motif: RegExp) => Object.keys(global.__kuaSuite).find((nom) => motif.test(nom))!
  const mermaid = (await global.__kuaSuite[cle(/node_modules\/mermaid\/dist\/mermaid\.core\.mjs$/)]()).default
  mermaid.initialize({ startOnLoad: false, securityLevel: "strict" })
  passages = 0
  const lu = await mermaid.parse("graph TD\n  A[<b>depart</b>] --> B[arrivee]")

  executer(path.join(dist, "kua-langue-de.js"))
  const module = await global.__kuaSuite[cle(/language-dictionaries\/de\.ts$/)]()
  return { diagramme: lu.diagramType, passages, phrases: Object.keys(module.default({})).length }
}

const ENTREE = `
import { File, FileDiff } from "@pierre/diffs"
import { ensureKiloDiffTheme } from "@opencode-ai/ui/pierre/kilo-diff-theme"
import "./webview-ui/src/kua/lisible"
ensureKiloDiffTheme()
const options = { theme: "Kilo", preferredHighlighter: "shiki-wasm", diffStyle: "unified" }
const apres = "def total(prix):\\n    return prix * 2\\n"
window.afficher = {
  diff(contenant) {
    const vue = new FileDiff(options, undefined)
    vue.render({ oldFile: { name: "a.py", contents: "prix = 1\\n" }, newFile: { name: "a.py", contents: apres }, containerWrapper: contenant })
  },
  fichier(contenant) {
    new File(options, undefined).render({ file: { name: "b.py", contents: apres }, containerWrapper: contenant })
  },
}
`

/** La première modification affichée dans une vue neuve, la grammaire encore dans le second fichier. */
async function diff(sorte: "diff" | "fichier", panne: boolean) {
  const dossier = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "kua-diff-")))
  const { kuaDiffere } = require(path.join(RACINE, "script", "kua-differe.js"))
  await build({
    absWorkingDir: RACINE,
    stdin: { contents: ENTREE, resolveDir: RACINE, loader: "js" },
    outfile: path.join(dossier, "dist", "webview.js"),
    bundle: true,
    format: "iife",
    platform: "browser",
    logLevel: "silent",
    plugins: [kuaDiffere({ racine: dossier })],
  })
  ouvrir()
  const dist = path.join(dossier, "dist")
  executer(path.join(dist, "webview.js"))
  const contenant = document.createElement("div")
  document.body.appendChild(contenant)
  ;(globalThis as any).afficher[sorte](contenant)
  const racine = () => contenant.querySelector("diffs-container")?.shadowRoot
  const texte = () => racine()?.querySelector("pre")?.textContent ?? ""
  const couleurs = () =>
    new Set([...(racine()?.querySelectorAll("pre span[style]") ?? [])].map((s) => s.getAttribute("style"))).size

  await attendre(3000)
  const avant = { texte: texte(), couleurs: couleurs() }
  const servir = (balise: Balise) => (panne ? balise.onerror?.() : livrer(dist, balise))
  for (let i = 0; i < 100 && (panne ? i < 70 : couleurs() < 3); i++) {
    balises.splice(0).forEach(servir)
    await attendre(100)
  }
  const apres = { texte: texte(), couleurs: couleurs() }
  fs.rmSync(dossier, { recursive: true, force: true })
  return { avant, apres }
}

const [mode, sorte, panne] = process.argv.slice(2)
const resultat = mode === "paquet" ? await paquet() : await diff(sorte as "diff" | "fichier", panne === "panne")
process.stdout.write(`RESULTAT:${JSON.stringify(resultat)}\n`)
process.exit(0)
