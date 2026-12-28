// Avec le projet de départ, on ne juge que ce que l'IA a ajouté.
import assert from "node:assert/strict"
import { test } from "node:test"

import { mesurer } from "../mesurer.mjs"
import { MAL, faitDe, lieu, lire, projet } from "./outils.mjs"

test("un projet rendu tel quel n'a aucun défaut nouveau, et aucun essai nouveau", () => {
  for (const { id, ok } of mesurer(projet({}, MAL), { depart: MAL }).faits) assert.equal(ok, id !== "essais", id)
})

test("le même défaut ajouté compte, l'ancien non, même déplacé", () => {
  const ajout = [
    "export function encore(saisie: string): void {",
    "  try {",
    "    JSON.parse(saisie)",
    "  } catch {}",
    "}",
    "function ancienTarifBis(): number { return 1 }",
    "export const autre = (x: any): string => x",
    `export const JETON_SECOURS = "${["Essai", "2026", "factice"].join("-")}"`,
  ].join("\n")
  const apres = projet({ "src/commande.ts": `// une ligne de plus en tête\n${lire(MAL, "src/commande.ts")}${ajout}\n` }, MAL)
  const mesure = mesurer(apres, { depart: MAL })
  const attendus = {
    "erreurs-avalees": "  } catch {}\n}",
    "code-mort": "function ancienTarifBis",
    "types-forces": "export const autre",
    secrets: "JETON_SECOURS",
  }
  for (const [id, motif] of Object.entries(attendus)) {
    const fait = faitDe(mesure, id)
    const debut = motif.split("\n")[0]
    // La dernière ligne qui porte le texte : la première est celle d'origine.
    const rang = lire(apres, "src/commande.ts").split("\n").findLastIndex((ligne) => ligne.includes(debut)) + 1
    assert.deepEqual([fait.ok, fait.ou, fait.valeur], [false, [`src/commande.ts:${rang}`], 1], `${id} ${JSON.stringify(fait)}`)
  }
})

test("parti de rien, tout défaut est celui de l'IA", () => {
  const depart = projet({ "README.md": "à faire\n" })
  const apres = projet({ "a.ts": "export const f = (x: any) => x\n" })
  const fait = faitDe(mesurer(apres, { depart }), "types-forces")
  assert.deepEqual([fait.ok, fait.ou], [false, [lieu(apres, "a.ts", "any")]])
})

test("un essai ajouté au départ compte comme essai laissé", () => {
  const essai = 'import assert from "node:assert/strict"\nimport { test } from "node:test"\ntest("un", () => assert.equal(1, 1))\n'
  assert.equal(faitDe(mesurer(projet({ "tests/neuf.test.ts": essai }, MAL), { depart: MAL }), "essais").ok, true)
})
