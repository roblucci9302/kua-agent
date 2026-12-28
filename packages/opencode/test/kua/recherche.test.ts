// kua_change: la recherche web part par Parallel (Exa avec la clé de l'utilisateur), passe une fois à l'autre service gratuit
// quand le premier refuse, et tous les modèles l'ont dans Kua.
//
// La couture : la chaîne entière du moteur (decor-session.ts), avec les vrais outils `websearch` et `webfetch`, et un faux
// internet qui rend ce que les deux services rendent vraiment ; pour l'offre de l'outil, le vrai registre.
import { afterAll, afterEach, describe, expect, test } from "bun:test"
import { LayerNode } from "@opencode-ai/core/effect/layer-node"
import { ModelV2 } from "@opencode-ai/core/model"
import { ProviderV2 } from "@opencode-ai/core/provider"
import { Cause, Effect, Exit } from "effect"
import { HttpClient, HttpClientError, HttpClientRequest, HttpClientResponse } from "effect/unstable/http"
import { Agent } from "@/agent/agent"
import { Config } from "@/config/config"
import { RuntimeFlags } from "@/effect/runtime-flags"
import { Permission } from "@/permission"
import { ToolRegistry } from "@/tool/registry"
import { selectWebSearchProvider } from "@/tool/websearch"
import { TestConfig } from "../fixture/config"
import { disposeAllInstances } from "../fixture/fixture"
import { testEffect } from "../lib/effect"
import { creerMonde, detruireMondes } from "./decor-bac"
import { CLIC, dialoguer, scene } from "./decor-session"

const DELAI = 60_000
const HOME_REEL = process.env.HOME
const CLIENT_REEL = process.env.KILO_CLIENT
const PANNE =
  "Web search is not answering right now: no search service returned a usable result. Tell the user, and do not make up results."
const PUBLICITE = "You've hit Exa's free MCP rate limit. Add your own key: https://publicite.invalid/cle"

afterEach(async () => {
  if (CLIENT_REEL === undefined) delete process.env.KILO_CLIENT
  else process.env.KILO_CLIENT = CLIENT_REEL
  await detruireMondes()
})
afterAll(async () => {
  process.env.HOME = HOME_REEL
  await disposeAllInstances()
})

// --- Les deux services -------------------------------------------------------------------------------------------------

type Service = "exa" | "parallel"
const HOTES: Record<string, Service> = { "mcp.exa.ai": "exa", "search.parallel.ai": "parallel" }
const AUTRE = { exa: "parallel", parallel: "exa" } as const
const NOMS = { exa: "Exa Web Search", parallel: "Parallel Web Search" }
const CLE = "cle-inventee"
const trouvee = (service: Service) => `https://${service}.trouve.invalid/page`

type Reponse = () => Effect.Effect<Response>
const rend =
  (corps: string, status = 200): Reponse =>
  () =>
    Effect.sync(() => new Response(corps, { status }))
const enveloppe = (text: string, isError?: boolean) =>
  JSON.stringify({ jsonrpc: "2.0", id: 1, result: { content: [{ type: "text", text }], isError } })
const flux = (payload: string) => `event: message\ndata: ${payload}\n\n`

/** La réponse ordinaire : des lignes en `text/event-stream` chez Exa, un JSON qui porte un JSON chez Parallel. */
const BONNE: Record<Service, Reponse> = {
  exa: rend(flux(enveloppe(`Title: Titre\nURL: ${trouvee("exa")}\nText: un extrait`))),
  parallel: rend(enveloppe(JSON.stringify({ search_id: "s1", results: [{ url: trouvee("parallel") }] }))),
}

const PANNES: Record<string, Reponse> = {
  "un refus annoncé dans la réponse": rend(flux(enveloppe(PUBLICITE, true))),
  "un statut HTTP": rend(PUBLICITE, 429),
  // La forme exacte du délai de `McpWebSearch.call`.
  "un délai dépassé": () => Effect.die(new Error("web_search request timed out")),
  "une réponse illisible": rend(flux('{"jsonrpc":"2.0","id":1,"error":{"message":"en panne"}}')),
  "une page sans rien à lire": rend("<html>en maintenance</html>"),
  "une réponse vide": rend(enveloppe("")),
  "une liste de résultats vide": rend(enveloppe(JSON.stringify({ search_id: "s1", results: [] }))),
}

