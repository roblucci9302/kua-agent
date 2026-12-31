// kua_change: module de Kua (carnets Jupyter), appelé par `kilocode/tool/notebook-host.ts`. Exécuter une cellule : elle tourne
// sur la machine de l'utilisateur, hors du bac. Le fichier est jugé comme pour lire et modifier, l'éditeur rend le code entier
// et règle le noyau, l'utilisateur voit ce code et clique, puis l'éditeur n'exécute que ce code-là. L'autre moitié :
// `kilo-vscode/src/kua/carnets-executer.ts`.
import { assertWrite } from "@kilocode/sandbox"
import { Effect, type Schema } from "effect"
import { InstanceState } from "@/effect/instance-state"
import { assertMutablePath } from "@/kilocode/agent-manager/protection"
import type { ExecuteResult } from "@/kilocode/notebook/protocol"
import { HostError, type Notebook } from "@/kilocode/notebook/service"
import { runner } from "@/kilocode/tool/host"
import type * as Tool from "@/tool/tool"
import { refuserLecture } from "./bac"
import { accordsDe } from "./bac-clic"
import { phraseDEnregistrement, situer } from "./carnets"
import { GESTE_EN_LIGNE } from "./geste-en-ligne"
import { gardeDeLAppel } from "./secrets"

const OUTIL = "notebook_execute"
/** Au-delà, personne ne relit la carte avant de cliquer. */
const LIGNES_MAX = 100
const SIGNES_MAX = 6_000
/** Un emoji en couleur porte ce signe : il ne cache rien. */
const EMOJI_EN_COULEUR = /(?<=\p{Extended_Pictographic})\ufe0f/gu
/** Ce qui ne se voit pas, ou change le sens de lecture ; ni la tabulation, ni la fin de ligne. */
const INVISIBLE = /(?![\t\n])[\p{Cc}\p{Cf}\p{Zl}\p{Zp}\p{Cs}\p{Default_Ignorable_Code_Point}\u2800]/u

type Resultat = Schema.Schema.Type<typeof ExecuteResult>
type Demande = { path: string; expected_revision: string; index: number }

/** Le code tel que la carte le montre ; échoue s'il ne s'y lirait pas en entier, tel qu'il est. */
function montrable(source: string): string {
  const texte = source.replace(/\r\n/g, "\n")
  const refus = (raison: string) => new Error(`${raison} Nothing was run.`)
  if (texte.trim() === "") throw refus("This cell is empty: there is nothing to run.")
  if (texte.split("\n").length > LIGNES_MAX || texte.length > SIGNES_MAX)
    throw refus(
      `This cell is too long for the user to check before running it: over ${LIGNES_MAX} lines or ${SIGNES_MAX} characters. Split it into smaller cells.`,
    )
  if (INVISIBLE.test(texte.replace(EMOJI_EN_COULEUR, "")))
    throw refus("This cell holds invisible characters, so the user could not see what really runs. Remove them first.")
  return texte
}

/** L'arrêt n'attend pas la réponse de l'éditeur : la phrase vaut que le carnet ait été propre ou non. */
const PAS_ENREGISTRE =
  "What this run changed in the notebook is in the editor, not saved on disk yet: your next edit or run there saves it, unless the user has unsaved changes of their own"

const avantLeClic = runner(
  () => new HostError({ code: "cancelled", detail: "The notebook tool call was cancelled. Nothing was run" }),
)
const apresLeClic = runner(
  () =>
    new HostError({
      code: "cancelled",
      detail: `The user stopped this run. The cell may still be waiting behind another cell of the notebook, or still be running: the user can stop it in the notebook. ${PAS_ENREGISTRE}`,
    }),
)
const SANS_CLIC = "The user did not click to approve this run. Nothing was run."
const MAUVAISE_REPONSE = "Notebook host returned the wrong result type"

