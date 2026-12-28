// kua_change: module de Kua (M12a, « le bac à sable »).
//
// Les règles que Kua ajoute au bac hérité : ce qui ne se lit pas, ce qui ne s'écrit pas même dans le projet, et les
// prises locales. Une seule description (`ReglesKua`), lue deux fois : par `interdit` dans le moteur (les outils qui
// écrivent eux-mêmes) et par `reglesFichiers` / `reglesPrises` pour les commandes (texte lu par `sandbox-exec`, où la
// dernière règle qui convient l'emporte). Un profil sans ces champs donne exactement le bac de Kilo.
import path from "node:path"
import { Effect, PlatformError } from "effect"
import { motifDuChemin, plier, SPECIAUX } from "./kua-casse"
import type { FilesystemProfile, PathRule, Profile } from "./profile"

export { plier }

/** Un dossier dont le contenu se rouvre, dit depuis un dossier sûr : s'il est devenu un lien, il reste fermé. */
export interface Rouvert {
  readonly depuis: string
  readonly chemin: string
}

/** Un dossier ouvert : son chemin tel qu'il est donné, et l'endroit où il menait la première fois. */
export interface Racine {
  readonly ecrit: string
  readonly reel: string
  /** Ce que l'utilisateur peut faire si ce dossier ne mène plus au même endroit. */
  readonly remede: Remede
  /** Le chemin à nommer dans le refus, quand ce n'est pas `ecrit`. */
  readonly nom?: string
}

/**
 * Un projet ; un dossier que le prochain moteur reprendra ; un dossier qu'une commande a pu détourner. Et deux refus, où que
 * mène le dossier : un raccourci dont Kua ne sait plus où il menait ; un dossier que Kua n'a pas pu noter.
 */
export type Remede = "projet" | "moteur" | "reglage" | "perdu" | "disque"

/** Le dossier personnel fermé en lecture, sauf ces places (le serveur d'un projet). Chemins réels. */
export interface Lecture {
  readonly maisons: ReadonlyArray<string>
  /** Lus en entier. Ce qui contient un dossier personnel l'ouvre, sauf ses entrées cachées et `Library`. */
  readonly ouverts: ReadonlyArray<string>
  /** Dossiers d'outils : lus, sauf les réglages qui portent un jeton (`JETONS_DES_OUTILS`). */
  readonly outils: ReadonlyArray<string>
  /** Ce que l'on traverse pour y arriver : existe et se suit, mais ne se liste pas. */
  readonly passages: ReadonlyArray<string>
}

/** Le dépôt d'une copie de travail liée, et la fiche de cette copie, sous `<depot>/worktrees/`. Chemins réels. */
export interface DepotCommun {
  readonly depot: string
  readonly fiche: string
}

/**
 * Les réglages de l'éditeur : le `.vscode` à la racine de chaque dossier ouvert, le seul que l'éditeur lit. Fermé aux
 * commandes ; un outil y écrit ce que l'utilisateur vient d'accepter, et rien d'autre.
 */
export interface Editeur {
  /** Les dossiers ouverts qui portent, ou porteraient, un `.vscode`. Chemins réels. */
  readonly dossiers: ReadonlyArray<string>
  /**
   * Quand un `.vscode` ou une de ses entrées est un lien : là où il mène, et chaque étape qu'une commande pourrait
   * remplacer en chemin (un autre lien, une place encore vide). Comparés comme le disque d'un Mac.
   */
  readonly liens: ReadonlyArray<string>
  /** Les dossiers que ces liens traversent : ils s'écrivent, mais ne se remplacent pas. Leur dernier nom est celui du lien. */
  readonly passages: ReadonlyArray<string>
  /** Les chemins réels acceptés pour l'outil en cours. Rempli après l'accord : une commande n'en profite jamais. */
  readonly accords: Set<string>
  /** Vrai dans le seul bac où le moteur écrit à la place d'un outil (`pourOutil`). */
  readonly outil?: boolean | undefined
}

export interface ReglesKua {
  /** Les dossiers ouverts, figés : si l'un mène ailleurs, plus rien ne tourne dans ce bac. */
  readonly racines: ReadonlyArray<Racine>
  /** Noms jamais écrits, quelle que soit la casse, à toute profondeur sous chaque dossier ouvert. */
  readonly noms: ReadonlyArray<string>
  /** Dossiers du projet : une entrée protégée qui y est un lien protège aussi le dossier visé. */
  readonly projets: ReadonlyArray<string>
  /** Jamais écrits, même quand le projet les contient (données du moteur). */
  readonly verrous: ReadonlyArray<PathRule>
  /** Dossiers personnels : leurs entrées cachées et `Library` ne s'écrivent pas quand le projet les contient. */
  readonly maisons: ReadonlyArray<string>
  /** Leur contenu, jamais le dossier lui-même, échappe aux règles du dessus ; les noms y restent refusés plus bas. */
  readonly rouverts: ReadonlyArray<Rouvert>
  /** Prises locales (sockets Unix) où une commande peut se brancher ; toutes les autres sont fermées. */
  readonly prises: ReadonlyArray<PathRule>
  /**
   * Après un accord git : `.git` s'écrit, sauf ce qui ferait exécuter du code hors du bac. D'un dépôt commun, seulement
   * les parties connues : un dossier quelconque présenté comme un dépôt ne livre rien d'autre.
   */
  readonly git?: { readonly communs: ReadonlyArray<DepotCommun> } | undefined
  /** Absent après un accord git : `git switch` doit pouvoir changer un `.vscode` suivi. */
  readonly editeur?: Editeur | undefined
  readonly lecture?: Lecture | undefined
  /**
   * Personne n'a cliqué : la machine se joint en direct, le reste par le relais et sa liste (M12c-2). Posé par le seul
   * `fermer` (`opencode/src/kua/bac-clic.ts`) ; un réseau limité par l'utilisateur ne porte pas cette marque.
   */
  readonly reseauFiltre?: true | undefined
}

