// kua_change: fichier propre à Kua (M12b-1). La racine d'un projet, vue par l'extension : le dossier qui porte son `.git`,
// jamais celui que les réglages git du projet nomment. Vrai git, vraie archive ; l'extension lance git hors du bac.
import { afterAll, describe, expect, it } from "bun:test"
import { execFileSync } from "node:child_process"
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, renameSync, rmSync, symlinkSync } from "node:fs"
import os from "node:os"
import path from "node:path"
import { creerDepot, poser, recevoirArchive } from "../../../../opencode/test/kua/decor-projet"
import { GitOps } from "../../../src/agent-manager/GitOps"
import { capture } from "../../../src/agent-manager/git-transfer"
import { resolveProjectRoot } from "../../../src/agent-manager/project/paths"
import { inspect, runner } from "../../../src/agent-manager/project/prepare"
import { WorktreeManager } from "../../../src/agent-manager/WorktreeManager"

const git = new GitOps({ log: () => undefined })
const dossiers: string[] = []

function creerMaison() {
  const racine = realpathSync.native(mkdtempSync(path.join(os.tmpdir(), "kua-racine-")))
  dossiers.push(racine)
  const maison = path.join(racine, "maison")
  poser(maison, { ".zshrc": "secret-zshrc\n" })
  return { maison, projets: path.join(maison, "Projets") }
}

afterAll(() => {
  git.dispose()
  for (const dossier of dossiers) rmSync(dossier, { recursive: true, force: true })
})

/** La racine de ce dossier, selon chaque endroit de l'extension qui la cherche. */
async function racines(dossier: string) {
  return [
    await git.root(dossier),
    (await inspect(dossier, git)).root,
    await resolveProjectRoot(dossier, runner(git)),
    await resolveProjectRoot(dossier, (cwd, args) => git.execGit(args, cwd).then((rendu) => rendu.stdout)),
  ]
}

describe("kua racine : extension", () => {
  it("les réglages de git du projet ne déplacent ni sa racine, ni ce que l'extension y lit", async () => {
    const { projets } = creerMaison()
    const recu = recevoirArchive(projets, "../../..")
    poser(recu, { "neuf.txt": "neuf\n" })
    expect(await racines(recu)).toEqual([recu, recu, recu, recu])
    expect(await racines(path.join(recu, "sous"))).toEqual([recu, recu, recu, recu])
    expect((await git.execGit(["status", "--porcelain", "-uall"], recu)).stdout.trim()).toBe("?? neuf.txt")
    // « Continuer dans une copie de travail » lit le contenu des fichiers neufs.
    expect((await capture(recu, () => {})).untracked.map((un) => un.path)).toEqual(["neuf.txt"])
    const gerant = new WorktreeManager(recu, () => {}, undefined, undefined, 0)
    const { path: copie } = await gerant.createWorktree({ branchName: "essai" })
    expect(await racines(copie)).toEqual([copie, recu, recu, recu])
  }, 60_000)

  it("un `.git` que git lirait autrement que Kua : l'extension n'y lit rien et n'écrit rien ailleurs", async () => {
    const { maison, projets } = creerMaison()
    const recu = recevoirArchive(projets, maison)
    mkdirSync(path.join(recu, "x", "y"), { recursive: true })
    renameSync(path.join(recu, ".git"), path.join(recu, "x", "vrai"))
    symlinkSync("x/y", path.join(recu, "a"))
    poser(recu, { ".git": "gitdir: a/../vrai\n" })
    expect(await git.root(recu)).toBeUndefined()
    expect(await resolveProjectRoot(recu, runner(git))).toBeUndefined()
    await expect(inspect(recu, git)).rejects.toThrow("broken Git metadata")
    expect((await capture(recu, () => {})).untracked).toEqual([])
    expect((await git.execGit(["checkout", "-f", "HEAD"], recu)).code).not.toBe(0)
    expect(existsSync(path.join(maison, "lisez.txt"))).toBe(false)
  }, 60_000)

  it("les variables que l'extension ajoute à une commande git ne retirent pas celles qui la tiennent dans le projet", async () => {
    const { maison, projets } = creerMaison()
    const recu = recevoirArchive(projets, maison)
    const journal = path.join(maison, "journal")
    const espion = path.join(maison, "git-espion")
    poser(maison, { "git-espion": `#!/bin/sh\necho "$* | $GIT_WORK_TREE | $GIT_TERMINAL_PROMPT" >> '${journal}'\nexec git "$@"\n` })
    chmodSync(espion, 0o755)
    const distant = creerDepot(path.join(projets, "distant"))
    execFileSync("git", ["config", "-f", path.join(recu, ".git", "config"), "remote.origin.url", distant])
    // Un git que l'utilisateur a choisi, sous un autre nom.
    const sien = new GitOps({ log: () => undefined, binary: espion })
    expect((await sien.execGit(["rev-parse", "--show-toplevel"], recu)).stdout.trim()).toBe(recu)
    sien.dispose()
    const gerant = new WorktreeManager(recu, () => {}, undefined, espion, 0)
    await gerant.createWorktree({ prompt: "essai", baseBranch: "principale" })
    const [fetch = ""] = readFileSync(journal, "utf8").split("\n").filter((ligne) => ligne.includes("fetch --quiet"))
    expect(fetch.split(" | ").slice(1)).toEqual([recu, "0"])
  }, 60_000)

  it("dépôt, sous-module et copie de travail ordinaires : rien ne change", async () => {
    const { projets } = creerMaison()
    const [source, depot] = ["source", "depot"].map((nom) => creerDepot(path.join(projets, nom)))
    if (!source || !depot) throw new Error("deux dépôts")
    const copie = path.join(projets, "copie")
    for (const args of [
      ["-c", "protocol.file.allow=always", "submodule", "add", "-q", source, "module"],
      ["worktree", "add", "-q", "-b", "copie", copie],
    ])
      execFileSync("git", args, { cwd: depot, stdio: "ignore" })
    const module = path.join(depot, "module")
    expect(await racines(path.join(depot, "sous"))).toEqual([depot, depot, depot, depot])
    expect(await racines(module)).toEqual([module, module, module, module])
    expect(await racines(copie)).toEqual([copie, depot, depot, depot])
  }, 60_000)
})
