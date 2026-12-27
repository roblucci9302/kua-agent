// kua_change: textes courts de Kua (voir ../demande-legere.ts). La liste des agents, ajoutée par le registre, ne change
// pas.
import type { Courts } from "../demande-legere"

const TACHE = `Launch a subagent to handle a complex, multistep task autonomously; \`subagent_type\` selects the agent type. Not for reading a known file, finding a definition such as "class Foo" or searching 2-3 files (use Read, Glob, Grep), nor when no agent type fits.

- Launch independent agents concurrently (several calls in one message). Do not redo delegated work.
- Each call starts fresh unless \`task_id\` (given in its result) resumes a previous one: write a detailed, self-contained prompt, say whether to write code or only research, how to verify, and what to report.
- The agent returns one message, seen only by you: relay a summary to the user. Trust its output in general. Use an agent proactively when its description says so.

Subagents are internal to this session (no worktrees or visible sessions); use \`agent_manager\` for visible sessions only when the user explicitly asks.

\`background=true\` launches asynchronously and returns at once: use it for non-overlapping work, foreground when you need the result to proceed. You are notified when it finishes; do not give the final answer before all required results have arrived.

Model selection: set \`model\`, \`provider\` or \`variant\` only when the user explicitly asks, never on your own judgment of complexity, cost or speed; otherwise omit them or send null. Only then find names with \`agent_manager_models\`; do not guess. Resumed tasks keep their model and variant unless overridden; a variant alone keeps the model; a model override does not inherit the parent's reasoning effort. This creates no Agent Manager session.`

export const SOUS_AGENTS: Courts = {
  task: {
    entier: ["867f6fded5ed", TACHE],
    champs: {
      "4875c02cd435": "Only to resume a previous task: the same subagent session continues.",
      "54d3fbbe6422": "Model name or provider/model ID, only if the user asks. Omit or null otherwise.",
      a2a6bbf838ae: "Reasoning effort, only if the user asks; works without model. Omit or null otherwise.",
      "2a4cb1f4a5a9": "Run in the background; you are notified when done. DO NOT sleep, poll or check on it.",
    },
  },
}
