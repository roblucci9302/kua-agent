// kua_change: fichier propre à Kua. Joué par tests/unit/kua/essais-entre-eux.test.ts, dans cet ordre : deux essais qui remplacent
// l'éditeur ou les fichiers, puis ce qu'un essai suivant doit retrouver.
import { describe, expect, it } from "bun:test"
import * as fs from "node:fs/promises"
import os from "node:os"
import path from "node:path"
import * as vscode from "vscode"

await import("../../unit/auto-approve.test")
await import("../../unit/legacy-migration/path.test")

describe("après les autres essais", () => {
  it("un réglage écrit ne répond pas pour tous les autres", async () => {
    await vscode.workspace.getConfiguration("essai").update("un", true)
    expect(vscode.workspace.getConfiguration("essai").get<unknown>("autre", "repli")).toBe("repli")
  })

  it("un lien se lit jusqu'au vrai fichier", async () => {
    const dossier = await fs.mkdtemp(path.join(os.tmpdir(), "kua-lien-"))
    await fs.writeFile(path.join(dossier, "vrai"), "")
    await fs.symlink(path.join(dossier, "vrai"), path.join(dossier, "lien"))
    expect(path.basename(await fs.realpath(path.join(dossier, "lien")))).toBe("vrai")
    await fs.rm(dossier, { recursive: true })
  })
})
