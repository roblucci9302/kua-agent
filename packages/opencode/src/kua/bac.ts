// kua_change: module de Kua (M12a, « le bac à sable ») : ce que les commandes et les outils de l'agent peuvent toucher.
//
// Sur Mac, lancé par l'application, le moteur confine par défaut chaque commande dans le bac du système. Ce module dit
// où l'on écrit, ce qui ne se lit jamais et ce qui s'ouvre après un accord git ; la règle elle-même, tenue par le
// système, est dans `packages/kilo-sandbox/src/kua.ts`. Ailleurs (autre système, moteur lancé en ligne de commande) :
// le bac hérité, inchangé, éteint par défaut.
// Limites connues : KUA.md, « M12a ».
import { readdirSync, readFileSync, realpathSync } from "node:fs"
import os from "node:os"
import path from "node:path"
import { Context, Effect } from "effect"
import { Flag } from "@opencode-ai/core/flag/flag"
import { Global } from "@opencode-ai/core/global"
import {
  current,
  illisible,
  run as executerDansLeBac,
  unrestricted,
  type PathRule,
  type Profile,
  type SealedProfile,
} from "@kilocode/sandbox"
import { Database } from "@opencode-ai/core/database/database"
import { TRUNCATION_DIR } from "@/tool/truncation-dir"
import type { Node } from "web-tree-sitter"
import { concerne } from "./bac-defaut"
import { accordNecessaire, lire, type AccordGit } from "./bac-git"

/** Où vit l'utilisateur. Les essais en donnent un faux ; le produit prend les vrais. */
export interface Lieux {
  readonly plateforme: NodeJS.Platform
  readonly client: string
  readonly maisons: readonly string[]
  /** La prise de l'agent SSH de l'utilisateur, ouverte seulement pour un `git push` accordé. */
  readonly agentSsh: string | undefined
}

function lieuxReels(): Lieux {
  return {
    plateforme: process.platform,
    client: Flag.KILO_CLIENT,
    // `HOME` peut avoir été changé : le dossier que le système connaît est gardé aussi.
    maisons: [...new Set([os.homedir(), os.userInfo().homedir].filter(path.isAbsolute))],
    agentSsh: process.env.SSH_AUTH_SOCK || undefined,
  }
}

export const LieuxCourants = Context.Reference<Lieux>("@kua/bac/Lieux", { defaultValue: lieuxReels })

const GIT = ".git"
/** Ce qui règle le moteur depuis un projet : modes, permissions, serveurs, extensions, exclusions. */
const REGLAGES = [
  ".kilo",
  ".kilocode",
  ".opencode",
  "kilo.json",
  "kilo.jsonc",
  "opencode.json",
  "opencode.jsonc",
  ".kilocodemodes",
  ".kilocodeignore",
]
const PLANS_DU_PROJET = path.join(".kilo", "plans")
/** Prises des bases de données locales, à leur place habituelle. */
const PRISES_DE_BASES = ["/private/tmp/.s.PGSQL.5432", "/private/tmp/mysql.sock"]
const TEMPORAIRE_COMMUN = "/private/tmp"
const VARIABLES_FERMEES = [
  "KILO_CONFIG",
  "KILO_CONFIG_CONTENT",
  "KILO_CONFIG_DIR",
  "KILO_SERVER_PASSWORD",
  "KILO_SERVER_USERNAME",
  "KILO_BROWSER_BROKER_URL",
  "KILO_BROWSER_BROKER_TOKEN",
]
const AGENT_SSH = "SSH_AUTH_SOCK"
/** Un dépôt « nu » posé dans le projet apporterait ses réglages, donc ses programmes, à un `git push` accordé. */
const SANS_DEPOT_NU = { GIT_CONFIG_COUNT: "1", GIT_CONFIG_KEY_0: "safe.bareRepository", GIT_CONFIG_VALUE_0: "explicit" }

const dossier = (chemin: string): PathRule => ({ path: chemin, kind: "subtree" })
const fichier = (chemin: string): PathRule => ({ path: chemin, kind: "literal" })

/** Les caches des outils de développement, à nous : une commande ne touche pas à ceux de l'utilisateur. */
export function dossierDesCaches() {
  return path.join(path.dirname(Global.Path.cache), "kua-bac-caches")
}

