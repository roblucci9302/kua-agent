// kua_change: textes courts de Kua (voir ../demande-legere.ts) : lire, modifier, écrire, chercher sur le web. Les
// descriptions de `glob` et `grep` restent celles de Kilo, qui y ajoute une ligne selon l'indexation.
import type { Court, Courts } from "../demande-legere"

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

const WEB = `Fetch a URL and return its content as markdown (default), text or html, to retrieve and analyze web content. Read-only. Prefer a more targeted or less restricted tool if one is present. The URL must be fully formed; use HTTPS when the site has it. Very large content may be summarized. The user is asked once per new site; result URLs of \`websearch\` are often already allowed.`

// La description de `websearch` porte l'année du jour : une empreinte entière changerait chaque 1er janvier. Ses deux
// passages fixes sont remplacés à la lettre ; test/kua/demande-legere.test.ts rougit si Kilo les change.
const RECHERCHER: Court = {
  passages: [
    [
      "- Search the web using the session's web search provider - performs real-time web searches and can scrape content from specific URLs\n- Provides up-to-date information for current events and recent data\n- Supports configurable result counts and returns the content from the most relevant websites\n- Use this tool for accessing information beyond knowledge cutoff\n- Searches are performed automatically within a single API call\n\nUsage notes:\n  - Supports live crawling modes when available: 'fallback' (backup if cached unavailable) or 'preferred' (prioritize live crawling)\n  - Search types when available: 'auto' (balanced), 'fast' (quick results), 'deep' (comprehensive search)\n  - Configurable context length for optimal LLM integration\n  - Domain filtering and advanced search options available\n",
      "Search the web for current information, beyond your knowledge cutoff.\n",
    ],
    ["\n- Example: If the current year is 2026 and the user asks for \"latest AI news\", search for \"AI news 2026\", NOT \"AI news 2025\"", ""],
  ],
  champs: {
    d950bda8bc52: "Number of results (default 8, max 10)",
    ada030162c3a: "'fallback' (default) or 'preferred' live crawling",
    "21f0e6c725f9": "'auto' (default), 'fast' or 'deep'",
    "5db34cdeb8cf": "Max characters of context (default 10000)",
  },
}

export const FICHIERS: Courts = {
  read: { entier: ["98ee843341c2", LIRE] },
  edit: { entier: ["4426ccf60241", MODIFIER] },
  write: { entier: ["8b7197b6e3a8", ECRIRE] },
  webfetch: { entier: ["0da3ec7c3f6b", WEB] },
  websearch: RECHERCHER,
  glob: {
    champs: { "a16520cd828f": 'Directory to search in. Omit it for the current working directory; never "undefined" or "null".' },
  },
}