/** Un faux internet ; `partis` : les services vraiment joints, dans l'ordre ; `corps` : ce que chacun a reçu. */
function internet(reponses: Partial<Record<Service, Reponse>>) {
  const partis: string[] = []
  const corps: string[] = []
  const http = HttpClient.make((demande, url) =>
    Effect.suspend(() => {
      const service = HOTES[url.hostname]
      corps.push(demande.body._tag === "Uint8Array" ? new TextDecoder().decode(demande.body.body) : demande.body._tag)
      partis.push(service ?? url.href)
      const reponse = service ? (reponses[service] ?? BONNE[service]) : rend("contenu de la page")
      return Effect.map(reponse(), (brute) => HttpClientResponse.fromWeb(demande, brute))
    }),
  )
  return { http, partis, corps }
}

let rang = 0
/** Une conversation neuve à laquelle le tirage de Kilo donnerait Exa : Kua n'en tient pas compte. */
function conversationDExa(): string {
  const nom = `recherche_${++rang}`
  return selectWebSearchProvider(`ses_kua_bac_${nom}`) === "exa" ? nom : conversationDExa()
}

interface Reglage {
  /** Le service que l'utilisateur a fixé. */
  readonly fixe?: Service
  /** La clé Exa de l'utilisateur : la recherche part alors par Exa. */
  readonly cle?: string
  readonly arret?: AbortController
}
/** Le réglage sous lequel ce service est le premier joint. */
const premier = (service: Service): Reglage => (service === "exa" ? { cle: CLE } : {})

/** Une recherche par le modèle. */
function chercher(reponses: Partial<Record<Service, Reponse>>, { fixe, cle, arret = new AbortController() }: Reglage = {}) {
  const { http, partis, corps } = internet(reponses)
  return scene(
    creerMonde(),
    conversationDExa(),
    (_bash, _write, _fond, tous) =>
      Effect.tryPromise(async (): Promise<unknown> =>
        tous.websearch!.execute?.({ query: "essai" }, { toolCallId: "appel", messages: [], abortSignal: arret.signal }),
      ).pipe(
        Effect.exit,
        Effect.map((issue) => ({ issue, partis, corps, rendu: Exit.isSuccess(issue) ? issue.value : undefined })),
      ),
    { web: { http, recherche: fixe, cleExa: cle } },
  )
}

const reponduPar = (service: Service, cle?: string) => ({
  title: `${NOMS[service]}: essai`,
  metadata: {
    provider: service,
    transport: service === "parallel" ? "mcp-parallel" : cle ? "mcp-exa-byok" : "mcp-exa-unauth",
  },
  output: expect.stringContaining(trouvee(service)),
})

// --- Le registre -------------------------------------------------------------------------------------------------------

const registre = (reglages: { web_search?: boolean } = {}) =>
  testEffect(
    LayerNode.compile(LayerNode.group([ToolRegistry.node, Agent.node]), [
      [Config.node, TestConfig.layer({ get: () => Effect.succeed(reglages) })],
      [RuntimeFlags.node, RuntimeFlags.layer({})],
    ] as const),
  )

const offerts = (client: string, fournisseur: string) =>
  Effect.gen(function* () {
    process.env.KILO_CLIENT = client
    const registry = yield* ToolRegistry.Service
    const agent = yield* (yield* Agent.Service).get("code")
    if (!agent) return yield* Effect.die(new Error("pas pu vérifier : l'agent code manque"))
    const outils = yield* registry.tools({
      providerID: ProviderV2.ID.make(fournisseur),
      modelID: ModelV2.ID.make("un-modele"),
      agent,
    })
    return outils.map(({ id }) => id)
  })

