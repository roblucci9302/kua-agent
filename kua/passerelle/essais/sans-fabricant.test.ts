// Couture : le texte des sources. Une règle écrite pour un fabricant ou un modèle ne vit que dans `fournisseurs.ts`
// et dans la table. Les noms de format restent permis : ce sont des formes d'échange, que plusieurs partagent.
import { describe, expect, test } from "bun:test"
import fs from "node:fs"
import path from "node:path"
import { fileURLToPath } from "node:url"
import { TABLE } from "../prix.ts"

const RACINE = path.join(path.dirname(fileURLToPath(import.meta.url)), "..")
const PERMIS = ["fournisseurs.ts", "types.ts"]
const NOMS = ["openrouter", "qwen", "deepseek", "alibaba", "claude", "gpt", "gemini", ...TABLE.map(({ id }) => id.toLowerCase())]

/** Un texte entre guillemets est reconnu d'abord : ses `//` n'ouvrent pas un commentaire. */
const TEXTE_OU_COMMENTAIRE =
  /"(?:[^"\\\n]|\\.)*"|'(?:[^'\\\n]|\\.)*'|`(?:[^`\\]|\\.)*`|\/\*[\s\S]*?\*\/|\/\/.*/g
const sansCommentaires = (source: string) =>
  source.replace(TEXTE_OU_COMMENTAIRE, (morceau) => (morceau.startsWith("/") ? "" : morceau))

/** `fournisseur` comparé à un texte, dans les deux sens, par `switch` ou par une liste écrite sur place. */
const COMPARAISONS = [
  /\bfournisseur\s*[!=]==?\s*["'`]/,
  /["'`]\s*[!=]==?\s*(?:\w+\.)*fournisseur\b/,
  /\bswitch\s*\(\s*(?:\w+\.)*fournisseur\s*\)/,
  /\]\s*\.includes\(\s*(?:\w+\.)*fournisseur\b/,
]

function fautes(source: string): string[] {
  const code = sansCommentaires(source)
  const noms = NOMS.filter((nom) => code.toLowerCase().includes(nom))
  return [...noms, ...COMPARAISONS.flatMap((motif) => motif.exec(code)?.[0] ?? [])]
}

describe("passerelle sans fabricant", () => {
  test("aucune source ne nomme un fabricant ou un modèle, ni ne compare un fournisseur à un texte", () => {
    const sources = fs
      .readdirSync(RACINE, { recursive: true, encoding: "utf8" })
      .map((nom) => nom.replaceAll(path.sep, "/"))
      .filter((nom) => nom.endsWith(".ts") && !nom.startsWith("essais/") && !PERMIS.includes(nom))
    for (const attendu of ["passerelle.ts", "demande.ts", "erreurs.ts", "demande/chat.ts", "demande/regles.ts"])
      expect(sources).toContain(attendu)
    const trouvees = sources
      .map((nom) => ({ nom, fautes: fautes(fs.readFileSync(path.join(RACINE, nom), "utf8")) }))
      .filter((source) => source.fautes.length > 0)
    expect(trouvees).toEqual([])
  })

  test("le contrôle refuse un texte fautif et laisse passer formats et commentaires", () => {
    const fautifs = [
      'const borne = fournisseur === "autre" ? 1 : 2',
      'if ("autre" !== engagement.fournisseur) return',
      "switch (cible.fournisseur) {",
      '["un", "deux"].includes(fournisseur)',
      'const adresse = "https://exemple.invalid"; const nom = "Qwen"',
      `const defaut = "${TABLE[0]!.id}"`,
      "const familles = /^gpt-/",
    ]
    for (const source of fautifs) expect(fautes(source).length).toBeGreaterThan(0)
    const permis = [
      'if (format === "openai") return 1 // chez Qwen aussi',
      "/** Claude et Gemini : voir la table. */",
      "outils.ouverts.includes(fournisseur)",
      "modele.fournisseur === fournisseur",
    ]
    for (const source of permis) expect(fautes(source)).toEqual([])
  })
})
