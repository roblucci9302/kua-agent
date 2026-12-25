// kua_change: ce que `git` et `gh` demandent, et ce que l'accord ouvre dans le bac à sable (M12a, partie C).
import { afterAll, describe, expect, test } from "bun:test"
import { execFileSync } from "node:child_process"
import { mkdirSync, rmSync, writeFileSync } from "node:fs"
import path from "node:path"
import { Effect, Layer } from "effect"
import { AppNodeBuilder } from "@opencode-ai/core/effect/app-node-builder"
import { CrossSpawnSpawner } from "@opencode-ai/core/cross-spawn-spawner"
import { FSUtil } from "@opencode-ai/core/fs-util"
import { illisible, indeplacable, run, type Profile } from "@kilocode/sandbox"
import { elargirPourGit, LieuxCourants } from "@/kua/bac"
import { MessageID, SessionID } from "@/session/schema"
import { ShellPermission } from "@/tool/shell"
import type * as Tool from "@/tool/tool"
import { disposeAllInstances, provideInstance, testInstanceStoreLayer } from "../fixture/fixture"
import { applique, contexte, creerMonde, detruireMondes, ecrit, profilDe, type Monde } from "./decor-bac"
import { poser } from "./decor-projet"

afterAll(async () => {
  await disposeAllInstances()
  detruireMondes()
})

const couche = Layer.mergeAll(
  AppNodeBuilder.build(CrossSpawnSpawner.node),
  AppNodeBuilder.build(FSUtil.node),
  testInstanceStoreLayer,
)

/** Les permissions demandées pour cette ligne, et l'accord qu'elle recevrait ; `bac` : dans un bac de Kua ou non. */
async function demander(monde: Monde, command: string, bac = true) {
  const demandes: string[] = []
  const ctx: Tool.Context = {
    sessionID: SessionID.make("ses_kua_bac"),
    messageID: MessageID.make("msg_kua_bac"),
    callID: "",
    agent: "code",
    abort: new AbortController().signal,
    messages: [],
    metadata: () => Effect.void,
    ask: (demande) => Effect.sync(() => void demandes.push(demande.permission)),
  }
  const lire = Effect.gen(function* () {
    const permission = yield* ShellPermission
    return yield* permission.ask(ctx, { command, cwd: monde.projet, shell: "/bin/bash", escalate: true })
  })
  const accord = await Effect.runPromise(
    provideInstance(monde.projet)(bac ? run(profilDe(monde), lire) : lire).pipe(
      Effect.provideService(LieuxCourants, monde.lieux),
      Effect.provide(couche),
    ),
  )
  return { demande: demandes.includes("sandbox_escalation"), accord }
}


