// Essais de Kua (chantier « page allégée ») : la page de l'agent tient en un premier fichier léger et un second chargé
// ensuite, sans rien changer à la règle des scripts. Le paquet est construit pour de vrai ; le détour des `import()` est
// joué sur un petit paquet d'essai, avec le greffon et le chargeur livrés.
import { describe, expect, it } from "bun:test"
import fs from "node:fs"
import os from "node:os"
import path from "node:path"
import vm from "node:vm"
import { build } from "esbuild"
import { buildCspString } from "../../../src/webview-html-utils"

const RACINE = path.resolve(import.meta.dir, "../../..")
/** Taille en production, au niveau atteint plus 20 Ko de marge : à baisser avec elle, jamais à relever sans raison. */
const LIMITE_GESTIONNAIRE = 6_842_000

let construit: boolean | undefined
function paquet() {
  if (!construit) {
    const lu = Bun.spawnSync(["node", "esbuild.js", "--production"], { cwd: RACINE, stdout: "pipe", stderr: "pipe" })
    expect(lu.exitCode, lu.stdout.toString() + lu.stderr.toString()).toBe(0)
    construit = true
  }
  return path.join(RACINE, "dist")
}

type Page = { nom: string; octets: number; lourds: [string, number][]; copies: Record<string, Record<string, number>>; demandeurs: string[] }
type Releve = { premier: string[]; suite: string[]; langues: Record<string, string[]>; poids: Page[] }
function releve(): Releve {
  paquet()
  return JSON.parse(fs.readFileSync(path.join(RACINE, "out", "kua-differe.json"), "utf8"))
}

/** Le nom du paquet npm d'un fichier, ou le fichier lui-même s'il est à nous. */
const nomPaquet = (fichier: string) => fichier.match(/.*node_modules\/((?:@[^/]+\/)?[^/]+)\//)?.[1] ?? fichier

/** Ce qui peut exister en deux exemplaires : des données et des fonctions qui ne retiennent rien d'un appel à l'autre. */
const SANS_ETAT = [/^@shikijs\/(langs|themes)$/, /^lodash-es$/, /^katex$/, /(^|\/)i18n\//]

function jouer(...arguments_: string[]) {
  const fixture = path.join(import.meta.dir, "page-allegee.fixture.ts")
  const lu = Bun.spawnSync([process.execPath, fixture, ...arguments_], { cwd: RACINE, stdout: "pipe", stderr: "pipe" })
  const sortie = lu.stdout.toString()
  const ligne = sortie.split("\n").find((l) => l.startsWith("RESULTAT:"))
  expect(ligne, (sortie + lu.stderr.toString()).slice(-3000)).toBeDefined()
  return JSON.parse(ligne!.slice("RESULTAT:".length))
}

const FAUX_MODULE = `export const nom = "vrai"; export default { valeur: 42 }`

/** Un paquet d'essai, construit avec le greffon de l'extension : des fichiers `.mjs`, comme les grammaires et mermaid. */
async function essai() {
  const dossier = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "kua-differe-")))
  const faux = path.join(dossier, "node_modules", "@shikijs", "langs")
  fs.mkdirSync(faux, { recursive: true })
  fs.writeFileSync(path.join(faux, "package.json"), `{"name":"@shikijs/langs","type":"module","exports":{"./*":"./*.mjs"}}`)
  fs.writeFileSync(path.join(faux, "faux.mjs"), FAUX_MODULE)
  fs.writeFileSync(path.join(dossier, "entree.mjs"), `window.demander = () => import("@shikijs/langs/faux")`)
  const { kuaDiffere } = require(path.join(RACINE, "script", "kua-differe.js"))
  await build({
    absWorkingDir: dossier,
    entryPoints: ["entree.mjs"],
    outfile: "dist/webview.js",
    bundle: true,
    format: "iife",
    platform: "browser",
    logLevel: "silent",
    plugins: [kuaDiffere({ racine: dossier })],
  })
  const lire = (nom: string) => fs.readFileSync(path.join(dossier, "dist", nom), "utf8")
  const [premier, suite] = [lire("webview.js"), lire("kua-suite.js")]
  fs.rmSync(dossier, { recursive: true, force: true })
  return { premier, suite }
}

