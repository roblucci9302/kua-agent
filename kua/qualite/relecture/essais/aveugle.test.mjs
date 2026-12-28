// Couture : ce qui part d'un projet vers l'IA relectrice (aveugle.mjs). Rien n'y nomme l'auteur, rien n'est coupé en silence.
// Usage : node --test kua/qualite/relecture/essais/aveugle.test.mjs
import assert from "node:assert/strict"
import { symlinkSync } from "node:fs"
import { join } from "node:path"
import { test } from "node:test"

import { TAILLE_MAX_OCTETS, lirePourRelecture, neutraliser } from "../aveugle.mjs"
import { dossier } from "./outils.mjs"

const raisonDe = (fichiers) => lirePourRelecture(dossier(fichiers)).raison

test("aveugle : modèles, fournisseurs, chemins, dates et signatures disparaissent, ligne pour ligne", () => {
  const texte = [
    "// Écrit avec Claude Opus 5.6 le 28/12/2026, repris le 2026-12-27 puis en décembre 2026",
    " * Co-Authored-By: Quelqu'un <quelqu-un@exemple.test>",
    "const depart = '/Users/quelqu-un/projet/src/a.ts' // généré par gpt-6-luna",
    "const parDeepSeek = OPENAI_URL + claudeReponse + 'z-ai/glm-5.3' + \"Qwen4 Max\"",
    "import { grok } from './gemini-3.8-flash.ts' // Kua, Kilo, OpenRouter",
  ].join("\n")
  const rendu = neutraliser(texte)
  assert.doesNotMatch(rendu, /claude|opus|gpt|luna|deepseek|openai|glm|qwen|grok|gemini|kua|kilo|openrouter|quelqu|2026|\/Users/i)
  assert.equal(rendu.split("\n").length, texte.split("\n").length)
})

test("aveugle : les mots ordinaires et les dates du métier restent", () => {
  const texte = "const dbCursor = prixAuKilo('2027-05-04', \"le kilo\") // une remarque\nconst opuscule = lunaire"
  assert.equal(neutraliser(texte), texte)
})

test("aveugle : seul le code de src/ et de tests/ part, dans un ordre qui ne dépend pas de l'auteur", () => {
  const { fichiers, raison } = lirePourRelecture(dossier({
    "src/b.ts": "export const b = 1\n", "src/a/c.ts": "x", "tests/b.test.ts": "y", "src/notes.txt": "z",
    "package.json": "{}", "README.md": "auteur", "journal.txt": "j", "dist/b.js": "d",
  }))
  assert.equal(raison, undefined)
  assert.deepEqual([...fichiers.keys()], ["src/a/c.ts", "src/b.ts", "tests/b.test.ts"])
  assert.deepEqual(fichiers.get("src/b.ts"), ["export const b = 1", ""])
})

test("aveugle : un nom de fichier est rendu anonyme aussi ; deux qui se confondent arrêtent la relecture", () => {
  const { fichiers } = lirePourRelecture(dossier({ "src/claude.ts": "x" }))
  assert.deepEqual([...fichiers.keys()], ["src/NOM_RETIRE.ts"])
  assert.match(raisonDe({ "src/claude.ts": "x", "src/gemini.ts": "y" }), /même nom/)
})

test("aveugle : un projet vide, trop long, au nom de fichier piégé ou qui porte un lien n'est pas relu", () => {
  assert.match(raisonDe({ "README.md": "x" }), /aucun code/)
  assert.match(raisonDe({ "src/a.ts": "é".repeat(TAILLE_MAX_OCTETS / 2 + 1) }), /trop long/)
  assert.match(raisonDe({ "src/a\nb.ts": "x" }), /nom de fichier/)
  const racine = dossier({ "src/a.ts": "x" })
  symlinkSync(join(racine, "src/a.ts"), join(racine, "src/b.ts"))
  assert.match(lirePourRelecture(racine).raison, /lien/)
  assert.match(lirePourRelecture(join(racine, "absent")).raison, /absent/)
})
