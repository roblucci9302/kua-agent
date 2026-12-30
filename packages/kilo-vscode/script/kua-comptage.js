// kua_change: fichier de Kua. Greffon esbuild de l'extension : les deux dictionnaires de comptage (1,75 Mo) ne sont plus
// dans `extension.js`, lu à chaque ouverture. Chacun est construit dans un fichier voisin, que countTokens.ts lit par
// `require` au premier comptage qui le demande.

const path = require("path")

/** Les modules laissés à part, tels que countTokens.ts les demande. */
const A_PART = /^\.\/(llamaTokenizer|kua-cl100k)\.js$/

const comptageAPart = {
  name: "kua-comptage",
  setup(build) {
    const sources = new Map()
    build.onResolve({ filter: A_PART }, (args) => {
      sources.set(path.basename(args.path), path.join(args.resolveDir, args.path))
      return { path: args.path, external: true }
    })
    build.onEnd(async (result) => {
      if (result.errors.length) return
      const { outfile, absWorkingDir, minifySyntax, minifyWhitespace, sourcemap } = build.initialOptions
      const dossier = path.dirname(path.resolve(absWorkingDir ?? process.cwd(), outfile))
      await Promise.all(
        [...sources].map(([nom, source]) =>
          build.esbuild.build({
            entryPoints: [source],
            outfile: path.join(dossier, nom),
            bundle: true,
            format: "cjs",
            platform: "node",
            minifySyntax,
            minifyWhitespace,
            sourcemap,
            sourcesContent: false,
            logLevel: "silent",
          }),
        ),
      )
    })
  },
}

module.exports = { comptageAPart }
