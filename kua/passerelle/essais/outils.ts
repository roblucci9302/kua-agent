// Décor des essais : faux amont dans les quatre formats, demandes telles que l'agent les envoie, banc.
import { expect } from "bun:test"
import type { Connexion } from "../connexion.ts"
import type { ModeleAnnonce } from "../liste.ts"
import { creerMagasinMemoire } from "../magasin.ts"
import type { Magasin } from "../magasin.ts"
import { creerPasserelle } from "../passerelle.ts"
import { NANODOLLARS } from "../prix.ts"
import type { Modele } from "../prix.ts"
import type { EntreeJournal, Enveloppe, NomFournisseur, Objet, Plafonds, Usage } from "../types.ts"

/** Ceux du service ; celui du banc a ses propres essais (intermediaire.test.ts). */
export const FOURNISSEURS = ["anthropic", "openai", "google", "deepseek", "qwen"] satisfies NomFournisseur[]
/** Un fournisseur par format. */
export const FORMATS: NomFournisseur[] = ["anthropic", "openai", "google", "deepseek"]
export const JETON = "jeton-de-demonstration-un"
export const JETON_REVOQUE = "jeton-de-demonstration-revoque"
export const COMPTE = "compte-un"
export const TEMOIN = "TEMOIN-DEMANDE-quetzal"
export const TEMOIN_REPONSE = "TEMOIN-REPONSE-ornithorynque"
export const PIXEL = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg=="
export const SORTIE_MAX = 1000
export const DOLLAR = NANODOLLARS

export const cleServeur = (fournisseur: NomFournisseur) => `cle-serveur-${fournisseur}`
export const modeleFort = (fournisseur: NomFournisseur) => `fort-${fournisseur}`

/** Prix ronds : un million de jetons à 1 $ font 1 $, un jeton 1 000 nanodollars. */
export const TABLE_ESSAI: Modele[] = FOURNISSEURS.map((fournisseur) => ({
  fournisseur,
  id: modeleFort(fournisseur),
  nom: `Fort ${fournisseur}`,
  role: "fort",
  contexte: 1_000_000,
  sortieMax: SORTIE_MAX,
  outils: true,
  images: true,
  pdf: false,
  temperature: true,
  poidsOuverts: false,
  jetonsParImage: 16_386,
  sortieBornee: "table d'essai",
  paliers: [
    { jusqua: 10_000, entree: 1, cacheLecture: 0.1, cacheEcriture: 2, cacheEcritureLongue: 4, sortie: 10 },
    { jusqua: null, entree: 10, cacheLecture: 1, cacheEcriture: 20, cacheEcritureLongue: 40, sortie: 100 },
  ],
}))

export async function empreinteDe(texte: string): Promise<string> {
  const condense = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(texte))
  return Array.from(new Uint8Array(condense), (octet) => octet.toString(16).padStart(2, "0")).join("")
}

// --- Demandes ---------------------------------------------------------------------------------

const SCHEMA = {
  type: "object",
  properties: { image_url: { type: "string" }, file_id: { type: "string" } },
  required: ["image_url"],
}