/** Un profil de Kua dit toujours ce qui ne se lit pas : l'oublier ne passe pas le typage. */
export interface SealedProfile extends Profile {
  readonly filesystem: FilesystemProfile & { readonly denyRead: ReadonlyArray<PathRule> }
}

type Canoniser = (chemin: string) => Effect.Effect<string, PlatformError.PlatformError>

interface Param {
  readonly key: string
  readonly value: string
}

const GIT = ".git"
const EDITEUR = ".vscode"
/** Entrées d'un dossier git qui font exécuter du code (`core.fsmonitor`, `core.hooksPath`, crochets, sous-modules). */
const GIT_FERMES = ["config", "config.lock", "config.worktree", "config.worktree.lock", "commondir", "hooks", "modules"]
/** Et celles d'un dossier de travail lié, sous `.git/worktrees/<nom>/` : git y range aussi ses sous-modules. */
const ARBRES = "worktrees"
const ARBRE_FERMES = ["commondir", "gitdir", "config.worktree", "config.worktree.lock", "modules"]
/** `.git/worktrees` et `.git/worktrees/<nom>` : remplacés en bloc, ils apporteraient ces entrées avec eux. */
const PROFONDEUR_D_UN_ARBRE = 2
/**
 * Le fichier sans lequel git, et donc l'éditeur, ne prend pas un dossier pour un dépôt « nu », dont il lirait les
 * réglages. Il ne s'écrit qu'aux places où git le range ; et ce qui contient ces places ne sort pas de `.git`.
 */
const TETE = "HEAD"
const PLACES_DE_TETE = `(${TETE}|logs/${TETE}|(logs/)?refs/remotes/[^/]+/${TETE}|${ARBRES}/[^/]+/(logs/)?${TETE})$`
const PORTEURS_DE_TETE = `((${ARBRES}/[^/]+/)?logs|(logs/)?refs|(logs/)?refs/remotes(/[^/]+)*)$`
/**
 * Ce que git écrit dans un dépôt commun depuis une copie liée (commit, rapatriement, ménage), en plus de la fiche de cette
 * copie. Le ménage relit et réécrit aussi les journaux des autres copies. `lfs` : les gros fichiers de Git LFS.
 */
const PARTIES = [
  "(objects|refs|logs|reftable|rr-cache|lfs)(/.*)?",
  "packed-refs([.](lock|new))?",
  "shallow([.]lock|_[^/]+)?",
  "gc[.](pid|log)([.]lock)?",
  `${TETE}[.]lock`,
  "info/refs(_[^/]+)?",
  `${ARBRES}/[^/]+/(${TETE}[.]lock|logs(/.*)?)`,
]
const PARTIE = `(${PARTIES.join("|")})$`
/** Les gestes du moteur qui n'écrivent pas de fichier : un dossier peut s'appeler `head`. */
const SANS_FICHIER = new Set(["makeDirectory", "remove"])
/** Il répond pour tous les noms de domaine : ouvert à un réseau filtré, il laisserait sortir ce qu'on écrit dans un nom. */
const SERVICE_DE_NOMS = "/private/var/run/mDNSResponder"
/** Prises du système dont un programme ordinaire a besoin : noms de domaine et journal. */
const PRISES_DU_SYSTEME = [SERVICE_DE_NOMS, "/private/var/run/syslog"]
/** Le réseau filtré, en plus du relais : la machine elle-même. À écrire après les refus généraux du bac. */
const RESEAU_DE_LA_MACHINE = [
  "; Kua : sans clic, la machine elle-meme ; le reste passe par le relais",
  '(allow network-outbound (remote ip "localhost:*"))',
  '(allow network-inbound (local ip "localhost:*"))',
]
/** Ce que les programmes joignent sans passer par le relais, qui refuserait la machine. */
const NOMS_DE_LA_MACHINE = "localhost,127.0.0.1,::1"
/** Le disque d'un Mac confond ces signes avec `k` et `s` (signe Kelvin, s long). */
const SIGNES_CONFONDUS: Readonly<Record<string, string>> = { k: "\u212a", s: "\u017f" }

