// kua_change: allumer les formateurs ou les serveurs de langage dans les Réglages s'enregistre vraiment (M12b-3b, lot B).
// La vue envoie `true` : `kilo-vscode/tests/unit/kua/reglages.test.ts`. Ici, le vrai enregistreur, sur un vrai fichier.
import { describe, expect, test } from "bun:test"
import { existsSync, readFileSync } from "node:fs"
import { KilocodeConfigOverlay } from "@/kilocode/config/overlay"
import { KilocodeConfigWriter } from "@/kilocode/config/writer"
import { tmpdir } from "../fixture/fixture"

describe("kua interrupteurs", () => {
  test.each(["formatter", "lsp"])("%s : `true` s'enregistre dans un fichier vide ; `{}` n'écrit rien", async (nom) => {
    await using projet = await tmpdir()
    const lieu = { scope: "project", directory: projet.path } as const
    const cible = await KilocodeConfigOverlay.target(lieu)
    const ecrire = async (valeur: unknown) => {
      expect(await KilocodeConfigWriter.write({ ...lieu, set: { [nom]: valeur } })).toMatchObject({ ok: true })
      return existsSync(cible.path) ? JSON.parse(readFileSync(cible.path, "utf8"))[nom] : undefined
    }
    expect(await ecrire({})).toBeUndefined()
    expect(await ecrire(true)).toBe(true)
    expect(await ecrire(false)).toBe(false)
    expect(await ecrire(true)).toBe(true)
  })
})
