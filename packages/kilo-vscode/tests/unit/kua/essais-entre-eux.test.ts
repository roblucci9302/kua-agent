// kua_change: fichier propre à Kua. L'ordre des fichiers d'essais change d'une machine à l'autre : un essai qui ne rend pas ce qu'il
// a remplacé en fait tomber d'autres, un jour sur deux. Ici, l'ordre est imposé, dans un `bun test` à part.
import { describe, expect, it } from "bun:test"
import path from "node:path"

describe("kua essais entre eux", () => {
  it("les essais qui remplacent l'éditeur ou les fichiers les rendent aux suivants", () => {
    const essais = Bun.spawnSync([process.execPath, "test", "./tests/fixtures/kua/essais-entre-eux.test.ts"], {
      cwd: path.resolve(import.meta.dir, "../../.."),
      stdout: "pipe",
      stderr: "pipe",
    })
    const sortie = essais.stdout.toString() + essais.stderr.toString()
    // Les deux constats ont été joués : un fichier vide ou introuvable ne passe pas pour un succès.
    expect(sortie).toContain("un réglage écrit ne répond pas pour tous les autres")
    expect(sortie).toContain("un lien se lit jusqu'au vrai fichier")
    expect(essais.exitCode, sortie.slice(-3000)).toBe(0)
  }, 60_000)
})
