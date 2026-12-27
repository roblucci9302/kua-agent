// Couture : la passerelle ; l'amont factice répond une erreur, on lit ce que l'agent reçoit.
import { describe, expect, test } from "bun:test"
import type { CodeErreur, NomFournisseur, Objet } from "../types.ts"
import {
  FLUX,
  FORMATS,
  FOURNISSEURS,
  JOUR,
  USAGE_ATTENDU,
  amontNormal,
  corpsCourt,
  coutDe,
  creerBanc,
  demande,
  fluxOctets,
  formatDe,
  montantReserve,
  octets,
  reponseFlux,
  reponseJson,
  recu,
} from "./outils.ts"
import type { Amont } from "./outils.ts"

const TEXTE_AMONT = "texte-de-l-amont-org-1234"

const evenementOpenai = (error: Objet) =>
  `event: response.failed\ndata: ${JSON.stringify({ type: "response.failed", sequence_number: 3, response: { error, usage: null } })}`
const evenementChat = (error: unknown) => `data: ${JSON.stringify({ error })}`
const evenementNu = (racine: Objet) => `data: ${JSON.stringify(racine)}`
const evenementAnthropic = (type: string, message = TEXTE_AMONT) =>
  `event: error\ndata: ${JSON.stringify({ type: "error", error: { type, message }, request_id: TEXTE_AMONT })}`
const evenementGoogle = (code: number, status: string, message = TEXTE_AMONT) =>
  `data: ${JSON.stringify({ error: { code, status, message } })}`