/** Réglages de `npm` et de `pip` rangés avec le programme : ils portent parfois un jeton. */
const JETONS_DES_OUTILS = ["npmrc", ".npmrc", "pip.conf"]
/** Les réglages du Mac sont des fichiers du dossier personnel, que ce service lit à la place d'une commande. */
const SANS_REGLAGES_DU_MAC = [
  "(deny user-preference-read)",
  '(deny mach-lookup (global-name "com.apple.cfprefsd.daemon") (global-name "com.apple.cfprefsd.agent") (local-name "com.apple.cfprefsd.agent"))',
  '(deny ipc-posix-shm-read* (ipc-posix-name-prefix "apple.cfprefs."))',
]

/** Les segments de `cible` sous `racine` ; `undefined` si elle est en dehors. */
function depuis(racine: string, cible: string): string[] | undefined {
  const relatif = path.relative(racine, cible)
  if (relatif === "") return []
  if (relatif === ".." || relatif.startsWith(`..${path.sep}`) || path.isAbsolute(relatif)) return undefined
  return relatif.split(path.sep)
}

function dans(regle: PathRule, cible: string) {
  const segments = depuis(regle.path, cible)
  return segments !== undefined && (regle.kind === "subtree" || segments.length === 0)
}

function strictement(racine: string, cible: string) {
  return (depuis(racine, cible)?.length ?? 0) > 0
}

const chemins = (regles: ReglesKua) => regles.rouverts.map((dossier) => path.join(dossier.depuis, dossier.chemin))
/** Les dossiers où `.git` s'écrit après un accord : partout ailleurs, il reste refusé. */
const ouvertsAGit = (regles: ReglesKua) => (regles.git ? [...regles.projets, ...regles.git.communs.map(({ depot }) => depot)] : [])

/** Sous un dossier `.git` : l'entrée elle-même (créée, renommée, remplacée) et ce qui ferait exécuter du code. */
function gitFerme(segments: readonly string[]) {
  if (segments.length === 0) return true
  const [premier = "", , troisieme = ""] = segments.map(plier)
  if (premier === ARBRES && segments.length <= PROFONDEUR_D_UN_ARBRE) return true
  return GIT_FERMES.includes(premier) || (premier === ARBRES && ARBRE_FERMES.includes(troisieme))
}

/** La place de `cible` dans chaque dossier git ouvert qui la contient. */
function dansGit(regles: ReglesKua, cible: string): string[][] {
  if (!regles.git) return []
  const communs = regles.git.communs.map(({ depot }) => depuis(depot, cible)).filter((s) => s !== undefined)
  const sousProjet = regles.projets.flatMap((projet) => {
    const segments = depuis(projet, cible) ?? []
    return segments.flatMap((segment, rang) => (plier(segment) === GIT ? [segments.slice(rang + 1)] : []))
  })
  return [...communs, ...sousProjet]
}

const correspond = (segments: readonly string[], suite: string) => new RegExp(`^${suite}`).test(segments.join("/"))

const arbre = (chemin: string): PathRule => ({ path: chemin, kind: "subtree" })

/** Les dossiers que l'utilisateur a ouverts dans ce dépôt : une copie de travail peut y être rangée. */
const ouvertsDans = (profil: Profile, depot: string) =>
  profil.filesystem.allowWrite.map((regle) => regle.path).filter((ouvert) => strictement(depot, ouvert))

/** Dans un dépôt commun, hors de ses parties connues. */
function horsPartie(profil: Profile, cible: string) {
  return (profil.filesystem.kua?.git?.communs ?? []).some(({ depot, fiche }) => {
    const segments = depuis(depot, cible)
    if (segments === undefined || correspond(segments, PARTIE)) return false
    return ![fiche, ...ouvertsDans(profil, depot)].some((ouvert) => dans(arbre(ouvert), cible))
  })
}

/** L'utilisateur a ouvert un dossier qui contient ce dossier personnel. */
const maisonOuverte = ({ ouverts }: Lecture, maison: string) => ouverts.some((ouvert) => dans(arbre(ouvert), maison))

/** Dans un dossier personnel, hors de ce que `lecture` ouvre. */
function horsLecture(lecture: Lecture, cible: string) {
  return lecture.maisons.some((maison) => {
    const premier = depuis(maison, cible)?.[0]
    if (premier === undefined && cible !== maison) return false
    const cache = premier !== undefined && (premier.startsWith(".") || plier(premier) === "library")
    if (maisonOuverte(lecture, maison) && !cache) return false
    if (lecture.ouverts.some((ouvert) => strictement(maison, ouvert) && dans(arbre(ouvert), cible))) return false
    return (
      !lecture.outils.some((outil) => dans(arbre(outil), cible)) || JETONS_DES_OUTILS.includes(plier(path.basename(cible)))
    )
  })
}