function variablesDesCaches() {
  const caches = dossierDesCaches()
  return {
    npm_config_cache: path.join(caches, "npm"),
    npm_config_store_dir: path.join(caches, "pnpm"),
    npm_config_devdir: path.join(caches, "node-gyp"),
    YARN_CACHE_FOLDER: path.join(caches, "yarn"),
    YARN_GLOBAL_FOLDER: path.join(caches, "yarn-berry"),
    BUN_INSTALL_CACHE_DIR: path.join(caches, "bun"),
    PIP_CACHE_DIR: path.join(caches, "pip"),
    XDG_CACHE_HOME: path.join(caches, "xdg"),
    GOMODCACHE: path.join(caches, "go-mod"),
    GOCACHE: path.join(caches, "go-build"),
    PLAYWRIGHT_BROWSERS_PATH: path.join(caches, "playwright"),
  }
}

/** Les clés que `git` et `gh` demandent pour joindre un serveur : fermées, sauf après un accord. */
function cles(lieux: Lieux) {
  const sous = (chemin: string) => lieux.maisons.map((maison) => path.join(maison, chemin))
  return { ssh: sous(".ssh"), gh: sous(".config/gh"), jetons: sous(".git-credentials") }
}

/** Ce qu'une commande ne lit jamais, et que l'outil `read` refuse net. `~/.npmrc` se lit : `npm install` en a besoin. */
export function secrets(lieux: Lieux): PathRule[] {
  const { ssh, gh, jetons } = cles(lieux)
  const base = Database.path()
  const application = "Library/Application Support"
  return [
    ...[...ssh, ...gh].map(dossier),
    ...jetons.map(fichier),
    ...lieux.maisons.flatMap((maison) => [
      ...[
        ".aws",
        ".gnupg",
        ".kube",
        ".config/gcloud",
        "Library/Keychains",
        "Library/Cookies",
        "Library/Safari",
        "Library/Containers/com.apple.Safari",
        `${application}/Google/Chrome`,
        `${application}/Firefox`,
        `${application}/BraveSoftware`,
        `${application}/Microsoft Edge`,
        `${application}/Arc`,
        `${application}/Kua/Local Storage`,
        `${application}/Kua/Session Storage`,
        `${application}/Kua/Network`,
      ].map((chemin) => dossier(path.join(maison, chemin))),
      ...[
        ".netrc",
        ".docker/config.json",
        `${application}/Kua/Cookies`,
        `${application}/Kua/Cookies-journal`,
        // Le coffre de Kua : les clés que l'éditeur garde pour ses extensions.
        `${application}/Kua/User/globalStorage/state.vscdb`,
        `${application}/Kua/User/globalStorage/state.vscdb.backup`,
        `${application}/Kua/User/globalStorage/state.vscdb-journal`,
        `${application}/Kua/User/globalStorage/state.vscdb-wal`,
      ].map((chemin) => fichier(path.join(maison, chemin))),
    ]),
    // Les accès du moteur : ses fichiers, et sa base, qui garde aussi les conversations.
    ...["auth.json", "mcp-auth.json", "account.json", "auth-v2.json", "kua.db"].map((nom) =>
      fichier(path.join(Global.Path.data, nom)),
    ),
    ...(path.isAbsolute(base) ? [base] : [path.join(Global.Path.data, "kua.db")]).flatMap((nom) =>
      ["", "-wal", "-shm", "-journal"].map((suite) => fichier(nom + suite)),
    ),
  ]
}

function strictementSous(racine: string, cible: string) {
  const relatif = path.relative(racine, cible)
  return relatif !== "" && relatif !== ".." && !relatif.startsWith(`..${path.sep}`) && !path.isAbsolute(relatif)
}

export interface DemandeDeProfil {
  /** Les dossiers du projet, tels que le bac hérité les choisit (dossier de travail lié : lui seul). */
  readonly projets: readonly string[]
  /** Faux hors de git : les plans vont alors dans les données du moteur. */
  readonly depot: boolean
  readonly reseau: Profile["network"]
  /** Dossiers que l'utilisateur a ajoutés lui-même dans les réglages. */
  readonly supplement: readonly string[]
  /** Dossiers qui gardent les choix du bac : jamais écrits. */
  readonly choix: readonly string[]
}