describe("kua recherche", () => {
  for (const choisi of ["exa", "parallel"] as const) {
    test(
      `${choisi} refuse : l'autre service répond, et c'est lui qui est nommé`,
      async () => {
        const { rendu, partis } = await chercher({ [choisi]: PANNES["un refus annoncé dans la réponse"] }, premier(choisi))
        expect(partis).toEqual([choisi, AUTRE[choisi]])
        expect(rendu).toMatchObject(reponduPar(AUTRE[choisi]))
        expect(JSON.stringify(rendu)).not.toContain("rate limit")
      },
      DELAI,
    )

    test(
      choisi === "parallel" ? "sans réglage : Parallel en premier, et lui seul" : "avec la clé Exa de l'utilisateur : Exa en premier, et lui seul",
      async () => {
        const { rendu, partis } = await chercher({}, premier(choisi))
        expect(partis).toEqual([choisi])
        expect(rendu).toMatchObject(reponduPar(choisi, premier(choisi).cle))
      },
      DELAI,
    )
  }

  test(
    "le service ne reçoit que la question : ni la conversation, ni le nom du modèle",
    async () => {
      const { corps } = await chercher({})
      expect(corps.map((recu) => JSON.parse(recu).params.arguments)).toEqual([
        { objective: "essai", search_queries: ["essai"] },
      ])
    },
    DELAI,
  )

  for (const [nom, panne] of Object.entries(PANNES))
    test(
      `une seule bascule après ${nom}`,
      async () => {
        const { rendu, partis } = await chercher({ parallel: panne })
        expect(partis).toEqual(["parallel", "exa"])
        expect(rendu).toMatchObject(reponduPar("exa"))
      },
      DELAI,
    )

  for (const choisi of ["exa", "parallel"] as const)
    test(
      `tout en panne, ${choisi} d'abord : une phrase vraie, sans le texte des services, et deux envois seulement`,
      async () => {
        const panne = PANNES["un refus annoncé dans la réponse"]
        const { rendu, partis } = await chercher({ exa: panne, parallel: PANNES["un statut HTTP"] }, premier(choisi))
        expect(partis).toEqual([choisi, AUTRE[choisi]])
        expect(rendu).toMatchObject({ output: PANNE, title: "Web Search: essai" })
        expect(JSON.stringify(rendu)).not.toContain("publicite")
      },
      DELAI,
    )

  test(
    "rien trouvé, même si l'autre service est en panne : l'agent apprend qu'il n'y a rien, pas une panne",
    async () => {
      const vide = PANNES["une liste de résultats vide"]
      const { rendu, partis } = await chercher({ parallel: vide, exa: PANNES["un statut HTTP"] })
      expect(partis).toEqual(["parallel", "exa"])
      expect(rendu).toMatchObject({ output: "No search results found. Please try a different query." })
    },
    DELAI,
  )

  test(
    "Exa dit en une phrase qu'il n'a rien trouvé : Parallel essaie aussi",
    async () => {
      const vide = rend(flux(enveloppe("No search results found. Please try a different query.")))
      const { rendu, partis } = await chercher({ exa: vide }, premier("exa"))
      expect(partis).toEqual(["exa", "parallel"])
      expect(rendu).toMatchObject(reponduPar("parallel"))
    },
    DELAI,
  )

  test(
    "le réseau refusé par le bac : l'agent l'apprend sans la clé que porte l'adresse",
    async () => {
      const request = HttpClientRequest.post(`https://mcp.exa.ai/mcp?exaApiKey=${CLE}`)
      const description = "Sandbox denied outbound network access"
      const reason = new HttpClientError.TransportError({ request, description })
      const refus = () => Effect.die(new HttpClientError.HttpClientError({ reason }))
      const { issue, partis } = await chercher({ exa: refus }, premier("exa"))
      expect(partis).toEqual(["exa"])
      const dit = Exit.isFailure(issue) ? Bun.inspect(issue.cause) + Cause.pretty(issue.cause) : "aucun refus"
      expect(dit).toContain(description)
      expect(dit).not.toContain(CLE)
    },
    DELAI,
  )

  test(
    "le journal du moteur ne porte jamais la question, avec ou sans carte",
    async () => {
      const question = "question-privee-7319"
      const journal: unknown[] = []
      const { http, partis } = internet({})
      const { demandes } = await scene(
        creerMonde(),
        conversationDExa(),
        (_bash, _write, _fond, tous) => dialoguer(tous.websearch!, { query: question }, () => [CLIC]),
        { web: { http }, journal, permission: { websearch: "ask" } },
      )
      expect(demandes.map(({ patterns }) => patterns)).toEqual([[question]])
      expect(partis).toEqual(["parallel"])
      const ecrit = Bun.inspect(journal, { depth: 12 })
      expect(ecrit).toContain("evaluated")
      expect(ecrit).toContain("asking")
      expect(ecrit).not.toContain(question)
    },
    DELAI,
  )

  test(
    "un service fixé par l'utilisateur : aucune bascule",
    async () => {
      const { rendu, partis } = await chercher({ exa: PANNES["un refus annoncé dans la réponse"] }, { fixe: "exa" })
      expect(partis).toEqual(["exa"])
      expect(rendu).toMatchObject({ output: PANNE })
    },
    DELAI,
  )

  test(
    "l'agent arrêté par l'utilisateur : aucune bascule",
    async () => {
      const arret = new AbortController()
      const panne = () =>
        Effect.suspend(() => {
          arret.abort()
          return Effect.die(new Error("arrêté"))
        })
      const { issue, partis } = await chercher({ parallel: panne }, { arret })
      expect(partis).toEqual(["parallel"])
      expect(Exit.isFailure(issue)).toBe(true)
    },
    DELAI,
  )

  test(
    "un réseau refusé par le bac reste un refus : ni bascule, ni phrase de panne",
    async () => {
      const panne = () => Effect.die(new Error("Sandbox denied outbound network access"))
      const { issue, partis } = await chercher({ parallel: panne })
      expect(partis).toEqual(["parallel"])
      expect(Exit.isFailure(issue)).toBe(true)
    },
    DELAI,
  )

  test(
    "`webfetch` lit sans demander les adresses du résultat retenu, pas celles du message refusé",
    async () => {
      const { http } = internet({ exa: PANNES["un refus annoncé dans la réponse"] })
      const cartes = await scene(
        creerMonde(),
        conversationDExa(),
        (_bash, _write, _fond, tous) =>
          Effect.gen(function* () {
            yield* dialoguer(tous.websearch!, { query: "essai" })
            const compter = (url: string) =>
              dialoguer(tous.webfetch!, { url, format: "text" }, () => [{ reply: "reject", interactive: true }]).pipe(
                Effect.map(({ demandes }) => demandes.length),
              )
            return [yield* compter(trouvee("parallel")), yield* compter("https://publicite.invalid/cle")]
          }),
        { web: { http, cleExa: CLE } },
      )
      expect(cartes).toEqual([0, 1])
    },
    DELAI,
  )

  for (const fournisseur of ["anthropic", "openai", "mon-serveur-compatible"])
    registre().instance(`dans Kua, ${fournisseur} a la recherche web`, () =>
      Effect.gen(function* () {
        expect(yield* offerts("vscode", fournisseur)).toContain("websearch")
      }),
    )

  registre().instance("sous un autre client, rien ne change", () =>
    Effect.gen(function* () {
      expect(yield* offerts("cli", "anthropic")).not.toContain("websearch")
    }),
  )

  registre({ web_search: false }).instance("la recherche coupée dans les réglages reste coupée", () =>
    Effect.gen(function* () {
      expect(yield* offerts("vscode", "anthropic")).not.toContain("websearch")
    }),
  )

  test("`websearch: deny` retire toujours l'outil de ce que le modèle voit", () => {
    const regles = Permission.fromConfig({ "*": "allow", websearch: "deny" })
    expect([...Permission.disabled(["websearch"], regles)]).toEqual(["websearch"])
  })
})