/** Vrai si une règle de Kua interdit de lire là. `cible` est un chemin réel. */
export function illisible(
  profil: { readonly filesystem: Pick<FilesystemProfile, "denyRead" | "kua"> },
  cible: string,
): boolean {
  const { denyRead = [], kua } = profil.filesystem
  return denyRead.some((regle) => dans(regle, cible)) || (kua?.lecture !== undefined && horsLecture(kua.lecture, cible))
}

/** Ce qui est fermé des réglages de l'éditeur : ses dossiers, et ce vers quoi leurs liens mènent. */
const placesDeLEditeur = ({ dossiers, liens }: Editeur) => [...dossiers.map((dossier) => path.join(dossier, EDITEUR)), ...liens]

/** Les noms de `cible` sous `place`, comparés comme le disque d'un Mac. */
const depuisPlie = (place: string, cible: string) => depuis(plier(place), plier(cible))

/** Les dossiers à créer pour qu'un fichier accepté ait sa place. */
const versUnAccord = ({ accords }: Editeur, dossier: string) => [...accords].some((accord) => strictement(dossier, accord))

/** Dans les réglages de l'éditeur, hors de ce que l'utilisateur vient d'accepter. */
function editeurFerme(editeur: Editeur, cible: string, geste: string) {
  const dedans =
    editeur.liens.some((lien) => depuisPlie(lien, cible) !== undefined) ||
    editeur.dossiers.some((dossier) => plier(depuis(dossier, cible)?.[0] ?? "") === EDITEUR)
  if (!dedans || editeur.accords.has(cible)) return false
  return geste !== "makeDirectory" || !versUnAccord(editeur, cible)
}

/** Le même bac, pour ce que le moteur écrit à la place d'un outil : les accords de cet outil y comptent. */
export function pourOutil(profil: Profile): Profile {
  const { kua } = profil.filesystem
  if (!kua?.editeur) return profil
  return { ...profil, filesystem: { ...profil.filesystem, kua: { ...kua, editeur: { ...kua.editeur, outil: true } } } }
}

/** Vrai si une règle de Kua interdit d'écrire là. `cible` est un chemin réel, `geste` ce que le moteur veut y faire. */
export function interdit(profil: Profile, cible: string, geste = "writeFile"): boolean {
  if (illisible(profil, cible)) return true
  const regles = profil.filesystem.kua
  if (!regles) return false
  if (horsPartie(profil, cible)) return true
  if (regles.editeur && editeurFerme(regles.editeur, cible, geste)) return true
  const git = dansGit(regles, cible)
  if (
    plier(path.basename(cible)) === plier(TETE) &&
    !SANS_FICHIER.has(geste) &&
    !git.some((segments) => correspond(segments, PLACES_DE_TETE))
  )
    return true
  // Le plus profond d'abord : le dossier des plans, dans un projet lui-même rouvert.
  const rouvert = chemins(regles)
    .sort((a, b) => b.length - a.length)
    .find((dossier) => strictement(dossier, cible))
  // Un dossier rouvert n'échappe qu'à la règle qui le contient : un projet ne rouvre pas ce qu'il contient, lui.
  const ferme = (dossier: string) => !chemins(regles).some((r) => strictement(dossier, r) && strictement(r, cible))
  if (regles.verrous.some((regle) => dans(regle, cible) && ferme(regle.path))) return true
  const cache = regles.maisons.some((maison) => {
    const premier = depuis(maison, cible)?.[0]
    return premier !== undefined && (premier.startsWith(".") || plier(premier) === "library") && ferme(maison)
  })
  if (cache) return true
  const racines = rouvert ? [rouvert] : profil.filesystem.allowWrite.map((regle) => regle.path)
  const contient = (noms: readonly string[]) =>
    racines.some((racine) => (depuis(racine, cible) ?? []).some((segment) => noms.includes(plier(segment))))
  if (contient(regles.noms.map(plier).filter((nom) => nom !== GIT))) return true
  if (!regles.git) return contient([GIT])
  if (!ouvertsAGit(regles).some((dossier) => dans({ path: dossier, kind: "subtree" }, cible)) && contient([GIT]))
    return true
  return git.some((segments) => gitFerme(segments) || correspond(segments, DEPOT_DANS_GIT))
}

/** Les dossiers entre un dossier ouvert et une entrée protégée : les renommer déplacerait l'entrée hors de sa règle. */
function ancetres(profil: Profile, proteges: ReadonlyArray<PathRule>) {
  const trouves = new Set<string>()
  for (const { path: racine } of profil.filesystem.allowWrite) {
    for (const { path: protege } of proteges) {
      const segments = depuis(racine, protege) ?? []
      for (let rang = 1; rang < segments.length; rang++) trouves.add(path.join(racine, ...segments.slice(0, rang)))
    }
  }
  return trouves
}

