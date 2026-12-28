// kua_change: module de Kua (M12c-2, partie c) : un site inconnu se demande une fois par conversation.
//
// `webfetch` part du moteur, hors du bac : le réseau filtré ne le voit pas, et l'adresse demandée peut porter n'importe quel
// texte, choisi par le modèle, donc parfois par une page ou un fichier piégé. Partent sans carte, et rien d'autre : la liste
// fixe, la machine au départ, une adresse exacte rendue par une recherche de cette conversation, un site déjà accepté d'un
// clic dans cette conversation. Un site : protocole, nom exact et port. Ici, la règle et sa mémoire ; la lecture elle-même
// est dans `pages-lecture.ts`. Limites connues : KUA.md, « M12c-2 ».
import { isIP } from "node:net"
import { Effect } from "effect"
import type { Session } from "@/session/session"

/** Documentations officielles, en https et port ordinaire. Ni registre de paquets, ni GitHub : on y publie sans être connu. */
const LISTE = new Set(
  [
    "developer.mozilla.org",
    "docs.python.org",
    "nodejs.org",
    "react.dev",
    "nextjs.org",
    "vuejs.org",
    "svelte.dev",
    "angular.dev",
    "vite.dev",
    "tailwindcss.com",
    "www.typescriptlang.org",
    "go.dev",
    "doc.rust-lang.org",
    "docs.docker.com",
    "kubernetes.io",
    "www.postgresql.org",
    "docs.github.com",
    "docs.npmjs.com",
    "learn.microsoft.com",
    "developer.apple.com",
    "developer.android.com",
  ].map((nom) => `https://${nom}`),
)
const MACHINE = new Set(["localhost", "127.0.0.1", "[::1]"])
/** Les premières adresses d'une recherche, seules : en choisir une parmi dix dit très peu. */
const ADRESSES_PAR_RECHERCHE = 10
/** Au-delà, la conversation la plus ancienne est oubliée : ses sites se redemandent. */
const CONVERSATIONS_MAX = 500

// --- La mémoire du moteur : un redémarrage redemande -------------------------------------------------------------------

interface Memoire {
  readonly adresses: Set<string>
  readonly sites: Set<string>
}
const conversations = new Map<string, Memoire>()

function memoireDe(conversation: string): Memoire {
  const connue = conversations.get(conversation)
  if (connue) return connue
  const neuve: Memoire = { adresses: new Set(), sites: new Set() }
  conversations.set(conversation, neuve)
  const ancienne = conversations.keys().next().value
  if (conversations.size > CONVERSATIONS_MAX && ancienne !== undefined) conversations.delete(ancienne)
  return neuve
}

/** La conversation que l'utilisateur a ouverte : un sous-agent, à toute profondeur, partage sa mémoire. */
export const racine = Effect.fn("KuaPages.racine")(function* (
  sessions: Pick<Session.Interface, "get">,
  session: Pick<Session.Info, "id" | "parentID">,
) {
  const vues = new Set<string>([session.id])
  let ici = session.id
  let parent = session.parentID
  while (parent && !vues.has(parent)) {
    vues.add(parent)
    ici = parent
    const lue = yield* sessions.get(parent).pipe(Effect.catchCause(() => Effect.succeed(undefined)))
    parent = lue?.parentID
  }
  return ici
})

/** Rangée dans le contexte de l'outil par `session/tools.ts` ; sans elle, chaque conversation ne connaît que la sienne. */
export function conversationDe(ctx: { readonly sessionID: string; readonly extra?: Record<string, unknown> }): string {
  const conversation = ctx.extra?.["conversation"]
  return typeof conversation === "string" ? conversation : ctx.sessionID
}

// --- La règle ----------------------------------------------------------------------------------------------------------

/** L'adresse telle qu'elle partira, sans son ancre ; refusée net si elle porte des identifiants ou un nom à étoile. */
export function lireAdresse(texte: string, depuis?: URL): URL {
  if (!URL.canParse(texte, depuis)) throw new Error("The URL is not valid")
  const adresse = new URL(texte, depuis)
  if (adresse.protocol !== "http:" && adresse.protocol !== "https:")
    throw new Error("URL must start with http:// or https://")
  if (adresse.username || adresse.password) throw new Error("A URL that carries a user name or a password is refused")
  if (adresse.hostname.includes("*")) throw new Error("A site name cannot contain *")
  adresse.hash = ""
  return adresse
}