/** Le profil de Kua ; `undefined` là où le bac hérité s'applique. */
export function profil(demande: DemandeDeProfil, lieux: Lieux = lieuxReels()): SealedProfile | undefined {
  if (!concerne(lieux)) return undefined
  const { data, cache, config, state, log, repos, bin, tmp } = Global.Path
  const caches = dossierDesCaches()
  const plans = path.join(data, "plans")
  const verrous = [data, cache, config, state, log, repos, bin, ...lieux.maisons.map((m) => path.join(m, ".kua"))]
  const profond = [...new Set([...verrous, ...lieux.maisons])]
  const reglages = [process.env.KILO_CONFIG_DIR, process.env.KILO_CONFIG].filter((v): v is string => !!v)
  return {
    filesystem: {
      allowWrite: [
        ...demande.projets,
        tmp,
        TEMPORAIRE_COMMUN,
        TRUNCATION_DIR,
        caches,
        ...(demande.depot ? [] : [plans]),
        ...demande.supplement,
      ].map(dossier),
      denyWrite: [...demande.choix, config, ...reglages].map(dossier),
      denyNames: [GIT],
      temporaryDirectory: tmp,
      denyRead: secrets(lieux),
      kua: {
        noms: [GIT, ...REGLAGES],
        projets: demande.projets,
        verrous: verrous.map(dossier),
        maisons: lieux.maisons,
        rouverts: [
          ...demande.projets.map((projet) => ({ depuis: projet, chemin: PLANS_DU_PROJET })),
          { depuis: data, chemin: path.relative(data, TRUNCATION_DIR) },
          { depuis: data, chemin: path.relative(data, plans) },
          { depuis: path.dirname(caches), chemin: path.basename(caches) },
          { depuis: path.dirname(tmp), chemin: path.basename(tmp) },
          // Un projet rangé dans un dossier fermé (copie de travail du moteur, dossier caché) reste un projet.
          ...demande.projets.flatMap((projet) =>
            profond
              .filter((parent) => strictementSous(parent, projet))
              .map((parent) => ({ depuis: parent, chemin: path.relative(parent, projet) })),
          ),
        ],
        prises: [
          dossier(tmp),
          ...demande.projets
            .filter((projet) => !lieux.maisons.some((m) => m === projet || strictementSous(projet, m)))
            .map(dossier),
          ...PRISES_DE_BASES.map(fichier),
        ],
      },
    },
    network: demande.reseau,
    environment: {
      deny: [...VARIABLES_FERMEES, AGENT_SSH],
      set: { TMPDIR: tmp, TMP: tmp, TEMP: tmp, ...variablesDesCaches(), ...SANS_DEPOT_NU },
    },
  }
}

function contenu(chemin: string) {
  try {
    return readFileSync(chemin, "utf8").trim()
  } catch {
    return undefined
  }
}

function reel(chemin: string) {
  try {
    return realpathSync.native(chemin)
  } catch {
    return path.resolve(chemin)
  }
}

/**
 * Le dossier git commun d'un dossier de travail lié, où `git commit` écrit. Il ne s'ouvre que si ce dépôt désigne lui
 * aussi le projet : un fichier `.git` écrit à la main n'ouvre pas le dépôt d'à côté.
 */
export function depotCommun(projet: string): string | undefined {
  const renvoi = contenu(path.join(projet, GIT))?.match(/^gitdir:\s*(.+)$/i)?.[1]
  if (!renvoi) return undefined
  const arbre = reel(path.resolve(projet, renvoi))
  const commun = contenu(path.join(arbre, "commondir"))
  const retour = contenu(path.join(arbre, "gitdir"))
  if (!commun || !retour) return undefined
  if (reel(path.resolve(arbre, retour)) !== reel(path.join(projet, GIT))) return undefined
  return reel(path.resolve(arbre, commun))
}

/** Réglages de git qui lancent un programme ; `fsmonitor = true` n'en désigne aucun. */
const REGLAGE_QUI_EXECUTE =
  /(^|\])\s*(hookspath|sshcommand|askpass|gitproxy|helper|driver|clean|smudge|process|program|external|editor|pager|path|fsmonitor(?!\s*=\s*(true|false)\s*$))\s*=/im
const CROCHETS_AILLEURS = /(^|\])\s*hookspath\s*=/im

/**
 * Vrai si `git push` y lancerait un programme du dépôt : un crochet (`.husky/` est dans le projet, l'agent peut
 * l'écrire), un filtre. Ce programme lirait les clés ouvertes pour git : elles restent alors fermées.
 */
function faitExecuter(projet: string, lieux: Lieux): boolean {
  const git = depotCommun(projet) ?? path.join(projet, GIT)
  if (REGLAGE_QUI_EXECUTE.test(contenu(path.join(git, "config")) ?? "")) return true
  if (contenu(path.join(git, "config.worktree"))) return true
  const personnels = lieux.maisons.flatMap((m) => [path.join(m, ".gitconfig"), path.join(m, ".config", "git", "config")])
  if (personnels.some((reglage) => CROCHETS_AILLEURS.test(contenu(reglage) ?? ""))) return true
  try {
    return readdirSync(path.join(git, "hooks")).some((nom) => !nom.endsWith(".sample"))
  } catch {
    return false // aucun dossier de crochets
  }
}