/** Les dossiers ouverts eux-mêmes, puis ceux qui contiennent un dossier ouvert ou une entrée protégée. */
function fixes(profil: Profile) {
  const { allowWrite, denyRead, kua } = profil.filesystem
  const racines = new Set(kua ? allowWrite.map((regle) => regle.path) : [])
  const editeur = kua?.editeur ? placesDeLEditeur(kua.editeur).map(arbre) : []
  const parents = ancetres(profil, [...(denyRead ?? []), ...(kua ? [...kua.verrous, ...allowWrite] : []), ...editeur])
  const passages = (kua?.editeur?.passages ?? []).filter((dossier) =>
    allowWrite.some((regle) => strictement(regle.path, dossier)),
  )
  return { racines, parents: [...new Set([...parents, ...passages])].filter((dossier) => !racines.has(dossier)) }
}

/** Vrai si ce dossier ne se renomme ni ne se supprime : ce qu'il porte sortirait de sa règle. `cible` : chemin réel. */
export function indeplacable(profil: Profile, cible: string): boolean {
  const { racines, parents } = fixes(profil)
  if (racines.has(cible) || parents.includes(cible)) return true
  const regles = profil.filesystem.kua
  return regles !== undefined && dansGit(regles, cible).some((segments) => correspond(segments, PORTEURS_DE_TETE))
}

const DEPLACE = "that Kua opened to commands no longer leads to the same place"
const RAISONS: Readonly<Record<Remede, string>> = {
  projet: DEPLACE,
  moteur: DEPLACE,
  reglage: DEPLACE,
  perdu: "goes through a shortcut, and Kua no longer knows where it led",
  disque: "could not be noted: Kua cannot write in its own data folders",
}

/** Le premier mot dit à la carte de quel remède il s'agit. */
const REMEDES: Readonly<Record<Remede, string>> = {
  projet: "open the real folder in Kua, not a link to it, or put the original folder back",
  moteur: "restart Kua, or put the original folder back",
  reglage: "put the original folder back or, if they added this folder in the settings, add the real folder there, not a link to it",
  perdu: "choose the real folder instead of a shortcut to it: open it in a Kua window (adding it to the projects of the Agents window is not enough) or, if the shortcut is in the settings, replace the shortcut there",
  disque: "free some disk space, then try again",
}

/** Lue par le modèle ; la carte la dit dans la langue de l'utilisateur (`kilo-ui/src/kua/refus.ts`). */
export function deplace(dossier: string, remede: Remede) {
  return `The folder ${JSON.stringify(dossier)} ${RAISONS[remede]}. Nothing was run. Do not look for a way around it. What the user can do: ${REMEDES[remede]}`
}

/** Un dossier ouvert remplacé par un lien ouvrirait ce que vise ce lien. */
function verifierRacines(racines: ReadonlyArray<Racine>, canoniser: Canoniser) {
  return Effect.forEach(
    racines,
    ({ ecrit, reel, remede, nom }) =>
      Effect.flatMap(canoniser(ecrit), (vrai) =>
        vrai === reel && remede !== "perdu" && remede !== "disque"
          ? Effect.void
          : Effect.fail(
              PlatformError.systemError({
                _tag: "PermissionDenied",
                module: "Sandbox",
                method: "racines",
                pathOrDescriptor: ecrit,
                description: deplace(nom ?? ecrit, remede),
              }),
            ),
      ),
    { discard: true },
  )
}

/** Le vrai chemin ou, si le système refuse de le suivre, le chemin écrit : jamais une règle de moins. */
function suivre(regle: PathRule, canoniser: Canoniser): Effect.Effect<PathRule[]> {
  const ecrit = path.resolve(regle.path)
  // macOS garde des dossiers de `Library` : on suit le chemin jusqu'à elle, pas dedans.
  const coupe = ecrit.indexOf(`${path.sep}Library${path.sep}`)
  const [tete, reste] = coupe > 0 ? [ecrit.slice(0, coupe), ecrit.slice(coupe + 1)] : [ecrit, ""]
  return canoniser(tete).pipe(
    Effect.map((vrai) => path.join(vrai, reste)),
    Effect.orElseSucceed(() => ecrit),
    // Un lien (`~/.ssh` rangé ailleurs) : la cible, et le lien lui-même.
    Effect.map((vrai) => [...new Set([vrai, ecrit])].map((chemin) => ({ path: chemin, kind: regle.kind }))),
  )
}

