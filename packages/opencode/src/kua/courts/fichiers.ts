// kua_change: textes courts de Kua (voir ../demande-legere.ts) : lire, modifier, écrire, chercher sur le web. Les
// descriptions de `glob` et `grep` restent celles de Kilo, qui y ajoute une ligne selon l'indexation.
import type { Courts } from "../demande-legere"

const LIRE = `Read a file or directory; \`filePath\` is absolute, and a missing path is an error.
- Returns up to 2000 lines from the start; use \`offset\` (1-indexed) for later sections, grep to find content in large files, glob if unsure of a path.
- Lines are prefixed \`<line>: \`. Directories list one entry per line, subdirectories with a trailing \`/\`. Lines over 2000 characters are truncated.
- Reads images and PDFs as attachments.
- Read several files in parallel; prefer one large window to many small slices.`

const MODIFIER = `Replace an exact string in a file.
- Read the file with \`Read\` first, or the edit fails.
- \`oldString\` must match exactly, indentation included. Never put the \`<line>: \` prefix of Read output in \`oldString\` or \`newString\`.
- Fails if \`oldString\` is not found, or found several times: add surrounding lines, or set \`replaceAll\` to change every instance (e.g. a rename).
- Prefer editing existing files; never write new files unless required. No emojis unless the user asks.`

const ECRIRE = `Write a file, overwriting any existing one.
- Read an existing file with Read first, or the call fails.
- Prefer editing existing files; never create new files unless required, nor documentation files (*.md, README) unless asked. No emojis unless the user asks.`

const WEB = `Fetch a URL and return its content as markdown (default), text or html, to retrieve and analyze web content. Read-only. Prefer a more targeted or less restricted tool if one is present. The URL must be fully formed; use https when the site has it. Very large content may be summarized. The user is asked once per new site; exact \`websearch\` results are not asked.`

export const FICHIERS: Courts = {
  read: { entier: ["98ee843341c2", LIRE] },
  edit: { entier: ["4426ccf60241", MODIFIER] },
  write: { entier: ["8b7197b6e3a8", ECRIRE] },
  webfetch: { entier: ["0da3ec7c3f6b", WEB] },
  glob: {
    champs: { "a16520cd828f": 'Directory to search in. Omit it for the current working directory; never "undefined" or "null".' },
  },
}
