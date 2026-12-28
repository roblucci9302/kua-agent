// kua_change: essais de Kua. La vraie garde du fichier non enregistré, et ses trois branchements : la vue comparée à la base,
// la page d'une demande et le Gestionnaire d'agents. Couture : `hoteRefus` et le catalogue, avec les documents de l'éditeur.
import { afterEach, describe, expect, it } from "bun:test"
import * as path from "node:path"
import * as vscode from "vscode"
import { WorktreeDiffController } from "../../src/agent-manager/worktree-diff-controller"
import type { WorktreeStateManager } from "../../src/agent-manager/WorktreeStateManager"
import { diffFile } from "../../src/agent-manager/local-diff"
import { DiffSourceCatalog } from "../../src/diff/sources/catalog"
import { hoteRefus } from "../../src/kua/refuser-hote"
import type { KiloConnectionService } from "../../src/services/cli-backend"
import { changement, depot, dossierNeuf, ecrire, lire, ranger, vraiGit } from "./kua/decor-refuser"

// Le double de l'éditeur : son tableau est en lecture seule pour les types, pas pour l'essai.
const documents = vscode.workspace.textDocuments as unknown as unknown[]
const montrer = (fsPath: string, isDirty: boolean, scheme = "file") => {
  documents.splice(0)
  documents.push({ isDirty, uri: { scheme, fsPath } })
}

function scene() {
  const dossier = depot({ "a.txt": "départ\n" })
  const chemin = ecrire(dossier, "a.txt", "agent\n")
  const vu = changement("a.txt", "départ\n", "agent\n")
  const message = { data: { info: { role: "user", summary: { diffs: [vu] } } } }
  // Du service de connexion, ces pages n'utilisent que la lecture d'un message.
  const connexion = { getClient: () => ({ session: { message: async () => message } }) } as unknown as KiloConnectionService
  return { dossier, chemin, catalogue: new DiffSourceCatalog(connexion) }
}

afterEach(() => {
  documents.splice(0)
  ranger()
})

describe("kua refuser hote", () => {
  it("reconnaît le fichier non enregistré, pas un fichier enregistré, voisin ou virtuel", () => {
    const { ouvert } = hoteRefus({ git: vraiGit(), echecs: false })
    const chemin = ecrire(dossierNeuf(), "a.txt", "a\n")
    const cas = [
      [chemin, true, "file", true],
      [chemin, false, "file", false],
      [`${chemin}x`, true, "file", false],
      [chemin, true, "git", false],
    ] as const
    for (const [fsPath, modifie, scheme, attendu] of cas) {
      montrer(fsPath, modifie, scheme)
      expect(ouvert(chemin)).toBe(attendu)
    }
  })

  it("un nom accentué écrit de l'autre façon est le même fichier", () => {
    const dossier = dossierNeuf()
    const { ouvert } = hoteRefus({ git: vraiGit(), echecs: false })
    montrer(path.join(dossier, "été.txt".normalize("NFD")), true)
    expect(ouvert(path.join(dossier, "été.txt".normalize("NFC")))).toBe(true)
  })

  it("la vue comparée à la base et la page d'une demande n'écrivent pas par-dessus", async () => {
    for (const page of ["workspace", "turn:s:m"]) {
      const { dossier, chemin, catalogue } = scene()
      const source = catalogue.build(page, { workspaceRoot: dossier, dir: dossier, baseBranch: "base", git: vraiGit(), log: () => undefined })
      montrer(chemin, true)
      expect([page, (await source.revert?.("a.txt"))?.ok]).toEqual([page, false])
      expect(lire(dossier, "a.txt")).toBe("agent\n")
      montrer(chemin, false)
      expect([page, (await source.revert?.("a.txt"))?.ok]).toEqual([page, true])
      expect(lire(dossier, "a.txt")).toBe("départ\n")
      source.dispose?.()
      catalogue.dispose()
    }
  })

  it("le Gestionnaire d'agents non plus", async () => {
    const { dossier, chemin, catalogue } = scene()
    const git = vraiGit()
    const copie = { id: "w1", path: dossier, parentBranch: "base" }
    const envois: unknown[] = []
    const controle = new WorktreeDiffController({
      // De l'état du Gestionnaire, un rétablissement ne lit que la copie de travail.
      getState: () => ({ getSession: () => undefined, getWorktree: () => copie }) as unknown as WorktreeStateManager,
      getRoot: () => dossier,
      getStateReady: () => undefined,
      catalog: catalogue,
      git,
      localDiffFile: (dir, base, file) => diffFile(git, dir, base, file),
      post: (envoi) => envois.push(envoi),
      log: () => undefined,
    })
    montrer(chemin, true)
    await controle.revert("w1#branch", "a.txt")
    expect(lire(dossier, "a.txt")).toBe("agent\n")
    montrer(chemin, false)
    await controle.revert("w1#branch", "a.txt")
    expect(envois).toHaveLength(2)
    expect(lire(dossier, "a.txt")).toBe("départ\n")
    controle.stop()
    catalogue.dispose()
  })
})