/** Corps complets, tels que les SDK du moteur les écrivent (outils, réflexion, cache, image, résultats). */
export const CORPS_AGENT: Record<NomFormatEssai, () => Objet> = {
  anthropic: () => ({
    model: modeleFort("anthropic"),
    max_tokens: 800,
    thinking: {
      type: "adaptive",
      display: "summarized",
      block_binding: { prefix_mismatch_behavior: "drop_block" },
    },
    output_config: { effort: "high" },
    system: [{ type: "text", text: "Tu es Kua.", cache_control: { type: "ephemeral" } }],
    messages: [
      {
        role: "user",
        content: [
          { type: "text", text: TEMOIN },
          { type: "image", source: { type: "base64", media_type: "image/png", data: PIXEL } },
        ],
      },
      {
        role: "assistant",
        content: [
          { type: "thinking", thinking: "je lis", signature: "c2lnbmF0dXJl" },
          { type: "redacted_thinking", data: "Y2FjaGU=" },
          { type: "text", text: "Je lis." },
          { type: "tool_use", id: "appel_1", name: "read", input: { image_url: "a.ts" } },
        ],
      },
      {
        role: "user",
        content: [
          {
            type: "tool_result",
            tool_use_id: "appel_1",
            is_error: false,
            content: [{ type: "text", text: "contenu" }],
            cache_control: { type: "ephemeral" },
          },
        ],
      },
    ],
    tools: [{ name: "read", description: "Lire", input_schema: SCHEMA, eager_input_streaming: true }],
    tool_choice: { type: "auto" },
    stream: true,
  }),
  openai: () => ({
    model: modeleFort("openai"),
    input: [
      { role: "developer", content: "Tu es Kua." },
      {
        role: "user",
        content: [
          { type: "input_text", text: TEMOIN },
          { type: "input_image", image_url: `data:image/png;base64,${PIXEL}`, detail: "high" },
        ],
      },
      { type: "reasoning", encrypted_content: "Y2hpZmZyZQ==", summary: [{ type: "summary_text", text: "je lis" }] },
      { role: "assistant", content: [{ type: "output_text", text: "Je lis." }], phase: "commentary" },
      { type: "function_call", call_id: "appel_1", name: "read", arguments: '{"image_url":"a.ts"}' },
      { type: "function_call_output", call_id: "appel_1", output: "contenu" },
    ],
    max_output_tokens: 800,
    text: { verbosity: "low" },
    store: false,
    include: ["reasoning.encrypted_content"],
    prompt_cache_key: "ses_1",
    reasoning: { effort: "medium", summary: "auto" },
    tools: [{ type: "function", name: "read", description: "Lire", parameters: SCHEMA, strict: false }],
    tool_choice: "auto",
    stream: true,
  }),
  google: () => ({
    generationConfig: { maxOutputTokens: 800, thinkingConfig: { includeThoughts: true, thinkingLevel: "high" } },
    systemInstruction: { parts: [{ text: "Tu es Kua." }] },
    contents: [
      { role: "user", parts: [{ text: TEMOIN }, { inlineData: { mimeType: "image/png", data: PIXEL } }] },
      {
        role: "model",
        parts: [
          { text: "je lis", thought: true, thoughtSignature: "c2ln" },
          { functionCall: { id: "appel_1", name: "read", args: { image_url: "a.ts" } }, thoughtSignature: "c2ln" },
        ],
      },
      {
        role: "user",
        parts: [
          { functionResponse: { id: "appel_1", name: "read", response: { name: "read", content: "contenu" } } },
        ],
      },
    ],
    tools: [{ functionDeclarations: [{ name: "read", description: "Lire", parameters: SCHEMA }] }],
    toolConfig: { functionCallingConfig: { mode: "AUTO" } },
  }),
  chat: () => ({
    model: modeleFort("deepseek"),
    max_tokens: 800,
    top_p: 0.95,
    reasoning_effort: "high",
    messages: [
      { role: "system", content: "Tu es Kua." },
      {
        role: "user",
        content: [
          { type: "text", text: TEMOIN },
          { type: "image_url", image_url: { url: `data:image/png;base64,${PIXEL}` } },
        ],
      },
      {
        role: "assistant",
        content: null,
        reasoning_content: "je lis",
        tool_calls: [
          { id: "appel_1", type: "function", function: { name: "read", arguments: '{"image_url":"a.ts"}' } },
        ],
      },
      { role: "tool", tool_call_id: "appel_1", content: "contenu" },
    ],
    tools: [{ type: "function", function: { name: "read", description: "Lire", parameters: SCHEMA } }],
    tool_choice: "auto",
    stream: true,
    stream_options: { include_usage: true },
  }),
}

export type NomFormatEssai = "anthropic" | "openai" | "google" | "chat"
export const formatDe = (fournisseur: NomFournisseur): NomFormatEssai =>
  fournisseur === "deepseek" || fournisseur === "qwen" || fournisseur === "openrouter" ? "chat" : fournisseur

