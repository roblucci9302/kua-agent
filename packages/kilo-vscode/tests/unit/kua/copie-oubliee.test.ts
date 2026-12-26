// kua_change: une lecture ratée de `git worktree list` n'est pas une réponse. La copie est gardée, l'échec va au
// journal, la suite marche ; une copie vraiment disparue finit quand même par être oubliée.
import { afterEach, describe, expect, it } from "bun:test"
import os from "node:os"
import path from "node:path"
import fs from "node:fs/promises"
import { existsSync, readFileSync } from "node:fs"
import { simpleGit, type SimpleGit } from "simple-git"
import { WorktreeManager } from "../../../src/agent-manager/WorktreeManager"

const dossiers: string[] = []

afterEach(async () => {
  await Promise.all(dossiers.splice(0).map((dir) => fs.rm(dir, { recursive: true, force: true })))
})

async function temporaire(): Promise<string> {
  const dir = await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(), "kua-copie-")))
  dossiers.push(dir)
  return dir
}

function git(root: string, ...args: string[]) {
  const res = Bun.spawnSync(["git", "-C", root, ...args], { stdout: "ignore", stderr: "pipe" })
  if (res.exitCode !== 0) throw new Error(`git ${args.join(" ")} : ${Buffer.from(res.stderr).toString("utf8")}`)
}

async function depot(): Promise<string> {
  const root = await temporaire()
  git(root, "init", "-b", "main")
  git(root, "config", "user.email", "test@test.com")
  git(root, "config", "user.name", "Test")
  await fs.writeFile(path.join(root, "README.md"), "init")
  git(root, "add", ".")
  git(root, "commit", "-m", "initial")
  return root
}

function gestionnaire(root: string, home: string, taille: number, journal: string[] = []): WorktreeManager {
  const manager = new WorktreeManager(root, (msg) => journal.push(msg), undefined, undefined, taille, home)
  manager.rewarmDelay = 0
  return manager
}

/** `git worktree list` échoue les `fois` prochaines fois (après un `worktree add` si `apresAjout`), puis répond. */
function panne(manager: WorktreeManager, fois: number, apresAjout = false) {
  const etat = { restantes: fois, arme: !apresAjout }
  const casser = (client: SimpleGit) => {
    const vrai = client.raw.bind(client) as (...args: unknown[]) => Promise<string>
    client.raw = ((...args: unknown[]) => {
      const mots = args.flat()
      if (mots.includes("worktree") && mots.includes("add")) etat.arme = true
      if (etat.arme && etat.restantes > 0 && mots.includes("worktree") && mots.includes("list")) {
        etat.restantes--
        return Promise.reject(new Error("panne de git provoquée"))
      }
      return vrai(...args)
    }) as unknown as SimpleGit["raw"]
    return client
  }
  const interne = manager as unknown as { git: SimpleGit; client: (cwd: string) => SimpleGit }
  const client = interne.client.bind(manager)
  interne.client = (cwd) => casser(client(cwd))
  casser(interne.git)
  return etat
}

const pool = (manager: WorktreeManager) =>
  (manager as unknown as { pool: { prune: () => Promise<void>; has: () => boolean } }).pool

function gitdir(copie: string): string {
  const pointeur = readFileSync(path.join(copie, ".git"), "utf-8")
  return path.resolve(copie, pointeur.match(/^gitdir:\s*(.+)$/m)![1]!.trim())
}

/** Une copie préparée d'avance, prête (son étiquette « pooled » écrite). */
async function preparee(manager: WorktreeManager, root: string): Promise<string> {
  manager.warmPool()
  const fin = Date.now() + 15_000
  while (Date.now() < fin) {
    const liste = await simpleGit(root).raw(["worktree", "list", "--porcelain"])
    for (const bloc of liste.split("\n\n")) {
      const copie = bloc.match(/^worktree (.+)$/m)?.[1]
      if (!copie || !/^detached$/m.test(bloc) || !pool(manager).has()) continue
      return copie
    }
    await new Promise((suite) => setTimeout(suite, 25))
  }
  throw new Error("aucune copie préparée")
}

