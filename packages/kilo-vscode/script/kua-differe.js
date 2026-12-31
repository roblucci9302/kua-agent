// kua_change: fichier de Kua. Greffon esbuild de la page de l'agent : les `import()` des gros modules feuilles (dessins,
// grammaires et thèmes de coloration, dictionnaires des autres langues) ne sont plus dans le premier fichier. Ils sont
// construits dans des fichiers classiques (`dist/kua-suite.js`, un `kua-langue-<code>.js` par dictionnaire), que la page
// charge ensuite avec le même jeton de sécurité (webview-ui/src/kua/differe.ts) : la règle des scripts ne change pas,
// ce qu'un découpage en modules demandait.
//
// Un module mis dans un de ces fichiers ne doit retenir aucun état partagé avec le premier : il en existerait deux
// exemplaires. L'essai tests/unit/kua/page-allegee.test.ts le vérifie sur le relevé écrit ici.

const fs = require("fs")
const path = require("path")

const SUITE = "kua-suite.js"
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

/** Où va un module détourné : un fichier par dictionnaire, les autres dans la suite. */
function fichierDe(cle) {
  const langue = cle.match(/language-dictionaries\/(\w+)\.ts$/)
  return langue ? `kua-langue-${langue[1]}.js` : SUITE
}

/**
 * `fast-check` fabrique des valeurs d'essai. La bibliothèque `effect` l'importe pour ses schémas (`Schema.toArbitrary`),
 * que la page n'appelle jamais : elle pesait 0,16 Mo dans le premier fichier. Un module vide prend sa place.
 */
function sansEssais(build) {
  build.onResolve({ filter: /^fast-check$/ }, () => ({ path: "fast-check", namespace: "kua-sans-essais" }))
  build.onLoad({ filter: /.*/, namespace: "kua-sans-essais" }, () => ({ contents: "module.exports = {}", loader: "js" }))
}

/**
 * `@lottiefiles/dotlottie-web` joue l'animation du logo de Kilo, que Kua ne monte nulle part (WelcomeEmptyState.tsx ;
 * l'essai « logo » de tests/unit/kua/noms.test.ts le vérifie). Elle pesait 0,65 Mo dans chaque page. Seul reste le
 * réglage que AnimatedKiloLogo.tsx pose dès son chargement : monter le logo échouerait aussitôt.
 */
function sansAnimations(build) {
  const filtre = { filter: /.*/, namespace: "kua-sans-animations" }
  build.onResolve({ filter: /^@lottiefiles\/dotlottie-web$/ }, (args) => ({ path: args.path, namespace: filtre.namespace }))
  build.onLoad(filtre, () => ({ contents: "module.exports = { DotLottie: { setWasmUrl() {} } }", loader: "js" }))
}

/**
 * La page embarquait zod deux fois (0,46 Mo chacun), `extension.js` aussi (0,59 Mo chacun) : 4.6.6, l'épingle du dépôt, et 4.6.7, celui de l'extension, qui ne
 * diffèrent que par leur numéro. Tous les demandeurs d'une page reçoivent celui que résout `packages/kilo-vscode` ;
 * s'il est introuvable, la construction échoue. Ni `package.json` ni `bun.lock` ne changent.
 */
const unSeulZod = {
  name: "kua-un-seul-zod",
  setup(build) {
    build.onResolve({ filter: /^zod(\/.*)?$/ }, (args) => {
      if (args.pluginData === "kua") return
      return build.resolve(args.path, { kind: args.kind, resolveDir: path.join(__dirname, ".."), pluginData: "kua" })
    })
  },
}

/**
 * `@clack/prompts` pose des questions dans un terminal. Le paquet de la passerelle héritée l'importe pour la connexion en
 * ligne de commande, que l'extension n'appelle jamais : un module vide prend sa place dans `extension.js`.
 */
const sansTerminal = {
  name: "kua-sans-terminal",
  setup(build) {
    build.onResolve({ filter: /^@clack\/prompts$/ }, () => ({ path: "clack", namespace: "kua-sans-terminal" }))
    build.onLoad({ filter: /.*/, namespace: "kua-sans-terminal" }, () => ({ contents: "module.exports = {}", loader: "js" }))
  },
}

/** Le module que le premier fichier met à la place : `import()` attend son `then`, donc l'autre fichier. */
function detour(cle) {
  return {
    contents: `const { attendre } = require(${JSON.stringify(CHARGEUR)}); module.exports = attendre(${JSON.stringify(cle)}, ${JSON.stringify(fichierDe(cle))})`,
    loader: "js",
    resolveDir: path.dirname(CHARGEUR),
  }
}

/** Les paquets qu'une page embarque depuis plusieurs dossiers, avec ce que pèse chacun de ces dossiers. */
function copies(inputs) {
  const paquets = {}
  for (const [fichier, { bytesInOutput }] of Object.entries(inputs)) {
    const [, dossier, nom] = fichier.match(/^(.*node_modules\/((?:@[^/]+\/)?[^/]+)\/)/) ?? []
    if (!nom) continue
    const dossiers = (paquets[nom] ??= {})
    dossiers[dossier] = (dossiers[dossier] ?? 0) + bytesInOutput
  }
  return Object.fromEntries(Object.entries(paquets).filter(([, dossiers]) => Object.keys(dossiers).length > 1))
}