const ERREURS_DE_FLUX: { fournisseur: NomFournisseur; evenement: string; code: string }[] = [
  { fournisseur: "anthropic", evenement: evenementAnthropic("overloaded_error"), code: "kua_passager" },
  { fournisseur: "anthropic", evenement: evenementAnthropic("api_error"), code: "kua_passager" },
  { fournisseur: "anthropic", evenement: evenementAnthropic("rate_limit_error"), code: "kua_passager" },
  { fournisseur: "anthropic", evenement: evenementAnthropic("authentication_error"), code: "kua_fournisseur" },
  { fournisseur: "anthropic", evenement: evenementAnthropic("billing_error"), code: "kua_fournisseur" },
  { fournisseur: "anthropic", evenement: evenementAnthropic("invalid_request_error"), code: "kua_demande" },
  {
    fournisseur: "anthropic",
    evenement: evenementAnthropic("invalid_request_error", `prompt is too long ${TEXTE_AMONT}`),
    code: "kua_contexte",
  },
  { fournisseur: "openai", evenement: evenementOpenai({ code: "server_error", message: TEXTE_AMONT }), code: "kua_passager" },
  {
    fournisseur: "openai",
    evenement: evenementOpenai({ code: "rate_limit_exceeded", message: TEXTE_AMONT }),
    code: "kua_passager",
  },
  {
    fournisseur: "openai",
    evenement: `data: ${JSON.stringify({ type: "error", code: "insufficient_quota", message: TEXTE_AMONT })}`,
    code: "kua_fournisseur",
  },
  {
    fournisseur: "openai",
    evenement: `data: ${JSON.stringify({ type: "error", error: { type: "a", code: "context_length_exceeded", message: TEXTE_AMONT } })}`,
    code: "kua_contexte",
  },
  { fournisseur: "openai", evenement: evenementOpenai({ code: "invalid_prompt", message: TEXTE_AMONT }), code: "kua_demande" },
  { fournisseur: "openai", evenement: evenementOpenai({ code: "inconnu", message: TEXTE_AMONT }), code: "kua_fournisseur" },
  { fournisseur: "google", evenement: evenementGoogle(503, "UNAVAILABLE"), code: "kua_passager" },
  { fournisseur: "google", evenement: evenementGoogle(429, "RESOURCE_EXHAUSTED"), code: "kua_passager" },
  { fournisseur: "google", evenement: evenementGoogle(403, "PERMISSION_DENIED"), code: "kua_fournisseur" },
  { fournisseur: "google", evenement: evenementGoogle(400, "INVALID_ARGUMENT"), code: "kua_demande" },
  { fournisseur: "deepseek", evenement: evenementChat({ message: TEXTE_AMONT, type: "server_error" }), code: "kua_passager" },
  {
    fournisseur: "deepseek",
    evenement: evenementChat({ message: TEXTE_AMONT, code: "invalid_api_key" }),
    code: "kua_fournisseur",
  },
  { fournisseur: "deepseek", evenement: evenementChat(TEXTE_AMONT), code: "kua_fournisseur" },
  { fournisseur: "qwen", evenement: evenementChat({ message: TEXTE_AMONT, code: "insufficient_quota" }), code: "kua_passager" },
  { fournisseur: "qwen", evenement: evenementChat({ message: TEXTE_AMONT, code: "Arrearage" }), code: "kua_fournisseur" },
  { fournisseur: "qwen", evenement: evenementChat({ message: TEXTE_AMONT, code: "limit_requests" }), code: "kua_passager" },
  { fournisseur: "qwen", evenement: evenementChat({ message: TEXTE_AMONT, code: "limit_burst_rate" }), code: "kua_passager" },
  {
    fournisseur: "qwen",
    evenement: evenementChat({ message: TEXTE_AMONT, code: "throttling.data_inspection" }),
    code: "kua_passager",
  },
  { fournisseur: "qwen", evenement: evenementNu({ code: 429, message: TEXTE_AMONT }), code: "kua_passager" },
  { fournisseur: "qwen", evenement: evenementNu({ code: "429", message: TEXTE_AMONT }), code: "kua_passager" },
  { fournisseur: "deepseek", evenement: evenementNu({ code: 503, message: TEXTE_AMONT }), code: "kua_passager" },
  { fournisseur: "deepseek", evenement: evenementNu({ code: 401, message: TEXTE_AMONT }), code: "kua_fournisseur" },
  { fournisseur: "deepseek", evenement: evenementNu({ code: 30_001, message: TEXTE_AMONT }), code: "kua_fournisseur" },
  // Ni une réponse, ni une erreur connue : illisibles, donc définitives.
  { fournisseur: "deepseek", evenement: evenementNu({ message: TEXTE_AMONT }), code: "kua_fournisseur" },
  { fournisseur: "anthropic", evenement: evenementNu({ message: TEXTE_AMONT }), code: "kua_fournisseur" },
  { fournisseur: "openai", evenement: evenementNu({ message: TEXTE_AMONT }), code: "kua_fournisseur" },
  { fournisseur: "google", evenement: evenementNu({ code: 503, message: TEXTE_AMONT }), code: "kua_passager" },
  // À la racine, dans chaque format, même sous un type inconnu ou au milieu d'une réponse.
  ...FOURNISSEURS.flatMap((fournisseur) => {
    const reponse = { type: "nouveau", choices: [], candidates: [] }
    return [
      { ...reponse, error: { code: "server_error", message: TEXTE_AMONT } },
      { ...reponse, code: "server_error", message: TEXTE_AMONT },
      { ...reponse, status: "UNAVAILABLE", message: TEXTE_AMONT },
    ].map((racine) => ({ fournisseur, evenement: evenementNu(racine), code: "kua_passager" }))
  }),
  // Google : aucun des trois champs d'une réponse.
  { fournisseur: "google", evenement: evenementNu({ detail: TEXTE_AMONT }), code: "kua_fournisseur" },
  ...FORMATS.flatMap((fournisseur) =>
    [`data: ${TEXTE_AMONT}`, `data: "${TEXTE_AMONT}"`, `data: ["${TEXTE_AMONT}"]`, "data: null", `<html>${TEXTE_AMONT}`].map(
      (evenement) => ({ fournisseur, evenement, code: "kua_fournisseur" }),
    ),
  ),
  {
    fournisseur: "qwen",
    evenement: `data: ${JSON.stringify({ code: "DataInspectionFailed", message: TEXTE_AMONT, request_id: "r" })}`,
    code: "kua_demande",
  },
]

