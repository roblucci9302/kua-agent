// kua_change: module de Kua (M12c-2, « réseau filtré ») : ce que joint une commande ou un programme que personne n'a accepté
// d'un clic, en plus de la machine elle-même, et ce que l'agent en apprend. La liste est la même pour tous : ni un projet, ni
// un réglage n'y ajoute rien. Une adresse d'ici peut aussi recevoir des envois : KUA.md, « M12c-2 ».
// Un clic ajoute les sites que sa carte nomme, à une seule commande (`network_hosts`, `bac-sortie.ts`).
import os from "node:os"
import { parseDestination } from "@kilocode/sandbox"
import { PRIVE } from "./pages"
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

/** Au plus sur une carte : ils se lisent d'un coup d'œil. */
const SITES_MAX = 5
const PORT_ORDINAIRE = 443
const PORTS: readonly number[] = [PORT_ORDINAIRE, 80]
/** Un point, puis une lettre : ni un nom seul, ni une adresse par numéro, qui finit par un chiffre ou « 0x… ». */
const NOM_COMPLET = /\.[a-z][a-z0-9-]*$/

/** Le site tel que le relais l'ouvrira, « nom » ou « nom:80 » ; `undefined` s'il ne s'accorde pas. */
function siteDe(texte: string): string | undefined {
  try {
    const { host, port } = parseDestination(texte)
    if (!PORTS.includes(port) || !NOM_COMPLET.test(host) || PRIVE.test(host)) return undefined
    return port === PORT_ORDINAIRE ? host : `${host}:${port}`
  } catch {
    return undefined
  }
}

/** Les sites à accorder, sans ceux de la liste ; ou pourquoi cette demande ne peut pas être posée. */
export function lireSites(textes: readonly string[]): { readonly sites: readonly string[] } | { readonly refus: string } {
  const mauvais = textes.find((texte) => siteDe(texte) === undefined)
  if (mauvais !== undefined) return { refus: `${JSON.stringify(mauvais.slice(0, 100))} cannot be asked for` }
  const sites = [...new Set(textes.flatMap((texte) => siteDe(texte) ?? []))].filter((site) => !ADRESSES.includes(site))
  return sites.length > SITES_MAX ? { refus: `${sites.length} sites are too many` } : { sites }
}

/** Un programme qui ignore le relais : pas de service de noms, ni de sortie directe. Une prise locale n'en est pas une. */
const SANS_RELAIS =
  /\b(?:ENOTFOUND|EAI_AGAIN)\b|could not resolve|nodename nor servname|no such host|connect EPERM (?!\/)|dial tcp [^\n]*operation not permitted|urlopen error \[Errno 1\]/i
/** Un refus du relais, tel que l'écrivent curl et git, npm et undici, Python. */
const REFUS_DU_RELAIS =
  /CONNECT tunnel failed, response 403|HTTP code 403 from proxy|statusCode=403|Tunnel connection failed: 403/i

/** Ce programme n'a pas pu sortir seul. */
export const sansRelais = (texte: string) => SANS_RELAIS.test(texte)

const DECIDER = "the user sees it and decides. If not, ignore this note."
const DEMANDER = `and your reason: ${DECIDER}`

/** Pourquoi une commande reste fermée : aucun clic, ou un clic qui ne valait que pour ces sites. */
export const sansClic = (accordes: readonly string[]) =>
  accordes.length > 0 ? `The user only accepted ${accordes.join(", ")} for this command` : "Nobody clicked to accept this command"
const portee = (accordes: readonly string[]) =>
  `${sansClic(accordes)}, so it only reaches ${accordes.length > 0 ? "that, " : ""}this computer and a short list of sites (package registries, GitHub)`

const PARTOUT: readonly string[] = ["0.0.0.0", "::"]
/** `NO_PROXY` la nomme déjà : un programme qui la confie quand même au relais lui confierait aussi `localhost`. */
const BOUCLE = "127.0.0.1"

