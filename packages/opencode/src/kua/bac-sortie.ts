// kua_change: module de Kua (M12a, « le bac à sable », partie F) : demander à sortir du bac, une commande à la fois.
//
// Le bac bloque des gestes ordinaires (`git push`, Docker, Homebrew…). L'agent peut demander qu'UNE commande tourne
// dehors, avec sa raison ; pour un git qui joint un serveur, Kua pose la question de lui-même, car les clés ne s'ouvrent
// jamais dans le bac. L'utilisateur voit la commande entière et décide au clic. Rien d'autre n'accorde la sortie :
// la permission `sandbox_escalation` ignore les réglages `allow`, « toujours » et l'approbation automatique
// (`permission/index.ts`), et ce module refuse tout accord qui ne vient pas d'un clic. L'accord vit dans le contexte de
// cet appel d'outil : il ne sert qu'à lui, une fois.
//
// Une demande plus étroite passe par la même porte (M12c-a) : lire les fichiers personnels, sans sortir du bac.
import { Effect, Option, Schema } from "effect"
import { current } from "@kilocode/sandbox"
import type { Params as ChampsDuFond } from "@/kilocode/tool/background-process"
import type { Parameters as ChampsDuShell } from "@/tool/shell/prompt"
import { ShellID } from "@/tool/shell/id"
import type * as Tool from "@/tool/tool"
import { concerne, type Contexte } from "./bac-defaut"
import type { Besoin } from "./bac-git"

/** Longueur gardée d'une raison : une phrase, qui ne pousse pas la commande hors de la carte. */
const RAISON_MAX = 300
/** Ce qu'un modèle écrit parfois dans un champ facultatif qu'il ne veut pas employer. */
const SANS_DEMANDE = /^(false|no|none|null|undefined|n\/a)?$/i

const Champ = {
  outside_sandbox: Schema.optional(Schema.String).annotate({
    description:
      "Leave empty in almost all cases. Only after the sandbox refused this exact command, or for a known case listed in the tool description: one sentence, in the user's language, saying why it must run outside the sandbox. The user is asked every time and may refuse.",
  }),
  personal_files: Schema.optional(Schema.String).annotate({
    description:
      "Leave empty in almost all cases. Only when this exact command failed because it needs a file of the user's home folder outside the project (`~/.npmrc`, a shell profile...), one of the user's own environment variables or a refused site: one sentence, in the user's language, saying what it needs. It stays in the sandbox. The user is asked every time and may refuse.",
  }),
}
const lireChamp = Schema.decodeUnknownOption(Schema.Struct(Champ))

export interface Sortie {
  /** Écrite par l'agent : une donnée à montrer comme telle, jamais une preuve. */
  readonly raison?: string
  /** Pourquoi Kua pose la question de lui-même : la commande joint un serveur git, avec les clés de l'utilisateur. */
  readonly motif?: "serveur"
}

/** Le paramètre n'existe que là où le bac de Kua s'applique : ailleurs, l'outil hérité ne change pas. */
export function parametresDuShell(
  parametres: typeof ChampsDuShell,
  ici: Pick<Contexte, "plateforme" | "client">,
): typeof ChampsDuShell {
  if (!concerne(ici)) return parametres
  // as : deux champs facultatifs de plus ; ce module est seul à les lire, par son propre schéma.
  return Schema.Struct({ ...parametres.fields, ...Champ }) as unknown as typeof ChampsDuShell
}

/** Un programme en arrière-plan ne sort jamais du bac : il ne peut demander que les fichiers personnels (M12c-b1). */
export function parametresDuFond(
  parametres: typeof ChampsDuFond,
  ici: Pick<Contexte, "plateforme" | "client">,
): typeof ChampsDuFond {
  if (!concerne(ici)) return parametres
  // as : un champ facultatif de plus ; ce module est seul à le lire, par son propre schéma.
  return parametres.mapFields((champs) => ({ ...champs, personal_files: Champ.personal_files }), {
    unsafePreserveChecks: true,
  }) as unknown as typeof ChampsDuFond
}

