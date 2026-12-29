// kua_change: module de Kua (M4b-1, « Kua répond par notre serveur ») : de la liste du serveur à la configuration du moteur.
//
// `GET /v1/modeles` de la passerelle (kua/passerelle/liste.ts) dit quels modèles sont servis et ce qu'ils savent faire.
// Ici, cette liste devient UN fournisseur du moteur, `kua`, dont chaque modèle porte son paquet et son adresse : un modèle
// que le moteur ne connaît pas marche donc sans nouvelle version de Kua. Fonctions pures : la liste est lue par acces.ts ; les
// essais du moteur (packages/opencode/test/kua/) importent ce fichier pour éprouver la vraie configuration.
// Ne lève jamais : une réponse illisible donne une configuration sans aucun modèle, et le moteur démarre quand même.
import { z } from "zod"

export const FOURNISSEUR_KUA = "kua"
/** Les SDK exigent une clé, et sans elle iraient lire celle de l'environnement. Le moteur la remplace à chaque appel. */
export const CLE_FACTICE = "remplacee-par-le-moteur"

const PAQUETS = {
  anthropic: "@ai-sdk/anthropic",
  openai: "@ai-sdk/openai",
  google: "@ai-sdk/google",
  chat: "@ai-sdk/openai-compatible",
} as const
type Format = keyof typeof PAQUETS

export const BOUCLE_LOCALE = ["127.0.0.1", "localhost", "[::1]"]

/**
 * L'adresse du serveur, sans barre finale : `https`, ou `http` vers cette machine seulement, car le jeton y voyage.
 * `undefined` si elle ne convient pas. Même règle dans le moteur : packages/opencode/src/kua/jeton.ts.
 */
