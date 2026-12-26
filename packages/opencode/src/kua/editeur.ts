// kua_change: module de Kua (M12b-3b, lot A) : les réglages de l'éditeur ne changent jamais en silence.
//
// Le `.vscode` d'un projet et les fichiers `*.code-workspace` peuvent faire lancer des programmes par l'éditeur, hors de
// la protection. Un outil de l'agent n'y écrit donc qu'après un clic, à chaque fois (`ConfigProtection`, qui pose la
// question ici reconnue) ; une commande, jamais (`Editeur`, dans `packages/kilo-sandbox/src/kua.ts`).
// Un chemin est jugé une seule fois, avant la question, et seul ce qui a été jugé s'ouvre ensuite : un dossier remplacé
// par un lien entre les deux ne donne rien. Limites connues : KUA.md, « M12b-3b ».
import { readdirSync } from "node:fs"
import path from "node:path"
import { Effect } from "effect"
import { canonicalize, canonicalizeEntry, current, plier } from "@kilocode/sandbox"
import { InstanceState } from "@/effect/instance-state"
import type * as Tool from "@/tool/tool"
import { projetsOuverts } from "./bac-racines"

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

/** Là où mènent le `.vscode` de ce dossier et ses entrées, quand ce sont des liens. */
export function liensDeLEditeur(dossier: string): string[] {
  const ici = path.join(dossier, DOSSIER)
  const vrai = suivre(ici, canonicalize)
  return [...(vrai === ici ? [] : [vrai]), ...entreesLiees(vrai).map((entree) => suivre(entree, canonicalize))]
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

function sous(racine: string, cible: string) {
  const relatif = path.relative(racine, cible)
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
    if (!nomme(fichier) && !nomme(vrai) && !liens.some((lien) => sous(lien, vrai))) return []
    // Effacer ou remplacer un lien touche à l'entrée elle-même, pas à ce qu'elle vise.
    return [vrai, suivre(fichier, canonicalizeEntry)]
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
        const places = regles(demande, [...new Set([...ouverts, ...projetsOuverts()])].flatMap(liensDeLEditeur))
        if (places.length === 0) return yield* ctx.ask(demande)
        yield* ctx.ask({ ...demande, metadata: { ...demande.metadata, [REGLAGES_DE_L_EDITEUR]: true } })
        const accords = (yield* current)?.filesystem.kua?.editeur?.accords
        for (const place of places) accords?.add(place)
      }),
  }
}
