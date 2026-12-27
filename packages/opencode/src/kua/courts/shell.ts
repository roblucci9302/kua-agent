// kua_change: textes courts de Kua (voir ../demande-legere.ts) : le mode d'emploi de `bash`. Des passages, car le reste
// change d'une machine à l'autre. La section Git, le dossier temporaire et les consignes du bac ne sont pas touchés, ni
// les champs qui demandent à sortir du bac. Les shells PowerShell et cmd gardent leur mode d'emploi entier.
import type { Courts } from "../demande-legere"

const FICHIERS = `IMPORTANT: This tool is for terminal operations like git, npm, docker, etc. DO NOT use it for file operations (reading, writing, editing, searching, finding files) - use the specialized tools for this instead.`

const ETAPES = `Before executing the command, please follow these steps:

1. Directory Verification:
   - If the command will create new directories or files, first use \`ls\` to verify the parent directory exists and is the correct location
   - For example, before running "mkdir foo/bar", first use \`ls foo\` to check that "foo" exists and is the intended parent directory

2. Command Execution:
   - Always quote file paths that contain spaces with double quotes (e.g., rm "path with spaces/file.txt")
   - Examples of proper quoting:
     - mkdir "/Users/name/My Documents" (correct)
     - mkdir /Users/name/My Documents (incorrect - will fail)
     - python "/path/with spaces/script.py" (correct)
     - python /path/with spaces/script.py (incorrect - will fail)
   - After ensuring proper quoting, execute the command.
   - Capture the output of the command.

Usage notes:
  - The command argument is required.
  - You can specify an optional timeout in milliseconds. If not specified, commands will time out after `

const ETAPES_COURTES = `Before creating files or directories, check the parent with \`ls\`. Quote paths containing spaces with double quotes.

Usage notes:
  - Optional \`timeout\`; by default commands time out after `

const DESCRIPTION = `ms.
  - It is very helpful if you write a clear, concise description of what this command does in 5-10 words.
`

const SORTIE_LONGUE = `it will be truncated and the full output will be written to a file. You can use Read with offset/limit to read specific sections or Grep to search the full content. Do NOT use \`head\`, \`tail\`, or other truncation commands to limit output; the full output will already be captured to a file for more precise searching.

`

const SORTIE_COURTE = `the full output is saved to a file (Read or Grep it): do not cut output with \`head\` or \`tail\`.
`

const COMMANDES = `  - Avoid using the shell with the \`find\`, \`grep\`, \`cat\`, \`head\`, \`tail\`, \`sed\`, \`awk\`, or \`echo\` commands, unless explicitly instructed or when these commands are truly necessary for the task. Instead, always prefer using the dedicated tools for these commands:
    - File search: Use Glob (NOT find or ls)
    - Content search: Use Grep (NOT grep or rg)
    - Read files: Use Read (NOT cat/head/tail)
    - Edit files: Use Edit (NOT sed/awk)
    - Write files: Use Write (NOT echo >/cat <<EOF)
    - Communication: Output text directly (NOT echo/printf)
  - When issuing multiple commands:
    - If the commands are independent and can run in parallel, make multiple bash tool calls in a single message. For example, if you need to run "git status" and "git diff", send a single message with two bash tool calls in parallel.
    - If the commands depend on each other and must run sequentially, use a single Bash call with '&&' to chain them together (e.g., \`git add . && git commit -m "message" && git push\`). For instance, if one operation must complete before another starts (like mkdir before cp, Write before Bash for git operations, or git add before git commit), run these operations sequentially instead.
    - Use ';' only when you need to run commands sequentially but don't care if earlier commands fail
    - DO NOT use newlines to separate commands (newlines are ok in quoted strings)
  - AVOID using \`cd <directory> && <command>\`. Use the \`workdir\` parameter to change directories instead.
    <good-example>
    Use workdir="/foo/bar" with command: pytest tests
    </good-example>
    <bad-example>
    cd /foo/bar && pytest tests
    </bad-example>`

// La liste outil par outil reste : resserrée en une phrase, les modèles lisaient plus souvent les fichiers par `cat`, et chaque
// commande est une question de plus (mesuré le 27/12/2026 : 27,5 accords demandés au lieu de 19 sur onze tâches).
const COMMANDES_COURTES = `  - Do not use the shell for what a dedicated tool does, unless truly necessary:
    - File search: Use Glob (NOT find or ls)
    - Content search: Use Grep (NOT grep or rg)
    - Read files: Use Read (NOT cat/head/tail)
    - Edit files: Use Edit (NOT sed/awk)
    - Write files: Use Write (NOT echo >/cat <<EOF)
    - Communication: Output text directly (NOT echo/printf)
  - Independent commands: several bash calls in one message. Dependent ones: one call chained with '&&' (';' only if earlier failures do not matter). No newlines between commands (fine inside quotes).
  - Change directory with \`workdir\`, not \`cd <directory> && <command>\`.`

export const SHELL: Courts = {
  bash: {
    passages: [
      [FICHIERS, "This tool is for terminal operations, not file operations."],
      [" AVOID using `cd <directory> && <command>` patterns - use `workdir` instead.", ""],
      [ETAPES, ETAPES_COURTES],
      [DESCRIPTION, "ms.\n"],
      [SORTIE_LONGUE, SORTIE_COURTE],
      [COMMANDES, COMMANDES_COURTES],
    ],
    champs: {
      "54f88a7c2b64": "Recommended: what the command does, in 5-10 words.",
      d1215585a8b3: "Default: the current directory. Use instead of `cd`.",
    },
  },
}