/** La raison écrite dans ce champ ; `undefined` s'il est vide, ou sans bac de Kua en vigueur : il n'y a rien à ouvrir. */
const demandee = Effect.fnUntraced(function* (parametres: unknown, champ: keyof typeof Champ) {
  if (!(yield* current)?.filesystem.kua) return undefined
  const raison = Option.getOrUndefined(lireChamp(parametres))?.[champ]?.trim() ?? ""
  return SANS_DEMANDE.test(raison) ? undefined : { raison: raison.slice(0, RAISON_MAX) }
})

/** La sortie que cet appel demande. */
export const sortieDemandee = Effect.fn("KuaBac.sortieDemandee")(
  (parametres: unknown): Effect.Effect<Sortie | undefined> => demandee(parametres, "outside_sandbox"),
)

/** Les fichiers personnels que cet appel demande à lire, avec la raison de l'agent (M12c-a). */
export interface Fichiers {
  readonly raison: string
}
export const fichiersDemandes = Effect.fn("KuaBac.fichiersDemandes")(
  (parametres: unknown): Effect.Effect<Fichiers | undefined> => demandee(parametres, "personal_files"),
)

/**
 * La question : celle de la commande, posée quoi que disent les réglages. `sandboxEscalation` : seul un clic y répond, et
 * « toujours » ne s'y garde pas. Elle n'ouvre ni `.git` ni la sortie du bac (`session/tools.ts`).
 */
export function questionDesFichiers(
  { raison }: Fichiers,
  demande: {
    readonly commande: string
    readonly motifs: readonly string[]
    readonly dossier: string
    readonly projet: string
    /** Le programme survit à Kua, et garde cet accès : la carte le dit. */
    readonly persistant?: boolean
  },
): Parameters<Tool.Context["ask"]>[0] {
  return {
    permission: ShellID.ToolID,
    patterns: demande.motifs.length > 0 ? [...demande.motifs] : [demande.commande],
    always: [],
    metadata: {
      command: demande.commande,
      sandboxEscalation: true,
      fichiersPersonnels: {
        raison,
        ...(demande.dossier === demande.projet ? {} : { dossier: demande.dossier }),
        ...(demande.persistant ? { persistant: true } : {}),
      },
    },
  }
}

/** La sortie à demander : celle de l'agent, celle qu'il faut pour joindre un serveur, ou les deux en une question. */
export function sortieRequise(demandee: Sortie | undefined, besoin: Besoin | undefined): Sortie | undefined {
  return besoin === "serveur" ? { ...demandee, motif: "serveur" } : demandee
}

export function estSortie(accord: Besoin | Sortie | undefined): accord is Sortie {
  return typeof accord === "object"
}

/** Pose la question. L'appelant lit ensuite l'accord dans `ctx.extra`, où seul un clic l'écrit (`session/tools.ts`). */
export const demanderLaSortie = Effect.fn("KuaBac.demanderLaSortie")(function* (
  ctx: Tool.Context,
  demande: Sortie & { readonly commande: string; readonly dossier: string; readonly projet: string },
) {
  if (ctx.extra) ctx.extra["sandboxEscalation"] = false
  yield* ctx.ask({
    permission: "sandbox_escalation",
    patterns: [demande.commande],
    always: [],
    metadata: {
      // Telle quelle : la carte rend visibles les signes cachés, et sa copie rend exactement ces signes.
      command: demande.commande,
      sandboxEscalation: true,
      horsDuBac: {
        ...(demande.raison === undefined ? {} : { raison: demande.raison }),
        ...(demande.motif === undefined ? {} : { motif: demande.motif }),
        // La même commande ne fait pas la même chose ailleurs : `rm -rf *`.
        ...(demande.dossier === demande.projet ? {} : { dossier: demande.dossier }),
      },
    },
  })
})

export const REFUS_DE_SORTIE =
  "This command was not run: only the user can let a command leave the sandbox, by accepting it on screen. Do not insist; tell the user what you needed and why."