/** Les champs de Kua, chemins réels ; vide pour un profil de Kilo. Appelé par `normalize` (path.ts). */
export function normaliserKua(
  fichiers: FilesystemProfile,
  canoniser: Canoniser,
): Effect.Effect<Pick<FilesystemProfile, "denyRead" | "kua">, PlatformError.PlatformError> {
  const suivreToutes = (regles: ReadonlyArray<PathRule>) =>
    Effect.map(
      Effect.forEach(regles, (regle) => suivre(regle, canoniser)),
      (listes) => listes.flat(),
    )
  const suivreCommun = ({ depot, fiche }: DepotCommun) =>
    Effect.all({ depot: canoniser(depot), fiche: canoniser(fiche) })
  return Effect.gen(function* () {
    const denyRead = fichiers.denyRead ? yield* suivreToutes(fichiers.denyRead) : undefined
    const regles = fichiers.kua
    if (!regles) return denyRead ? { denyRead } : {}
    yield* verifierRacines(regles.racines, canoniser)
    const projets = yield* Effect.forEach(regles.projets, canoniser)
    const liens: PathRule[] = []
    for (const projet of projets) {
      for (const nom of regles.noms) {
        const ecrit = path.join(projet, nom)
        const vrai = yield* canoniser(ecrit)
        if (vrai !== ecrit) liens.push({ path: vrai, kind: "subtree" })
      }
    }
    const rouverts: Rouvert[] = []
    for (const dossier of regles.rouverts) {
      const base = yield* canoniser(dossier.depuis)
      const vrai = yield* canoniser(path.join(base, dossier.chemin))
      if (vrai === path.join(base, dossier.chemin)) rouverts.push({ depuis: base, chemin: dossier.chemin })
    }
    return {
      denyRead: denyRead ?? [],
      kua: {
        racines: regles.racines,
        noms: regles.noms,
        projets,
        verrous: [...(yield* suivreToutes(regles.verrous)), ...liens],
        maisons: yield* Effect.forEach(regles.maisons, canoniser),
        rouverts,
        prises: yield* Effect.forEach(regles.prises, (regle) =>
          Effect.map(canoniser(regle.path), (vrai): PathRule => ({ path: vrai, kind: regle.kind })),
        ),
        ...(regles.git ? { git: { communs: yield* Effect.forEach(regles.git.communs, suivreCommun) } } : {}),
        ...(regles.editeur ? { editeur: regles.editeur } : {}),
        ...(regles.lecture ? { lecture: regles.lecture } : {}),
        ...(regles.reseauFiltre ? { reseauFiltre: true as const } : {}),
      },
    }
  })
}

// --- Le texte lu par `sandbox-exec` -----------------------------------------------------------------------------
// Aucun chemin n'est collé dans ce texte : chacun passe par un paramètre (`-D`), protégé pour l'expression régulière.

/** Un nom, dans toutes les casses que le disque confond. */
function motif(nom: string) {
  return Array.from(nom, (signe) => {
    const bas = signe.toLowerCase()
    const haut = signe.toUpperCase()
    if (bas === haut) return signe === "." ? "[.]" : signe
    return `(${[bas, haut, SIGNES_CONFONDUS[bas]].filter(Boolean).join("|")})`
  }).join("")
}

const unDe = (noms: readonly string[]) => `(${noms.map(motif).join("|")})`

const REMOTES = `(${motif("logs")}/)?${motif("refs")}/${motif("remotes")}`
/**
 * Là où un `HEAD` est permis, ce qui ferait de ce dossier un dépôt : des réglages à lui, ou venus d'ailleurs. Un nouveau
 * remote y arriverait tout préparé ; git ne le crée qu'en joignant son serveur, donc hors du bac.
 */
const DEPOT_DANS_GIT = `(((${motif(ARBRES)}/[^/]+/)?${motif("logs")}|${REMOTES}/[^/]+)/${unDe(["config", "commondir"])}|${REMOTES}(/[^/]+)?)$`

class Redaction {
  readonly params: Param[] = []

  private param(valeur: string) {
    const key = `KUA_${this.params.length}`
    this.params.push({ key, value: valeur })
    return key
  }

  /** `chemin`, suivi de cette suite d'expression régulière. */
  suite(chemin: string, suite: string) {
    const racine = chemin === path.sep ? "" : chemin.replace(SPECIAUX, "\\$&")
    return `(regex (string-append "^" (param "${this.param(racine)}") "${suite}"))`
  }

  /** `chemin` et ce qu'il contient, dans toutes les écritures que le disque confond. */
  confondu(chemin: string) {
    const racine = chemin === path.sep ? "" : motifDuChemin(chemin)
    return `(regex (string-append "^" (param "${this.param(racine)}") "(/|$)"))`
  }

  chemin(regle: PathRule) {
    const key = this.param(regle.path)
    if (regle.kind === "literal") return `(literal (param "${key}"))`
    return `(require-any (literal (param "${key}")) (subpath (param "${key}")))`
  }
}

/** `filtre`, sauf ce que ces filtres désignent. */
function sauf(filtre: string, exceptions: readonly string[]) {
  if (exceptions.length === 0) return filtre
  return `(require-all ${filtre} ${exceptions.map((exception) => `(require-not ${exception})`).join(" ")})`
}

const DOSSIER = "(vnode-type DIRECTORY)"

/** Le dossier personnel, ni lu ni écrit : déplacé ailleurs, un dossier fermé se lirait. */
function reglesLecture(lecture: Lecture, texte: Redaction) {
  const refuser = (filtre: string) => `(deny file-read* file-write* ${filtre})`
  return [
    "; Kua : le dossier personnel ne se lit pas, sauf ce qui est ouvert",
    ...lecture.maisons.map((maison) => {
      const places = [...lecture.ouverts, ...lecture.outils].filter((place) => strictement(maison, place))
      const ferme = maisonOuverte(lecture, maison)
        ? texte.suite(maison, `/([.]|${motif("library")}(/|$))`)
        : texte.chemin(arbre(maison))
      return refuser(sauf(ferme, places.map((place) => texte.chemin(arbre(place)))))
    }),
    ...lecture.outils.map((outil) => refuser(texte.suite(outil, `/(.*/)?${unDe(JETONS_DES_OUTILS)}$`))),
    ...lecture.passages.map((passage) => `(allow file-read-metadata ${texte.chemin({ path: passage, kind: "literal" })})`),
    ...SANS_REGLAGES_DU_MAC,
  ]
}

