// kua_change: module de Kua : les consignes que le moteur envoie au modèle. Kua s'y présente une fois, ni Kilo ni ses
// adresses n'y paraissent, et ce qui ne sert pas dans Kua n'est pas proposé.
//
// Les fichiers de Kilo ne sont pas réécrits (ils reviendraient à la reprise de l'amont, et un marqueur dans un `.txt`
// partirait au modèle) : chaque retouche remplace ou retire un passage exact. Un passage que Kilo a changé ne bloque rien,
// la demande part avec son texte ; test/kua/consignes-modele.test.ts rougit et le nomme.
//
// Appelé par `session/system.ts` (le texte système) et `tool/registry.ts` (les outils). Hors de l'application, rien ne change.
import { Flag } from "@opencode-ai/core/flag/flag"
import { CLIENT_DE_KUA } from "@opencode-ai/core/kua/client"

export const IDENTITE = "You are Kua, a coding agent working in the user's editor."
const CAPACITES =
  "When the user asks what Kua can do, answer from the tools and settings you actually have: do not make anything up and do not search the web for it."

/** La liste des tâches : la règle de la description de `todowrite`, à la place du « toujours » des consignes. */
const TACHES =
  "Use these tools only when the task has several steps, to track your progress, give the user visibility into it and break the work down into smaller steps."

// Une retouche par ligne : [passage exact de Kilo, ce qui le remplace].
type Passage = readonly [de: string, par: string]

const INTRO = "Use the instructions below and the tools available to you to assist the user."
const AIDE = "You help users with software engineering tasks."
const MARKDOWN =
  "Your responses can use GitHub-flavored markdown for formatting, rendered using the CommonMark specification."
const AFFICHAGE =
  "Remember that your output will be displayed on a command line interface. Your responses can use GitHub-flavored markdown for formatting, and will be rendered in a monospace font using the CommonMark specification."
const COURT: Passage = [
  "IMPORTANT: Keep your responses short, since they will be displayed on a command line interface.",
  "IMPORTANT: Keep your responses short.",
]
const AIDE_DE_KILO =
  "If the user asks for help or wants to give feedback inform them of the following:\n- /help: Get help with using Kilo\n- To give feedback, users should report the issue at https://github.com/Kilo-Org/kilocode/issues"
const DOC_DE_KILO =
  "When the user directly asks about Kilo (eg 'can Kilo do...', 'does Kilo have...') or asks in second person (eg 'are you able...', 'can you do...'), first use the WebFetch tool to gather information to answer the question from Kilo docs at https://kilo.ai/docs"
const BANDEAU: Passage = [
  "You are producing plain text that will later be styled by the CLI.",
  "You are producing plain text that will later be styled by the editor.",
]
const MISE_EN_FORME: Passage = ["- Plain text; CLI handles styling.", "- Plain text; the editor handles styling."]

const ANTHROPIC_ET_CODEX: readonly Passage[] = [
  ["You are Kilo, the best coding agent on the planet.\n\n", ""],
  [`You are an interactive CLI tool that helps users with software engineering tasks. ${INTRO}`, `${AIDE} ${INTRO}`],
]

/** Les noms que `system.ts` met à la place de `{{MODEL_NAME}}` dans meta.txt. */
const META = ["Muse Spark", "Muse Glimmer"]