const siteDe = (adresse: URL) => adresse.origin

/** `depuis` : l'adresse qui renvoie vers celle-ci. Sur le même site, elle n'apprend rien à personne. */
export function aDemander(adresse: URL, conversation: string, depuis?: URL): boolean {
  const site = siteDe(adresse)
  if (depuis && siteDe(depuis) === site) return false
  const memoire = conversations.get(conversation)
  if (memoire?.sites.has(site) || memoire?.adresses.has(adresse.href)) return false
  if (MACHINE.has(adresse.hostname)) return depuis !== undefined
  return !LISTE.has(site)
}

export function accepter(adresse: URL, conversation: string) {
  memoireDe(conversation).sites.add(siteDe(adresse))
}

/** Un nom que seul le réseau de l'utilisateur connaît, ou qui finit par un point. */
export const PRIVE = /\.(?:local|localhost|lan|internal|arpa)?$/
/** Une page réglée par n'importe qui peut figurer dans une recherche : ni la machine, ni un réseau privé, ni http. */
function retenable(texte: string): string[] {
  if (!URL.canParse(texte)) return []
  const { protocol, port, hostname, username, password } = new URL(texte)
  const publique = hostname.includes(".") && !hostname.startsWith("[") && isIP(hostname) === 0 && !PRIVE.test(hostname)
  if (protocol !== "https:" || port || username || password || !publique) return []
  return [lireAdresse(texte).href]
}

/**
 * Les adresses des résultats, dans l'ordre, d'une réponse en JSON où chacune a son champ (Parallel). Un résultat rendu en texte
 * (Exa) mêle les adresses et les extraits des pages : une page y écrirait ce qu'elle veut. Il n'ouvre rien.
 */
function adressesDe(resultat: string): string[] {
  try {
    const lu: unknown = JSON.parse(resultat)
    const liste: unknown[] = typeof lu === "object" && lu !== null && "results" in lu && Array.isArray(lu.results) ? lu.results : []
    return liste.flatMap((un) =>
      typeof un === "object" && un !== null && "url" in un && typeof un.url === "string" ? [un.url] : [],
    )
  } catch {
    // Pas du JSON : rien à retenir, chaque site se demandera.
    return []
  }
}

export function retenirLaRecherche(resultat: string | undefined, conversation: string) {
  const premieres = adressesDe(resultat ?? "").slice(0, ADRESSES_PAR_RECHERCHE)
  for (const adresse of premieres.flatMap(retenable)) memoireDe(conversation).adresses.add(adresse)
}

// --- Dans le service des permissions -------------------------------------------------------------------------------------

/** Le début d'un motif qui nomme un site entier, sans joker dedans. */
const SITE_DU_MOTIF = /^(https?:\/\/[^/?#*\\@\s]+)\//

/**
 * Une règle écrite suffit-elle à la question d'un site inconnu ? Oui si elle permet l'adresse en nommant son site. L'adresse
 * telle que l'agent l'a écrite accompagne parfois la vraie, pour les seuls refus : la vraie est jugée à côté d'elle.
 */
export function suffit(
  demande: { readonly patterns: readonly string[]; readonly metadata?: Readonly<Record<string, unknown>> },
  motif: string,
  regle: { readonly action: string; readonly pattern: string },
): boolean {
  if (demande.metadata?.["siteInconnu"] !== true || !URL.canParse(motif)) return false
  const adresse = new URL(motif)
  adresse.hash = ""
  if (adresse.href !== motif) return demande.patterns.includes(adresse.href)
  const nomme = SITE_DU_MOTIF.exec(regle.pattern)?.[1]
  return regle.action === "allow" && !!nomme && URL.canParse(nomme) && siteDe(new URL(nomme)) === siteDe(adresse)
}
