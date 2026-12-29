// kua_change: module de Kua : les consignes que le moteur envoie au modèle. Kua s'y présente une fois, ni Kilo ni ses
// adresses n'y paraissent, et ce qui ne sert pas dans Kua n'est pas proposé.
//
// Les fichiers de Kilo ne sont pas réécrits (ils reviendraient à la reprise de l'amont, et un marqueur dans un `.txt`
// partirait au modèle) : chaque retouche remplace ou retire un passage exact. Un passage que Kilo a changé ne bloque rien,
// la demande part avec son texte ; test/kua/consignes-modele.test.ts rougit et le nomme.
//
// Appelé là où chaque texte part : `session/system.ts` (texte système), `tool/registry.ts` (descriptions d'outils), le mode
// plan, `/review`, `/init`, la mémoire du projet, le contenu du skill intégré, et pour les textes écrits dans un `.ts`
// (champs de schéma, résultat de `agent_manager`), sur la ligne même. Les titres et sorties des outils de mémoire, écrits
// par `kilo-memory`, sont retouchés à leur exécution. Hors de l'application, rien ne change.
import { Flag } from "@opencode-ai/core/flag/flag"
import { CLIENT_DE_KUA } from "@opencode-ai/core/kua/client"
import { Effect } from "effect"

export const IDENTITE = "You are Kua, a coding agent working in the user's editor."
const CAPACITES =
  "When the user asks what Kua can do, answer from the tools and settings you actually have: do not make anything up and do not search the web for it."

/** La liste des tâches : la règle de la description de `todowrite`, à la place du « toujours » des consignes. */
const TACHES =
  "Use these tools only when the task has several steps, to track your progress, give the user visibility into it and break the work down into smaller steps."

/** Kilo dit « jamais de fichier neuf » : une application entière finissait dans un seul fichier. On garde ce qui évite les notes inutiles. */
const JAMAIS_DE_FICHIER =
  "NEVER create files unless they're absolutely necessary for achieving your goal. ALWAYS prefer editing an existing file to creating a new one. This includes markdown files."
const FICHIERS_NEUFS =
  "Create the files a clear design needs, nothing else: no notes or markdown files the user did not ask for. Edit the existing file when the code belongs there."
const CODE_DE_KILO =
  "Ensure that your changes are compatible with the existing codebase and that they follow the project's coding standards and best practices."