export function corpsAgent(fournisseur: NomFournisseur): Objet {
  const corps = CORPS_AGENT[formatDe(fournisseur)]()
  if (formatDe(fournisseur) === "chat") corps.model = modeleFort(fournisseur)
  return corps
}

/** Une demande courte, sans image ni outil : le montant réservé se calcule à la main. */
export function corpsCourt(fournisseur: NomFournisseur): Objet {
  const messages = [{ role: "user", content: TEMOIN }]
  if (fournisseur === "google") return { contents: [{ role: "user", parts: [{ text: TEMOIN }] }] }
  if (fournisseur === "openai") return { model: modeleFort("openai"), input: messages, stream: true }
  return { model: modeleFort(fournisseur), messages, stream: true }
}

const ADRESSE_PIXEL = `data:image/png;base64,${PIXEL}`
/** Une image, dans la forme de chaque format. */
export const PIECE_IMAGE: Record<NomFormatEssai, Objet> = {
  anthropic: { type: "image", source: { type: "base64", media_type: "image/png", data: PIXEL } },
  openai: { type: "input_image", image_url: ADRESSE_PIXEL },
  google: { inlineData: { mimeType: "image/png", data: PIXEL } },
  chat: { type: "image_url", image_url: { url: ADRESSE_PIXEL } },
}

/** Un seul message, fait d'images ; chez Google, le modèle est dans le chemin. */
export function demandeImagee(fournisseur: NomFournisseur, modele: string, images: number): OptionsDemande {
  const format = formatDe(fournisseur)
  const pieces = Array.from({ length: images }, () => PIECE_IMAGE[format])
  if (format === "google")
    return {
      corps: { contents: [{ role: "user", parts: pieces }] },
      chemin: `/v1/google/models/${modele}:streamGenerateContent?alt=sse`,
    }
  const messages = [{ role: "user", content: pieces }]
  return { corps: { model: modele, stream: true, ...(format === "openai" ? { input: messages } : { messages }) } }
}

export const CHEMINS: Record<NomFournisseur, string> = {
  anthropic: "/v1/anthropic/messages",
  openai: "/v1/openai/responses",
  google: `/v1/google/models/${modeleFort("google")}:streamGenerateContent?alt=sse`,
  deepseek: "/v1/deepseek/chat/completions",
  qwen: "/v1/qwen/chat/completions",
  openrouter: "/v1/openrouter/chat/completions",
}

export function enteteJeton(fournisseur: NomFournisseur, jeton: string): Record<string, string> {
  if (fournisseur === "anthropic") return { "x-api-key": jeton }
  if (fournisseur === "google") return { "x-goog-api-key": jeton }
  return { authorization: `Bearer ${jeton}` }
}

export type OptionsDemande = {
  corps?: unknown
  brut?: BodyInit
  jeton?: string | null
  chemin?: string
  methode?: string
  entetes?: Record<string, string>
  signal?: AbortSignal
}

export function demande(fournisseur: NomFournisseur, options: OptionsDemande = {}): Request {
  const jeton = options.jeton === undefined ? JETON : options.jeton
  const methode = options.methode ?? "POST"
  return new Request(`http://passerelle.invalid${options.chemin ?? CHEMINS[fournisseur]}`, {
    method: methode,
    headers: {
      "content-type": "application/json",
      ...(jeton === null ? {} : enteteJeton(fournisseur, jeton)),
      ...options.entetes,
    },
    ...(methode === "POST" ? { body: options.brut ?? JSON.stringify(options.corps ?? corpsAgent(fournisseur)) } : {}),
    ...(options.signal ? { signal: options.signal } : {}),
  })
}

// --- Faux amont -------------------------------------------------------------------------------

const sse = (donnees: unknown, evenement?: string) =>
  `${evenement ? `event: ${evenement}\n` : ""}data: ${JSON.stringify(donnees)}\n\n`