type Balise = { src: string; nonce: string; onload?: () => void; onerror?: () => void; remove: () => void }

/** Une page réduite à ce que le chargeur touche : la balise en cours et celles qu'il ajoute. */
function page(code: { premier: string; suite: string }, presente: () => boolean) {
  const ajoutees: Balise[] = []
  const erreurs: unknown[] = []
  const attentes: (() => void)[] = []
  const saisie = { la: false }
  const contexte = vm.createContext({
    URL,
    console: { error: (...tout: unknown[]) => erreurs.push(tout) },
    // Les minuteries et le repos de la page ne passent que quand l'essai le dit.
    setTimeout: (suite: () => void) => void attentes.push(suite),
    requestIdleCallback: (suite: () => void) => void attentes.push(suite),
  })
  const document = {
    currentScript: { src: "https://hote/dist/webview.js", nonce: "jeton-essai" } as unknown,
    querySelector: () => (saisie.la ? {} : null),
    createElement: () => ({ src: "", nonce: "", remove: () => {} }),
    head: {
      appendChild: (balise: Balise) => {
        ajoutees.push(balise)
        queueMicrotask(() => {
          if (!presente()) return balise.onerror?.()
          vm.runInContext(code.suite, contexte)
          balise.onload?.()
        })
      },
    },
  }
  Object.assign(contexte, { window: contexte, document })
  vm.runInContext(code.premier, contexte)
  // Comme dans un navigateur : la balise en cours ne se lit plus une fois le fichier exécuté.
  document.currentScript = null
  const passer = () => attentes.splice(0).forEach((suite) => suite())
  /** Laisse passer les minuteries jusqu'à ce que la promesse soit réglée. */
  const jusquAuBout = async <T>(promesse: Promise<T>) => {
    let reglee = false
    const fin = () => void (reglee = true)
    promesse.then(fin, fin)
    for (let i = 0; i < 20 && !reglee; i++) {
      await new Promise((suite) => setImmediate(suite))
      passer()
    }
    return promesse
  }
  const demander = () => (contexte as unknown as { demander: () => Promise<{ nom: string; default: unknown }> }).demander()
  return { ajoutees, erreurs, demander, passer, jusquAuBout, saisie }
}

