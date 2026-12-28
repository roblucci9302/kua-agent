// De quoi fabriquer des projets jetables et des clés tirées au hasard, de la forme attendue.
import { randomBytes } from "node:crypto"
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { dirname, join } from "node:path"
import { after } from "node:test"

export const CLE_ANTHROPIC = `${"sk-"}ant-essai-${randomBytes(24).toString("hex")}`
export const CLE_OPENROUTER = `${"sk-"}or-v1-${randomBytes(32).toString("hex")}`

const jetables = []
after(() => jetables.forEach((dossier) => rmSync(dossier, { recursive: true, force: true })))

export function dossier(fichiers = {}) {
  const racine = mkdtempSync(join(tmpdir(), "kua-relecture-"))
  jetables.push(racine)
  for (const [chemin, contenu] of Object.entries(fichiers)) {
    mkdirSync(dirname(join(racine, chemin)), { recursive: true })
    writeFileSync(join(racine, chemin), contenu)
  }
  return racine
}

/** Un projet déjà lu, tel que la relecture le reçoit. */
export const lu = (fichiers) => new Map(Object.entries(fichiers).map(([chemin, contenu]) => [chemin, contenu.split("\n")]))