export function lireAdresse(valeur: string | undefined): string | undefined {
  if (!valeur || /[?#@\s\\]/.test(valeur) || !URL.canParse(valeur)) return undefined
  const { protocol, hostname, origin, pathname } = new URL(valeur)
  if (protocol !== "https:" && !(protocol === "http:" && BOUCLE_LOCALE.includes(hostname))) return undefined
  return `${origin}${pathname.replace(/\/+$/, "")}`
}

const jetons = z.number().int().positive()
/** Les outils et les consignes prennent déjà près de 20 000 jetons. */
const ENTREE_CONSEILLEE_MIN = 50_000
const niveau = z.string().regex(/^[a-zA-Z0-9][\w-]{0,31}$/)

const modeleAnnonce = z
  .object({
    fournisseur: z.string().regex(/^[a-z0-9][a-z0-9-]{0,63}$/),
    format: z.enum(["anthropic", "openai", "google", "chat"]),
    modele: z.string().regex(/^[a-zA-Z0-9][\w./:@-]{0,127}$/),
    nom: z.string().trim().min(1).max(100),
    role: z.enum(["fort", "economique"]),
    sortieMax: jetons,
    contexte: jetons,
    outils: z.boolean(),
    images: z.boolean(),
    temperature: z.boolean(),
    champReflexion: z
      .string()
      .regex(/^[a-zA-Z][\w-]{0,63}$/)
      .optional(),
    reflexion: z.object({ niveaux: z.array(niveau).max(20), interrupteur: z.boolean() }).optional(),
    // Un simple conseil : illisible, ou si court que l'agent passerait son temps à résumer, il est ignoré.
    entreeConseillee: jetons.min(ENTREE_CONSEILLEE_MIN).optional().catch(undefined),
    vitesse: z.number().positive(),
  })
  // Sans place pour une question, le moteur résumerait sans fin.
  .refine(({ contexte, sortieMax }) => contexte > sortieMax)
type ModeleAnnonce = z.infer<typeof modeleAnnonce>

const reponseListe = z.object({ modeles: z.array(z.unknown()) })

/** Un modèle illisible est écarté seul : un serveur plus récent que Kua ne vide pas le menu. Une clé en double : le premier. */
function lireListe(reponse: unknown): Map<string, ModeleAnnonce> {
  const lue = reponseListe.safeParse(reponse)
  const annonces = new Map<string, ModeleAnnonce>()
  for (const element of lue.success ? lue.data.modeles : []) {
    const modele = modeleAnnonce.safeParse(element)
    if (!modele.success) continue
    const cle = `${modele.data.fournisseur}/${modele.data.modele}`
    if (!annonces.has(cle)) annonces.set(cle, modele.data)
  }
  return annonces
}

/**
 * À quelle vitesse chaque modèle de cette liste consomme la limite (1 : le plus léger), par clé. Pour le panneau seulement :
 * mise dans la configuration du moteur, elle partirait avec les demandes au fournisseur.
 */
export function vitessesDe(reponse: unknown): Record<string, number> {
  return Object.fromEntries([...lireListe(reponse)].map(([cle, { vitesse }]) => [cle, vitesse]))
}

type Variante = Record<string, unknown>

/** Les seuls que le SDK d'Anthropic laisse partir : un autre ferait échouer la demande, il n'est donc pas proposé. */
const EFFORTS_ANTHROPIC = ["low", "medium", "high", "xhigh", "max"]
/** Les noms de niveaux que le moteur invente pour un modèle qui réfléchit sans rien annoncer. */
const NIVEAUX_DU_MOTEUR = ["none", "minimal", "low", "medium", "high", "xhigh", "max", "thinking"]
const COUPEE = "none"

/** La forme que le moteur donne à un niveau pour les modèles qu'il connaît (packages/opencode/src/provider/transform.ts). */
const NIVEAU: Record<Format, (niveau: string) => Variante | undefined> = {
  anthropic: (niveau) =>
    EFFORTS_ANTHROPIC.includes(niveau)
      ? { thinking: { type: "adaptive", display: "summarized" }, effort: niveau }
      : undefined,
  openai: (niveau) => ({
    reasoningEffort: niveau,
    reasoningSummary: "auto",
    include: ["reasoning.encrypted_content"],
  }),
  google: (niveau) => ({ thinkingConfig: { includeThoughts: true, thinkingLevel: niveau } }),
  chat: (niveau) => ({ reasoningEffort: niveau }),
}
const INTERRUPTEUR: Partial<Record<Format, Variante>> = {
  anthropic: { thinking: { type: "disabled" } },
  chat: { enable_thinking: false },
}

function variantes({ format, reflexion }: ModeleAnnonce): Record<string, Variante> {
  if (!reflexion) return {}
  const coupure = reflexion.interrupteur ? INTERRUPTEUR[format] : undefined
  const niveaux = reflexion.niveaux.flatMap((nom) => {
    const variante = NIVEAU[format](nom)
    return variante ? [[nom, variante] as const] : []
  })
  // La réflexion coupée d'abord : les petites demandes (titres, noms de branche) prennent la première variante.
  const proposees = Object.fromEntries([...(coupure ? [[COUPEE, coupure] as const] : []), ...niveaux])
  if (Object.keys(proposees).length > 0) return proposees
  // Aucune variante : le moteur en inventerait.
  return Object.fromEntries(NIVEAUX_DU_MOTEUR.map((nom) => [nom, { disabled: true }]))
}

/**
 * Les modèles que la complétion pendant la frappe peut prendre, dans l'ordre de la liste : économiques, et qui ne réfléchissent
 * pas ou dont la réflexion se coupe. Le moteur refuse les autres (packages/opencode/src/kua/completion-route.ts).
 */
export function modelesPourCompletion(reponse: unknown): string[] {
  return [...lireListe(reponse)].flatMap(([cle, modele]) => {
    const coupee = variantes(modele)[COUPEE]
    const sansReflexion = modele.reflexion === undefined || (coupee !== undefined && !coupee.disabled)
    return modele.role === "economique" && sansReflexion ? [`${FOURNISSEUR_KUA}/${cle}`] : []
  })
}

/** Ce que le moteur garde libre sous `limit.input` (packages/opencode/src/session/overflow.ts, COMPACTION_BUFFER). */
const RESERVE_DU_MOTEUR = 20_000

/** Le moteur ne regarde la longueur qu'après une réponse : un dixième reste pour ce que ses outils ajoutent ensuite. */
const PART_DE_L_ENTREE_CONSEILLEE = 0.9

export type ModeleMoteur = {
  id: string
  name: string
  tool_call: boolean
  temperature: boolean
  reasoning: boolean
  attachment: boolean
  modalities: { input: ("text" | "image")[]; output: "text"[] }
  interleaved: string | false
  limit: { context: number; input: number; output: number }
  provider: { npm: string; api: string }
  variants: Record<string, Variante>
}

function traduire(adresse: string, modele: ModeleAnnonce): ModeleMoteur {
  const { contexte, sortieMax, entreeConseillee = Infinity } = modele
  const resumerA = Math.min(contexte - sortieMax, Math.floor(entreeConseillee * PART_DE_L_ENTREE_CONSEILLEE))
  return {
    id: modele.modele,
    name: modele.nom,
    tool_call: modele.outils,
    temperature: modele.temperature,
    reasoning: modele.reflexion !== undefined,
    attachment: modele.images,
    modalities: { input: modele.images ? ["text", "image"] : ["text"], output: ["text"] },
    // Dit même quand il est absent : le moteur en devinerait un d'après le nom du modèle.
    interleaved: modele.champReflexion ?? false,
    limit: {
      context: contexte,
      // Le moteur en retire la même réserve : il résume donc avant que le serveur refuse, ou que le prix monte.
      input: resumerA + Math.min(RESERVE_DU_MOTEUR, sortieMax),
      output: sortieMax,
    },
    provider: { npm: PAQUETS[modele.format], api: `${adresse}/v1/${modele.fournisseur}` },
    variants: variantes(modele),
  }
}

/** La clé du modèle de ce rôle à la vitesse la plus basse ; à égalité, le premier de la liste. */
function choisir(annonces: Map<string, ModeleAnnonce>, role?: ModeleAnnonce["role"]): string | undefined {
  const candidats = [...annonces].filter(([, modele]) => role === undefined || modele.role === role)
  const vitesse = Math.min(...candidats.map(([, modele]) => modele.vitesse))
  return candidats.find(([, modele]) => modele.vitesse === vitesse)?.[0]
}

const reference = (cle: string | undefined) => (cle === undefined ? null : `${FOURNISSEUR_KUA}/${cle}`)

export type ConfigurationModeles = {
  enabled_providers: string[]
  /** `null` : aucun modèle ; efface aussi celui que donnerait un projet. */
  model: string | null
  small_model: string | null
  provider: Record<
    typeof FOURNISSEUR_KUA,
    {
      name: string
      env: string[]
      whitelist: string[]
      blacklist: string[]
      options: { apiKey: string }
      models: Record<string, ModeleMoteur>
    }
  >
}

/**
 * La configuration du moteur pour cette liste. `adresse` : celle du serveur ; `reponse` : le JSON lu, quel qu'il soit.
 * Le moteur la fusionne APRÈS celle du projet : `enabled_providers` et `whitelist`, posés même vides, écartent ce qu'un
 * projet ajouterait ; `env` et `blacklist` vides remplacent les siens.
 */
export function configurerModeles(adresse: string | undefined, reponse: unknown): ConfigurationModeles {
  const racine = lireAdresse(adresse)
  const annonces = racine === undefined ? new Map<string, ModeleAnnonce>() : lireListe(reponse)
  const fort = choisir(annonces, "fort") ?? choisir(annonces)
  const economique = choisir(annonces, "economique") ?? fort
  return {
    enabled_providers: [FOURNISSEUR_KUA],
    model: reference(fort),
    small_model: reference(economique),
    provider: {
      [FOURNISSEUR_KUA]: {
        name: "Kua",
        env: [],
        whitelist: [...annonces.keys()],
        blacklist: [],
        options: { apiKey: CLE_FACTICE },
        models: Object.fromEntries([...annonces].map(([cle, modele]) => [cle, traduire(racine ?? "", modele)])),
      },
    },
  }
}
