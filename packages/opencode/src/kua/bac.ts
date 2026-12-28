// kua_change: module de Kua (M12a, « le bac à sable ») : ce que les commandes et les outils de l'agent peuvent toucher.
//
// Sur Mac, lancé par l'application, le moteur confine par défaut chaque commande dans le bac du système. Ce module dit
// où l'on écrit, ce qui ne se lit jamais et ce qui s'écrit de `.git` après un accord ; la règle elle-même, tenue par le
// système, est dans `packages/kilo-sandbox/src/kua.ts`. Ailleurs (autre système, moteur lancé en ligne de commande) :
// le bac hérité, inchangé, éteint par défaut.
// Limites connues : KUA.md, « M12a ».
import { execFileSync } from "node:child_process"
import {
  accessSync,
  constants,
  createWriteStream,
  existsSync,
  lstatSync,
  mkdirSync,
  openSync,
  readdirSync,
  statSync,
} from "node:fs"
import os from "node:os"
import path from "node:path"
import { Context, Effect } from "effect"
import { Flag } from "@opencode-ai/core/flag/flag"
import { Global } from "@opencode-ai/core/global"
import { lireDepot, racineGit, reel } from "@opencode-ai/core/kua/racine"
import {
  canonicalize,
  current,
  illisible,
  run as executerDansLeBac,
  unrestricted,
  type DepotCommun,
  type PathRule,
  type Profile,
  type Racine,
  type SealedProfile,
} from "@kilocode/sandbox"
import { Database } from "@opencode-ai/core/database/database"
import type { Node } from "web-tree-sitter"
import { concerne } from "./bac-defaut"
import { besoinDeGit, lire, type Besoin } from "./bac-git"
import { detours, figerDossier, figerProjet, noterOuverture, projetsOuverts, suivreSansDetour } from "./bac-racines"
import { liensDeLEditeur } from "./editeur"
import { coffre } from "./reglages-illisibles"

/** Où vit l'utilisateur. Les essais en donnent un faux ; le produit prend les vrais. */
export interface Lieux {
  readonly plateforme: NodeJS.Platform
  readonly client: string
  readonly maisons: readonly string[]
  /** Les caches des outils de développement, à nous : une commande ne touche pas à ceux de l'utilisateur. */
  readonly caches: string
}