const PASSAGES: Record<string, readonly Passage[]> = {
  "soul.txt": [
    [
      "You are Kilo, a highly skilled software engineer with extensive knowledge in many programming languages, frameworks, design patterns, and best practices.",
      `${IDENTITE}\n\n${CAPACITES}`,
    ],
  ],
  "anthropic.txt": [
    ...ANTHROPIC_ET_CODEX,
    [
      "If the user asks for help or wants to give feedback inform them of the following:\n- ctrl+p to list available actions\n- To give feedback, users should report the issue at\n  https://github.com/Kilo-Org/kilocode\n\n",
      "",
    ],
    [
      'When the user directly asks about Kilo (eg. "can Kilo do...", "does Kilo have..."), or asks in second person (eg. "are you able...", "can you do..."), or asks how to use a specific Kilo feature (eg. implement a hook, write a slash command, or install an MCP server), use the WebFetch tool to gather information to answer the question from Kilo docs. The list of available docs is available at https://kilo.ai/docs\n\n',
      "",
    ],
    [
      "- Your output will be displayed on a command line interface. Your responses should be short and concise. You can use GitHub-flavored markdown for formatting, and will be rendered in a monospace font using the CommonMark specification.",
      "- Your responses should be short and concise. You can use GitHub-flavored markdown for formatting, rendered using the CommonMark specification.",
    ],
    [
      "if Kilo honestly applies the same rigorous standards to all ideas and disagrees when necessary",
      "if you honestly apply the same rigorous standards to all ideas and disagree when necessary",
    ],
    [
      "Use these tools VERY frequently to ensure that you are tracking your tasks and giving the user visibility into your progress.\nThese tools are also EXTREMELY helpful for planning tasks, and for breaking down larger complex tasks into smaller steps. If you do not use this tool when planning, you may forget to do important tasks - and that is unacceptable.",
      TACHES,
    ],
    ["IMPORTANT: Always use the TodoWrite tool to plan and track tasks throughout the conversation.\n", ""],
  ],
  "codex.txt": [...ANTHROPIC_ET_CODEX, BANDEAU, MISE_EN_FORME],
  "default.txt": [
    [`You are Kilo, an interactive CLI tool that helps users with software engineering tasks. ${INTRO}`, `${AIDE} ${INTRO}`],
    [AIDE_DE_KILO, ""],
    [DOC_DE_KILO, ""],
    [AFFICHAGE, MARKDOWN],
    COURT,
  ],
  "ling.txt": [
    [`You are Kilo, an interactive CLI tool that helps users with software engineering tasks. ${INTRO}`, `${AIDE} ${INTRO}`],
    [DOC_DE_KILO, ""],
    [
      "- Output will be displayed on a CLI. Use GitHub-flavored markdown; rendered in monospace using CommonMark.",
      "- Use GitHub-flavored markdown, rendered using CommonMark.",
    ],
    [AIDE_DE_KILO, ""],
  ],
  "trinity.txt": [
    [`You are opencode, an interactive CLI tool that helps users with software engineering tasks. ${INTRO}`, `${AIDE} ${INTRO}`],
    [AFFICHAGE, MARKDOWN],
    COURT,
  ],
  "beast.txt": [["You are Kilo, an agent - please keep going", "Please keep going"]],
  "gemini.txt": [
    [
      "You are Kilo, an interactive CLI agent specializing in software engineering tasks.",
      "You specialize in software engineering tasks.",
    ],
    ["## Tone and Style (CLI Interaction)", "## Tone and Style"],
    ["direct, and concise tone suitable for a CLI environment.", "direct, and concise tone."],
    [" Responses will be rendered in monospace.", ""],
    [
      "## Interaction Details\n- **Help Command:** The user can use '/help' to display help information.\n- **Feedback:** To report a bug or provide feedback, please use the /bug command.\n\n",
      "",
    ],
  ],
  "gpt.txt": [["You are Kilo Code, You and the user share", "You and the user share"]],
  "kilocode-gpt-5.5.txt": [
    [
      "You are Kilo, an AI coding agent operating in the user's current project checkout.",
      "You operate in the user's current project checkout.",
    ],
    BANDEAU,
    MISE_EN_FORME,
  ],
  "kimi.txt": [["You are Kilo, an interactive general AI agent running on a user's computer.\n\n", ""]],
  "meta.txt": [
    ["You are Kilo, a coding agent that helps users with software engineering tasks. ", ""],
    [
      "Use these tools VERY frequently to ensure that you are tracking your tasks and giving the user visibility into your progress.\n- These tools are also EXTREMELY helpful for planning tasks and for breaking down larger complex tasks into smaller steps. If you do not use this tool when planning, you may forget to do important tasks – and that is unacceptable.",
      TACHES,
    ],
    ["# Tool Use –\u00a0Kilo Specifics", "# Tool Use –\u00a0Specifics"],
    ...META.map(
      (nom): Passage => [
        `# User Help & Feedback\n- Users can give feedback or report issues at https://github.com/Kilo-Org/kilocode and mention that they are using Meta ${nom}.\n`,
        "",
      ],
    ),
    [
      '- When users ask directly about Kilo (eg. "can Kilo do...", "are you able to do...") or its features (eg. implement a hook, write a slash command, or install an MCP server), use the WebFetch tool to gather information to answer the question from the Kilo docs at https://kilo.ai/docs.',
      "",
    ],
  ],
  "agent-manager.txt": [
    [
      "preferring the provider used by the current turn and falling back to the Kilo Gateway.",
      "preferring the provider used by the current turn.",
    ],
  ],
  "agent-manager-models.txt": [
    [
      "preferring the one used by the current turn and falling back to the Kilo Gateway.",
      "preferring the one used by the current turn.",
    ],
  ],
  "skill kilo-config": [
    ["Guide for Kilo configuration:", "Guide for Kua configuration:"],
    ["Use for Kilo config questions", "Use for Kua config questions"],
  ],
}

export interface Retouche {
  /** Le texte de Kilo où le passage se trouve. */
  readonly source: string
  readonly de: string
  readonly par: string
}

export const RETOUCHES: readonly Retouche[] = Object.entries(PASSAGES).flatMap(([source, passages]) =>
  passages.map(([de, par]) => ({ source, de, par })),
)

/** Outils de Kilo que Kua ne propose pas au modèle. `suggest` propose une relecture : rien de Kua ne s'y appuie. */
const NON_PROPOSES = new Set(["suggest"])

export const propose = (outil: string, client = Flag.KILO_CLIENT) =>
  client !== CLIENT_DE_KUA || !NON_PROPOSES.has(outil)

/** Un texte de Kilo (consignes, description d'outil), tel que Kua l'envoie. */
export function pourLeModele(texte: string, client = Flag.KILO_CLIENT) {
  if (client !== CLIENT_DE_KUA) return texte
  return RETOUCHES.reduce((reste, { de, par }) => reste.replaceAll(de, () => par), texte)
}
