// kua_change: textes courts de Kua (voir ../demande-legere.ts) : la liste des tâches et les questions à l'utilisateur.
import type { Courts } from "../demande-legere"

const TACHES = `Maintain the task list of this session, shown to the user.

Use it, proactively, when the work needs 3+ distinct steps or is non-trivial, when the user gives several tasks or asks for a list, or when new instructions arrive. Skip it for a single simple task or a purely informational request.

States: \`pending\`, \`in_progress\`, \`completed\`, \`cancelled\`.
- Exactly one \`in_progress\` while work remains; mark it before starting the item.
- Update the list before starting the next item; never batch completions.
- \`completed\` only once the work is done, including any required verification; never on intent.
- If blocked or partial, keep it \`in_progress\` and add a todo describing the blocker.
- Add follow-ups found on the way; keep user commands verbatim; items specific and actionable.`

const QUESTION = `Ask the user questions during execution: preferences, ambiguous instructions, implementation choices, direction.
- With \`custom\` (default true) a free-answer option is added: do not add "Other" or catch-all options.
- \`multiple: true\` allows several answers.
- Put a recommended option first, its label ending with "(Recommended)".
- Header: 30 characters at most.`

export const SUIVI: Courts = {
  todowrite: { entier: ["a8b920318b25", TACHES] },
  question: { entier: ["db072fb57c92", QUESTION] },
}
