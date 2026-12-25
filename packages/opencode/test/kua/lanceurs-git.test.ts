// kua_change: un seul lanceur de git par paquet (M12b-1). C'est lui qui tient git dans la racine du projet
// (`@opencode-ai/core/kua/racine`) : un lancement à côté suivrait les réglages du projet. Cet essai lit les sources.
import { describe, expect, test } from "bun:test"
import { readdirSync, readFileSync } from "node:fs"
import path from "node:path"

const PAQUETS = path.join(import.meta.dir, "..", "..", "..")
const SOURCES = /\.(ts|tsx|js|mjs|cjs)$/
const HORS = new Set(["node_modules", "dist", "out", "test", "tests"])
/** Jamais dans l'application : les essais de bout en bout et la publication de Kilo. */
const HORS_DU_PRODUIT = new Set(["kilo-e2e", "script"])

/** Les lanceurs : eux seuls appellent git, avec `environnementGit` ou `detourGit`. */
const LANCEURS = [
  "core/src/cross-spawn-spawner.ts",
  "kilo-vscode/src/kua/git.ts",
  "kilo-vscode/src/util/process.ts",
  "opencode/src/kua/git.ts",
  "opencode/src/util/process.ts",
]
/** Ils lancent des programmes et nomment git, sans jamais le lancer. */
const EXCEPTIONS: Readonly<Record<string, string>> = {
  "core/src/shell.ts": "cherche le `bash` livré à côté de git, sous Windows",
  "opencode/src/kua/bac.ts": "« git » y est le nom d'un accord ; il ne lance que `id`",
  "opencode/src/cli/cmd/github.handler.ts": "nomme git dans ses erreurs ; `exec` y ouvre le navigateur",
}

/** Sans les lignes de commentaire ni les commentaires de fin de ligne ; un motif comme `src/**` reste entier. */
const sansCommentaires = (texte: string) => texte.replace(/^\s*(?:\/\/|\/\*|\*\s|\*\/).*$/gm, "").replace(/\s\/\/\s.*$/gm, "")

const MODULES = /(?:from|import\(|require\()\s*["'](?:(?:node:)?child_process|cross-spawn|execa|(?:@lydell\/)?node-pty|bun-pty)["']/
const TYPES_SEULS = /import\s+(?:type\s+[^;"']*?|\{(?:\s*type\s+[\w$]+(?:\s+as\s+[\w$]+)?\s*,?)+\s*\})\s*from\s*["'][^"']+["']/g
const COQUILLE = /import\s*\{[^}]*\$[^}]*\}\s*from\s*["']bun["']/
const GIT = /["'`]git(?:\.exe)?(?:["'`]|\s)/

/** Ce qui, dans ce texte, lance git sans passer par un lanceur. */
function reprocher(source: string): string[] {
  const texte = sansCommentaires(source).replace(TYPES_SEULS, "")
  const lance = MODULES.test(texte) || /\bBun\s*\.\s*(?:spawn|spawnSync|\$)/.test(texte) || COQUILLE.test(texte)
  return [
    /(?:from|import\(|require\()\s*["']simple-git["']/.test(texte) ? "simple-git" : undefined,
    lance && GIT.test(texte) ? "lancement direct" : undefined,
    // `.env()` de `simple-git` remplace toutes les variables, celles du lanceur comprises.
    /\bouvrirGit\b|\bSimpleGit\b/.test(texte) && /\)\s*\.env\(/.test(texte) ? "variables remplacées" : undefined,
  ].filter((reproche) => reproche !== undefined)
}

function* sources(dossier: string): Generator<string> {
  for (const entree of readdirSync(dossier, { withFileTypes: true })) {
    if (HORS.has(entree.name)) continue
    const chemin = path.join(dossier, entree.name)
    if (entree.isDirectory()) yield* sources(chemin)
    else if (SOURCES.test(entree.name) && !/[._](test|spec)\./.test(entree.name)) yield chemin
  }
}

describe("kua lanceurs de git", () => {
  test("aucun fichier du produit ne lance git autrement que par le lanceur de son paquet", () => {
    const lus = readdirSync(PAQUETS, { withFileTypes: true })
      .filter((paquet) => paquet.isDirectory() && !HORS_DU_PRODUIT.has(paquet.name))
      .flatMap((paquet) => {
        const present = readdirSync(path.join(PAQUETS, paquet.name))
        return ["src", "webview-ui"].filter((nom) => present.includes(nom)).map((nom) => path.join(PAQUETS, paquet.name, nom))
      })
      .flatMap((dossier) => [...sources(dossier)])
      .map((fichier) => ({ nom: path.relative(PAQUETS, fichier).split(path.sep).join("/"), texte: readFileSync(fichier, "utf8") }))
    expect(lus.length).toBeGreaterThan(1000)
    const trouves = lus
      .filter(({ nom }) => !LANCEURS.includes(nom) && !(nom in EXCEPTIONS))
      .flatMap(({ nom, texte }) => reprocher(texte).map((reproche) => `${nom} : ${reproche}`))
    expect(trouves).toEqual([])
    // Un lanceur, ou une exception, qui n'en est plus un sort de la liste.
    for (const nom of LANCEURS)
      expect([nom, /environnementGit|detourGit/.test(lus.find((un) => un.nom === nom)?.texte ?? "")]).toEqual([nom, true])
    for (const nom of Object.keys(EXCEPTIONS))
      expect([nom, reprocher(lus.find((un) => un.nom === nom)?.texte ?? "")]).toEqual([nom, ["lancement direct"]])
  })

  test("toutes les façons de lancer git sont reconnues, et le reste passe", () => {
    for (const source of [
      `import { simpleGit } from "simple-git"`,
      `import { spawn } from "child_process"\nspawn("git", ["log"])`,
      `import * as cp from "node:child_process"\nconst PROGRAMME = "git"\ncp.execFile(PROGRAMME)`,
      `import cp from 'child_process'\ncp.exec('git log')`,
      `const { execSync } = require("child_process")\nexecSync(\`git log\`)`,
      `const { spawn } = await import("node:child_process")\nspawn("git.exe")`,
      `import launch from "cross-spawn"\nlaunch("git")`,
      `Bun.spawn(["git", "log"])`,
      `Bun.spawnSync({ cmd: ["git", "log"] })`,
      `import { $ } from "bun"\nawait $\`git log\``,
      `import { ouvrirGit } from "./git"\nouvrirGit(ici).env(tout).raw(["fetch"])`,
    ])
      expect([source, reprocher(source).length]).toEqual([source, 1])
    for (const source of [
      `import type { SimpleGit } from "simple-git"`,
      `import { type SimpleGit } from "simple-git"`,
      `import type { ChildProcess } from "child_process"\nexec("git", ["log"])`,
      `import { spawn } from "child_process"\n// git\nspawn("node")`,
      `import { spawn } from "../util/process"\nspawn("git", ["log"])`,
    ])
      expect([source, reprocher(source)]).toEqual([source, []])
  })
})
