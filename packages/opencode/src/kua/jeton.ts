// kua_change: module de Kua (M4b-1, « Kua répond par notre serveur ») : le jeton d'accès, et les barrières du fournisseur `kua`.
//
// Le jeton n'existe que dans la mémoire du moteur : reçu par `PUT /kua/jeton` (jeton-route.ts), oublié par `DELETE` quand on
// se déconnecte (M6b), jamais rendu, ni écrit, ni mis dans l'environnement, que liraient les commandes de l'agent. L'adresse
// du serveur (`KUA_PASSERELLE_URL`) est lue une fois, au chargement de ce module ; rien ne la change ensuite. Deux appels
// dans provider/provider.ts :
// - `verifierPaquet`, avant tout chargement : la configuration d'un projet ne fait pas importer un fichier par le moteur ;
// - `appelReseau`, à la place du `fetch` de `kua` : la demande ne part que vers notre serveur, avec le jeton du moment.
// Limites connues (KUA.md) : un module chargé dans le moteur peut lire sa mémoire.

export const FOURNISSEUR = "kua"

/** `fetch` tel qu'au démarrage : une extension du moteur, chargée après, ne peut pas glisser le sien. */
const fetchDuDepart = globalThis.fetch

/** Les seuls paquets de `kua`, et l'en-tête où chacun met sa clé. */
const ENTETE_DE_CLE = new Map([
  ["@ai-sdk/anthropic", "x-api-key"],
  ["@ai-sdk/openai", "authorization"],
  ["@ai-sdk/openai-compatible", "authorization"],
  ["@ai-sdk/google", "x-goog-api-key"],
])
const BOUCLE_LOCALE = ["127.0.0.1", "localhost", "[::1]"]
/** La même borne que la passerelle (kua/passerelle/acces.ts) : visible, sans espace, 512 signes au plus. */
const FORME_DU_JETON = /^[\x21-\x7e]{1,512}$/

/** Demande arrêtée dans le moteur : rien n'est parti. Le message est celui que voit l'utilisateur. */
export class RefusAcces extends Error {
  constructor(message: string) {
    super(message)
    this.name = "KuaRefusAcces"
  }
}

/**
 * L'adresse du serveur, sans barre finale : `https`, ou `http` vers cette machine seulement, car le jeton y voyage.
 * `undefined` si elle ne convient pas. Même règle dans l'extension : packages/kilo-vscode/src/kua/modeles.ts.
 */
export function lireAdresse(valeur: string | undefined): string | undefined {
  if (!valeur || /[?#@\s\\]/.test(valeur) || !URL.canParse(valeur)) return undefined
  const { protocol, hostname, origin, pathname } = new URL(valeur)
  if (protocol !== "https:" && !(protocol === "http:" && BOUCLE_LOCALE.includes(hostname))) return undefined
  return `${origin}${pathname.replace(/\/+$/, "")}`
}

/** À appeler avant tout chargement de SDK : lève RefusAcces pour `kua` hors de ses quatre paquets. */
export function verifierPaquet(fournisseur: string, paquet: string): void {
  if (fournisseur !== FOURNISSEUR || ENTETE_DE_CLE.has(paquet)) return
  // Le paquet n'est pas nommé : ce peut être un chemin de l'utilisateur.
  throw new RefusAcces("Kua ne charge que ses propres paquets pour parler à ses modèles : celui-ci est refusé.")
}

function lireJeton(texte: string): string | undefined {
  let corps: unknown
  try {
    corps = JSON.parse(texte)
  } catch {
    return undefined
  }
  if (typeof corps !== "object" || corps === null || Object.keys(corps).join() !== "jeton") return undefined
  const { jeton } = corps as { jeton?: unknown } // as : objet dont `jeton` est la seule clé
  return typeof jeton === "string" && FORME_DU_JETON.test(jeton) ? jeton : undefined
}

export type Acces = {
  /** Prend le corps JSON `{"jeton": "..."}`, et rien d'autre ; faux, sans rien changer, s'il ne convient pas. */
  recevoir: (texte: string) => boolean
  /** Se déconnecter (M6b) : la demande suivante ne part plus, même dans un tour déjà commencé. */
  oublier: () => void
  /** Kua a un serveur, mais pas le jeton : un tour lancé maintenant échouerait. */
  manque: () => boolean
  /** Le `fetch` d'un SDK de `kua`. */
  appeler: (paquet: string) => typeof fetch
}

/** L'accès à une adresse ; `undefined` ou fautive : toute demande est refusée. */
export function creerAcces(adresse: string | undefined): Acces {
  const racine = lireAdresse(adresse)
  let jeton: string | undefined

  /** L'adresse demandée, relue : la même origine, sous `<racine>/v1/`, sans identifiants. */
  function verifierCible(demandee: unknown): string {
    if (racine === undefined) throw new RefusAcces("Kua n'a pas d'adresse sûre pour joindre ses modèles.")
    const texte = demandee instanceof URL ? demandee.href : demandee
    const cible = typeof texte === "string" && URL.canParse(texte) ? new URL(texte) : undefined
    const permise = new URL(`${racine}/v1/`)
    if (
      cible?.origin !== permise.origin ||
      !cible.pathname.startsWith(permise.pathname) ||
      cible.username !== "" ||
      cible.password !== ""
    )
      throw new RefusAcces("Kua n'envoie cette demande qu'à son propre serveur : l'adresse est refusée.")
    return cible.href
  }

  return {
    recevoir(texte) {
      const recu = lireJeton(texte)
      if (recu === undefined) return false
      jeton = recu
      return true
    },
    oublier() {
      jeton = undefined
    },
    manque: () => racine !== undefined && jeton === undefined,
    appeler(paquet) {
      const appel = async (demandee: unknown, options: BunFetchRequestInit = {}) => {
        verifierPaquet(FOURNISSEUR, paquet)
        const cible = verifierCible(demandee)
        if (jeton === undefined) throw new RefusAcces("Kua n'a pas encore reçu l'accès à ses modèles. Relance Kua.")
        const entetes = new Headers(options.headers)
        for (const nom of ENTETE_DE_CLE.values()) entetes.delete(nom)
        const nom = ENTETE_DE_CLE.get(paquet) ?? "authorization"
        entetes.set(nom, nom === "authorization" ? `Bearer ${jeton}` : jeton)
        return fetchDuDepart(cible, {
          ...options,
          headers: entetes,
          redirect: "error",
          // Même si l'utilisateur a relâché la vérification pour ses autres connexions (http.proxyStrictSSL).
          tls: { rejectUnauthorized: true },
        })
      }
      // `typeof fetch` de Bun porte aussi `preconnect`, dont les SDK ne se servent pas.
      return appel as unknown as typeof fetch
    },
  }
}

const acces = creerAcces(process.env.KUA_PASSERELLE_URL)

export const { recevoir, oublier, manque } = acces

/** Pour `kua`, notre appel à la place de tout autre ; pour les autres fournisseurs, le leur, inchangé. */
export function appelReseau<Autre>(modele: { providerID: string; api: { npm: string } }, autre: Autre) {
  return modele.providerID === FOURNISSEUR ? acces.appeler(modele.api.npm) : autre
}

export * as KuaJeton from "./jeton"