async function obtenir(fournisseur: NomFournisseur, amont: Amont) {
  const banc = await creerBanc(amont)
  const reponse = await banc.passerelle(demande(fournisseur, { corps: corpsCourt(fournisseur) }))
  return { ...banc, reponse, texte: await reponse.text() }
}

/** Le corps doit se lire par le schéma d'erreur du SDK de chaque fournisseur. */
function verifierForme(fournisseur: NomFournisseur, texte: string, code: string, statut: number) {
  const corps = JSON.parse(texte) as { type?: string; error: Objet }
  expect(typeof corps.error.message).toBe("string")
  if (fournisseur === "anthropic") {
    expect(corps.type).toBe("error")
    expect(corps.error.type).toBe(code)
  } else if (fournisseur === "google") {
    expect(corps.error.code).toBe(statut)
    expect(corps.error.status).toBe(code)
  } else {
    expect(corps.error.type).toBe(code)
    expect(corps.error.code).toBe(code)
  }
}

async function verifier(fournisseur: NomFournisseur, amont: Amont, statut: number, code: string) {
  const { reponse, texte, magasin } = await obtenir(fournisseur, amont)
  expect(reponse.status).toBe(statut)
  expect(reponse.headers.get("x-kua-erreur")).toBe(code)
  expect(reponse.headers.get("content-type")).toBe("application/json")
  verifierForme(fournisseur, texte, code, statut)
  expect(texte).not.toContain(TEXTE_AMONT)
  expect(await magasin.depense(JOUR)).toBe(0)
}