/** Le même bac, où `git` peut travailler : `.git` s'écrit (sauf ce qui exécuterait du code) et, si besoin, ses clés. */
export function elargirPourGit(bac: Profile, demande: AccordGit, lieux: Lieux = lieuxReels()): Profile {
  const regles = bac.filesystem.kua
  if (!regles) return bac
  const communs = regles.projets.map(depotCommun).filter((commun): commun is string => commun !== undefined)
  const { ssh, gh, jetons } = cles(lieux)
  const accord = regles.projets.some((projet) => faitExecuter(projet, lieux)) ? { ssh: false, gh: false } : demande
  const ouvertes = [...(accord.ssh ? [...ssh, ...jetons] : []), ...(accord.gh ? [...gh, ...jetons] : [])]
  const rendues = new Set(ouvertes.flatMap((chemin) => [chemin, reel(chemin)]))
  const agent = accord.ssh && lieux.agentSsh ? [fichier(lieux.agentSsh)] : []
  return {
    ...bac,
    filesystem: {
      ...bac.filesystem,
      allowWrite: [...bac.filesystem.allowWrite, ...communs.map(dossier)],
      denyNames: bac.filesystem.denyNames.filter((nom) => nom !== GIT),
      denyRead: (bac.filesystem.denyRead ?? []).filter((regle) => !rendues.has(regle.path)),
      kua: { ...regles, git: { communs }, prises: [...regles.prises, ...agent] },
    },
    environment: {
      ...bac.environment,
      deny: bac.environment.deny.filter((nom) => nom !== AGENT_SSH || agent.length === 0),
    },
  }
}

/**
 * Après l'accord de l'utilisateur, la commande git tourne dans le bac élargi, jamais dehors. `undefined` : ce n'est pas
 * un bac de Kua, l'appelant garde le comportement hérité.
 */
export const pourGit = Effect.fn("KuaBac.pourGit")(function* (accord: AccordGit) {
  const bac = yield* current
  if (!bac?.filesystem.kua) return undefined
  const elargi = elargirPourGit(bac, accord, yield* LieuxCourants)
  return <A, E, R>(effet: Effect.Effect<A, E, R>) => executerDansLeBac(elargi, effet)
})

/**
 * L'accord git que cette ligne demande, dans un bac de Kua ; `undefined` si elle n'en demande pas. Hors d'un bac de
 * Kua, `herite` répond : le tri de Kilo, inchangé.
 */
export const accordDemande = Effect.fn("KuaBac.accordDemande")(function* (
  racine: Node,
  cwd: string,
  dansLeProjet: (chemin: string) => boolean,
  herite: () => boolean,
) {
  if (!(yield* current)?.filesystem.kua) return herite() ? { ssh: false, gh: false } : undefined
  const lecture = lire(racine)
  return accordNecessaire({ ...lecture, erreur: lecture.erreur || !dansLeProjet(cwd) }, (chemin) =>
    dansLeProjet(path.resolve(cwd, chemin)),
  )
})

/**
 * Le travail du moteur lancé depuis un outil (la session d'un sous-agent, ses copies de sauvegarde) : ce n'est pas une
 * commande de l'agent. Les outils de cette session entrent chacun dans leur propre bac (`SandboxPolicy.executeTool`).
 */
export function horsDuBac<A, E, R>(effet: Effect.Effect<A, E, R>) {
  return Effect.flatMap(current, (bac) => (bac?.filesystem.kua ? unrestricted(effet) : effet))
}

const REFUS_DE_LECTURE =
  "Kua never reads this location: it holds keys, passwords or browser data. Do not try another way; tell the user what you needed and why."

/**
 * L'outil `read` lit dans le moteur, hors du bac du système : il refuse lui-même ce que les commandes ne lisent pas.
 * Vaut aussi quand l'utilisateur a éteint le bac. `cible` est un chemin réel.
 */
export const refuserLecture = Effect.fn("KuaBac.refuserLecture")(function* (cible: string) {
  if (yield* estSecret(cible)) return yield* Effect.fail(new Error(REFUS_DE_LECTURE))
})

export const estSecret = Effect.fn("KuaBac.estSecret")(function* (cible: string) {
  const lieux = yield* LieuxCourants
  if (!concerne(lieux)) return false
  const regles = secrets(lieux).flatMap((regle) => [regle, { ...regle, path: reel(regle.path) }])
  // Le disque d'un Mac ne distingue pas la casse ; un chemin réel garde pourtant celle qui est écrite sur le disque.
  return illisible({ filesystem: { denyRead: regles } }, reel(cible))
})