/** Qui, dans la page, importe un paquet embarqué en double : « demandeur -> fichier reçu ». */
function demandeurs(inputs, metafile, doubles) {
  const paquet = (fichier) => fichier.match(/^.*node_modules\/((?:@[^/]+\/)?[^/]+)\//)?.[1]
  return Object.keys(inputs).flatMap((fichier) =>
    (metafile.inputs[fichier]?.imports ?? [])
      .filter(({ path: recu }) => inputs[recu] && doubles[paquet(recu)] && paquet(fichier) !== paquet(recu))
      .map(({ path: recu }) => `${fichier} -> ${recu}`),
  )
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
      const doubles = copies(sortie.inputs)
      return { nom, octets: sortie.bytes, lourds, copies: doubles, demandeurs: demandeurs(sortie.inputs, metafile, doubles) }
    })
}

/**
 * Ce qui pèse dans `extension.js`, chargé à chaque ouverture : les paquets embarqués en double, puis les dix plus gros
 * paquets. Quinze lignes au plus, lues dans le journal de la construction.
 */
function poidsExtension(metafile) {
  const inputs = Object.values(metafile.outputs).find((sortie) => sortie.entryPoint)?.inputs ?? {}
  const paquets = {}
  for (const [fichier, { bytesInOutput }] of Object.entries(inputs)) {
    const nom = fichier.match(/^.*node_modules\/((?:@[^/]+\/)?[^/]+)\//)?.[1] ?? "(hors node_modules)"
    paquets[nom] = (paquets[nom] ?? 0) + bytesInOutput
  }
  const doubles = Object.entries(copies(inputs)).map(([nom, dossiers]) => [nom, Object.keys(dossiers).length])
  return [
    ...doubles.slice(0, 5).map(([nom, nombre]) => `double ${nom} ${nombre} copies`),
    ...Object.entries(paquets)
      .sort((a, b) => b[1] - a[1])
      .slice(0, 10)
      .map(([nom, octets]) => `paquet ${octets} ${nom}`),
  ].map((ligne) => `[kua-poids] ${ligne}`)
}

function kuaDiffere({ racine = path.join(__dirname, "..") } = {}) {
  const retenus = new Map()
  const cle = (fichier) => path.relative(racine, fichier).split(path.sep).join("/")
  const retenir = (fichier) => {
    retenus.set(cle(fichier), fichier)
    return cle(fichier)
  }

  /** Construit chaque fichier chargé ensuite : il ajoute ses modules à `window.__kuaSuite`. */
  async function suites(build) {
    const { minify, sourcemap, loader, absWorkingDir } = build.initialOptions
    const lots = new Map()
    for (const nom of [...retenus.keys()].sort()) {
      const ligne = `${JSON.stringify(nom)}: () => import(${JSON.stringify(retenus.get(nom))}),`
      lots.set(fichierDe(nom), [...(lots.get(fichierDe(nom)) ?? []), ligne])
    }
    return Promise.all(
      [...lots].map(async ([fichier, lignes]) => {
        const contents = `window.__kuaSuite = Object.assign(window.__kuaSuite ?? {}, {\n${lignes.join("\n")}\n})`
        const lu = await build.esbuild.build({
          absWorkingDir,
          stdin: { contents, resolveDir: racine, loader: "js" },
          outfile: path.join(racine, "dist", fichier),
          bundle: true,
          format: "iife",
          platform: "browser",
          minify,
          sourcemap,
          sourcesContent: false,
          loader,
          logLevel: "silent",
          metafile: true,
          plugins: [partage, unSeulZod],
        })
        return [fichier, lu]
      }),
    )
  }

  return {
    name: "kua-differe",
    setup(build) {
      build.initialOptions.metafile = true
      build.initialOptions.inject = [...(build.initialOptions.inject ?? []), ...DE_TETE]
      build.onStart(() => retenus.clear())
      sansEssais(build)
      sansAnimations(build)
      unSeulZod.setup(build)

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
        const seconds = await suites(build)
        const releve = path.join(racine, RELEVE)
        fs.mkdirSync(path.dirname(releve), { recursive: true })
        const entrees = (metafile) => Object.keys(metafile.inputs)
        // Un dictionnaire détourné garde son nom dans le premier relevé : ce n'est que son détour.
        const premier = entrees(result.metafile).filter((fichier) => !retenus.has(cle(path.resolve(fichier))))
        const langues = Object.fromEntries(seconds.filter(([nom]) => nom !== SUITE).map(([nom, lu]) => [nom, entrees(lu.metafile)]))
        const principal = seconds.find(([nom]) => nom === SUITE)
        const dans = principal ? entrees(principal[1].metafile) : []
        fs.writeFileSync(releve, JSON.stringify({ premier, suite: dans, langues, poids: poids(result) }))
      })
    },
  }
}

module.exports = { kuaDiffere, poidsExtension, sansTerminal, unSeulZod }