/** Les réglages de l'éditeur : fermés, sauf, pour un outil, ce que l'utilisateur vient d'accepter et de quoi le ranger. */
function reglesEditeur(editeur: Editeur, texte: Redaction) {
  const accords = editeur.outil ? [...editeur.accords] : []
  const ouvrir = (place: string, filtre: string) => {
    const ici = accords.filter((accord) => depuisPlie(place, accord) !== undefined)
    // De l'accord jusqu'à la place, dans l'écriture de l'accord : c'est elle que l'outil emploie.
    const etapes = ici.flatMap((accord) =>
      (depuisPlie(place, accord) ?? []).map((_, rang) => path.join(accord, ...Array<string>(rang + 1).fill(".."))),
    )
    const laisses = [...new Set([...ici, ...etapes])].map((chemin) => texte.chemin({ path: chemin, kind: "literal" }))
    return `(deny file-write* ${sauf(filtre, laisses)})`
  }
  return [
    "; Kua : les reglages de l'editeur ne s'ecrivent pas par une commande",
    ...editeur.dossiers.map((dossier) => ouvrir(dossier, texte.suite(dossier, `/${motif(EDITEUR)}(/|$)`))),
    ...editeur.liens.map((lien) => ouvrir(lien, texte.confondu(lien))),
  ]
}

/**
 * Le service de macOS qui annonce les changements de fichiers reste fermé : il en dirait trop. Le module `fsevents` se
 * chargeait pourtant, et attendait en silence : un site Vite ne se rechargeait plus. Refusé au chargement, il est « absent »
 * pour les outils, qui le savent facultatif et regardent les fichiers eux-mêmes. Il se lit et se copie toujours.
 */
const SANS_FSEVENTS = String.raw`(deny file-map-executable (regex #"/fsevents\.node$"))`

/** Règles de fichiers de Kua, à écrire après celles de Kilo : la dernière qui convient l'emporte. */
export function reglesFichiers(profil: Profile): { value: string[]; params: ReadonlyArray<Param> } {
  const texte = new Redaction()
  const value: string[] = []
  const refuser = (operations: string, filtre: string) => value.push(`(deny ${operations} ${filtre})`)
  const regles = profil.filesystem.kua
  if (regles) {
    const rouverts = chemins(regles)
    // Le contenu des dossiers rouverts que celui-ci contient.
    const rouvertsSous = (racine: string) =>
      rouverts.filter((dossier) => strictement(racine, dossier)).map((dossier) => texte.suite(dossier, "/."))
    const racines = profil.filesystem.allowWrite.map((regle) => regle.path)
    const nommes = (noms: readonly string[]) => `/(.*/)?${unDe(noms)}(/|$)`
    value.push("; Kua : jamais ecrit, meme dans le projet")
    for (const verrou of regles.verrous) refuser("file-write*", sauf(texte.chemin(verrou), rouvertsSous(verrou.path)))
    for (const maison of regles.maisons)
      refuser("file-write*", sauf(texte.suite(maison, `/([.]|${motif("library")}(/|$))`), rouvertsSous(maison)))
    for (const racine of new Set([...racines, ...rouverts])) {
      const autres = regles.noms.filter((nom) => nom !== GIT)
      refuser("file-write*", sauf(texte.suite(racine, nommes(autres)), rouvertsSous(racine)))
      const ouverts = ouvertsAGit(regles).map((dossier) => texte.chemin({ path: dossier, kind: "subtree" }))
      refuser("file-write*", sauf(texte.suite(racine, nommes([GIT])), ouverts))
    }
    if (regles.editeur) value.push(...reglesEditeur(regles.editeur, texte))
    // Chaque dossier git ouvert : où il est, et ce qui mène de là à lui.
    const depots = regles.git
      ? [
          ...regles.projets.map((projet) => ({ base: projet, vers: `/(.*/)?${motif(GIT)}` })),
          ...regles.git.communs.map(({ depot }) => ({ base: depot, vers: "" })),
        ]
      : []
    for (const { depot, fiche } of regles.git?.communs ?? []) {
      const parties = [fiche, ...ouvertsDans(profil, depot)].map((ouvert) => texte.chemin(arbre(ouvert)))
      refuser("file-write*", sauf(texte.chemin(arbre(depot)), [texte.suite(depot, `/${PARTIE}`), ...parties]))
    }
    const fermes = `(${unDe(GIT_FERMES)}|${motif(ARBRES)}/[^/]+/${unDe(ARBRE_FERMES)})(/|$)`
    for (const { base, vers } of depots) {
      for (const suite of ["$", `/${fermes}`, `/${motif(ARBRES)}(/[^/]+)?$`])
        refuser("file-write*", texte.suite(base, vers + suite))
      refuser("file-write-create file-write-data", texte.suite(base, `${vers}/${DEPOT_DANS_GIT}`))
      refuser("file-write-unlink", `(require-all ${texte.suite(base, `${vers}/${PORTEURS_DE_TETE}`)} ${DOSSIER})`)
    }
    value.push("; Kua : aucun depot git ne se prepare hors de .git")
    for (const racine of new Set([...racines, ...rouverts])) {
      const places = depots.map(({ base, vers }) => texte.suite(base, `${vers}/${PLACES_DE_TETE}`))
      const tete = texte.suite(racine, `/(.*/)?${motif(TETE)}$`)
      refuser("file-write-create file-write-data", sauf(tete, [DOSSIER, ...places]))
    }
    // `clonefile` copie un dossier d'un coup, et macOS n'y juge que le dossier : `~/.config` sortirait avec ses clés,
    // `.git` avec son `HEAD`. Ne se clone donc qu'un dossier ordinaire des dossiers ouverts (`bun install` le fait).
    value.push("; Kua : aucun dossier ne se clone avec ce qu'il protege (la source est jugee)")
    refuser("file-clone", sauf(DOSSIER, racines.map((racine) => texte.chemin({ path: racine, kind: "subtree" }))))
    for (const racine of racines) refuser("file-clone", texte.suite(racine, nommes(regles.noms)))
    for (const { depot } of regles.git?.communs ?? []) refuser("file-clone", texte.chemin(arbre(depot)))
  }
  if (regles) value.push(SANS_FSEVENTS)
  if (regles?.lecture) value.push(...reglesLecture(regles.lecture, texte))
  // En dernier : ces refus-là gagnent sur tout ce qui est ouvert.
  const illisibles = profil.filesystem.denyRead ?? []
  if (illisibles.length > 0) value.push("; Kua : jamais lu, ni ecrit")
  for (const regle of illisibles) refuser("file-read* file-write*", texte.chemin(regle))
  const { racines, parents } = fixes(profil)
  for (const dossier of racines)
    refuser("file-write-create file-write-unlink file-clone", texte.chemin({ path: dossier, kind: "literal" }))
  for (const dossier of parents) refuser("file-write-unlink file-clone", texte.chemin({ path: dossier, kind: "literal" }))
  return { value, params: texte.params }
}