/** 100 jetons d'entrée, 40 lus du cache, 20 écrits, 30 de sortie : dans la forme de chaque fournisseur. */
export const USAGE_ATTENDU: Record<NomFormatEssai, Usage> = {
  anthropic: { entree: 100, cacheLecture: 40, cacheEcriture: 15, cacheEcritureLongue: 5, sortie: 30 },
  openai: { entree: 100, cacheLecture: 40, cacheEcriture: 20, cacheEcritureLongue: 0, sortie: 30 },
  google: { entree: 100, cacheLecture: 40, cacheEcriture: 0, cacheEcritureLongue: 0, sortie: 30 },
  chat: { entree: 100, cacheLecture: 40, cacheEcriture: 20, cacheEcritureLongue: 0, sortie: 30 },
}

const USAGE_ANTHROPIC = {
  input_tokens: 100,
  cache_read_input_tokens: 40,
  cache_creation_input_tokens: 20,
  cache_creation: { ephemeral_5m_input_tokens: 15, ephemeral_1h_input_tokens: 5 },
}
const USAGE_OPENAI = {
  input_tokens: 160,
  input_tokens_details: { cached_tokens: 40, cache_write_tokens: 20 },
  output_tokens: 30,
  output_tokens_details: { reasoning_tokens: 12 },
}
const USAGE_GOOGLE = { promptTokenCount: 140, cachedContentTokenCount: 40, candidatesTokenCount: 18, thoughtsTokenCount: 12 }
const USAGE_CHAT = {
  prompt_tokens: 160,
  completion_tokens: 30,
  prompt_tokens_details: { cached_tokens: 40, cache_creation_input_tokens: 20 },
}

/** Le flux complet de chaque format. Le dernier élément utile porte l'usage final. */
export const FLUX: Record<NomFormatEssai, string[]> = {
  anthropic: [
    sse(
      { type: "message_start", message: { id: "m", role: "assistant", usage: { ...USAGE_ANTHROPIC, output_tokens: 1 } } },
      "message_start",
    ),
    sse(
      { type: "content_block_delta", index: 0, delta: { type: "text_delta", text: `é${TEMOIN_REPONSE}` } },
      "content_block_delta",
    ),
    sse(
      { type: "message_delta", delta: { stop_reason: "end_turn", stop_sequence: null }, usage: { output_tokens: 30 } },
      "message_delta",
    ),
    sse({ type: "message_stop" }, "message_stop"),
  ],
  openai: [
    sse({ type: "response.created", response: { id: "r", usage: null } }, "response.created"),
    sse({ type: "response.output_text.delta", item_id: "i", delta: `é${TEMOIN_REPONSE}` }, "response.output_text.delta"),
    sse({ type: "response.completed", response: { id: "r", usage: USAGE_OPENAI } }, "response.completed"),
  ],
  google: [
    sse({
      candidates: [{ content: { role: "model", parts: [{ text: `é${TEMOIN_REPONSE}` }] } }],
      usageMetadata: { promptTokenCount: 140, candidatesTokenCount: 2 },
    }),
    sse({
      candidates: [{ content: { role: "model", parts: [{ text: "" }] }, finishReason: "STOP" }],
      usageMetadata: USAGE_GOOGLE,
    }),
  ],
  chat: [
    sse({ id: "c", choices: [{ index: 0, delta: { content: `é${TEMOIN_REPONSE}` }, finish_reason: null }], usage: null }),
    sse({ id: "c", choices: [{ index: 0, delta: {}, finish_reason: "stop" }], usage: null }),
    sse({ id: "c", choices: [], usage: USAGE_CHAT }),
    "data: [DONE]\n\n",
  ],
}

/** La même réponse sans flux. */
export const JSON_COMPLET: Record<NomFormatEssai, Objet> = {
  anthropic: {
    type: "message",
    content: [{ type: "text", text: TEMOIN_REPONSE }],
    stop_reason: "end_turn",
    usage: { ...USAGE_ANTHROPIC, output_tokens: 30 },
  },
  openai: { object: "response", status: "completed", output: [], usage: USAGE_OPENAI },
  google: {
    candidates: [{ content: { parts: [{ text: TEMOIN_REPONSE }] }, finishReason: "STOP" }],
    usageMetadata: USAGE_GOOGLE,
  },
  chat: { choices: [{ message: { content: TEMOIN_REPONSE }, finish_reason: "stop" }], usage: USAGE_CHAT },
}

