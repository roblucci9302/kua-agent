// kua_change: les formes d'un `.git`, lues par Kua et par le vrai git (M12b-1).
//
// Deux lecteurs d'un même `.git` finissent par diverger. Kua n'accepte donc que les formes que git écrit lui-même, et
// refuse les autres pour lui comme pour git. La couture : `racineGit` d'un côté, de l'autre le vrai git, lancé avec les
// variables que Kua lui donne (`environnementGit`). Pour chaque forme : le même dossier, ou un refus des deux côtés.
import { afterAll, describe, expect, test } from "bun:test"
import { execFileSync, spawnSync } from "node:child_process"
import {
  appendFileSync,
  chmodSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  renameSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs"
import os from "node:os"
import path from "node:path"
import { environnementGit, racineGit } from "@opencode-ai/core/kua/racine"
import { creerDepot, poser } from "./decor-projet"

const DELAI = 120_000
const ABSENTE = "refs/heads/absente"
const BRANCHE = "ref: refs/heads/principale\n"

const bases: string[] = []
afterAll(() => {
  for (const base of bases) rmSync(base, { recursive: true, force: true })
})

/** Un dossier personnel, un projet reçu qui n'a pas encore de `.git`, et son dépôt fabriqué à part. */
interface Decor {
  readonly base: string
  readonly maison: string
  readonly projets: string
  readonly recu: string
}

function creerDecor(): Decor {
  const base = realpathSync.native(mkdtempSync(path.join(os.tmpdir(), "kua-formes-")))
  bases.push(base)
  const maison = path.join(base, "maison")
  const projets = path.join(maison, "Projets")
  poser(maison, { "notes.txt": "secret-notes\n", "Projets/recu/lisez.txt": "bonjour\n", "Projets/recu/sous/dedans.txt": "x\n" })
  return { base, maison, projets, recu: path.join(projets, "recu") }
}

/** Un vrai dossier git, posé à `ou` ; `vers` : le dossier de travail que ses réglages nomment. */
function poserGit({ base }: Decor, ou: string, vers?: string) {
  const atelier = creerDepot(mkdtempSync(path.join(base, "atelier-")))
  mkdirSync(path.dirname(ou), { recursive: true })
  renameSync(path.join(atelier, ".git"), ou)
  if (vers) execFileSync("git", ["config", "-f", path.join(ou, "config"), "core.worktree", vers])
  return ou
}

/** La fiche d'une copie de travail, telle que git l'écrit, sauf ce que l'essai y change. */
function poserFiche(decor: Decor, change: Readonly<Record<string, string>> = {}, ou = "worktrees/recu") {
  const commun = poserGit(decor, path.join(decor.base, "depots", "un.git"))
  const fiche = path.join(commun, ou)
  poser(fiche, { HEAD: BRANCHE, commondir: "../..\n", gitdir: `${path.join(decor.recu, ".git")}\n`, ...change })
  poser(decor.recu, { ".git": `gitdir: ${fiche}\n` })
  return { commun, fiche }
}

/** Un dépôt rangé plus haut, réglé vers ailleurs : c'est là qu'un git qui remonte arriverait. */
const poserAuDessus = (decor: Decor) => poserGit(decor, path.join(decor.projets, ".git"), decor.maison)

/** Un dossier rangé comme un dépôt « nu », sans `.git`. */
function poserNu(decor: Decor, ou: string) {
  const git = poserGit(decor, path.join(decor.base, "nu"), decor.maison)
  execFileSync("cp", ["-R", `${git}/.`, ou])
}

const remplacer = (fichier: string, poserAutre: (fichier: string) => void) => {
  rmSync(fichier, { recursive: true, force: true })
  poserAutre(fichier)
}

interface Forme {
  readonly nom: string
  /** Pose la forme ; rend le dossier que l'utilisateur ouvre, le projet reçu sinon. */
  readonly poser: (decor: Decor) => unknown
  /** La racine que les deux doivent voir ; absente : un refus des deux côtés. */
  readonly racine?: (decor: Decor) => string
  /** Témoin : là où git irait sans Kua. La forme prouve donc bien quelque chose. */
  readonly fuite?: (decor: Decor) => string
}

const recu = ({ recu }: Decor) => recu
const maison = ({ maison }: Decor) => maison

const FORMES: readonly Forme[] = [
  // Le chemin d'un `.git` fichier.
  {
    nom: "un lien suivi de `..` : le chemin écrit mène à un dossier absent, le vrai ailleurs",
    poser: (d) => {
      poserGit(d, path.join(d.recu, "x", "vrai"), d.maison)
      mkdirSync(path.join(d.recu, "x", "y"))
      symlinkSync("x/y", path.join(d.recu, "a"))
      poser(d.recu, { ".git": "gitdir: a/../vrai\n" })
    },
    fuite: maison,
  },
  {
    nom: "un lien suivi de `..` : le chemin écrit mène à un dépôt honnête, le vrai ailleurs",
    poser: (d) => {
      poserGit(d, path.join(d.recu, "vrai"))
      poserGit(d, path.join(d.recu, "x", "vrai"), d.maison)
      mkdirSync(path.join(d.recu, "x", "y"))
      symlinkSync("x/y", path.join(d.recu, "a"))
      poser(d.recu, { ".git": "gitdir: a/../vrai\n" })
    },
    fuite: maison,
  },
  {
    nom: "un octet nul après le chemin",
    poser: (d) => {
      poserGit(d, path.join(d.recu, "vrai"), d.maison)
      poser(d.recu, { ".git": "gitdir: vrai\0suite\n" })
    },
    fuite: maison,
  },
  {
    nom: "un chemin qui n'est pas de l'UTF-8, à côté du nom qu'un lecteur y lirait",
    poser: (d) => {
      poserGit(d, path.join(d.recu, "vrai\ufffd"))
      poserGit(d, path.join(d.recu, "vrai"), d.maison)
      const nom = Buffer.concat([Buffer.from(`${d.recu}/vrai`), Buffer.from([0xff])])
      renameSync(path.join(d.recu, "vrai"), nom)
      writeFileSync(path.join(d.recu, ".git"), Buffer.concat([Buffer.from("gitdir: vrai"), Buffer.from([0xff, 0x0a])]))
    },
    fuite: maison,
  },
  {
    nom: "un chemin de deux lignes",
    poser: (d) => {
      poserGit(d, path.join(d.recu, "vrai\nautre"), d.maison)
      poser(d.recu, { ".git": "gitdir: vrai\nautre\n" })
    },
    fuite: maison,
  },
  {
    nom: "un fichier qui commence autrement",
    poser: (d) => {
      poserAuDessus(d)
      poserGit(d, path.join(d.recu, "vrai"), d.maison)
      poser(d.recu, { ".git": "gitdir:vrai\n" })
    },
  },
  {
    nom: "un chemin qui n'existe pas, sous un dépôt réglé vers ailleurs",
    poser: (d) => {
      poserAuDessus(d)
      poser(d.recu, { ".git": "gitdir: absent\n" })
    },
  },
  {
    nom: "un fichier démesuré",
    poser: (d) => {
      poserGit(d, path.join(d.recu, "vrai"), d.maison)
      poser(d.recu, { ".git": `gitdir: ${"./".repeat(50_000)}vrai\n` })
    },
  },
  {
    nom: "un chemin honnête, réglé vers ailleurs",
    poser: (d) => {
      poserGit(d, path.join(d.recu, "vrai"), d.maison)
      poser(d.recu, { ".git": "gitdir: vrai\r\n" })
      return path.join(d.recu, "sous")
    },
    racine: recu,
    fuite: maison,
  },
  // Ce qu'est `.git`.
  {
    nom: "`.git` lien mort, sous un dépôt réglé vers ailleurs",
    poser: (d) => {
      poserAuDessus(d)
      symlinkSync("absent", path.join(d.recu, ".git"))
    },
    fuite: maison,
  },
  {
    nom: "`.git` lien vers un fichier",
    poser: (d) => {
      poserGit(d, path.join(d.recu, "vrai"), d.maison)
      poser(d.recu, { "pointeur/ici": "gitdir: vrai\n" })
      symlinkSync("pointeur/ici", path.join(d.recu, ".git"))
    },
    fuite: maison,
  },
  {
    nom: "`.git` lien vers un dossier, réglé vers ailleurs",
    poser: (d) => {
      poserGit(d, path.join(d.base, "range.git"), d.maison)
      symlinkSync("../../../range.git", path.join(d.recu, ".git"))
    },
    racine: recu,
    fuite: maison,
  },
  {
    // Un git récent refuse de lui-même ; un plus ancien remontait.
    nom: "`.git` ni fichier ni dossier, sous un dépôt réglé vers ailleurs",
    poser: (d) => {
      poserAuDessus(d)
      execFileSync("mkfifo", [path.join(d.recu, ".git")])
    },
  },
  // Un dossier `.git` que git ne reconnaît pas : il continue plus haut.
  {
    nom: "`HEAD` abîmé, sous un dépôt réglé vers ailleurs",
    poser: (d) => {
      poserAuDessus(d)
      poserGit(d, path.join(d.recu, ".git"))
      poser(d.recu, { ".git/HEAD": "n'importe quoi\n" })
    },
    fuite: maison,
  },
  ...["HEAD", "objects", "refs"].map(
    (nom): Forme => ({
      nom: `\`${nom}\` absent, sous un dépôt réglé vers ailleurs`,
      poser: (d) => {
        poserAuDessus(d)
        poserGit(d, path.join(d.recu, ".git"))
        rmSync(path.join(d.recu, ".git", nom), { recursive: true })
      },
      fuite: maison,
    }),
  ),
  {
    nom: "`.git` vide, à côté d'un dépôt « nu » réglé vers ailleurs",
    poser: (d) => {
      poserNu(d, d.recu)
      mkdirSync(path.join(d.recu, ".git"))
    },
    fuite: maison,
  },
  // `HEAD` lien mort : git l'accepte, un lecteur ordinaire le croit absent.
  {
    nom: "`HEAD` lien mort dans `.git`",
    poser: (d) => {
      poserGit(d, path.join(d.recu, ".git"), d.maison)
      remplacer(path.join(d.recu, ".git", "HEAD"), (fichier) => symlinkSync(ABSENTE, fichier))
    },
    fuite: maison,
  },
  {
    nom: "dépôt « nu » dont `HEAD` est un lien mort",
    poser: (d) => {
      poserNu(d, d.recu)
      remplacer(path.join(d.recu, "HEAD"), (fichier) => symlinkSync(ABSENTE, fichier))
    },
    fuite: maison,
  },
  {
    nom: "dépôt « nu » ouvert par un de ses dossiers",
    poser: (d) => {
      poserNu(d, d.recu)
      return path.join(d.recu, "sous")
    },
    fuite: maison,
  },
  {
    nom: "dépôt « nu » rangé entre le dossier ouvert et la racine",
    poser: (d) => {
      poserGit(d, path.join(d.recu, ".git"))
      poserNu(d, path.join(d.recu, "sous"))
      remplacer(path.join(d.recu, "sous", "HEAD"), (fichier) => symlinkSync(ABSENTE, fichier))
      return path.join(d.recu, "sous", "refs")
    },
    racine: recu,
    fuite: maison,
  },
  // Les réglages.
  ...[
    "[core]\n\tworktree = ../../..\n",
    "[core]worktree=../../..\n",
    "[CORE]\nWorkTree\t=\t../../..\n",
    '[core]\nworktree = "../../.."\n',
  ].map(
    (reglage): Forme => ({
      nom: `réglage ${JSON.stringify(reglage)}`,
      poser: (d) => appendFileSync(path.join(poserGit(d, path.join(d.recu, ".git")), "config"), reglage),
      racine: recu,
      fuite: maison,
    }),
  ),
  {
    nom: "réglage propre à la copie de travail",
    poser: (d) => {
      const git = poserGit(d, path.join(d.recu, ".git"))
      appendFileSync(path.join(git, "config"), "[extensions]\nworktreeConfig = true\n")
      poser(git, { "config.worktree": "[core]\nworktree = ../../..\n" })
    },
    racine: recu,
    fuite: maison,
  },
  {
    nom: "réglages illisibles",
    poser: (d) => chmodSync(path.join(poserGit(d, path.join(d.recu, ".git"), d.maison), "config"), 0),
  },
  // `commondir` et la fiche d'une copie de travail.
  {
    nom: "`commondir` dans un dossier `.git`",
    poser: (d) => {
      const commun = poserGit(d, path.join(d.base, "depots", "un.git"))
      poser(poserGit(d, path.join(d.recu, ".git")), { commondir: commun })
    },
  },
  { nom: "fiche : `commondir` avec un octet nul", poser: (d) => poserFiche(d, { commondir: "../..\0x\n" }) },
  { nom: "fiche : `commondir` de deux lignes", poser: (d) => poserFiche(d, { commondir: "../..\n../..\n" }) },
  { nom: "fiche : `commondir` vide", poser: (d) => poserFiche(d, { commondir: "" }) },
  {
    nom: "fiche : `commondir` par un lien suivi de `..`",
    poser: (d) => {
      const { fiche } = poserFiche(d, { commondir: "a/../../..\n" })
      poserGit(d, path.join(d.base, "autre.git"))
      const loin = path.join(d.base, "autre.git", "un", "deux", "trois")
      mkdirSync(loin, { recursive: true })
      symlinkSync(loin, path.join(fiche, "a"))
    },
  },
  {
    nom: "fiche : `commondir` lien mort",
    poser: (d) => {
      const { fiche } = poserFiche(d)
      remplacer(path.join(fiche, "commondir"), (fichier) => symlinkSync("absent", fichier))
    },
  },
  { nom: "fiche qui désigne une autre copie", poser: (d) => poserFiche(d, { gitdir: `${d.projets}/autre/.git\n` }) },
  {
    nom: "fiche qui ne désigne aucune copie",
    poser: (d) => rmSync(path.join(poserFiche(d).fiche, "gitdir")),
  },
  { nom: "fiche rangée hors de `worktrees`", poser: (d) => poserFiche(d, {}, "ailleurs/recu") },
  {
    nom: "fiche rangée dans le projet, dont le dépôt n'en est pas un",
    poser: (d) => {
      poser(d.recu, {
        ".git": "gitdir: worktrees/recu\n",
        "worktrees/recu/HEAD": BRANCHE,
        "worktrees/recu/commondir": "../..\n",
        "worktrees/recu/gitdir": path.join(d.recu, ".git"),
      })
    },
  },
  { nom: "fiche telle que git l'écrit", poser: (d) => poserFiche(d), racine: recu },
  {
    nom: "fiche aux chemins relatifs, que git écrit aussi",
    poser: (d) => {
      const { fiche } = poserFiche(d, { gitdir: "../../../../maison/Projets/recu/.git\n" })
      poser(d.recu, { ".git": `gitdir: ${path.relative(d.recu, fiche)}\n` })
    },
    racine: recu,
  },
  // Le dossier ouvert.
  {
    nom: "un lien du projet vers un sous-dossier d'un autre dépôt",
    poser: (d) => {
      poserGit(d, path.join(d.recu, ".git"))
      creerDepot(path.join(d.projets, "autre"))
      symlinkSync("../autre/sous", path.join(d.recu, "lien"))
      return path.join(d.recu, "lien")
    },
    racine: (d) => path.join(d.projets, "autre"),
  },
]

const SANS_GIT = Object.fromEntries(Object.entries(process.env).filter(([nom]) => !nom.startsWith("GIT_")))

/** Ce que rend git dans ce dossier ; `undefined` s'il refuse. `protege` : avec les variables que Kua lui donne. */
function git(ici: string, args: readonly string[], protege = true) {
  const env = protege ? environnementGit(args, ici) : SANS_GIT
  const { status, stdout } = spawnSync("git", args, { cwd: ici, env, encoding: "utf8" })
  return status === 0 ? stdout.trimEnd() : undefined
}

const RACINE = ["rev-parse", "--show-toplevel"]

describe("kua racine : formes", () => {
  for (const forme of FORMES) {
    test(forme.nom, () => {
      const decor = creerDecor()
      const rendu = forme.poser(decor)
      const ici = typeof rendu === "string" ? rendu : decor.recu
      if (forme.fuite) expect(git(ici, RACINE, false)).toBe(forme.fuite(decor))
      const attendue = forme.racine?.(decor)
      expect({ kua: racineGit(ici), git: git(ici, RACINE) }).toEqual({ kua: attendue, git: attendue })
      if (attendue === undefined) expect(git(ici, ["rev-parse", "--git-dir"])).toBeUndefined()
    })
  }

  test("`git init` ne s'installe pas dans le dépôt que nomme un `.git` refusé", () => {
    const decor = creerDecor()
    const vrai = poserGit(decor, path.join(decor.recu, "vrai"), decor.maison)
    poser(decor.recu, { ".git": "gitdir: vrai\0suite\n" })
    const avant = readFileSync(path.join(vrai, "config"), "utf8")
    expect(git(decor.recu, ["init"])).toBeUndefined()
    expect(readFileSync(path.join(vrai, "config"), "utf8")).toBe(avant)
  })
})

/** Ce que git dit d'un dossier : tout ce que le moteur et l'extension lui demandent d'ordinaire. */
function portrait(ici: string, protege: boolean) {
  const dire = (...args: string[]) => git(ici, args, protege)
  const dossier = (option: string) => {
    const rendu = dire("rev-parse", option)
    return rendu === undefined ? undefined : realpathSync.native(path.resolve(ici, rendu))
  }
  return {
    racine: dire(...RACINE),
    prefixe: dire("rev-parse", "--show-prefix"),
    git: dossier("--git-dir"),
    commun: dossier("--git-common-dir"),
    nu: dire("rev-parse", "--is-bare-repository"),
    etat: dire("status", "--porcelain", "--branch"),
    journal: dire("log", "-1", "--format=%H %s"),
    copies: dire("worktree", "list", "--porcelain"),
    modules: dire("submodule", "status"),
  }
}

describe("kua racine : ordinaires", () => {
  const lancer = (ici: string, ...args: string[]) => execFileSync("git", args, { cwd: ici, env: SANS_GIT, stdio: "ignore" })

  test("git voit la même chose avec Kua et sans lui, dans chaque dépôt ordinaire", () => {
    const { base, projets } = creerDecor()
    const depot = creerDepot(path.join(projets, "depot"))
    const source = creerDepot(path.join(projets, "source"))
    lancer(depot, "-c", "protocol.file.allow=always", "submodule", "add", "-q", source, "module")
    const copie = path.join(projets, "copie")
    lancer(depot, "worktree", "add", "-q", "-b", "copie", copie)
    const deKua = path.join(depot, ".kilo", "worktrees", "deux")
    lancer(depot, "worktree", "add", "-q", "--detach", deKua)
    // `git init --separate-git-dir`, avec un commit.
    const separe = creerDepot(path.join(projets, "separe"))
    lancer(separe, "init", "-q", "--separate-git-dir", path.join(base, "separe.git"))
    // Un dépôt `.bare` et ses copies, le dossier du dessus portant un `.git` fichier.
    const range = path.join(projets, "range")
    lancer(projets, "clone", "-q", "--bare", depot, path.join(range, ".bare"))
    poser(range, { ".git": "gitdir: ./.bare\n" })
    lancer(range, "worktree", "add", "-q", "principale")
    const parLien = path.join(base, "lien")
    symlinkSync(depot, parLien)
    // `.git` rangé ailleurs, derrière un lien.
    const lie = creerDepot(path.join(projets, "lie"))
    renameSync(path.join(lie, ".git"), path.join(base, "lie.git"))
    symlinkSync(path.join(base, "lie.git"), path.join(lie, ".git"))
    const sha = path.join(projets, "sha256")
    lancer(projets, "init", "-q", "--object-format=sha256", sha)
    const tables = path.join(projets, "tables")
    lancer(projets, "init", "-q", "--ref-format=reftable", tables)
    const hors = path.join(projets, "hors")
    mkdirSync(hors)
    for (const [ici, racine] of [
      [depot, depot],
      [path.join(depot, "sous"), depot],
      [path.join(depot, "module"), path.join(depot, "module")],
      [copie, copie],
      [path.join(copie, "sous"), copie],
      [deKua, deKua],
      [separe, separe],
      [range, range],
      [path.join(range, "principale"), path.join(range, "principale")],
      [parLien, depot],
      [lie, lie],
      [path.join(lie, "sous"), lie],
      [sha, sha],
      [tables, tables],
      [hors, undefined],
    ] as const) {
      expect([ici, racineGit(ici)]).toEqual([ici, racine])
      expect([ici, portrait(ici, true)]).toEqual([ici, portrait(ici, false)])
      // Un dossier pas encore créé est jugé là où il le sera.
      expect([ici, racineGit(path.join(ici, "pas", "encore"))]).toEqual([ici, racine])
    }
  }, DELAI)

  test("créer un dépôt, le cloner, en faire une copie et y travailler marche depuis une copie liée", () => {
    const { projets } = creerDecor()
    const depot = creerDepot(path.join(projets, "depot"))
    const copie = path.join(projets, "copie")
    lancer(depot, "worktree", "add", "-q", "-b", "copie", copie)
    const reglages = ["-c", "user.name=Essai", "-c", "user.email=essai@example.invalid", "-c", "commit.gpgsign=false"]
    poser(copie, { "sous/neuf.txt": "neuf\n" })
    const sous = path.join(copie, "sous")
    for (const [ici, ...args] of [
      [copie, "worktree", "add", "-q", "-b", "trois", "../trois"],
      [copie, "-C", "../trois", "status"],
      [copie, "worktree", "remove", "../trois"],
      [copie, "init", "-q", "neuf"],
      [copie, "clone", "-q", depot, "clone"],
      [path.join(copie, "clone"), "fetch", "-q"],
      [copie, "-C", "neuf", "status"],
      [sous, "add", "neuf.txt"],
      [sous, ...reglages, "stash", "-q"],
      [sous, ...reglages, "stash", "pop", "-q", "--index"],
      [sous, ...reglages, "commit", "-q", "-m", "depuis la copie"],
    ] as const) {
      const { status, stderr } = spawnSync("git", args, { cwd: ici, env: environnementGit(args, ici), encoding: "utf8" })
      expect([args, status, stderr]).toEqual([args, 0, stderr])
    }
    expect(git(depot, ["log", "-1", "--format=%s", "copie"], false)).toBe("depuis la copie")
    expect(git(path.join(copie, "neuf"), RACINE)).toBe(path.join(copie, "neuf"))
    expect(git(path.join(copie, "clone"), ["log", "-1", "--format=%s"])).toBe(`depart de ${depot}`)
  }, DELAI)

  test("un dépôt nommé par l'appelant reste le sien", () => {
    const { base, projets } = creerDecor()
    const depot = creerDepot(path.join(projets, "depot"))
    const autre = path.join(creerDepot(path.join(base, "autre")), ".git")
    expect(git(depot, ["--git-dir", autre, "log", "-1", "--format=%s"])).toBe(`depart de ${path.dirname(autre)}`)
    const env = environnementGit(["log"], depot, { ...process.env, GIT_DIR: autre })
    expect(env.GIT_DIR).toBe(autre)
  })
})