describe("passerelle erreurs", () => {
  test("clé refusée, solde vide, modèle absent, redirection : 424 kua_fournisseur, réservation rendue", async () => {
    const pannes: Amont[] = [
      () => reponseJson(401, { error: { message: TEXTE_AMONT } }),
      () => reponseJson(403, { error: { message: TEXTE_AMONT } }),
      () => reponseJson(402, { error: { message: TEXTE_AMONT } }),
      () => reponseJson(404, { error: { message: TEXTE_AMONT } }),
      () => reponseJson(400, { error: { code: 400, message: TEXTE_AMONT, details: [{ reason: "API_KEY_INVALID" }] } }),
      () => reponseJson(400, { error: { message: `Your credit balance is too low ${TEXTE_AMONT}` } }),
      () => reponseJson(400, { error: { code: "Arrearage", message: TEXTE_AMONT } }),
      // Limite de dépense réglée par nous, ou celle du palier ; compte sans la conservation que le modèle exige.
      () => reponseJson(400, { error: { message: `You have reached your specified API usage limits. ${TEXTE_AMONT}` } }),
      () => reponseJson(400, { error: { message: `You have reached your specified workspace API usage limits. ${TEXTE_AMONT}` } }),
      () => reponseJson(429, { error: { message: TEXTE_AMONT, details: { error_code: "enforced_spend_limit_reached" } } }),
      () => reponseJson(400, { error: { message: "In order to access this model, your organization or workspace must have data retention enabled." } }),
      () => new Response(null, { status: 302, headers: { location: "https://ailleurs.invalid/" } }),
      () => new Response(TEXTE_AMONT, { status: 307, headers: { location: "https://ailleurs.invalid/" } }),
    ]
    for (const fournisseur of FOURNISSEURS)
      for (const amont of pannes) await verifier(fournisseur, amont, 424, "kua_fournisseur")
  })

  test("insufficient_quota en 429 : solde vide chez OpenAI, débit dépassé chez Qwen", async () => {
    for (const code of ["PrepaidBillOverdue", "PostpaidBillOverdue", "BudgetLimitExceeded", "CommodityNotPurchased"])
      await verifier("qwen", () => reponseJson(429, { error: { code, message: TEXTE_AMONT } }), 424, "kua_fournisseur")
    const amont = () =>
      reponseJson(429, { error: { code: "insufficient_quota", message: TEXTE_AMONT } }, { "retry-after": "7" })
    await verifier("openai", amont, 424, "kua_fournisseur")
    await verifier("qwen", amont, 429, "kua_passager")
    expect((await obtenir("qwen", amont)).reponse.headers.get("retry-after")).toBe("7")
  })

  test("une redirection n'est jamais suivie", async () => {
    const { appels } = await obtenir("openai", amontNormal("openai"))
    expect(appels.length).toBe(1)
    expect(recu(appels).options.redirect).toBe("manual")
  })

  test("clé du serveur absente : 424 kua_fournisseur, sans appel", async () => {
    for (const fournisseur of FORMATS) {
      const { passerelle, appels, magasin } = await creerBanc(amontNormal(fournisseur), { sansCle: fournisseur })
      const reponse = await passerelle(demande(fournisseur))
      expect(reponse.status).toBe(424)
      verifierForme(fournisseur, await reponse.text(), "kua_fournisseur", 424)
      expect(appels.length).toBe(0)
      expect(await magasin.depense(JOUR)).toBe(0)
    }
  })

  test("429 et 5xx : même statut, retry-after gardé, réservation rendue", async () => {
    for (const fournisseur of FORMATS)
      for (const statut of [429, 500, 503, 529]) {
        const amont = () => reponseJson(statut, { error: { message: TEXTE_AMONT } }, { "retry-after": "7" })
        await verifier(fournisseur, amont, statut, "kua_passager")
        expect((await obtenir(fournisseur, amont)).reponse.headers.get("retry-after")).toBe("7")
      }
    const douteux = () => reponseJson(429, {}, { "retry-after": `7; ${TEXTE_AMONT}` })
    expect((await obtenir("openai", douteux)).reponse.headers.get("retry-after")).toBe(null)
  })

  test("contexte dépassé : 413 kua_contexte", async () => {
    const messages: [number, Objet][] = [
      [400, { error: { type: "invalid_request_error", message: `prompt is too long: 9 tokens > 8 ${TEXTE_AMONT}` } }],
      [413, { error: { type: "request_too_large", message: TEXTE_AMONT } }],
      [400, { error: { code: "context_length_exceeded", message: TEXTE_AMONT } }],
      [400, { error: { message: `The input token count (9) exceeds the maximum number of tokens allowed ${TEXTE_AMONT}` } }],
      [400, { error: { message: `This model's maximum context length is 9 tokens ${TEXTE_AMONT}` } }],
      [400, { error: { message: `Range of input length should be [1, 9] ${TEXTE_AMONT}` } }],
    ]
    for (const fournisseur of FORMATS)
      for (const [statut, corps] of messages)
        await verifier(fournisseur, () => reponseJson(statut, corps), 413, "kua_contexte")
  })

  test("autre refus de l'amont : 400 kua_demande, texte de l'amont jamais recopié", async () => {
    for (const fournisseur of FORMATS)
      for (const statut of [400, 409, 422])
        await verifier(fournisseur, () => reponseJson(statut, { error: { message: TEXTE_AMONT } }), 400, "kua_demande")
    const page = () => new Response(`<html>${TEXTE_AMONT.repeat(100_000)}`, { status: 400 })
    await verifier("openai", page, 400, "kua_demande")
  })

  test("réseau injoignable avant l'envoi : 502, réservation rendue ; tombé après : 502, réservation gardée", async () => {
    const tomber = (code: string) => () => {
      throw Object.assign(new TypeError("fetch failed"), { cause: Object.assign(new Error(TEXTE_AMONT), { code }) })
    }
    await verifier("openai", tomber("ECONNREFUSED"), 502, "kua_passager")
    const { reponse, texte, magasin, appels } = await obtenir("openai", tomber("UND_ERR_SOCKET"))
    expect(reponse.status).toBe(502)
    expect(texte).not.toContain(TEXTE_AMONT)
    expect(await magasin.depense(JOUR)).toBe(montantReserve(recu(appels)))
  })

  test("magasin en panne : 503 sans appel, jamais une session refusée", async () => {
    for (const panne of ["compteDuJeton", "reserver"] as const) {
      const { passerelle, appels } = await creerBanc(amontNormal("openai"), {
        magasin: (magasin) => ({ ...magasin, [panne]: () => Promise.reject(new Error("base absente")) }),
      })
      const reponse = await passerelle(demande("openai"))
      expect(reponse.status).toBe(503)
      expect(reponse.headers.get("x-kua-erreur")).toBe("kua_passager")
      expect(await reponse.text()).not.toContain("base absente")
      expect(appels.length).toBe(0)
    }
  })

  test("erreur dans un flux 200 : remplacée par la nôtre, réservation gardée, code au journal", async () => {
    for (const { fournisseur, evenement, code } of ERREURS_DE_FLUX) {
      const flux = `${evenement}\n\n`
      for (const morceaux of [[flux], [...flux], [flux.replaceAll("\n", "\r\n")], [flux.trimEnd()]]) {
        const { reponse, texte, magasin, appels, journal } = await obtenir(fournisseur, () =>
          reponseFlux(fluxOctets(morceaux)),
        )
        expect(reponse.status).toBe(200)
        expect(texte).not.toContain(TEXTE_AMONT)
        expect(texte).toContain(code)
        expect(await magasin.depense(JOUR)).toBe(montantReserve(recu(appels)))
        expect(journal.at(-1)?.code).toBe(code as CodeErreur)
        expect(journal.at(-1)?.interrompue).toBe(true)
      }
    }
  })

  test("type de contenu écrit autrement : le flux passe quand même par le filtre", async () => {
    for (const type of ["Text/Event-Stream", "TEXT/EVENT-STREAM; charset=utf-8", " text/event-stream"]) {
      const flux = fluxOctets([`${evenementChat({ code: "server_error", message: TEXTE_AMONT })}\n\n`])
      const { texte } = await obtenir("qwen", () => new Response(flux, { headers: { "content-type": type } }))
      expect(texte).toContain("kua_passager")
      expect(texte).not.toContain(TEXTE_AMONT)
    }
  })

  test("autour de l'erreur, tout passe à l'octet près ; l'usage déjà lu compte", async () => {
    for (const { fournisseur, evenement } of ERREURS_DE_FLUX) {
      const flux = FLUX[formatDe(fournisseur)]
      const debut = `: patience\n\n${flux[0]!}`
      const { texte } = await obtenir(fournisseur, () => reponseFlux(fluxOctets([`${debut}${evenement}\n\n: fin\n\n`])))
      expect(texte.startsWith(debut)).toBe(true)
      expect(texte.endsWith("\n\n: fin\n\n")).toBe(true)
      expect(texte).not.toContain(TEXTE_AMONT)
    }
    const usage = { input_tokens: 100, output_tokens: 30 }
    const echec = { type: "response.failed", response: { error: { code: "server_error", message: TEXTE_AMONT }, usage } }
    const { magasin } = await obtenir("openai", () => reponseFlux(fluxOctets([`data: ${JSON.stringify(echec)}\n\n`])))
    expect(await magasin.depense(JOUR)).toBe(100 * 1000 + 30 * 10_000)
  })

  test("une réponse qui parle d'erreur, ou s'arrête à sa borne, n'est pas une erreur : intacte", async () => {
    const texte = 'error {"type":"error","error":{"code":"server_error","message":"x"}} response.failed overloaded'
    const intacts: [NomFournisseur, unknown[]][] = [
      [
        "anthropic",
        [
          { type: "content_block_delta", index: 0, delta: { type: "text_delta", text: texte } },
          { type: "content_block_delta", index: 1, delta: { type: "input_json_delta", partial_json: texte } },
        ],
      ],
      [
        "openai",
        [
          { type: "response.output_text.delta", item_id: "i", delta: texte },
          { type: "response.output_item.done", item: { type: "function_call", arguments: texte, error: null } },
          { type: "response.incomplete", response: { error: null, incomplete_details: { reason: "max_output_tokens" } } },
          { type: "response.completed", response: { error: null, output: [{ error: { message: texte } }] } },
        ],
      ],
      [
        "google",
        [
          { candidates: [{ content: { parts: [{ text: texte }] }, finishReason: "SAFETY" }] },
          { usageMetadata: { promptTokenCount: 1 }, modelVersion: "m", responseId: "r" },
          { promptFeedback: { blockReason: "SAFETY" } },
        ],
      ],
      ["deepseek", [{ choices: [{ delta: { content: texte } }], error: null }]],
      ["qwen", [{ choices: [{ delta: { reasoning_content: texte } }], error: null, code: null, message: null }]],
      ["qwen", [{ choices: [{ delta: { content: texte } }], code: "", message: "", status: "" }]],
      // Types nouveaux, sans marque d'erreur ; un `code` ou un `message` seul n'en est pas une.
      ["anthropic", [{ type: "nouveau", texte }, { type: "nouveau", message: { role: "assistant" } }]],
      ["openai", [{ type: "nouveau", texte }, { type: "nouveau", code: texte }, { type: "nouveau", status: texte }]],
    ]
    for (const [fournisseur, evenements] of intacts) {
      const flux = evenements.map((evenement) => `event: error\ndata: ${JSON.stringify(evenement)}\n\n`).join("")
      expect((await obtenir(fournisseur, () => reponseFlux(fluxOctets([flux])))).texte).toBe(flux)
    }
  })

  test("événement démesuré et sans fin : il passe quand même, sans attendre", async () => {
    const morceau = octets("a".repeat(1024 * 1024))
    const NOMBRE_MORCEAUX = 20
    let rang = 0
    const sansFin = new ReadableStream<Uint8Array>({
      pull(controleur) {
        rang += 1
        if (rang === 1) return controleur.enqueue(octets("data: "))
        if (rang <= NOMBRE_MORCEAUX + 1) return controleur.enqueue(morceau.slice())
        return new Promise<void>(() => {}) // l'événement ne se termine jamais
      },
    })
    const { passerelle } = await creerBanc(() => reponseFlux(sansFin))
    const lecteur = (await passerelle(demande("openai"))).body!.getReader()
    let total = 0
    while (total < NOMBRE_MORCEAUX * morceau.length) total += (await lecteur.read()).value?.length ?? 0
    expect(total).toBe("data: ".length + NOMBRE_MORCEAUX * morceau.length)
    await lecteur.cancel()
  })

  test("dernier événement tronqué par une fermeture propre : remplacé, le reste intact", async () => {
    for (const fournisseur of FOURNISSEURS) {
      const debut = FLUX[formatDe(fournisseur)][0]!
      const tronque = `data: {"error":{"message":"${TEXTE_AMONT}`
      const { texte, journal } = await obtenir(fournisseur, () => reponseFlux(fluxOctets([debut, tronque])))
      expect(texte.startsWith(debut)).toBe(true)
      expect(texte).toContain("Choisis un autre modèle")
      expect(texte).not.toContain(TEXTE_AMONT)
      expect(journal.at(-1)?.code).toBe("kua_fournisseur")
    }
  })

  test("après une erreur remplacée, la suite passe et son usage compte", async () => {
    for (const fournisseur of FORMATS) {
      const suite = FLUX[formatDe(fournisseur)].join("")
      const { texte, magasin } = await obtenir(fournisseur, () =>
        reponseFlux(fluxOctets([`data: ${TEXTE_AMONT}\n\n${suite}`])),
      )
      expect(texte.endsWith(suite)).toBe(true)
      expect(await magasin.depense(JOUR)).toBe(coutDe(USAGE_ATTENDU[formatDe(fournisseur)]))
    }
  })

  test("coupure au milieu d'une erreur : le début n'en ressort pas", async () => {
    for (const { fournisseur, evenement } of ERREURS_DE_FLUX) {
      const debut = FLUX[formatDe(fournisseur)][0]!
      const { passerelle } = await creerBanc(() => reponseFlux(fluxOctets([debut, evenement.slice(0, -3)], true)))
      const lecteur = (await passerelle(demande(fournisseur))).body!.getReader()
      const decodeur = new TextDecoder()
      let texte = ""
      let coupee = false
      while (!coupee) {
        const lu = await lecteur.read().catch(() => undefined)
        coupee = lu === undefined
        if (lu?.done) break
        texte += decodeur.decode(lu?.value, { stream: true })
      }
      expect(coupee).toBe(true)
      expect(texte).toBe(debut)
    }
  })
})