/** Pour toutes les IA : ce qui rend un projet facile à reprendre. Mesuré par `kua/qualite`. */
const BIEN_RANGE = `Follow the project's structure and conventions. In new code: one responsibility per file, named after its domain, files under 300 lines, functions under 50; if the user names the file that exports the API, keep it thin. Write each rule, type and constant once. Never bypass the type checker (\`any\`, \`!\`) or hide a failure. Tests check exact values, both sides of each limit and each refusal.`
/** Pour toutes les IA : elles disaient « fini » en n'ayant contrôlé que le cas sous leurs yeux (notes du banc public). */
const VERIFIER =
  "After changing code and before saying you are done, reread the request and check each requirement by running it, also on valid inputs you were not given, limits and refusals. Fix what fails; say what you could not check."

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
    [CODE_DE_KILO, `${BIEN_RANGE}\n- ${VERIFIER}`],
    // Même règle en plus court : la place va au contrôle avant « fini ».
    [
      "You are STRICTLY FORBIDDEN from starting your messages with \"Great\", \"Certainly\", \"Okay\", \"Sure\". You should NOT be conversational in your responses, but rather direct and to the point. For example you should NOT say \"Great, I've updated the CSS\" but instead something like \"I've updated the CSS\". It is important you be clear and technical in your messages.",
      "Be direct, clear and technical, not conversational: never start a message with \"Great\", \"Certainly\", \"Okay\" or \"Sure\".",
    ],
  ],
  "anthropic.txt": [
    ...ANTHROPIC_ET_CODEX,
    [JAMAIS_DE_FICHIER, FICHIERS_NEUFS],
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
    // Plus court : les exemples et les règles que les descriptions des outils disent déjà.
    [
      "It is critical that you mark todos as completed as soon as you are done with a task. Do not batch up multiple tasks before marking them as completed.\n\nExamples:\n\n<example>\nuser: Run the build and fix any type errors\nassistant: I'm going to use the TodoWrite tool to write the following items to the todo list:\n- Run the build\n- Fix any type errors\n\nI'm now going to run the build using Bash.\n\nLooks like I found 10 type errors. I'm going to use the TodoWrite tool to write 10 items to the todo list.\n\nmarking the first todo as in_progress\n\nLet me start working on the first item...\n\nThe first item has been fixed, let me mark the first todo as completed, and move on to the second item...\n..\n..\n</example>\nIn the above example, the assistant completes all the tasks, including the 10 error fixes and running the build and fixing all errors.\n\n<example>\nuser: Help me write a new feature that allows users to track their usage metrics and export them to various formats\nassistant: I'll help you implement a usage metrics tracking and export feature. Let me first use the TodoWrite tool to plan this task.\nAdding the following todos to the todo list:\n1. Research existing metrics tracking in the codebase\n2. Design the metrics collection system\n3. Implement core metrics tracking functionality\n4. Create export functionality for different formats\n\nLet me start by researching the existing codebase to understand what metrics we might already be tracking and how we can build on that.\n\nI'm going to search for any existing metrics or telemetry code in the project.\n\nI've found some existing telemetry code. Let me mark the first todo as in_progress and start designing our metrics tracking system based on what I've learned...\n\n[Assistant continues implementing the feature step by step, marking todos as in_progress and completed as they go]\n</example>\n",
      "",
    ],
    [
      "- You can call multiple tools in a single response. If you intend to call multiple tools and there are no dependencies between them, make all independent tool calls in parallel. Maximize use of parallel tool calls where possible to increase efficiency. However, if some tool calls depend on previous calls to inform dependent values, do NOT call these tools in parallel and instead call them sequentially. For instance, if one operation must complete before another starts, run these operations sequentially instead. Never use placeholders or guess missing parameters in tool calls.\n- If the user specifies that they want you to run tools \"in parallel\", you MUST send a single message with multiple tool use content blocks. For example, if you need to launch multiple agents in parallel, send a single message with multiple Task tool calls.",
      "- Make independent tool calls in parallel, in one message; run dependent ones in sequence, and never guess or use placeholders for their parameters. If the user asks for tools \"in parallel\", send them in a single message.",
    ],
    [
      "- Use specialized tools instead of bash commands when possible, as this provides a better user experience. For file operations, use dedicated tools: Read for reading files instead of cat/head/tail, Edit for editing instead of sed/awk, and Write for creating files instead of cat with heredoc or echo redirection. Reserve bash tools exclusively for actual system commands and terminal operations that require shell execution. NEVER use bash echo or other command-line tools to communicate thoughts, explanations, or instructions to the user. Output all communication directly in your response text instead.",
      "- Prefer the dedicated tools (Read, Edit, Write) to bash for file operations; keep bash for what needs a shell, and never use it to talk to the user.",
    ],
    [
      "- VERY IMPORTANT: When exploring the codebase to gather context or to answer a question that is not a needle query for a specific file/class/function, it is CRITICAL that you use the Task tool instead of running search commands directly.\n<example>\nuser: Where are errors from the client handled?\nassistant: [Uses the Task tool to find the files that handle client errors instead of using Glob or Grep directly]\n</example>\n<example>\nuser: What is the codebase structure?\nassistant: [Uses the Task tool]\n</example>",
      "- To explore the codebase or answer anything that is not a needle query for a specific file, class or function, use the Task tool instead of searching directly.",
    ],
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
    [
      "NEVER create files unless absolutely necessary. ALWAYS prefer editing an existing file to creating a new one. This includes markdown files.",
      FICHIERS_NEUFS,
    ],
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
  "beast.txt": [
    ["You are Kilo, an agent - please keep going", "Please keep going"],
    // Les recherches web imposées à chaque demande : elles deviennent un moyen, quand la demande en a besoin.
    ["THE PROBLEM CAN NOT BE SOLVED WITHOUT EXTENSIVE INTERNET RESEARCH.\n\n", ""],
    [
      "You CANNOT successfully complete this task without using Google to verify your\nunderstanding of third party packages and dependencies is up to date. You must use the webfetch tool to search google for how to properly use libraries, packages, frameworks, dependencies, etc. every single time you install or implement one. It is not enough to just search, you must also read the  content of the pages you find and recursively gather all relevant information by fetching additional links until you have all the information you need.\n\n",
      "",
    ],
    ["4. Research the problem on the internet", "4. When the problem needs it, research it on the internet"],
    [
      "## 4. Internet Research\n- Use the `webfetch` tool to search google by fetching the URL `https://www.google.com/search?q=your+search+query`.\n- After fetching, review the content returned by the fetch tool.\n- You MUST fetch the contents of the most relevant links to gather information. Do not rely on the summary that you find in the search results.\n- As you fetch each link, read the content thoroughly and fetch any additional links that you find within the content that are relevant to the problem.\n- Recursively gather all relevant information by fetching links until you have all the information you need.",
      "## 4. Internet Research\n- When needed, use the `websearch` tool, then read a result with `webfetch`.",
    ],
    // Un fichier `.env` créé d'office dans le projet de l'utilisateur.
    [
      "- Whenever you detect that a project requires an environment variable (such as an API key or secret), always check if a .env file exists in the project root. If it does not exist, automatically create a .env file with a placeholder for the required variable(s) and inform the user. Do this proactively, without waiting for the user to request it.\n",
      "",
    ],
  ],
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
  "kimi.txt": [
    ["You are Kilo, an interactive general AI agent running on a user's computer.\n\n", ""],
    // Faux dans Kua : le bac existe, et la description de l'outil `bash` dit la vérité. La prudence qui suit reste.
    ["The operating environment is not in a sandbox. ", ""],
  ],
  "meta.txt": [
    [JAMAIS_DE_FICHIER, FICHIERS_NEUFS],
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
    ["in the VS Code extension.", "in the editor."],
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
    // Son contenu : les chemins et les noms de fichiers sont vrais et restent ; les services absents de Kua se retirent.
    ["# Kilo CLI Configuration Reference", "# Kua Configuration Reference"],
    ["This also covers where Kilo looks for", "This also covers where Kua looks for"],
    ["scripts in the VS Code extension.", "scripts in the editor."],
    [
      "For the full product guidance, use the canonical [Agent Manager reference](https://kilo.ai/docs/automate/agent-manager) and [Agent Manager Workflows guide](https://kilo.ai/docs/automate/agent-manager-workflows). Prefer these links instead of guessing documentation paths.\n\n",
      "",
    ],
    ["inspect how VS Code was launched", "inspect how the editor was launched"],
    ["write to VS Code task terminals", "write to the editor's task terminals"],
    ["all models from the built-in Kilo Gateway as well as any from the OpenAI provider", "all models from the OpenAI provider"],
    ['"disabled_providers": ["kilo", "openai"],', '"disabled_providers": ["openai"],'],
    ["(e.g., `kilo`, `openai`,", "(e.g., `openai`,"],
    ["(kilo, catppuccin,", "(catppuccin,"],
    ["| Share session | — | `/share` |\n", ""],
    ['| `share` | `"manual"\\|"auto"\\|"disabled"` | Session sharing mode |\n', ""],
  ],
  "background-process.txt": [
    ["the user switches session groups, or Kilo exits.", "the user switches session groups, or Kua exits."],
    ["both session closure and Kilo shutdown.", "both session closure and Kua shutdown."],
    ["including after Kilo starts again.", "including after Kua starts again."],
  ],
  "background-process.ts": [["after the session or Kilo exits", "after the session or Kua exits"]],
  "task.ts": [["prefer the current turn's provider, then Kilo Gateway.", "prefer the current turn's provider."]],
  "agent-manager.ts": [["The VS Code extension will create", "The editor will create"]],
  "notebook-host.ts": [["VS Code notebook", "notebook in the editor"]],
  "repo_clone.txt": [["into Kilo's managed cache", "into Kua's managed cache"]],
  // Kua est déjà présenté par `soul.txt` : ces deux consignes ne le présentent pas une seconde fois.
  "native-plan-prompt.txt": [["You are Kilo Code, an experienced technical leader", "Act as an experienced technical leader"]],
  "review.txt": [["You are Kilo Code, an expert code reviewer", "Act as an expert code reviewer"]],
  "initialize.txt": [
    ["helps future Kilo sessions", "helps future Kua sessions"],
    ["repo-local Kilo config", "repo-local Kua config"],
  ],
  "system-prompt.ts": [["The following Kilo memory blocks", "The following Kua memory blocks"]],
  "tool-memory-recall.txt": [
    ["from Kilo's local memory files", "from Kua's local memory files"],
    ["reads only Kilo memory files", "reads only Kua memory files"],
  ],
  "tool-memory-save.txt": [
    ["to Kilo's local memory files", "to Kua's local memory files"],
    ["writes only Kilo memory files", "writes only Kua memory files"],
  ],
  // Deux demandes à part, sans `soul.txt` : Kua s'y nomme une fois.
  "session-digest.txt": [
    ["You are Kilo's session digest updater.", "You are Kua's session digest updater."],
    ["a future Kilo turn", "a future Kua turn"],
  ],
  "typed-consolidation.txt": [
    ["You are Kilo's typed memory consolidation step.", "You are Kua's typed memory consolidation step."],
    ["future Kilo sessions", "future Kua sessions"],
    ["how Kilo should understand", "how Kua should understand"],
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

const OUTILS_DE_MEMOIRE = new Set(["kilo_memory_recall", "kilo_memory_save"])
// En tête seulement (avec, pour le catalogue, l'ouverture de son bloc) : plus loin viennent les souvenirs et la demande de
// l'utilisateur, qui ne sont jamais retouchés.
const EN_TETE_DE_MEMOIRE = /^((?:```kilo-memory-v1 [^\n]*\n)?(?:# )?)Kilo ([Mm])emory/
const nommerLaMemoire = (texte: string) =>
  texte.replace(EN_TETE_DE_MEMOIRE, (_, avant: string, m: string) => `${avant}Project ${m}emory`)

/** L'exécution d'un outil de Kilo, telle que Kua la propose : la mémoire du projet titre et répond sans Kilo. */
export function resultatsPourKua<A, C, R extends { title: string; output: string }, E, S>(
  outil: string,
  execute: (args: A, ctx: C) => Effect.Effect<R, E, S>,
  client = Flag.KILO_CLIENT,
): (args: A, ctx: C) => Effect.Effect<R, E, S> {
  if (client !== CLIENT_DE_KUA || !OUTILS_DE_MEMOIRE.has(outil)) return execute
  return (args, ctx) =>
    Effect.map(execute(args, ctx), (rendu) => ({
      ...rendu,
      title: nommerLaMemoire(rendu.title),
      output: nommerLaMemoire(rendu.output),
    }))
}