/** Vrai pour le réseau d'une commande que personne n'a acceptée d'un clic. */
export const reseauFiltre = (profil: Profile) =>
  profil.network.mode === "proxy" && profil.filesystem.kua?.reseauFiltre === true

/** Ce que valent `NO_PROXY` et `no_proxy` dans ce bac ; vide sans la marque, comme chez Kilo. */
export const horsRelais = (profil: Profile) => (reseauFiltre(profil) ? NOMS_DE_LA_MACHINE : "")

/** Prises locales, quand le réseau est ouvert ou filtré par nous ; un réseau fermé l'est déjà pour elles. */
export function reglesPrises(profil: Profile): { value: string[]; params: ReadonlyArray<Param> } {
  const regles = profil.filesystem.kua
  const filtre = reseauFiltre(profil)
  if (!regles || (profil.network.mode !== "allow" && !filtre)) return { value: [], params: [] }
  const params: Param[] = []
  const filtres = regles.prises.map((regle, rang) => {
    const key = `KUA_PRISE_${rang}`
    params.push({ key, value: regle.path })
    return `(${regle.kind === "literal" ? "path-literal" : "subpath"} (param "${key}"))`
  })
  const ouvertes = filtre ? PRISES_DU_SYSTEME.filter((prise) => prise !== SERVICE_DE_NOMS) : PRISES_DU_SYSTEME
  const systeme = ouvertes.map((prise) => `(path-literal "${prise}")`)
  return {
    value: [
      ...(filtre ? RESEAU_DE_LA_MACHINE : []),
      "; Kua : aucune prise locale, sauf celles du projet et du systeme",
      '(deny network-outbound (remote unix-socket (path-regex #"^/")))',
      ...[...systeme, ...filtres].map((place) => `(allow network-outbound (remote unix-socket ${place}))`),
      // Un serveur lancé par l'agent écoute sur une adresse de la machine, ou sur une prise du projet.
      '(allow network-bind (local ip "*:*"))',
      ...filtres.map((place) => `(allow network-bind (local unix-socket ${place}))`),
      // Le réseau filtré refuse toute entrée : une prise du projet doit pouvoir répondre, comme avant.
      ...(filtre ? filtres.map((place) => `(allow network-inbound (local unix-socket ${place}))`) : []),
    ],
    params,
  }
}

/** Le bac de Linux ne sait pas tenir ces règles : il refuse le profil au lieu de les oublier. */
export function exigeSeatbelt(profil: Profile): boolean {
  return profil.filesystem.kua !== undefined || (profil.filesystem.denyRead ?? []).length > 0
}