/** Rang, dans FLUX, du premier morceau qui porte l'usage final. */
export const RANG_USAGE_FINAL: Record<NomFormatEssai, number> = { anthropic: 2, openai: 2, google: 1, chat: 2 }

const ENCODEUR = new TextEncoder()
export const octets = (texte: string) => ENCODEUR.encode(texte)

/** Flux d'octets : les morceaux un par un, puis la fin, ou une coupure. */
export function fluxOctets(morceaux: (string | Uint8Array)[], coupure = false): ReadableStream<Uint8Array> {
  let rang = 0
  return new ReadableStream<Uint8Array>({
    pull(controleur) {
      const morceau = morceaux[rang]
      rang += 1
      if (morceau !== undefined) return controleur.enqueue(typeof morceau === "string" ? octets(morceau) : morceau)
      if (coupure) return controleur.error(new Error("connexion perdue"))
      controleur.close()
    },
  })
}

export const reponseFlux = (corps: ReadableStream<Uint8Array>, entetes: Record<string, string> = {}) =>
  new Response(corps, { status: 200, headers: { "content-type": "text/event-stream", ...entetes } })

export const reponseJson = (statut: number, corps: unknown, entetes: Record<string, string> = {}) =>
  new Response(JSON.stringify(corps), { status: statut, headers: { "content-type": "application/json", ...entetes } })

export type Appel = { adresse: string; entetes: Headers; corps: Objet; brut: string; options: RequestInit }
/** L'appel reçu par l'amont ; l'essai échoue ici s'il n'a rien reçu. */
export function recu(appels: Appel[], rang = 0): Appel {
  expect(appels.length).toBeGreaterThan(rang)
  return appels[rang]!
}
export type Amont = (appel: Appel) => Response | Promise<Response>

export const amontNormal =
  (fournisseur: NomFournisseur): Amont =>
  () =>
    reponseFlux(fluxOctets(FLUX[formatDe(fournisseur)]))

// --- Banc -------------------------------------------------------------------------------------

export type OptionsBanc = {
  plafonds?: Plafonds
  /** Comptes au-delà de COMPTE : jeton -> identifiant. */
  comptes?: Record<string, string>
  table?: readonly Modele[]
  horloge?: () => Date
  sansCle?: NomFournisseur
  /** Demandes à la fois par compte ; sans effet si absent. */
  simultanees?: number
  /** Limite et places de la complétion, à part de celles de l'agent ; sans effet si absent. */
  completion?: Enveloppe
  dureeMaxMs?: number
  /** Fournisseurs ouverts ; par défaut, ceux du service. */
  ouverts?: NomFournisseur[]
  /** Garde fermés les fournisseurs et les modèles que le code ferme ; sinon le banc les ouvre tous. */
  fermeturesDuCode?: boolean
  magasin?: (magasin: Magasin) => Magasin
  connexion?: Connexion
  /** Banc public : le coût écrit par le fournisseur règle la demande. */
  coutEcritFaitFoi?: boolean
}