describe("kua bac : git", () => {
  test("une commande git qui écrit est reconnue, message de plusieurs lignes et `$(cat <<EOF)` compris", async () => {
    const monde = creerMonde()
    for (const commande of [
      "git add -A",
      'git commit -m "titre\n\ncorps du message"',
      "git commit -m \"$(cat <<'EOF'\ntitre\n\ncorps; avec `code` & signes\nEOF\n)\"",
      "npm test && git commit -am 'vert'",
      "git add . > /dev/null 2>&1",
      "git $ACTION",
      "GIT_EDITOR=true git rebase --continue",
      "env X=1 git stash",
      "(cd sous && git checkout -b autre)",
    ]) {
      const vu = await demander(monde, commande)
      expect([commande, vu.demande, vu.accord]).toEqual([commande, true, "git"])
    }
  })

  test("lire l'historique ne demande rien de plus, et le mot git dans un texte non plus", async () => {
    const monde = creerMonde()
    for (const commande of [
      "git status",
      "git log --oneline -5 | head -3",
      'git log --format="%h %s"',
      "git diff HEAD~1 > diff.txt",
      "echo git push",
      "grep -r 'git commit' .",
    ])
      expect([commande, (await demander(monde, commande)).demande]).toEqual([commande, false])
  })

  test("joindre un serveur demande la sortie du bac, sous toutes les formes reconnues, et pas l'accord de git", async () => {
    const monde = creerMonde()
    for (const commande of [
      "git push",
      "git push -u origin principale 2>&1",
      "git pull --rebase",
      "git fetch origin",
      "git clone git@example.invalid:a/b.git",
      "git ls-remote origin",
      "git submodule update --init",
      "git remote update",
      "git remote -v update origin",
      "git remote show origin",
      "git remote add -f amont git@example.invalid:a/b.git",
      "git archive --remote=origin HEAD",
      "git lfs pull",
      "git push ./nu principale",
      "git -C code/x push",
      "git -c user.name=x -C code/x push",
      "cd code/x && git push",
      "(cd code/x; git fetch)",
      "export GIT_SSH_COMMAND=./x; git push",
      'export PATH="$PWD:$PATH"; git push',
      "GIT_SSH_COMMAND=./x git push",
      "/usr/bin/git push",
      "command git push",
      "git add -A && git commit -m \"$(cat <<'EOF'\ntitre\n\n$HOME et `code`\nEOF\n)\" && git push",
      "echo $(git push)",
      "gh pr view 1",
      "gh pr create -t 'Un titre' -b 'Un corps'",
    ]) {
      const vu = await demander(monde, commande)
      expect([commande, vu.demande, vu.accord]).toEqual([commande, false, "serveur"])
    }
    for (const commande of ["git remote add amont /ailleurs", "git remote get-url origin", "git archive HEAD"])
      expect([commande, (await demander(monde, commande)).accord]).not.toEqual([commande, "serveur"])
  })

  test("hors d'un bac de Kua, le tri hérité ne change pas", async () => {
    const monde = creerMonde()
    expect((await demander(monde, "git add .", false)).demande).toBe(true)
    expect((await demander(monde, "gh pr view 1", false)).demande).toBe(false)
  })

  const elargir = async (monde: Monde, ici = contexte(monde.projet)) =>
    applique(elargirPourGit(await applique(profilDe(monde, ici))))

  /** Le même bac, qui prendrait `commun` pour le dépôt du projet. */
  const croire = (bac: Profile, commun: string): Promise<Profile> => {
    const { filesystem } = bac
    if (!filesystem.kua) throw new Error("un bac de Kua")
    const allowWrite = [...filesystem.allowWrite, { path: commun, kind: "subtree" as const }]
    const git = { communs: [{ depot: commun, fiche: path.join(commun, "worktrees", "aucune") }] }
    return applique({ ...bac, filesystem: { ...filesystem, allowWrite, kua: { ...filesystem.kua, git } } })
  }

  /** Ce que `git commit`, `git fetch` et `git gc` écrivent dans le dépôt d'une copie liée, et rien d'autre. */
  const PARTIES = [
    "objects/aa/bb",
    "objects/pack/tmp_pack",
    "objects/info/packs",
    "refs/heads/x.lock",
    "refs/stash",
    "logs/refs/heads/x",
    "logs/HEAD",
    "packed-refs",
    "packed-refs.lock",
    "packed-refs.new",
    "shallow.lock",
    "gc.pid.lock",
    "gc.log",
    "HEAD.lock",
    "info/refs",
    "rr-cache/aa/preimage",
    "worktrees/copie/index.lock",
    "worktrees/copie/HEAD",
    "worktrees/copie/rebase-merge/done",
    "worktrees/autre/HEAD.lock",
    "worktrees/autre/logs/HEAD.lock",
  ]
  const AUTRES = [
    "",
    "HEAD",
    "index",
    "COMMIT_EDITMSG",
    "description",
    "config",
    "config.lock",
    "hooks/pre-commit",
    "modules/x/config",
    "info/attributes",
    "info/exclude",
    "voisin/lisez.txt",
    "voisin/.git/index",
    "worktrees",
    "worktrees/copie",
    "worktrees/copie/gitdir",
    "worktrees/copie/commondir",
    "worktrees/copie/config.worktree",
    "worktrees/copie/modules/x/config",
    "worktrees/copie/modules/x/hooks/post-checkout",
    "worktrees/autre",
    "worktrees/autre/HEAD",
    "worktrees/autre/index",
    "worktrees/autre/gitdir",
    "worktrees/neuve/HEAD",
  ]
  const ecritsDans = (bac: Profile, commun: string) =>
    [...PARTIES, ...AUTRES].filter((nom) => ecrit(bac, path.join(commun, nom)))

  test("l'accord ouvre `.git`, sauf ce qui ferait exécuter du code hors du bac", async () => {
    const monde = creerMonde()
    const bac = await elargir(monde)
    const git = path.join(monde.projet, ".git")
    for (const nom of ["index", "index.lock", "HEAD", "COMMIT_EDITMSG", "objects/aa/bb", "refs/heads/x", "worktrees/a/HEAD"])
      expect([nom, ecrit(bac, path.join(git, nom))]).toEqual([nom, true])
    for (const nom of [
      "",
      "config",
      "config.lock",
      "CONFIG",
      "config.worktree",
      "commondir",
      "hooks",
      "hooks/pre-push",
      "Hooks/pre-push",
      "modules/x/config",
      "worktrees/a/gitdir",
      "worktrees/a/commondir",
      "worktrees/a/config.worktree",
      "worktrees/a/modules/x/config",
      "worktrees/a/modules/x/hooks/post-checkout",
    ])
      expect([nom, ecrit(bac, path.join(git, nom))]).toEqual([nom, false])
    expect(ecrit(bac, path.join(monde.projet, "sous", ".git", "config"))).toBe(false)
    expect(ecrit(bac, path.join(monde.projet, ".kilo", "kilo.json"))).toBe(false)
    expect(ecrit(bac, path.join(monde.dehors, "x"))).toBe(false)
    expect(ecrit(bac, "/private/tmp/a/.git/config")).toBe(false)
  })

  test("l'accord n'ouvre ni clé, ni jeton, ni agent SSH", async () => {
    const monde = creerMonde()
    const bac = await elargir(monde)
    for (const nom of [".ssh/id_essai", ".config/gh/hosts.yml", ".git-credentials", ".config/git/credentials"])
      expect([nom, illisible(bac, path.join(monde.maison, nom))]).toEqual([nom, true])
    expect(bac.environment.deny).toContain("SSH_AUTH_SOCK")
    const avant = await applique(profilDe(monde))
    expect(bac.filesystem.denyRead).toEqual(avant.filesystem.denyRead)
    expect(bac.filesystem.kua?.prises).toEqual(avant.filesystem.kua?.prises)
  })

  test("les copies de travail et les `HEAD` de git ne sortent pas de `.git`, et rien d'autre n'y prend leur nom", async () => {
    const monde = creerMonde()
    const bac = await elargir(monde)
    const git = path.join(monde.projet, ".git")
    for (const nom of [
      "worktrees",
      "worktrees/a",
      "Worktrees/a",
      "prep/HEAD",
      "sequencer/head",
      "HEAD/x/HEAD",
      "refs/heads/essai/head",
      "refs/remotes/x\ny",
      "worktrees/x\ny/commondir",
    ])
      expect([nom, ecrit(bac, path.join(git, nom))]).toEqual([nom, false])
    // Là où un `HEAD` est permis, ce qui en ferait un dépôt lu par l'éditeur ne l'est pas.
    for (const nom of [
      "logs/config",
      "logs/CONFIG",
      "logs/commondir",
      "worktrees/a/logs/config",
      "refs/remotes",
      "refs/remotes/nu",
      "refs/Remotes/nu",
      "refs/remotes/origin/config",
      "refs/remotes/origin/a/HEAD",
      "logs/refs/remotes/nu",
      "logs/refs/remotes/origin/commondir",
    ])
      expect([nom, ecrit(bac, path.join(git, nom))]).toEqual([nom, false])
    for (const nom of ["refs/remotes/origin/principale", "refs/heads/config", "logs/refs/heads/config"])
      expect([nom, ecrit(bac, path.join(git, nom))]).toEqual([nom, true])
    for (const nom of [
      "HEAD",
      "logs/HEAD",
      "refs/remotes/origin/HEAD",
      "logs/refs/remotes/origin/HEAD",
      "worktrees/a/HEAD",
      "worktrees/a/logs/HEAD",
      "worktrees/a/index.lock",
      "rebase-merge/head-name",
    ])
      expect([nom, ecrit(bac, path.join(git, nom))]).toEqual([nom, true])
    // Déplacés hors de `.git`, ces dossiers y porteraient un `HEAD` que l'éditeur lirait comme un dépôt.
    for (const nom of [
      "logs",
      "refs",
      "refs/remotes",
      "refs/remotes/origin",
      "refs/remotes/x\ny",
      "logs/refs/remotes/origin",
      "worktrees/a/logs",
    ])
      expect([nom, indeplacable(bac, path.join(git, nom))]).toEqual([nom, true])
    for (const nom of ["refs/heads/a", "rebase-merge", "objects/aa"])
      expect([nom, indeplacable(bac, path.join(git, nom))]).toEqual([nom, false])
    // Ni les dossiers ouverts, ni ce qui les contient dans un autre dossier ouvert.
    const ouvert = creerMonde({ projet: path.join("a", "projet") })
    const large = await applique(profilDe(ouvert, contexte(ouvert.projet), [ouvert.racine]))
    for (const dossier of [ouvert.projet, path.dirname(ouvert.projet), ouvert.racine, ouvert.lieux.caches])
      expect([dossier, indeplacable(large, dossier)]).toEqual([dossier, true])
    expect(indeplacable(large, path.join(ouvert.projet, "src"))).toBe(false)
  })

  test("une copie de travail liée ouvre son dépôt commun, si ce dépôt la désigne lui aussi", async () => {
    const monde = creerMonde()
    const copie = path.join(monde.racine, "copie")
    execFileSync("git", ["worktree", "add", "-q", "-b", "copie", copie], { cwd: monde.projet, stdio: "ignore" })
    const commun = path.join(monde.projet, ".git")
    const bac = await elargir(monde, contexte(copie, monde.projet))
    expect(ecrit(bac, path.join(commun, "objects", "aa", "bb"))).toBe(true)
    expect(ecrit(bac, path.join(commun, "worktrees", "copie", "index"))).toBe(true)
    expect(ecrit(bac, path.join(commun, "config"))).toBe(false)
    expect(ecrit(bac, path.join(commun, "hooks", "pre-push"))).toBe(false)
    expect(ecrit(bac, path.join(commun, "worktrees", "copie", "gitdir"))).toBe(false)
    expect(ecrit(bac, path.join(monde.projet, "lisez.txt"))).toBe(false)
    expect(ecritsDans(bac, commun)).toEqual(PARTIES)

    // Un faux `.git`, écrit à la main, désigne le dépôt du voisin : le voisin ne le connaît pas.
    const intrus = creerMonde()
    execFileSync("rm", ["-rf", path.join(intrus.projet, ".git")])
    writeFileSync(path.join(intrus.projet, ".git"), `gitdir: ${path.join(commun, "worktrees", "copie")}\n`)
    const refuse = await elargir(intrus, contexte(intrus.projet))
    expect(ecrit(refuse, path.join(commun, "objects", "aa", "bb"))).toBe(false)
  })

  test("un dossier de projets présenté comme un dépôt ne livre pas les voisins, même quand il en a les parties", async () => {
    for (const complet of [false, true]) {
      const monde = creerMonde({ projet: "Projets/app" })
      const projets = path.dirname(monde.projet)
      rmSync(path.join(monde.projet, ".git"), { recursive: true, force: true })
      poser(projets, {
        "app/.git": "gitdir: ../worktrees/app\n",
        "worktrees/app/HEAD": "ref: refs/heads/principale\n",
        "worktrees/app/commondir": "../..\n",
        "worktrees/app/gitdir": "../../app/.git\n",
        "voisin/lisez.txt": "voisin\n",
      })
      execFileSync("git", ["init", "-q"], { cwd: path.join(projets, "voisin") })
      if (complet) {
        poser(projets, { HEAD: "ref: refs/heads/principale\n" })
        for (const nom of ["objects", "refs"]) mkdirSync(path.join(projets, nom))
      }
      const bac = await elargir(monde, contexte(monde.projet))
      const ouverts = ["voisin/lisez.txt", "voisin/.git/index", "voisin/.git/hooks/pre-commit", "note.txt", ".git/HEAD", "neuf"].filter(
        (nom) => ecrit(bac, path.join(projets, nom)),
      )
      expect([complet, ouverts]).toEqual([complet, []])
      expect(ecrit(bac, path.join(monde.projet, "lisez.txt"))).toBe(true)
    }
  })

  test("une fausse copie de travail, dont la fiche est rangée dans le projet, n'ouvre rien au-dehors", async () => {
    // Où le projet est rangé, où est sa fiche, et ce qu'elle désigne comme dépôt.
    for (const [range, fiche, commun, vise] of [
      ["projet", "fiche", "../../dehors", "dehors"],
      ["projet", "fiche", "../../maison", "maison"],
      ["projet", "worktrees/fiche", "../../../dehors", "dehors"],
      ["dehors/worktrees/projet", ".", "../..", "dehors"],
      ["maison/worktrees/projet", ".", "../..", "maison"],
      ["maison/projet", "../worktrees/fiche", "../..", "maison"],
    ] as const) {
      const monde = creerMonde({ projet: range })
      rmSync(path.join(monde.projet, ".git"), { recursive: true, force: true })
      poser(monde.projet, {
        ".git": `gitdir: ${fiche}\n`,
        [path.join(fiche, "commondir")]: commun,
        [path.join(fiche, "gitdir")]: path.join(monde.projet, ".git"),
        [path.join(fiche, "HEAD")]: "ref: refs/heads/principale\n",
      })
      // Le dépôt visé a tout d'un vrai : seule la fiche dit qu'il n'est pas celui de cette copie.
      const faux = path.join(monde.racine, vise)
      poser(faux, { HEAD: "ref: refs/heads/principale\n" })
      for (const nom of ["objects", "refs"]) mkdirSync(path.join(faux, nom), { recursive: true })
      const bac = await elargir(monde, contexte(monde.projet))
      const pose = path.join(faux, "objects", "pose")
      expect([range, fiche, ecrit(bac, pose)]).toEqual([range, fiche, false])
      // Témoin : le même bac, s'il croyait la fiche.
      expect([range, fiche, ecrit(await croire(bac, faux), pose)]).toEqual([range, fiche, true])
      expect(ecrit(bac, path.join(monde.projet, "lisez.txt"))).toBe(true)
    }
  })
})
