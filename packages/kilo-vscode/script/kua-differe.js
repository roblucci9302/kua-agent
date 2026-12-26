// kua_change: fichier de Kua. Greffon esbuild de la page de l'agent : les `import()` des gros modules feuilles (dessins,
// grammaires et thèmes de coloration, dictionnaires des autres langues) ne sont plus dans le premier fichier. Ils sont
// construits dans un second fichier classique, `dist/kua-suite.js`, que la page charge ensuite avec le même jeton de
// sécurité (webview-ui/src/kua/differe.ts) : la règle des scripts ne change pas, ce qu'un découpage en modules demandait.
//
// Un module mis dans le second fichier ne doit retenir aucun état partagé avec le premier : il en existerait deux
// exemplaires. L'essai tests/unit/kua/page-allegee.test.ts le vérifie sur le relevé écrit ici.

const fs = require("fs")
const path = require("path")

const SUITE = "dist/kua-suite.js"
const RELEVE = "out/kua-differe.json"
const CHARGEUR = path.join(__dirname, "..", "webview-ui", "src", "kua", "differe.ts")
/** Exécutés en tête de chaque page : le chargeur y lit la balise en cours, qui ne se lit plus ensuite. */
const DE_TETE = ["kua-partage.js", "kua-depart.ts"].map((nom) => path.join(__dirname, nom))

/** Les paquets détournés. `shiki/wasm` n'y est pas : Pierre garderait un moteur de coloration raté jusqu'à la fermeture. */
const PAQUETS = /^(mermaid|@shikijs\/(langs|themes)\/.+)$/
/** L'anglais est lu d'office et le français, langue de Kua, ne doit pas arriver en retard : les autres attendent. */
// Le filtre d'esbuild est une expression de Go, sans « sauf » : le français est écarté par D_OFFICE.
const DICTIONNAIRES = /[\\/]context[\\/]language-dictionaries[\\/]\w+\.ts$/
const D_OFFICE = "fr.ts"
const COMMUN = ".cjs"

/**
 * DOMPurify retient des crochets posés par l'application (liens du texte) : mermaid doit avoir le même. Le premier
 * fichier le range sur `window` (kua-partage.js), le second l'y reprend au lieu d'en embarquer un autre.
 */
const partage = {
  name: "kua-partage",
  setup(build) {
    build.onResolve({ filter: /^dompurify$/ }, () => ({ path: "dompurify", namespace: "kua-partage" }))
    build.onLoad({ filter: /.*/, namespace: "kua-partage" }, () => ({
      contents: "module.exports = window.__kuaPartage.dompurify",
      loader: "js",
    }))
  },
}

/** Le module que le premier fichier met à la place : `import()` attend son `then`, donc le second fichier. */
function detour(cle) {
  return {
    contents: `const { attendre } = require(${JSON.stringify(CHARGEUR)}); module.exports = attendre(${JSON.stringify(cle)})`,
    loader: "js",
    resolveDir: path.dirname(CHARGEUR),
  }
}

/** Ce qui pèse le plus dans chaque page du premier relevé, pour savoir quoi détourner ensuite. */
function poids({ metafile }) {
  return Object.entries(metafile.outputs)
    .filter(([nom]) => nom.endsWith(".js"))
    .map(([nom, sortie]) => {
      const lourds = Object.entries(sortie.inputs)
        .map(([fichier, entree]) => [fichier.replace(/^.*node_modules\//, ""), entree.bytesInOutput])
        .sort((a, b) => b[1] - a[1])
        .slice(0, 40)
      return { nom, octets: sortie.bytes, lourds }
    })
}

function kuaDiffere({ racine = path.join(__dirname, "..") } = {}) {
  const retenus = new Map()
  const cle = (fichier) => path.relative(racine, fichier).split(path.sep).join("/")
  const retenir = (fichier) => {
    retenus.set(cle(fichier), fichier)
    return cle(fichier)
  }

  async function suite(build) {
    const { minify, sourcemap, loader, absWorkingDir } = build.initialOptions
    const lignes = [...retenus.keys()].sort().map((nom) => {
      return `${JSON.stringify(nom)}: () => import(${JSON.stringify(retenus.get(nom))}),`
    })
    return build.esbuild.build({
      absWorkingDir,
      stdin: { contents: `window.__kuaSuite = {\n${lignes.join("\n")}\n}`, resolveDir: racine, loader: "js" },
      outfile: path.join(racine, SUITE),
      bundle: true,
      format: "iife",
      platform: "browser",
      minify,
      sourcemap,
      sourcesContent: false,
      loader,
      logLevel: "silent",
      metafile: true,
      plugins: [partage],
    })
  }

  return {
    name: "kua-differe",
    setup(build) {
      build.initialOptions.metafile = true
      build.initialOptions.inject = [...(build.initialOptions.inject ?? []), ...DE_TETE]
      build.onStart(() => retenus.clear())

      build.onResolve({ filter: PAQUETS }, async (args) => {
        if (args.kind !== "dynamic-import" || args.pluginData === "kua") return
        const vrai = await build.resolve(args.path, {
          kind: args.kind,
          importer: args.importer,
          resolveDir: args.resolveDir,
          pluginData: "kua",
        })
        if (vrai.errors.length) return { errors: vrai.errors }
        // esbuild lit le format sur l'extension : un détour nommé `.mjs` ne recevrait pas `module` (« module is not defined »).
        return { path: `${retenir(vrai.path)}${COMMUN}`, namespace: "kua-differe" }
      })
      build.onLoad({ filter: /.*/, namespace: "kua-differe" }, (args) => detour(args.path.slice(0, -COMMUN.length)))
      build.onLoad({ filter: DICTIONNAIRES }, (args) => {
        if (path.basename(args.path) !== D_OFFICE) return detour(retenir(args.path))
      })

      build.onResolve({ filter: /^dompurify$/ }, (args) => {
        if (!args.importer.endsWith("kua-partage.js") || args.pluginData === "kua") return
        // Celui que lit le texte de la conversation, rangé chez le paquet d'interface partagé.
        return build.resolve(args.path, {
          kind: args.kind,
          resolveDir: path.join(__dirname, "..", "..", "ui"),
          pluginData: "kua",
        })
      })

      build.onEnd(async (result) => {
        if (result.errors.length) return
        const second = await suite(build)
        const releve = path.join(racine, RELEVE)
        fs.mkdirSync(path.dirname(releve), { recursive: true })
        const entrees = (metafile) => Object.keys(metafile.inputs)
        // Un dictionnaire détourné garde son nom dans le premier relevé : ce n'est que son détour.
        const premier = entrees(result.metafile).filter((fichier) => !retenus.has(cle(path.resolve(fichier))))
        // Relevé provisoire : qui importe la bibliothèque d'essais.
        const parents = (cible) => Object.entries(result.metafile.inputs).find(([, e]) => e.imports.some((i) => i.path === cible))?.[0]
        const chaine = [Object.keys(result.metafile.inputs).find((f) => /node_modules\/fast-check\//.test(f))]
        while (chaine.at(-1) && chaine.length < 14) chaine.push(parents(chaine.at(-1)))
        fs.writeFileSync(releve, JSON.stringify({ premier, suite: entrees(second.metafile), poids: poids(result), chaine }))
      })
    },
  }
}

module.exports = { kuaDiffere }