export async function creerBanc(amont: Amont, options: OptionsBanc = {}) {
  const appels: Appel[] = []
  const journal: EntreeJournal[] = []
  const memoire = creerMagasinMemoire([
    [await empreinteDe(JETON), { id: COMPTE, revoque: false }],
    [await empreinteDe(JETON_REVOQUE), { id: "compte-revoque", revoque: true }],
    ...(await Promise.all(
      Object.entries(options.comptes ?? {}).map(
        async ([jeton, id]) => [await empreinteDe(jeton), { id, revoque: false }] as [string, { id: string; revoque: boolean }],
      ),
    )),
  ])
  const magasin = options.magasin ? options.magasin(memoire) : memoire
  const table = options.table ?? TABLE_ESSAI
  const reglage = (fournisseur: NomFournisseur) => ({
    adresse: `https://amont-${fournisseur}.invalid/base`,
    ...(options.sansCle === fournisseur ? {} : { cle: cleServeur(fournisseur) }),
  })
  const passerelle = creerPasserelle({
    reglages: {
      fournisseurs: {
        anthropic: reglage("anthropic"),
        openai: reglage("openai"),
        google: reglage("google"),
        deepseek: reglage("deepseek"),
        qwen: reglage("qwen"),
        openrouter: reglage("openrouter"),
      },
      plafonds: options.plafonds ?? { global: 1000 * DOLLAR, compte: 1000 * DOLLAR },
      simultanees: options.simultanees ?? 1000,
      completion: options.completion ?? { plafond: 1000 * DOLLAR, simultanees: 1000 },
    },
    ...(options.fermeturesDuCode ? {} : { ouverts: options.ouverts ?? FOURNISSEURS }),
    ...(options.dureeMaxMs === undefined ? {} : { dureeMaxMs: options.dureeMaxMs }),
    ...(options.connexion ? { connexion: options.connexion } : {}),
    ...(options.coutEcritFaitFoi ? { coutEcritFaitFoi: true } : {}),
    magasin,
    journal: (entree) => journal.push(entree),
    table: options.fermeturesDuCode ? table : table.map((modele) => ({ sortieBornee: "ouvert par le banc", ...modele })),
    horloge: options.horloge ?? (() => new Date("2026-12-23T12:00:00Z")),
    appeler: async (adresse, init) => {
      const brut = String(init.body)
      const appel = { adresse, entetes: new Headers(init.headers), corps: JSON.parse(brut) as Objet, brut, options: init }
      appels.push(appel)
      return amont(appel)
    },
  })
  return { passerelle, magasin, appels, journal }
}

export const JOUR = "2026-12-23"

/** Ce que rend `GET /v1/modeles`. */
export async function lireListe(passerelle: (requete: Request) => Promise<Response>): Promise<ModeleAnnonce[]> {
  const reponse = await passerelle(demande("openai", { methode: "GET", chemin: "/v1/modeles" }))
  expect(reponse.status).toBe(200)
  return ((await reponse.json()) as { modeles: ModeleAnnonce[] }).modeles
}

/** Jetons réservés pour une demande courte, sans image ni outil : ses octets, 2 000 jetons, 16 par message et pièce. */
export function jetonsReserves({ brut, corps }: Appel, octetsParJeton = 1): number {
  const messages = (corps.messages ?? corps.input ?? corps.contents) as Objet[]
  const pieces = messages.flatMap(({ content, parts }) => parts ?? (Array.isArray(content) ? content : []))
  return Math.ceil(octets(brut).length / octetsParJeton) + 2000 + 16 * (messages.length + pieces.length)
}

/** Montant réservé pour cette demande, au premier palier. */
export function montantReserve(appel: Appel, sortie = SORTIE_MAX): number {
  return jetonsReserves(appel) * 2000 + sortie * 10_000
}

/** Ce que le compte porte tant que cette demande est en route, au premier palier : le texte à deux octets par jeton. */
export function estimationReservee(appel: Appel, sortie = SORTIE_MAX): number {
  return jetonsReserves(appel, 2) * 2000 + sortie * 10_000
}

/** Une dépense déjà réglée, avant ce que l'essai observe. */
export async function depenser(magasin: Magasin, cout: number, compte = COMPTE): Promise<void> {
  const reservation = {
    compte,
    emploi: "agent" as const,
    jour: JOUR,
    fournisseur: "openai" as const,
    modele: "m",
    montant: cout,
    estimation: cout,
    plafonds: { global: 1000 * DOLLAR, compte: 1000 * DOLLAR },
    simultanees: 1,
    instant: 0,
    echeance: 1,
  }
  const accord = await magasin.reserver(reservation)
  if (!accord.accordee) throw new Error("dépense d'avance refusée")
  await magasin.regler(accord.id, { usage: USAGE_ATTENDU.openai, cout, interrompue: false })
}

/** Coût, au premier palier de TABLE_ESSAI. */
export function coutDe(usage: Usage): number {
  return Math.round(
    usage.entree * 1000 +
      usage.cacheLecture * 100 +
      usage.cacheEcriture * 2000 +
      usage.cacheEcritureLongue * 4000 +
      usage.sortie * 10_000,
  )
}