/** Juge, prépare, montre, puis exécute ; échoue, avec la raison, dès que l'une de ces étapes ne va pas à son bout. */
export const executerLaCellule = Effect.fn("CarnetsExecuter.executer")(function* (
  notebook: Notebook.Interface,
  params: Demande,
  ctx: Tool.Context,
) {
  gardeDeLAppel(params, OUTIL)
  const lieu = situer(yield* InstanceState.context, params.path, false)
  assertMutablePath(lieu.cible)
  yield* refuserLecture(lieu.cible)
  // La sortie s'écrit dans le carnet, par l'éditeur, hors du bac : ses règles se demandent ici.
  yield* assertWrite(lieu.cible)
  // Le code et sa sortie reviennent à l'agent : la règle de lecture vaut aussi.
  yield* ctx.ask({
    permission: "read",
    patterns: lieu.motifs,
    always: ["*"],
    metadata: { carnet: { outil: "notebook_read", path: params.path } },
  })
  const vise = {
    sessionID: ctx.sessionID,
    path: params.path,
    target: lieu.cible,
    expectedRevision: params.expected_revision,
    index: params.index,
  }
  const prete = yield* avantLeClic(notebook.request({ operation: "prepare", ...vise }), ctx.abort)
  if (prete.operation !== "prepare") return yield* Effect.die(new Error(MAUVAISE_REPONSE))
  const { language, source } = prete
  gardeDeLAppel({ source }, OUTIL)

  const montre = montrable(source)
  // Le clic pour lire n'en est pas un pour exécuter ; et une réponse qui n'est pas un clic ne laisse rien partir.
  const accords = accordsDe(ctx.extra)
  accords.clic = false
  yield* ctx.ask({
    permission: OUTIL,
    patterns: lieu.motifs,
    always: [],
    metadata: {
      [GESTE_EN_LIGNE]: true,
      carnet: {
        outil: OUTIL,
        action: "execute",
        path: params.path,
        target: lieu.motifs[1],
        cell: params.index + 1,
        kind: "code",
        language,
        source: montre,
      },
    },
  })
  if (!accords.clic) return yield* Effect.die(new Error(SANS_CLIC))
  // `runner` laisse partir la demande avant de lire l'arrêt : arrêté pendant la carte, rien ne doit partir.
  if (ctx.abort.aborted) return yield* Effect.die(new Error("The user stopped before the cell started. Nothing was run."))
  const rendu = yield* apresLeClic(
    notebook.request({ operation: "execute", ...vise, approved: { language, source } }),
    ctx.abort,
  )
  if (rendu.operation !== "execute") return yield* Effect.die(new Error(MAUVAISE_REPONSE))
  return rendu
})

const INCONNUES: Record<NonNullable<Resultat["reason"]>, string> = {
  not_started:
    "The kernel gave no sign of starting this cell: it may be waiting behind another cell of the notebook, and may still start.",
  abandoned:
    "The cell came back without any sign of running: it probably did not run, for instance because the user had already started it, or because this kernel does not handle its language or was not ready.",
  still_running: "The cell is still running after several minutes; Kua did not stop it.",
  closed: "The notebook was closed while the cell was running.",
  changed: "The cell was changed or removed while it was running.",
  no_verdict: "The kernel did not say how the run ended; the cell may still be running.",
}
const NE_PAS_RELANCER =
  "Do not say that it worked. Do not run it again on your own: tell the user, and read the notebook again later to see its outputs."

function phraseDeLIssue({ status, reason }: Resultat) {
  if (status === "success") return "The cell finished without error."
  if (status === "error") return "The cell stopped on an error: see its outputs."
  return `The outcome is not known. ${reason ? `${INCONNUES[reason]} ` : ""}${NE_PAS_RELANCER} ${PAS_ENREGISTRE}.`
}

const MISE_EN_FORME =
  "A setting of the user formats a cell when it runs: the code that ran is the formatted one, not character for character the one that was shown. Read the notebook again before changing it."

/** Le nom du geste dans le fil : « exécutée » seulement quand le noyau l'a dit. */
export const titreDeLExecution = ({ status, index }: Resultat) =>
  status === "unknown" ? `Notebook cell ${index}: outcome unknown` : `Executed notebook cell ${index}`

/** Ce que l'agent apprend de cette exécution, en plus du résultat brut. */
export function raconterLExecution(rendu: Resultat): string[] {
  const coupee = rendu.truncated || rendu.outputs.some(({ truncated }) => truncated)
  return [
    phraseDeLIssue(rendu),
    ...(rendu.formatted ? [MISE_EN_FORME] : []),
    ...(coupee ? ["Some outputs were cut because they are too long: the notebook holds them whole."] : []),
    phraseDEnregistrement(rendu.save) ?? "",
  ].filter(Boolean)
}
