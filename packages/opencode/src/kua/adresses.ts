// kua_change: module de Kua (M12c-2, « réseau filtré ») : ce que joint une commande ou un programme que personne n'a accepté
// d'un clic, en plus de la machine elle-même, et ce que l'agent en apprend. La liste est la même pour tous : ni un projet, ni
// un réglage n'y ajoute rien. Une adresse d'ici peut aussi recevoir des envois : KUA.md, « M12c-2 ».
import { interfaceActive } from "./sonde-reseau"

const GROUPES = {
  /** Installer un projet JavaScript : npm, Yarn, pnpm, Bun et Deno. */
  javascript: ["registry.npmjs.org", "registry.yarnpkg.com", "npm.jsr.io"],
  /** `pip`, `uv` et Poetry : l'index, puis les fichiers. */
  python: ["pypi.org", "files.pythonhosted.org"],
  /** Cargo, et `rustup`, que `cargo` ou `pip` appellent pour la version demandée par le projet. */
  rust: ["index.crates.io", "static.crates.io", "static.rust-lang.org"],
  /** Les modules de Go et leur vérification. */
  go: ["proxy.golang.org", "sum.golang.org"],
  /** `gem` et Bundler. */
  ruby: ["rubygems.org", "index.rubygems.org"],
  /** Cloner un dépôt public, et les fichiers que des paquets y prennent à leur installation. */
  github: [
    "github.com",
    "codeload.github.com",
    "raw.githubusercontent.com",
    "objects.githubusercontent.com",
    "release-assets.githubusercontent.com",
  ],
  /** Les en-têtes de Node, pour les paquets qui se compilent. */
  node: ["nodejs.org"],
  /** Le moteur de Prisma, pris à l'installation. */
  prisma: ["binaries.prisma.sh"],
  /** Les navigateurs d'essai de Playwright. */
  playwright: ["cdn.playwright.dev"],
  /** `next/font` prend ses polices pendant la construction. */
  polices: ["fonts.googleapis.com", "fonts.gstatic.com"],
} as const

export const ADRESSES: readonly string[] = Object.values(GROUPES).flat()

/** Un programme qui ignore le relais : pas de service de noms, ni de sortie directe. Une prise locale n'en est pas une. */
const SANS_RELAIS =
  /\b(?:ENOTFOUND|EAI_AGAIN)\b|could not resolve|nodename nor servname|no such host|connect EPERM (?!\/)|dial tcp [^\n]*operation not permitted|urlopen error \[Errno 1\]/i
/** Un refus du relais, tel que l'écrivent curl et git, npm et undici, Python. */
const REFUS_DU_RELAIS =
  /CONNECT tunnel failed, response 403|HTTP code 403 from proxy|statusCode=403|Tunnel connection failed: 403/i

/** Ce programme n'a pas pu sortir seul. */
export const sansRelais = (texte: string) => SANS_RELAIS.test(texte)

const DEMANDER = "and your reason: the user sees it and decides. If not, ignore this note."

/** Le relais a refusé ces adresses à la commande. */
export const aideAdresses = (refusees: readonly string[]) =>
  `Nobody clicked to accept this command, so it only reaches this computer and a short list of sites (package registries, GitHub). Kua refused: ${refusees.join(", ")}. If the command needs them, run this one command again with \`personal_files\` ${DEMANDER}`

/** Rien n'est sûr ici : le site peut aussi être en panne ou mal écrit. Donc aucun conseil. */
const AIDE_SANS_RELAIS =
  "Nobody clicked to accept this command, so it only reaches this computer and a short list of sites (package registries, GitHub), through a proxy that some programs ignore. This may be why a site was not found; a wrong name or a network failure gives the same message."

/** La même phrase pour une commande ; hors ligne, rien : la protection n'y est pour rien. */
export const aideSansRelais = () => (interfaceActive() ? AIDE_SANS_RELAIS : undefined)

/**
 * En tête de ce que rend un programme en arrière-plan. La carte reconnaît ces phrases à leurs premiers mots et les dit dans la
 * langue de l'utilisateur (`kilo-vscode/webview-ui/src/kua/arriere.ts`).
 */
const RESEAU_DE_FOND =
  "Without a click from the user, a background process only reaches this computer and a short list of sites (package registries, GitHub)."
/** Le relais s'est fermé avec le moteur d'avant : un programme qui lui a survécu n'a plus que la machine. */
export const AIDE_SURVIVANT =
  "Kua was restarted since this process started. If the user did not click to accept it then, it now only reaches this computer, no site at all: `restart` gives it the short list of sites back."

/** Ce que l'agent doit savoir du réseau d'un programme fermé ; `journal` : ce que ce programme a écrit. */
export function aideReseauDeFond(journal: string): string | undefined {
  if (REFUS_DU_RELAIS.test(journal))
    return `${RESEAU_DE_FOND} Kua refused another one. If this process needs it, use \`start\` or \`restart\` again with \`personal_files\` ${DEMANDER}`
  if (!sansRelais(journal) || !interfaceActive()) return undefined
  return `${RESEAU_DE_FOND} Some programs ignore the proxy that leads to them. This may be why a site was not found; a wrong name or a network failure gives the same message.`
}