function lieuxReels(): Lieux {
  return {
    plateforme: process.platform,
    client: Flag.KILO_CLIENT,
    // `HOME` peut avoir été changé : le dossier que le système connaît est gardé aussi.
    maisons: [...new Set([os.homedir(), os.userInfo().homedir, ...maisonDuSysteme()].filter(path.isAbsolute))],
    caches: path.join(path.dirname(Global.Path.cache), "kua-bac-caches"),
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
/** Un dépôt « nu » déjà dans le projet apporterait ses réglages, donc ses programmes, à une commande git accordée. */
const SANS_DEPOT_NU = { GIT_CONFIG_COUNT: "1", GIT_CONFIG_KEY_0: "safe.bareRepository", GIT_CONFIG_VALUE_0: "explicit" }
/**
 * Le bac refuse le service de macOS qui annonce les changements de fichiers (`SANS_FSEVENTS`, kilo-sandbox). Chokidar (Vite,
 * nodemon) et watchpack (webpack) regardent alors les fichiers eux-mêmes, deux fois par seconde : au repos, 4 à
 * 9 % d'un cœur pour 2 000 fichiers, contre 17 % au rythme de chokidar (mesuré sur un Mac de GitHub).
 */
const SONDAGE = { CHOKIDAR_USEPOLLING: "1", CHOKIDAR_INTERVAL: "500", WATCHPACK_POLLING: "500" }

const dossier = (chemin: string): PathRule => ({ path: chemin, kind: "subtree" })
const fichier = (chemin: string): PathRule => ({ path: chemin, kind: "literal" })

/** L'application ouvre ce dossier : retenir où il mène. Appelé par `InstanceStore`, seul à voir le chemin tel qu'écrit. */
export const noterProjet = Effect.fn("KuaBac.noterProjet")(function* (chemin: string) {
  const lieux = yield* LieuxCourants
  if (concerne(lieux)) noterOuverture(chemin, lieux.maisons)
})

/** Un dossier à nous, créé s'il manque : une commande ne le pourrait pas, ce qui le contient lui est fermé. */
function preparer(ecrit: string, maisons: readonly string[]): Racine {
  try {
    mkdirSync(ecrit, { recursive: true })
  } catch {
    // un lien ou un fichier a pris sa place : la commande sera refusée, avec sa raison
  }
  return figerDossier(ecrit, maisons)
}

function variablesDesCaches(caches: string) {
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

/** Ce que l'utilisateur a réglé l'emporte ; dit ici, car le bac fermé retire ses variables. */
const sondage = () => Object.fromEntries(Object.entries(SONDAGE).map(([nom, valeur]) => [nom, process.env[nom] ?? valeur]))

/** Les dossiers de clés. `Library` a ses propres gardes, et demander sa liste ferait paraître une question de macOS. */
const DOSSIERS_DE_CLES = [".ssh", ".aws", ".gnupg", ".kube", ".config/gh", ".config/gcloud"]

/** Les clés rangées ailleurs, une par une, par un lien posé dans un dossier de clés. */
function clesRangees(lieux: Lieux): string[] {
  const maisons = lieux.maisons.map(reel)
  return lieux.maisons
    .flatMap((maison) => DOSSIERS_DE_CLES.map((nom) => path.join(maison, nom)))
    .flatMap((ou) => liens(ou))
    .filter((cible) => !contient(cible, maisons))
}

function liens(ou: string): string[] {
  try {
    return readdirSync(ou, { withFileTypes: true })
      .filter((entree) => entree.isSymbolicLink())
      .map((entree) => reel(path.join(ou, entree.name)))
  } catch {
    return [] // pas de dossier de ce nom
  }
}

/** Ce qu'une commande ne lit jamais, et que les outils du moteur refusent net. `~/.npmrc` se lit : `npm` en a besoin. */
export function secrets(lieux: Lieux): PathRule[] {
  const base = Database.path()
  const application = "Library/Application Support"
  return [
    ...clesRangees(lieux).map(dossier),
    ...lieux.maisons.flatMap((maison) => [
      ...[
        ...DOSSIERS_DE_CLES,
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
        ".git-credentials",
        ".config/git/credentials",
        ".netrc",
        ".docker/config.json",
        // Rien que des mots de passe, pour publier un paquet ou joindre une base. `~/.m2/settings.xml` se lit : sans lui,
        // Maven ne connaît plus les dépôts de l'utilisateur.
        ".pypirc",
        ".pgpass",
        ".cargo/credentials.toml",
        ".cargo/credentials",
        `${application}/Kua/Cookies`,
        `${application}/Kua/Cookies-journal`,
        // Le coffre de Kua : les clés que l'éditeur garde pour ses extensions.
        `${application}/Kua/User/globalStorage/state.vscdb`,
        `${application}/Kua/User/globalStorage/state.vscdb.backup`,
        `${application}/Kua/User/globalStorage/state.vscdb-journal`,
        `${application}/Kua/User/globalStorage/state.vscdb-wal`,
      ].map((chemin) => fichier(path.join(maison, chemin))),
    ]),
    // Les dernières versions correctes des réglages de l'utilisateur : les mêmes clés que les réglages.
    dossier(coffre),
    // Les accès du moteur : ses fichiers, et sa base, qui garde aussi les conversations.
    ...["auth.json", "mcp-auth.json", "account.json", "auth-v2.json", "kua.db"].map((nom) =>
      fichier(path.join(Global.Path.data, nom)),
    ),
    ...(path.isAbsolute(base) ? [base] : [path.join(Global.Path.data, "kua.db")]).flatMap((nom) =>
      ["", "-wal", "-shm", "-journal"].map((suite) => fichier(nom + suite)),
    ),
  ]
}

/**
 * Ce qu'il faut lire du dossier personnel pour lancer un serveur honnête : des programmes, jamais leurs réglages ni leurs
 * accès (`~/.cargo/bin`, pas `~/.cargo/credentials.toml`). Une liste ouverte : ce qui n'y est pas reste fermé.
 */
const OUTILS = [
  // node
  ".nvm/versions",
  ".volta/bin",
  ".volta/tools",
  ".fnm/node-versions",
  ".local/share/fnm/node-versions",
  "Library/Application Support/fnm/node-versions",
  ".local/state/fnm_multishells",
  "Library/Caches/fnm_multishells",
  ".nodenv/versions",
  ".nodenv/shims",
  ".npm-global/bin",
  ".npm-global/lib",
  ".yarn/bin",
  "Library/pnpm",
  ".local/share/pnpm",
  // bun, deno
  ".bun/bin",
  ".bun/install/global",
  ".deno/bin",
  // python
  ".pyenv/versions",
  ".pyenv/shims",
  ".pyenv/bin",
  ".pyenv/libexec",
  ".pyenv/version",
  ".local/share/uv/python",
  ".local/share/uv/tools",
  ".local/share/pipx/venvs",
  ".local/pipx/venvs",
  "Library/Python",
  // plusieurs langages
  ".asdf/installs",
  ".asdf/shims",
  ".asdf/plugins",
  ".asdf/bin",
  ".asdf/lib",
  ".tool-versions",
  ".local/share/mise/installs",
  ".local/share/mise/shims",
  ".local/bin",
  // rust, go, ruby, java
  ".cargo/bin",
  ".rustup/toolchains",
  ".rustup/update-hashes", // sans le voir, `rustup` veut le créer, et s'arrête
  ".rustup/settings.toml",
  "go/bin",
  ".rbenv/versions",
  ".rbenv/shims",
  ".rbenv/libexec",
  ".rbenv/version",
  ".sdkman/candidates",
]

/** Ce dossier est l'un de ces dossiers personnels, ou en contient un. */
export const contient = (cible: string, maisons: readonly string[]) =>
  maisons.some((m) => m === cible || strictementSous(cible, m))

export function strictementSous(racine: string, cible: string) {
  const relatif = path.relative(racine, cible)
  return relatif !== "" && relatif !== ".." && !relatif.startsWith(`..${path.sep}`) && !path.isAbsolute(relatif)
}

export interface DemandeDeProfil {
  /** Les dossiers du projet, tels que le bac hérité les choisit (dossier de travail lié : lui seul). */
  readonly projets: readonly string[]
  /**
   * Vrai pour l'agent hors de git : ses plans vont alors dans les données du moteur, dans un dossier commun à tous ces
   * projets. Jamais pour ce qu'un projet fait lancer : il écrirait dans les plans des autres.
   */
  readonly plansCommuns: boolean
  readonly reseau: Profile["network"]
  /** Dossiers que l'utilisateur a ajoutés lui-même dans les réglages. */
  readonly supplement: readonly string[]
  /** Dossiers qui gardent les choix du bac : jamais écrits. */
  readonly choix: readonly string[]
}

/** Le profil de Kua ; `undefined` là où le bac hérité s'applique. */
export function profil(demande: DemandeDeProfil, lieux: Lieux = lieuxReels()): SealedProfile | undefined {
  if (!concerne(lieux)) return undefined
  const { data, cache, config, state, log, repos, bin } = Global.Path
  const plans = path.join(data, "plans")
  const ouverts = {
    projets: demande.projets.map((projet) => figerProjet(projet, lieux.maisons)),
    tmp: preparer(Global.Path.tmp, lieux.maisons),
    commun: figerDossier(TEMPORAIRE_COMMUN, lieux.maisons),
    caches: preparer(lieux.caches, lieux.maisons),
    plans: demande.plansCommuns ? [preparer(plans, lieux.maisons)] : [],
    supplement: demande.supplement.map((ajout) => figerDossier(ajout, lieux.maisons)),
  }
  const racines = [
    ...ouverts.projets,
    ouverts.tmp,
    ouverts.commun,
    ouverts.caches,
    ...ouverts.plans,
    ...ouverts.supplement,
  ]
  const projets = ouverts.projets.map((racine) => racine.reel)
  const tmp = ouverts.tmp.reel
  const caches = ouverts.caches.reel
  const maisons = lieux.maisons.map(reel)
  // `~/.kilo` et `~/.kilocode` : le moteur en charge les greffons et les outils hors du bac. Un projet qui les contient,
  // ou vers lequel ils mènent par un lien (fichiers de réglages versionnés), ne laisse donc rien y écrire.
  const personnels = lieux.maisons.flatMap((m) => [".kua", ".kilo", ".kilocode"].map((nom) => path.join(m, nom)))
  const verrous = [data, cache, config, state, log, repos, bin, ...personnels]
  const profond = [...new Set([...verrous.map(reel), ...maisons])]
  // L'éditeur ne lit que le `.vscode` d'un dossier ouvert : plus bas, un paquet installé peut en contenir un.
  // Celui de tout projet ouvert où ce bac laisse écrire compte : dans celui-ci, dans `/tmp`, parmi les dossiers ajoutés.
  const inscriptible = (projet: string) =>
    racines.some(({ reel }) => reel === projet || strictementSous(reel, projet) || strictementSous(projet, reel))
  const edites = [...new Set([...projets, ...projetsOuverts().filter(inscriptible)])]
  const suivis = edites.map(liensDeLEditeur)
  const reglages = [process.env.KILO_CONFIG_DIR, process.env.KILO_CONFIG].filter((v): v is string => !!v)
  return {
    filesystem: {
      allowWrite: racines.map((racine) => dossier(racine.reel)),
      denyWrite: [...demande.choix, config, ...reglages].map(dossier),
      denyNames: [GIT],
      temporaryDirectory: tmp,
      denyRead: secrets(lieux),
      kua: {
        racines: [...racines, ...detours(ouverts.projets, lieux.maisons)],
        noms: [GIT, ...REGLAGES],
        projets,
        verrous: verrous.map(dossier),
        maisons: lieux.maisons,
        editeur: {
          dossiers: edites,
          liens: suivis.flatMap(({ liens }) => liens),
          passages: [...new Set(suivis.flatMap(({ passages }) => passages))],
          accords: new Set(),
        },
        rouverts: [
          ...projets.map((projet) => ({ depuis: projet, chemin: PLANS_DU_PROJET })),
          ...(demande.plansCommuns ? [{ depuis: data, chemin: path.relative(data, plans) }] : []),
          { depuis: path.dirname(caches), chemin: path.basename(caches) },
          { depuis: path.dirname(tmp), chemin: path.basename(tmp) },
          // Un projet rangé dans un dossier fermé (copie de travail du moteur, dossier caché) reste un projet.
          ...projets.flatMap((projet) =>
            profond
              .filter((parent) => strictementSous(parent, projet))
              .map((parent) => ({ depuis: parent, chemin: path.relative(parent, projet) })),
          ),
        ],
        prises: [
          dossier(tmp),
          ...projets.filter((projet) => !maisons.some((m) => m === projet || strictementSous(projet, m))).map(dossier),
          ...PRISES_DE_BASES.map(fichier),
        ],
      },
    },
    network: demande.reseau,
    environment: {
      deny: [...VARIABLES_FERMEES, AGENT_SSH],
      set: { TMPDIR: tmp, TMP: tmp, TEMP: tmp, ...variablesDesCaches(caches), ...SANS_DEPOT_NU, ...sondage() },
    },
  }
}

/** Un fichier ordinaire que l'on peut lancer : ni un dossier de ce nom, ni ce qu'on n'arrive pas à regarder. */
function lancable(chemin: string) {
  try {
    accessSync(chemin, constants.X_OK)
    return statSync(chemin).isFile()
  } catch {
    return false
  }
}

/** Ce que contient ce dossier ; rien s'il ne se liste pas. */
function entrees(dossier: string) {
  try {
    return readdirSync(dossier, { withFileTypes: true })
  } catch {
    return []
  }
}

const liensDe = (dossier: string) =>
  entrees(dossier)
    .filter((entree) => entree.isSymbolicLink())
    .map((entree) => path.join(dossier, entree.name))

/** Le nom que cargo donne au dossier de crates.io : son adresse, puis une empreinte. */
const CRATES_IO = /^index\.crates\.io-[0-9a-f]{16}$/

/**
 * Les dépendances de crates.io que cargo a déjà téléchargées. Celles d'un autre registre restent fermées : son adresse peut
 * porter un jeton, que cargo recopie dans ces dossiers.
 */
const dependancesDeCargo = (maison: string) =>
  ["index", "cache", "src"].flatMap((nom) => {
    const dossier = path.join(maison, ".cargo", "registry", nom)
    return entrees(dossier)
      .filter((entree) => CRATES_IO.test(entree.name))
      .map((entree) => path.join(dossier, entree.name))
  })

/**
 * Le Node que l'utilisateur a mis dans son `PATH`, où qu'il l'ait rangé chez lui : le bac laisse lancer un programme qu'il
 * ne laisse pas lire, et Node plante alors. S'ouvrent le programme, ses paquets, et les liens qui y mènent (`npm`, `npx`),
 * à côté de lui ou dans le dossier du `PATH`. Jamais un dossier `bin` : un script rangé là peut porter un jeton.
 */
function nodesDuPath(maisons: readonly string[], suivre: (chemin: string) => string | undefined): string[] {
  return (process.env.PATH ?? "").split(path.delimiter).flatMap((entree) => {
    const node = path.join(entree, "node")
    if (!path.isAbsolute(entree) || !existsSync(node)) return []
    const vrai = suivre(node)
    if (vrai === undefined || !maisons.some((maison) => strictementSous(maison, vrai)) || !lancable(vrai)) return []
    const bin = path.dirname(vrai)
    const range = path.join(path.dirname(bin), "lib", "node_modules")
    const paquets = path.basename(bin) === "bin" && existsSync(range) ? suivre(range) : undefined
    if (paquets === undefined || contient(paquets, maisons)) return [node]
    const mene = (arrivee: string | undefined) => arrivee !== undefined && strictementSous(paquets, arrivee)
    // `reel` d'abord : `suivre` coûte plus, et un `bin` peut compter des centaines de liens qui n'y mènent pas.
    const liens = [...new Set([entree, bin])].flatMap(liensDe).filter((lien) => mene(reel(lien)) && mene(suivre(lien)))
    return [node, range, ...liens]
  })
}

/**
 * Le même bac, pour un serveur du projet et pour une commande sans clic (`bac-clic.ts`) : le dossier personnel ne s'y lit
 * plus, sauf le projet et son dépôt, ce que le bac ouvre déjà en écriture, ce que l'utilisateur a ouvert (`choisis`), et
 * les `OUTILS`. Il part sans un clic, avec un réseau, filtré pour une commande, qui laisse encore envoyer : le shell de
 * l'utilisateur ou `~/.npmrc` lui rendraient les jetons que ses variables n'ont plus. Un lien qu'une commande a pu poser n'y
 * ouvre rien (`suivreSansDetour`).
 */
export function fermerLaMaison(bac: SealedProfile, ici: string, choisis: readonly string[]): SealedProfile {
  const regles = bac.filesystem.kua
  if (!regles) return bac
  const maisons = [...new Set(regles.maisons.map(reel))]
  const suivre = suivreSansDetour(regles.maisons)
  const suivis = (ecrits: readonly string[]) =>
    ecrits.flatMap((ecrit) => {
      const vrai = suivre(ecrit)
      return vrai === undefined ? [] : [{ ecrit, vrai }]
    })
  // Ouvert comme projet, le dossier personnel reste fermé.
  const projet = figerProjet(ici, regles.maisons).reel
  const depot = racineGit(projet)
  const lie = depot && depotCommun(depot, maisons)
  const duProjet = [projet, depot, ...(lie ? partiesLues(lie) : [])].filter(
    (place): place is string => place !== undefined && !contient(place, maisons),
  )
  const aNous = bac.filesystem.allowWrite.map((regle) => regle.path).filter((place) => !regles.projets.includes(place))
  const siens = suivis(choisis.filter(path.isAbsolute))
  const outils = suivis(
    regles.maisons
      .flatMap((maison) => OUTILS.map((nom) => path.join(maison, nom)))
      .filter((ecrit) => existsSync(ecrit))
      .concat(regles.maisons.flatMap(dependancesDeCargo), nodesDuPath(maisons, suivre)),
  ).filter(({ vrai }) => !contient(vrai, maisons))
  const ecrits = [ici, ...duProjet, ...[...regles.racines, ...siens, ...outils].map((place) => place.ecrit)]
  return {
    ...bac,
    filesystem: {
      ...bac.filesystem,
      kua: {
        ...regles,
        lecture: {
          maisons,
          ouverts: [...new Set([...duProjet, ...aNous, ...siens.map((sien) => sien.vrai)])],
          outils: [...new Set(outils.map((outil) => outil.vrai))],
          passages: [...new Set(ecrits.flatMap(etapes))].filter((etape) =>
            maisons.some((m) => m === etape || strictementSous(m, etape)),
          ),
        },
      },
    },
    // Refusé, `~/.gitconfig` arrêterait `git` ; absent, non.
    environment: { ...bac.environment, set: { ...bac.environment.set, GIT_CONFIG_GLOBAL: "/dev/null" } },
  }
}

let duSysteme: readonly string[] | undefined
const DELAI_DU_SYSTEME_MS = 2_000

/**
 * Le dossier personnel que macOS connaît, même quand `HOME` a été changé : `os.userInfo()` de Bun rend alors `HOME`. Vide
 * si le système ne répond pas à temps : `HOME` reste fermé, et la question sera reposée.
 */
function maisonDuSysteme(): readonly string[] {
  if (process.platform !== "darwin") return []
  if (duSysteme) return duSysteme
  try {
    const maison = execFileSync("/usr/bin/id", ["-P"], {
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
      timeout: DELAI_DU_SYSTEME_MS,
    })
      .trim()
      .split(":")
      .at(-2)
    duSysteme = maison && path.isAbsolute(maison) && maison !== path.sep ? [maison] : []
    return duSysteme
  } catch {
    return []
  }
}

/** Chaque dossier et chaque lien que l'on traverse pour suivre ce chemin, à sa vraie place. */
function etapes(chemin: string): string[] {
  const { root } = path.parse(chemin)
  const trouvees: string[] = []
  let courant = root
  for (const segment of path.relative(root, chemin).split(path.sep)) {
    const etape = path.join(courant, segment)
    trouvees.push(etape)
    courant = reel(etape)
    if (courant !== etape) trouvees.push(...etapes(courant))
  }
  return trouvees
}

/**
 * Le dépôt d'une copie de travail liée, où `git commit` écrit : la fiche et la copie se désignent l'une l'autre
 * (`@opencode-ai/core/kua/racine`). Il ne s'ouvre jamais en entier, car un projet peut présenter ainsi le dossier qui le
 * contient : seulement par les parties que git lui connaît (`partiesLues`, et `DepotCommun` dans `kilo-sandbox`).
 */
function depotCommun(projet: string, maisons: readonly string[]): DepotCommun | undefined {
  const lecture = lireDepot(projet)
  if (lecture.etat !== "depot" || lecture.depot.racine !== reel(projet)) return undefined
  const { git, commun } = lecture.depot
  return commun && !contient(commun, maisons) ? { depot: commun, fiche: git } : undefined
}

/** Ce que git lit d'un dépôt commun depuis une copie. Ni ses crochets, ni ses sous-modules, ni les autres copies. */
const LUES = ["HEAD", "config", "packed-refs", "shallow", "info", "objects", "refs", "logs", "reftable"]
const partiesLues = ({ depot, fiche }: DepotCommun) => [fiche, ...LUES.map((nom) => path.join(depot, nom))]

/**
 * Le même bac, où `git` peut travailler : `.git` s'écrit, sauf ce qui exécuterait du code, et `.vscode` aussi, qu'un
 * changement de branche peut toucher. Aucune clé ne s'y ouvre.
 */
export function elargirPourGit(bac: Profile): Profile {
  const regles = bac.filesystem.kua
  if (!regles) return bac
  const maisons = regles.maisons.map(reel)
  const communs = regles.projets
    .map((projet) => depotCommun(projet, maisons))
    .filter((commun) => commun !== undefined)
  return {
    ...bac,
    filesystem: {
      ...bac.filesystem,
      allowWrite: [...bac.filesystem.allowWrite, ...communs.map(({ depot }) => dossier(depot))],
      denyNames: bac.filesystem.denyNames.filter((nom) => nom !== GIT),
      kua: { ...regles, git: { communs }, editeur: undefined },
    },
  }
}

/**
 * Après l'accord de l'utilisateur, la commande git tourne dans le bac élargi, jamais dehors. `undefined` : ce n'est pas
 * un bac de Kua, l'appelant garde le comportement hérité.
 */
export const pourGit = Effect.gen(function* () {
  const bac = yield* current
  if (!bac?.filesystem.kua) return undefined
  const elargi = elargirPourGit(bac)
  return <A, E, R>(effet: Effect.Effect<A, E, R>) => executerDansLeBac(elargi, effet)
})

/**
 * Ce que cette ligne demande à l'utilisateur, dans un bac de Kua ; `undefined` si rien. Hors d'un bac de Kua, `herite`
 * répond : le tri de Kilo, inchangé.
 */
export const accordDemande = Effect.fn("KuaBac.accordDemande")(function* (racine: Node, herite: () => boolean) {
  if ((yield* current)?.filesystem.kua) return besoinDeGit(lire(racine))
  return herite() ? ("git" satisfies Besoin) : undefined
})

/**
 * Vrai si ce dossier est prêt pour l'outil qui va y écrire un fichier. `.kilo/plans` et `data/plans` s'écrivent, mais ce
 * qui les contient est fermé, à eux-mêmes compris : dans un projet neuf, c'est donc le moteur qui les crée, sans suivre
 * de lien.
 */
export const dossierPret = Effect.fn("KuaBac.dossierPret")(function* (cible: string) {
  const bac = yield* current
  if (!bac?.filesystem.kua) return false
  const vrai = yield* canonicalize(cible)
  for (const { depuis, chemin } of bac.filesystem.kua.rouverts) {
    const rouvert = path.join(depuis, chemin)
    if (vrai !== rouvert && !strictementSous(rouvert, vrai)) continue
    yield* Effect.try({
      try: () => creerSansLien(depuis, chemin),
      catch: (cause) => (cause instanceof Error ? cause : new Error(String(cause))),
    })
  }
  return existsSync(cible)
})

function creerSansLien(depuis: string, chemin: string) {
  let dossier = depuis
  for (const segment of chemin.split(path.sep)) {
    dossier = path.join(dossier, segment)
    const connu = lstatSync(dossier, { throwIfNoEntry: false })
    if (!connu) mkdirSync(dossier)
    else if (!connu.isDirectory()) return // un lien, un fichier : l'écriture dira elle-même son refus
  }
}

/** La suite d'une sortie coupée. Le moteur l'écrit hors du bac : jamais à travers un lien. */
export function suiteDeSortie(gardee: string) {
  const sansLien = constants.O_NOFOLLOW ?? 0 // absent sous Windows
  return createWriteStream(gardee, { fd: openSync(gardee, constants.O_WRONLY | constants.O_APPEND | sansLien) })
}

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
 * Un outil qui lit un fichier dans le moteur (`read`, `send_file`, `generate_image`, `edit`…) le fait hors du bac du
 * système : il refuse lui-même ce que les commandes ne lisent pas. Vaut aussi quand l'utilisateur a éteint le bac. Rend
 * le vrai chemin, celui qui a été jugé.
 */
export const refuserLecture = Effect.fn("KuaBac.refuserLecture")(function* (cible: string) {
  if (yield* estSecret(cible)) return yield* Effect.fail(new Error(REFUS_DE_LECTURE))
  return reel(cible)
})

export const estSecret = Effect.fn("KuaBac.estSecret")(function* (cible: string) {
  const lieux = yield* LieuxCourants
  if (!concerne(lieux)) return false
  const regles = secrets(lieux).flatMap((regle) => [regle, { ...regle, path: reel(regle.path) }])
  // Le disque d'un Mac ne distingue pas la casse ; un chemin réel garde pourtant celle qui est écrite sur le disque.
  return illisible({ filesystem: { denyRead: regles } }, reel(cible))
})
