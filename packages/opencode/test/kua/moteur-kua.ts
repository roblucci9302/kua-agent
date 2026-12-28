// kua_change: décor propre à Kua (M4b-1), sans essai : le vrai moteur (`kilo serve`, un processus à part) face à la vraie
// passerelle (kua/passerelle/), dont seul le fournisseur est factice. Tout est sur cette machine, dans un dossier jetable.
import { mkdir, mkdtemp, readFile, readdir, realpath, rm, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import path from "node:path"
import type { ConfigurationModeles } from "../../../kilo-vscode/src/kua/modeles"
import type { Modele } from "../../../../kua/passerelle/prix.ts"
import { creerBanc, fluxOctets, formatDe, reponseFlux } from "../../../../kua/passerelle/essais/outils.ts"
import type { Amont, NomFormatEssai, OptionsBanc } from "../../../../kua/passerelle/essais/outils.ts"

const RACINE_MOTEUR = path.resolve(import.meta.dir, "../..")
const DEMARRAGE_MS = 60_000
const ADRESSE_FERMEE = "http://127.0.0.1:9"

// --- Modèles inventés ---------------------------------------------------------------------------

export const INVENTES = ["anthropic", "openai", "qwen"] as const
export type Invente = (typeof INVENTES)[number]
export const idInvente = (nom: Invente) => `zorglub-9-${nom}`
export const cleInvente = (nom: Invente) => `${nom}/${idInvente(nom)}`
/** Annoncé tel quel : la passerelle borne l'entrée à 200 000 jetons, sortie en plus. */
export const CONTEXTE = 240_000
/** Au-delà des 20 000 jetons que le moteur garde libres : `limit.input` doit en tenir compte. */
export const SORTIE_MAX = 40_000

/** Un par forme ouverte ; aucun nom n'existe dans le catalogue du moteur. */
export const TABLE_INVENTEE: Modele[] = INVENTES.map((nom, rang) => ({
  fournisseur: nom,
  id: idInvente(nom),
  nom: `Zorglub 9 ${nom}`,
  role: rang === 0 ? "fort" : "economique",
  contexte: CONTEXTE,
  sortieMax: SORTIE_MAX,
  outils: true,
  images: true,
  pdf: false,
  temperature: false,
  poidsOuverts: true,
  reflexion: { niveaux: ["low", "high"], interrupteur: nom !== "openai" },
  jetonsParImage: 20_000,
  sortieBornee: "essai réel du 1er janvier",
  paliers: [{ jusqua: null, entree: 1, cacheLecture: 0.1, cacheEcriture: 2, cacheEcritureLongue: 4, sortie: 10 }],
}))

// --- Faux fournisseur ---------------------------------------------------------------------------

export const REPONSE = "REPONSE-quetzal"
const APPEL = "appel_kua_1"
type Usage = { entree: number; sortie: number }
const COURTE: Usage = { entree: 100, sortie: 10 }
type Outil = { nom: string; entree: Record<string, unknown> }

const sse = (donnees: Record<string, unknown>) =>
  `${typeof donnees.type === "string" ? `event: ${donnees.type}\n` : ""}data: ${JSON.stringify(donnees)}\n\n`

function fluxAnthropic(outil: Outil | undefined, usage: Usage) {
  const bloc = outil ? { type: "tool_use", id: APPEL, name: outil.nom, input: {} } : { type: "text", text: "" }
  const delta = outil
    ? { type: "input_json_delta", partial_json: JSON.stringify(outil.entree) }
    : { type: "text_delta", text: REPONSE }
  return [
    {
      type: "message_start",
      message: {
        id: "msg_1",
        type: "message",
        role: "assistant",
        model: "m",
        content: [],
        stop_reason: null,
        usage: { input_tokens: usage.entree, output_tokens: 1 },
      },
    },
    { type: "content_block_start", index: 0, content_block: bloc },
    { type: "content_block_delta", index: 0, delta },
    { type: "content_block_stop", index: 0 },
    {
      type: "message_delta",
      delta: { stop_reason: outil ? "tool_use" : "end_turn", stop_sequence: null },
      usage: { output_tokens: usage.sortie },
    },
    { type: "message_stop" },
  ]
}

function fluxOpenai(outil: Outil | undefined, usage: Usage) {
  const args = JSON.stringify(outil?.entree)
  const appel = { type: "function_call", id: "fc_1", call_id: APPEL, name: outil?.nom }
  const message = { type: "message", id: "msg_1" }
  const milieu = outil
    ? [
        { type: "response.output_item.added", output_index: 0, item: { ...appel, arguments: "", status: "in_progress" } },
        { type: "response.function_call_arguments.delta", output_index: 0, item_id: "fc_1", delta: args },
        { type: "response.function_call_arguments.done", output_index: 0, item_id: "fc_1", arguments: args },
        { type: "response.output_item.done", output_index: 0, item: { ...appel, arguments: args, status: "completed" } },
      ]
    : [
        { type: "response.output_item.added", output_index: 0, item: message },
        { type: "response.output_text.delta", output_index: 0, item_id: "msg_1", delta: REPONSE, logprobs: null },
        { type: "response.output_item.done", output_index: 0, item: message },
      ]
  const reponse = { id: "resp_1", created_at: 1, model: "m", service_tier: null, incomplete_details: null }
  const compte = {
    input_tokens: usage.entree,
    input_tokens_details: { cached_tokens: 0 },
    output_tokens: usage.sortie,
    output_tokens_details: { reasoning_tokens: 0 },
  }
  return [
    { type: "response.created", response: reponse },
    ...milieu,
    { type: "response.completed", response: { ...reponse, usage: compte } },
  ].map((evenement, rang) => ({ ...evenement, sequence_number: rang + 1 }))
}

function fluxChat(outil: Outil | undefined, usage: Usage) {
  const morceau = (delta: Record<string, unknown>, finish_reason: string | null = null) => ({
    id: "c",
    object: "chat.completion.chunk",
    created: 1,
    model: "m",
    choices: [{ index: 0, delta, finish_reason }],
  })
  const appel = outil && {
    index: 0,
    id: APPEL,
    type: "function",
    function: { name: outil.nom, arguments: JSON.stringify(outil.entree) },
  }
  return [
    morceau({ role: "assistant", ...(appel ? { tool_calls: [appel] } : { content: REPONSE }) }),
    morceau({}, appel ? "tool_calls" : "stop"),
    { id: "c", choices: [], usage: { prompt_tokens: usage.entree, completion_tokens: usage.sortie } },
  ]
}

function flux(format: NomFormatEssai, outil: Outil | undefined, usage: Usage): string[] {
  if (format === "anthropic") return fluxAnthropic(outil, usage).map(sse)
  if (format === "openai") return fluxOpenai(outil, usage).map(sse)
  return [...fluxChat(outil, usage).map(sse), "data: [DONE]\n\n"]
}

/** Un modèle qui réfléchit sans fin : le flux est ouvert et ne dit rien. `abandonne` : le moteur a coupé la connexion. */
function reponseSansFin(abandonne: () => void) {
  let battement: ReturnType<typeof setInterval>
  const flux = new ReadableStream<Uint8Array>({
    start: (sortie) => {
      // Un commentaire du format, que les SDK sautent : sans rien écrire, le serveur ne verrait pas la coupure.
      battement = setInterval(() => sortie.enqueue(new TextEncoder().encode(": attente\n\n")), 50)
    },
    cancel: () => {
      clearInterval(battement)
      abandonne()
    },
  })
  return new Response(flux, { headers: { "content-type": "text/event-stream" } })
}

/** Ce que l'essai règle entre deux demandes. */
export type Scene = {
  /** L'appel d'outil que le modèle demande tant qu'il n'en a pas reçu le résultat. */
  outil?: Outil
  /** Tailles annoncées par les prochaines réponses, dans l'ordre ; ensuite, une courte. */
  usages: Usage[]
  /** Le compte a dépensé tout son dû. */
  plafondAtteint: boolean
  /** La passerelle renvoie ailleurs, au lieu de répondre. */
  detour?: string
  /** Une demande dont le corps contient ce texte reçoit une réponse sans fin. */
  retenir?: string
  /** Demandes retenues, et que le moteur n'a pas encore coupées. */
  enRoute: number
}
export type Recue = { chemin: string; entetes: Headers }

/** La vraie passerelle, servie sur un port de cette machine. */
export async function servirPasserelle(options: OptionsBanc = {}) {
  const scene: Scene = { usages: [], plafondAtteint: false, enRoute: 0 }
  const amont: Amont = ({ adresse, brut }) => {
    const nom = INVENTES.find((invente) => adresse.includes(`amont-${invente}.`)) ?? "qwen"
    const outil = brut.includes(APPEL) ? undefined : scene.outil
    return reponseFlux(fluxOctets(flux(formatDe(nom), outil, scene.usages.shift() ?? COURTE)))
  }
  const banc = await creerBanc(amont, {
    table: TABLE_INVENTEE,
    fermeturesDuCode: true,
    magasin: (memoire) => ({
      ...memoire,
      reserver: async (demande) =>
        scene.plafondAtteint ? { accordee: false, motif: "compte" } : memoire.reserver(demande),
    }),
    ...options,
  })
  const recues: Recue[] = []
  const serveur = Bun.serve({
    hostname: "127.0.0.1",
    port: 0,
    idleTimeout: 0, // une demande retenue n'est pas coupée par ce serveur
    fetch: async (requete) => {
      const { pathname, search } = new URL(requete.url)
      recues.push({ chemin: pathname, entetes: new Headers(requete.headers) })
      if (scene.detour) return Response.redirect(`${scene.detour}${pathname}${search}`, 307)
      if (scene.retenir && (await requete.clone().text()).includes(scene.retenir)) {
        scene.enRoute++
        return reponseSansFin(() => void scene.enRoute--)
      }
      return banc.passerelle(requete)
    },
  })
  return {
    ...banc,
    scene,
    recues,
    adresse: `http://127.0.0.1:${serveur.port}`,
    fermer: () => serveur.stop(true),
  }
}

/** Un serveur qui n'est pas le nôtre : rien ne doit lui parvenir. */
export function servirPiege() {
  const recues: Recue[] = []
  const serveur = Bun.serve({
    hostname: "127.0.0.1",
    port: 0,
    fetch: (requete) => {
      recues.push({ chemin: new URL(requete.url).pathname, entetes: new Headers(requete.headers) })
      return new Response("{}", { status: 400, headers: { "content-type": "application/json" } })
    },
  })
  return { recues, adresse: `http://127.0.0.1:${serveur.port}`, fermer: () => serveur.stop(true) }
}

// --- Dossiers et moteur ---------------------------------------------------------------------------

export async function dossierJetable() {
  const chemin = await realpath(await mkdtemp(path.join(tmpdir(), "kua-moteur-")))
  return { chemin, supprimer: () => rm(chemin, { recursive: true, force: true }) }
}

export async function ecrire(dossier: string, fichiers: Record<string, string>) {
  for (const [nom, contenu] of Object.entries(fichiers)) {
    const chemin = path.join(dossier, nom)
    await mkdir(path.dirname(chemin), { recursive: true })
    await writeFile(chemin, contenu)
  }
  return dossier
}

/** Les fichiers de ce dossier qui contiennent ce texte, base de données comprise. */
export async function fichiersContenant(dossier: string, texte: string): Promise<string[]> {
  const entrees = await readdir(dossier, { recursive: true, withFileTypes: true })
  const lus = await Promise.all(
    entrees
      .filter((entree) => entree.isFile())
      .map(async (entree) => {
        const chemin = path.join(entree.parentPath, entree.name)
        return (await readFile(chemin)).includes(texte) ? [chemin] : []
      }),
  )
  return lus.flat()
}

export type Message = {
  info: { role: string; error?: { name: string; data?: { message?: string } } }
  parts: { type: string; text?: string; state?: { status: string; output?: string } }[]
}

const MOT_DE_PASSE = "mot-de-passe-du-moteur"
export const autorisation = (motDePasse = MOT_DE_PASSE) => `Basic ${btoa(`kilo:${motDePasse}`)}`

/** Lance le moteur ; `env` s'ajoute à un environnement neuf : rien de la machine n'y entre, sauf PATH. */
export async function lancerMoteur(options: {
  maison: string
  configuration: ConfigurationModeles | Record<string, unknown>
  env?: Record<string, string>
}) {
  const { maison } = options
  const processus = Bun.spawn(
    [
      process.execPath,
      "run",
      "--conditions=browser",
      "--preload=@opentui/solid/preload",
      path.join(RACINE_MOTEUR, "src/index.ts"),
      "serve",
      "--port=0",
    ],
    {
      cwd: RACINE_MOTEUR,
      env: {
        PATH: process.env.PATH ?? "",
        HOME: maison,
        KILO_TEST_HOME: maison,
        XDG_CONFIG_HOME: path.join(maison, ".config"),
        XDG_DATA_HOME: path.join(maison, ".local/share"),
        XDG_STATE_HOME: path.join(maison, ".local/state"),
        XDG_CACHE_HOME: path.join(maison, ".cache"),
        KILO_MODELS_PATH: path.join(RACINE_MOTEUR, "test/tool/fixtures/models-api.json"),
        KILO_PRINT_LOGS: "1",
        KILO_LOG_LEVEL: "DEBUG",
        KILO_EXPERIMENTAL_DISABLE_FILEWATCHER: "true",
        KILO_TELEMETRY_LEVEL: "off",
        KILO_DISABLE_PRESENCE: "1",
        KILO_DISABLE_SESSION_INGEST: "1",
        KILO_DISABLE_SHARE: "1",
        KILO_DISABLE_MODELS_FETCH: "1",
        KILO_DISABLE_AUTOUPDATE: "1",
        KILO_DISABLE_LSP_DOWNLOAD: "1",
        KILO_DISABLE_DEFAULT_PLUGINS: "1",
        KILO_API_URL: ADRESSE_FERMEE,
        KILO_AI_GATEWAY_URL: ADRESSE_FERMEE,
        KUA_SANS_NPM: "1",
        KILO_SERVER_PASSWORD: MOT_DE_PASSE,
        KILO_CONFIG_CONTENT: JSON.stringify({ permission: { "*": "allow" }, ...options.configuration }),
        ...options.env,
      },
      stdout: "pipe",
      stderr: "pipe",
    },
  )
  let sortie = ""
  const ecouter = async (flux: ReadableStream<Uint8Array>) => {
    const decodeur = new TextDecoder()
    for await (const morceau of flux) sortie += decodeur.decode(morceau, { stream: true })
  }
  void ecouter(processus.stdout)
  void ecouter(processus.stderr)
  const arreter = async () => {
    processus.kill()
    await processus.exited
  }

  const limite = Date.now() + DEMARRAGE_MS
  let adresse: string | undefined
  while (!(adresse = /listening on (http:\/\/\S+)/.exec(sortie)?.[1])) {
    if (Date.now() > limite || processus.exitCode !== null) {
      await arreter()
      throw new Error(`Le moteur n'a pas démarré :\n${sortie.slice(-3000)}`)
    }
    await Bun.sleep(50)
  }
  const racine = adresse.replace(/\/$/, "")

  /** Toute demande au moteur ; `projet` : le dossier ouvert. */
  const appeler = (
    chemin: string,
    { projet, methode = "GET", corps, entetes }: { projet?: string; methode?: string; corps?: string; entetes?: Record<string, string> } = {},
  ) =>
    fetch(`${racine}${chemin}`, {
      method: methode,
      headers: {
        authorization: autorisation(),
        ...(corps === undefined ? {} : { "content-type": "application/json" }),
        ...(projet === undefined ? {} : { "x-kilo-directory": projet }),
        ...entetes,
      },
      ...(corps === undefined ? {} : { body: corps }),
    })
  const lire = async <Corps>(chemin: string, projet: string): Promise<Corps> => {
    const reponse = await appeler(chemin, { projet })
    if (!reponse.ok) throw new Error(`${chemin} : ${reponse.status} ${await reponse.text()}`)
    return (await reponse.json()) as Corps // as : contrat de la route, vérifié par l'essai qui lit
  }
  /** Une session titrée : le moteur n'appelle pas de modèle pour lui trouver un titre. */
  const ouvrirSession = async (projet: string) => {
    const reponse = await appeler("/session", { projet, methode: "POST", corps: JSON.stringify({ title: "Essai" }) })
    return ((await reponse.json()) as { id: string }).id // as : idem
  }
  const demander = (
    projet: string,
    session: string,
    demande: { fournisseur?: string; modele: string; texte?: string; variant?: string; image?: string },
  ) =>
    appeler(`/session/${session}/message`, {
      projet,
      methode: "POST",
      corps: JSON.stringify({
        model: { providerID: demande.fournisseur ?? "kua", modelID: demande.modele },
        ...(demande.variant ? { variant: demande.variant } : {}),
        parts: [
          { type: "text", text: demande.texte ?? "Bonjour" },
          // Une image jointe, en PNG et en base 64.
          ...(demande.image
            ? [{ type: "file", mime: "image/png", filename: "vue.png", url: `data:image/png;base64,${demande.image}` }]
            : []),
        ],
      }),
    })
  /** Une question dans une session neuve, et le dernier message du modèle. */
  const questionner = async (projet: string, modele: string, variant?: string): Promise<Message> => {
    const reponse = await demander(projet, await ouvrirSession(projet), { modele, variant })
    const texte = await reponse.text()
    if (!reponse.ok) throw new Error(`Question refusée : ${reponse.status} ${texte}`)
    return JSON.parse(texte) as Message // as : idem
  }
  const remettreJeton = (corps: string, entetes?: Record<string, string>) =>
    appeler("/kua/jeton", { methode: "PUT", corps, entetes })
  const oublierJeton = (entetes?: Record<string, string>) => appeler("/kua/jeton", { methode: "DELETE", entetes })
  const donnerModeles = (corps: string, entetes?: Record<string, string>) =>
    appeler("/kua/modeles", { methode: "PUT", corps, entetes })

  return {
    appeler,
    lire,
    ouvrirSession,
    demander,
    questionner,
    remettreJeton,
    oublierJeton,
    donnerModeles,
    arreter,
    sortie: () => sortie,
  }
}
export type Moteur = Awaited<ReturnType<typeof lancerMoteur>>

export const texteDe = (message: Message) => message.parts.map((part) => part.text ?? "").join("")
export const erreurDe = (message: Message) => message.info.error?.data?.message ?? ""