/** Ce que le relais a refusé (« site:port »), selon que c'est la machine elle-même, sous un autre nom que `localhost`, ou non. */
function trier(refusees: readonly string[]) {
  const siennes = Object.values(os.networkInterfaces()).flatMap((infos) => (infos ?? []).map(({ address }) => address))
  const machine = new Set([...PARTOUT, ...siennes].filter((une) => une !== BOUCLE))
  const estIci = (refusee: string) => machine.has(refusee.slice(0, refusee.lastIndexOf(":")).replace(/^\[|\]$/g, ""))
  return { ici: refusees.filter(estIci), ailleurs: refusees.filter((refusee) => !estIci(refusee)) }
}

/**
 * Quoi faire de chaque adresse refusée : `localhost` ne demande aucun accord, le reste demande un clic. `accordes` : les sites
 * déjà accordés à cette commande, à redemander avec les autres ; absent pour un programme, qui ne sait pas en nommer.
 */
function conseils(refusees: readonly string[], qui: string, refaire: string, accordes?: readonly string[]) {
  const { ici, ailleurs } = trier(refusees)
  const lus = accordes && lireSites([...accordes, ...ailleurs])
  const comment =
    lus && "sites" in lus
      ? `\`network_hosts\` set to "${lus.sites.join(", ")}": ${DECIDER} A name that leads to a private address stays refused.`
      : `\`personal_files\` ${DEMANDER}`
  return [
    ...(ici.length > 0 ? [`${ici.join(", ")} is this computer itself: try again with \`localhost\` instead.`] : []),
    ...(ailleurs.length > 0
      ? [`If ${qui} needs ${ici.length > 0 ? ailleurs.join(", ") : "them"}, ${refaire} with ${comment}`]
      : []),
  ].join(" ")
}

/** Le relais a refusé ces adresses à la commande. */
export const aideAdresses = (refusees: readonly string[], accordes: readonly string[]) =>
  `${portee(accordes)}. Kua refused: ${refusees.join(", ")}. ${conseils(refusees, "the command", "run this one command again", accordes)}`

/**
 * Rien n'est sûr ici : le site peut aussi être en panne ou mal écrit. Donc aucun conseil. Hors ligne, rien : la protection n'y
 * est pour rien.
 */
export const aideSansRelais = (accordes: readonly string[]) =>
  interfaceActive()
    ? `${portee(accordes)}, through a proxy that some programs ignore. This may be why a site was not found; a wrong name or a network failure gives the same message.`
    : undefined

/**
 * En tête de ce que rend un programme en arrière-plan. La carte reconnaît ces phrases à leurs premiers mots et les dit dans la
 * langue de l'utilisateur (`kilo-vscode/webview-ui/src/kua/arriere.ts`).
 */
const RESEAU_DE_FOND =
  "Without a click from the user, a background process only reaches this computer and a short list of sites (package registries, GitHub)."
/** Le relais s'est fermé avec le moteur d'avant : un programme qui lui a survécu n'a plus que la machine. */
export const AIDE_SURVIVANT =
  "Kua was restarted since this process started. If the user did not click to accept it then, it now only reaches this computer, no site at all: `restart` gives it the short list of sites back."

/**
 * Ce que l'agent doit savoir du réseau d'un programme fermé ; `journal` : ce que ce programme a écrit ; `refusees` : ce que le
 * relais commun a refusé, à lui ou à un autre.
 */
export function aideReseauDeFond(journal: string, refusees: readonly string[]): string | undefined {
  if (REFUS_DU_RELAIS.test(journal) && refusees.length > 0)
    return `${RESEAU_DE_FOND} Kua refused, to all background processes together and maybe not to this one: ${refusees.join(", ")}. ${conseils(refusees, "this process", "use `start` or `restart` again")}`
  if (REFUS_DU_RELAIS.test(journal))
    return `${RESEAU_DE_FOND} Kua refused another one. If this process needs it, use \`start\` or \`restart\` again with \`personal_files\` ${DEMANDER}`
  if (!sansRelais(journal) || !interfaceActive()) return undefined
  return `${RESEAU_DE_FOND} Some programs ignore the proxy that leads to them. This may be why a site was not found; a wrong name or a network failure gives the same message.`
}