describe("kua page allegee", () => {
  // Une image d'internet dans une réponse de l'agent ferait partir ce que porte son adresse, sans rien demander : aucune.
  it("la règle du panneau et de la fenêtre « Agents » : les scripts d'avant, et aucune image venue d'internet", () => {
    expect(buildCspString("source:", "jeton", 4096)).toBe(
      "default-src 'none'; style-src 'unsafe-inline' source:; script-src 'nonce-jeton' 'wasm-unsafe-eval'; " +
        "worker-src source:; font-src source:; connect-src source: http://127.0.0.1:4096 http://localhost:4096 " +
        "ws://127.0.0.1:4096 ws://localhost:4096; img-src source: data:",
    )
    const hote = fs.readFileSync(path.join(RACINE, "src/agent-manager/vscode-host.ts"), "utf8")
    expect(hote).not.toContain("module:")
  })

  it("un import() détourné rend le vrai module, chargé par une seule balise qui porte le même jeton", async () => {
    const code = await essai()
    expect(code.premier).not.toContain('"vrai"')
    const { demander, ajoutees } = page(code, () => true)
    const [un, deux] = await Promise.all([demander(), demander()])
    expect([un.nom, un.default, deux.nom]).toEqual(["vrai", { valeur: 42 }, "vrai"])
    expect(ajoutees.map((balise) => [balise.src, balise.nonce])).toEqual([
      ["https://hote/dist/kua-suite.js", "jeton-essai"],
    ])
  })

  it("le second fichier est demandé au repos une fois la saisie là, sans qu'aucun module le réclame", async () => {
    const { ajoutees, passer, saisie } = page(await essai(), () => true)
    passer()
    expect(ajoutees).toEqual([])
    saisie.la = true
    passer()
    expect(ajoutees).toEqual([])
    passer()
    expect(ajoutees.map((balise) => balise.src)).toEqual(["https://hote/dist/kua-suite.js"])
  })

  it("un échec passager est rattrapé seul : ce qui attendait reçoit le module", async () => {
    let essais = 0
    const { demander, ajoutees, jusquAuBout } = page(await essai(), () => ++essais > 2)
    expect((await jusquAuBout(demander())).nom).toBe("vrai")
    expect(ajoutees.length).toBe(3)
  })

  it("après trois essais, l'échec est dit au journal, ne casse rien, et le prochain besoin redemande", async () => {
    let la = false
    const { demander, ajoutees, erreurs, jusquAuBout } = page(await essai(), () => la)
    await expect(jusquAuBout(demander())).rejects.toThrow("kua-suite.js")
    expect([ajoutees.length, erreurs.length]).toEqual([3, 1])
    la = true
    expect((await jusquAuBout(demander())).nom).toBe("vrai")
    expect(ajoutees.length).toBe(4)
  })

  it("le second fichier porte les gros morceaux et aucun exemplaire de solid", () => {
    const { premier, suite, poids } = releve()
    for (const page of poids) console.log(`${page.nom} ${page.octets} : ${JSON.stringify(page.lourds)}`)
    // Les paquets embarqués depuis plusieurs dossiers : c'est là que se cherche le poids en double.
    for (const page of poids) console.log(`${page.nom}, paquets en double : ${JSON.stringify(page.copies)}`)
    for (const page of poids) console.log(`${page.nom}, demandeurs de ces paquets : ${JSON.stringify(page.demandeurs)}`)
    expect(suite.filter((fichier) => /solid-js|solid-/.test(nomPaquet(fichier)))).toEqual([])
    for (const nom of ["mermaid", "@shikijs/langs", "@shikijs/themes"])
      expect(suite.map(nomPaquet), nom).toContain(nom)
    const solid = premier.filter((fichier) => /node_modules\/solid-js\//.test(fichier))
    expect(solid.length).toBeGreaterThan(0)
    expect(new Set(solid.map((fichier) => fichier.slice(0, fichier.lastIndexOf("solid-js/")))).size).toBe(1)
  }, 300_000)

  it("rien de ce qui retient un état n'existe en deux exemplaires", () => {
    const { premier, suite, langues } = releve()
    const deja = new Set(premier)
    const ensuite = [...suite, ...Object.values(langues ?? {}).flat()]
    const doubles = [...new Set(ensuite.filter((fichier) => deja.has(fichier)).map(nomPaquet))]
    console.log(`présents dans les deux fichiers : ${doubles.join(", ")}`)
    expect(doubles.filter((nom) => !SANS_ETAT.some((motif) => motif.test(nom)))).toEqual([])
  }, 300_000)

  it("la fenêtre « Agents » est allégée elle aussi, et le second fichier est là", () => {
    const octets = (nom: string) => fs.statSync(path.join(paquet(), nom)).size
    console.log(`agent-manager.js : ${octets("agent-manager.js")} octets ; kua-suite.js : ${octets("kua-suite.js")} octets`)
    expect(octets("agent-manager.js")).toBeLessThanOrEqual(LIMITE_GESTIONNAIRE)
    expect(octets("kua-suite.js")).toBeGreaterThan(5_000_000)
  }, 300_000)

  it("les icônes de fichiers et celles des fournisseurs sont posées toutes les deux, sans blancs inutiles", () => {
    const { planche } = require(path.join(RACINE, "script", "kua-planches.js"))
    const posees: { id: string; style: object; innerHTML: string }[] = []
    const document = {
      body: { appendChild: (el: (typeof posees)[number]) => posees.push(el) },
      getElementById: (id: string) => posees.find((el) => el.id === id) ?? null,
      createElement: () => ({ id: "", style: {}, innerHTML: "" }),
    }
    const symboles = (svg: string) => svg.match(/<symbol\b[^>]*>/g) ?? []
    const planches = ["file-icons", "provider-icons"].map((nom) => {
      const fichier = path.join(RACINE, "..", "ui", "src", "components", nom, "sprite.svg")
      const svg = fs.readFileSync(fichier, "utf8")
      vm.runInNewContext(planche(fichier, svg).replace('export default "";', ""), { document })
      vm.runInNewContext(planche(fichier, svg).replace('export default "";', ""), { document })
      return svg
    })
    expect(posees.map((el) => symboles(el.innerHTML))).toEqual(planches.map(symboles))
    expect(posees[0]!.innerHTML).not.toMatch(/>\s+</)
    const page = fs.readFileSync(path.join(paquet(), "agent-manager.js"), "utf8")
    for (const el of posees) expect(page.includes(JSON.stringify(el.id)), el.id).toBe(true)
  }, 300_000)

  it("les dictionnaires des autres langues ont chacun leur fichier, hors du second", () => {
    const { suite, langues } = releve()
    expect(suite.filter((fichier) => fichier.includes("language-dictionaries"))).toEqual([])
    const fichiers = Object.keys(langues ?? {}).sort()
    expect(fichiers).toContain("kua-langue-de.js")
    expect(fichiers.length).toBeGreaterThanOrEqual(15)
    for (const nom of fichiers) expect(fs.statSync(path.join(paquet(), nom)).size, nom).toBeLessThan(1_000_000)
  }, 300_000)

  it("le premier fichier ne porte pas de bibliothèque d'essais", () => {
    const { premier } = releve()
    expect(premier.filter((fichier) => /node_modules\/fast-check\//.test(fichier)).slice(0, 3)).toEqual([])
  }, 300_000)

  it("le premier fichier ne porte pas le lecteur d'animations, dont le seul usage est masqué", () => {
    const { premier } = releve()
    expect(premier.filter((fichier) => /node_modules\/@lottiefiles\//.test(fichier)).slice(0, 3)).toEqual([])
  }, 300_000)

  it("aucune page n'embarque zod depuis deux dossiers", () => {
    const { premier, suite, langues, poids } = releve()
    const zod = /^.*node_modules\/zod\//
    const tous = [...premier, ...suite, ...Object.values(langues).flat()]
    expect([...new Set(tous.flatMap((fichier) => fichier.match(zod) ?? []))]).toHaveLength(1)
    for (const page of poids) expect(Object.keys(page.copies.zod ?? {}), page.nom).toEqual([])
  }, 300_000)

  it("le lecteur d'animations retiré, son moteur `.wasm` n'est plus livré", () => {
    expect(fs.existsSync(path.join(paquet(), "dotlottie-player.wasm"))).toBe(false)
  }, 300_000)

  it("sur le paquet construit : mermaid s'exécute avec le DOMPurify du premier fichier, un dictionnaire se lit", () => {
    paquet()
    const lu = jouer("paquet")
    expect(lu.diagramme).toContain("flowchart")
    expect(lu.passages).toBeGreaterThan(0)
    expect(lu.phrases).toBeGreaterThan(300)
  }, 300_000)

  for (const [sorte, nom] of [["diff", "la première modification de fichier"], ["fichier", "le premier fichier"]])
    for (const panne of [false, true])
      it(`${nom} d'une vue neuve se lit sans attendre, ${panne ? "même sans second fichier" : "puis se colore"}`, () => {
        const { avant, apres } = jouer("diff", sorte, panne ? "panne" : "")
        expect(avant.texte).toContain("return prix * 2")
        expect(apres.texte).toContain("return prix * 2")
        if (!panne) expect(apres.couleurs).toBeGreaterThanOrEqual(3)
      }, 300_000)
})