async function crochetQuiEchoue(root: string) {
  const crochet = path.join(root, ".git", "hooks", "post-checkout")
  await fs.writeFile(crochet, "#!/bin/sh\nprintf 'post-checkout hook failed' >&2\nexit 1\n")
  await fs.chmod(crochet, 0o755)
}

const toujours = Number.MAX_SAFE_INTEGER

describe("kua copie oubliee", () => {
  for (const [nom, fois] of [
    ["une fois", 1],
    ["à chaque fois", toujours],
  ] as const) {
    it(`au démarrage, la liste ratée ${nom} : la copie préparée est gardée et sert`, async () => {
      const root = await depot()
      const home = path.join(await temporaire(), "reserve")
      const copie = await preparee(gestionnaire(root, home, 1), root)

      const journal: string[] = []
      const manager = gestionnaire(root, home, 1, journal)
      panne(manager, fois)
      await manager.reconcilePool()

      expect(existsSync(copie)).toBe(true)
      expect(journal.some((ligne) => ligne.includes("panne de git"))).toBe(true)
      expect((await manager.createWorktree({})).branch).toBe(path.basename(copie))
    })
  }

  it("la liste en panne garde la copie ; la réponse revenue, une copie que git ne connaît plus est oubliée", async () => {
    const root = await depot()
    const manager = gestionnaire(root, path.join(await temporaire(), "reserve"), 1)
    const copie = await preparee(manager, root)
    const etat = panne(manager, toujours)

    await pool(manager).prune()
    expect([existsSync(copie), pool(manager).has()]).toEqual([true, true])

    await fs.rm(gitdir(copie), { recursive: true, force: true })
    etat.restantes = 0
    await pool(manager).prune()
    expect([existsSync(copie), pool(manager).has()]).toEqual([false, false])
  })

  it("une copie disparue du disque est oubliée même quand la liste est toujours en panne", async () => {
    const root = await depot()
    const manager = gestionnaire(root, path.join(await temporaire(), "reserve"), 1)
    const copie = await preparee(manager, root)
    panne(manager, toujours)

    await fs.rm(copie, { recursive: true, force: true })
    await pool(manager).prune()
    expect(pool(manager).has()).toBe(false)
  })

  for (const [nom, fois] of [
    ["une fois", 1],
    ["à chaque fois", toujours],
  ] as const) {
    it(`après un crochet en échec, la liste ratée ${nom} : la copie créée n'est pas annoncée ratée`, async () => {
      const root = await depot()
      await crochetQuiEchoue(root)
      const journal: string[] = []
      const manager = gestionnaire(root, path.join(await temporaire(), "reserve"), 0, journal)
      panne(manager, fois, true)

      const copie = await manager.createWorktree({ branchName: "avec-crochet" })

      expect(existsSync(path.join(copie.path, ".git"))).toBe(true)
      expect(journal.some((ligne) => ligne.includes("panne de git"))).toBe(true)
    })
  }

  it("le relevé des copies répond après une lecture ratée", async () => {
    const root = await depot()
    const manager = gestionnaire(root, path.join(await temporaire(), "reserve"), 0)
    panne(manager, 1)
    expect((await manager.registeredPaths())?.size).toBe(1)
  })

  for (const [nom, fois, attendues] of [
    ["une fois : la branche d'une autre copie reste prise", 1, ["autre", "main"]],
    ["à chaque fois : la branche courante reste prise et le choix reste possible", toujours, ["main"]],
  ] as const) {
    it(`branches prises, la liste ratée ${nom}`, async () => {
      const root = await depot()
      git(root, "worktree", "add", "-b", "autre", path.join(await temporaire(), "autre"))
      const journal: string[] = []
      const manager = gestionnaire(root, path.join(await temporaire(), "reserve"), 0, journal)
      panne(manager, fois)

      expect([...(await manager.checkedOutBranches())].sort()).toEqual([...attendues])
      expect(journal.some((ligne) => ligne.includes("panne de git"))).toBe(true)
    })
  }
})
