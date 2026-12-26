// kua_change: module de Kua (M12b-3b, lot A) : les réglages de l'éditeur ne changent jamais en silence.
//
// Le `.vscode` d'un projet et les fichiers `*.code-workspace` peuvent faire lancer des programmes par l'éditeur, hors de
// la protection. Un outil de l'agent n'y écrit donc qu'après un clic, à chaque fois (`ConfigProtection`, qui pose la
// question ici reconnue) ; une commande, jamais (`Editeur`, dans `packages/kilo-sandbox/src/kua.ts`).
// Un chemin est jugé une seule fois, avant la question, et seul ce qui a été jugé s'ouvre ensuite : un dossier remplacé
// par un lien entre les deux ne donne rien. Limites connues : KUA.md, « M12b-3b ».
import { lstatSync, readdirSync } from "node:fs"
import path from "node:path"
import { Effect } from "effect"
import { canonicalize, canonicalizeEntry, current, plier } from "@kilocode/sandbox"
import { InstanceState } from "@/effect/instance-state"
import type * as Tool from "@/tool/tool"
import { etapes, projetsOuverts } from "./bac-racines"

/** Marque de la demande : la carte l'explique, et seul un clic y répond. */
export const REGLAGES_DE_L_EDITEUR = "editorSettings"

const DOSSIER = ".vscode"
const ESPACE_DE_TRAVAIL = ".code-workspace"

/** Ce que l'on lit d'une demande de permission. */
export interface Demande {
  readonly permission: string
  readonly patterns: readonly string[]
  readonly metadata?: Record<string, unknown>
}

const suivre = (chemin: string, lire: typeof canonicalize) =>
  Effect.runSync(lire(chemin).pipe(Effect.orElseSucceed(() => path.resolve(chemin))))

/** Vrai si ce chemin passe par un `.vscode`, à toute profondeur, ou nomme un espace de travail. */
function nomme(chemin: string) {
  const noms = path.posix.normalize(chemin.replaceAll("\\", "/")).split("/").map(plier)
  return noms.includes(DOSSIER) || (noms.at(-1) ?? "").endsWith(ESPACE_DE_TRAVAIL)
}

/** Ce dont dépend le `.vscode` d'un dossier quand lui ou une de ses entrées est un lien (`Editeur`, dans le bac). */
export function liensDeLEditeur(dossier: string): { readonly liens: string[]; readonly passages: string[] } {
  const ici = path.join(dossier, DOSSIER)
  const entrees = [ici, ...entreesLiees(suivre(ici, canonicalize))]
  const vues = [...new Set(entrees.flatMap(traversees))]
  const traverses = vues.filter(estUnDossier)
  // Au nom du disque : le lien peut écrire celui de ce dossier dans une autre casse, et le bac le compare à la lettre.
  const passages = [...new Set(traverses.map((dossier) => suivre(dossier, canonicalize)))]
  const remplacables = vues.filter((etape) => !traverses.includes(etape))
  const arrivees = entrees.map((entree) => suivre(entree, canonicalize))
  return { liens: [...new Set([...remplacables, ...arrivees])].filter((place) => !sous(ici, place)), passages }
}

/** Chaque étape de ce chemin, rangée dans son vrai dossier ; celles d'avant l'arrêt si le système ne peut pas le suivre. */
function traversees(chemin: string): string[] {
  const vues: string[] = []
  try {
    for (const etape of etapes(chemin)) vues.push(suivre(etape, canonicalizeEntry))
  } catch {
    // un lien qui tourne en rond, ou un fichier au milieu du chemin : la suite n'existe pas
  }
  return vues
}

function estUnDossier(chemin: string) {
  try {
    return lstatSync(chemin).isDirectory()
  } catch {
    return false // rien à cette place, ou illisible
  }
}

function entreesLiees(dossier: string): string[] {
  try {
    return readdirSync(dossier, { withFileTypes: true })
      .filter((entree) => entree.isSymbolicLink())
      .map((entree) => path.join(dossier, entree.name))
  } catch {
    return [] // pas de dossier de ce nom
  }
}

/** Dans ce dossier, ou lui-même, comparés comme le disque d'un Mac. */
function sous(racine: string, cible: string) {
  const relatif = path.relative(plier(racine), plier(cible))
  return relatif !== ".." && !relatif.startsWith(`..${path.sep}`) && !path.isAbsolute(relatif)
}

/** Les fichiers que cette demande nomme, comme `write`, `edit` et `apply_patch` les écrivent. */
function fichiers({ patterns, metadata }: Demande): string[] {
  const liste: unknown[] = Array.isArray(metadata?.files) ? metadata.files : []
  const nommes = liste.flatMap((fichier) =>
    typeof fichier === "object" && fichier !== null
      ? ["filePath", "movePath"].map((cle): unknown => Reflect.get(fichier, cle))
      : [],
  )
  return [...patterns, metadata?.filepath, ...nommes].filter((nom): nom is string => typeof nom === "string")
}

/** Les fichiers de cette demande qui règlent l'éditeur, au vrai chemin ; `liens` : voir `liensDeLEditeur`. */
function regles(demande: Demande, liens: readonly string[] = []): string[] {
  if (demande.permission !== "edit") return []
  return fichiers(demande).flatMap((fichier) => {
    if (!path.isAbsolute(fichier)) return nomme(fichier) ? [fichier] : []
    const vrai = suivre(fichier, canonicalize)
    // Effacer ou remplacer un lien touche à l'entrée elle-même, pas à ce qu'elle vise.
    const places = [vrai, suivre(fichier, canonicalizeEntry)]
    const regle = (place: string) => nomme(place) || liens.some((lien) => sous(lien, place))
    return nomme(fichier) || places.some(regle) ? places : []
  })
}

/** Vrai si cette demande change les réglages de l'éditeur : elle attend un clic, quels que soient les réglages. */
export function regleLEditeur(demande: Demande): boolean {
  if (demande.permission !== "edit") return false
  return demande.metadata?.[REGLAGES_DE_L_EDITEUR] === true || regles(demande).length > 0
}

/** Le contexte d'un outil, dont chaque accord sur les réglages de l'éditeur ouvre le bac à ces fichiers, et à eux seuls. */
export function accorderLEditeur(ctx: Tool.Context): Tool.Context {
  return {
    ...ctx,
    ask: (demande) =>
      Effect.gen(function* () {
        if (demande.permission !== "edit") return yield* ctx.ask(demande)
        const { directory, worktree } = yield* InstanceState.context
        const ouverts = [directory, worktree].filter((dossier) => path.parse(dossier).root !== dossier)
        const liens = [...new Set([...ouverts, ...projetsOuverts()])].flatMap((dossier) => liensDeLEditeur(dossier).liens)
        const places = regles(demande, liens)
        if (places.length === 0) return yield* ctx.ask(demande)
        yield* ctx.ask({ ...demande, metadata: { ...demande.metadata, [REGLAGES_DE_L_EDITEUR]: true } })
        const accords = (yield* current)?.filesystem.kua?.editeur?.accords
        for (const place of places) accords?.add(place)
      }),
  }
}
