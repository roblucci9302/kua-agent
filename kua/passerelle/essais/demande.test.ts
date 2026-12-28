// Couture : la passerelle ; on lit ce que l'amont reçoit, ou le refus rendu sans appel.
import { describe, expect, test } from "bun:test"
import type { Modele } from "../prix.ts"
import type { NomFournisseur, Objet } from "../types.ts"
import {
  CHEMINS,
  FLUX,
  FORMATS,
  FOURNISSEURS,
  JETON,
  JSON_COMPLET,
  PIXEL,
  SORTIE_MAX,
  TABLE_ESSAI,
  amontNormal,
  corpsAgent,
  corpsCourt,
  creerBanc,
  demande,
  enteteJeton,
  fluxOctets,
  formatDe,
  modeleFort,
  octets,
  reponseFlux,
  reponseJson,
  recu,
} from "./outils.ts"
import type { OptionsDemande } from "./outils.ts"

/** Envoie et rend le corps reçu par l'amont. */
async function recuParAmont(fournisseur: NomFournisseur, options: OptionsDemande): Promise<Objet> {
  const { passerelle, appels } = await creerBanc(amontNormal(fournisseur))
  const reponse = await passerelle(demande(fournisseur, options))
  expect(reponse.status).toBe(200)
  await reponse.text()
  expect(appels.length).toBe(1)
  return recu(appels).corps
}

async function attendreRefus(
  fournisseur: NomFournisseur,
  options: OptionsDemande,
  code = "kua_demande",
  statut = 400,
): Promise<void> {
  const { passerelle, appels, magasin } = await creerBanc(amontNormal(fournisseur))
  const reponse = await passerelle(demande(fournisseur, options))
  expect(reponse.headers.get("x-kua-erreur")).toBe(code)
  expect(reponse.status).toBe(statut)
  expect(appels.length).toBe(0)
  expect(await magasin.depense("2026-12-23")).toBe(0)
}

const avec = (fournisseur: NomFournisseur, ajout: Objet): OptionsDemande => ({
  corps: { ...corpsCourt(fournisseur), ...ajout },
})
const message = (contenu: unknown) => ({ messages: [{ role: "user", content: contenu }] })
const entree = (contenu: unknown) => ({ input: [{ role: "user", content: contenu }] })
const parties = (...parts: unknown[]) => ({ contents: [{ role: "user", parts }] })

describe("passerelle demande", () => {
  test("OpenAI : une image part en détail borné, sauf si « low » est demandé", async () => {
    const image = `data:image/png;base64,${PIXEL}`
    const contenu = [undefined, "auto", "high", "low"].map((detail) => ({
      type: "input_image",
      image_url: image,
      ...(detail ? { detail } : {}),
    }))
    const corps = await recuParAmont("openai", avec("openai", entree(contenu)))
    const [message] = corps.input as { content: Objet[] }[]
    expect(message?.content.map(({ detail }) => detail)).toEqual(["high", "high", "high", "low"])
  })

  test("la demande de l'agent passe entière : outils, réflexion, cache, image, résultats, effort", async () => {
    for (const fournisseur of FOURNISSEURS) {
      const { passerelle, appels, journal } = await creerBanc(amontNormal(fournisseur))
      const envoye = corpsAgent(fournisseur)
      await (await passerelle(demande(fournisseur, { corps: envoye }))).text()
      const attendu = { ...envoye }
      if (fournisseur === "qwen") {
        // Chez Qwen, max_tokens ne borne pas la réflexion : seule max_completion_tokens borne tout.
        attendu.max_completion_tokens = attendu.max_tokens
        delete attendu.max_tokens
      }
      expect(recu(appels).corps).toEqual(attendu)
      expect(journal.at(-1)?.champsRetires).toBe(0)
    }
  })

  test("formes voisines du moteur : cache en tête, réglages de réflexion, format de sortie", async () => {
    const format = { type: "json_schema", schema: { type: "object" } }
    const anthropic = { cache_control: { type: "ephemeral", ttl: "1h" }, output_config: { effort: "low", format } }
    expect(await recuParAmont("anthropic", avec("anthropic", anthropic))).toEqual({
      ...corpsCourt("anthropic"),
      ...anthropic,
      max_tokens: SORTIE_MAX,
    })
    const qwen = { enable_thinking: true, thinking_budget: 500, response_format: { type: "json_object" }, top_k: 20 }
    expect(await recuParAmont("qwen", avec("qwen", qwen))).toEqual({
      ...corpsCourt("qwen"),
      ...qwen,
      max_completion_tokens: SORTIE_MAX,
      stream_options: { include_usage: true },
    })
    const deepseek = { thinking: { type: "disabled" }, stop: ["fin"], temperature: 1 }
    const recu = await recuParAmont("deepseek", avec("deepseek", deepseek))
    expect(recu.thinking).toEqual({ type: "disabled" })
    expect(recu.stop).toEqual(["fin"])
    const google = { generationConfig: { responseMimeType: "application/json", responseSchema: { type: "OBJECT" }, topK: 64 } }
    const generation = (await recuParAmont("google", avec("google", google))).generationConfig
    expect(generation).toEqual({ ...google.generationConfig, maxOutputTokens: SORTIE_MAX })
  })

  test("un champ inconnu est retiré, à la racine comme en profondeur, et compté sans être nommé", async () => {
    const { passerelle, appels, journal } = await creerBanc(amontNormal("anthropic"))
    const corps = {
      ...corpsCourt("anthropic"),
      champ_secret: 1,
      messages: [{ role: "user", content: [{ type: "text", text: "a", champ_secret: { b: 1 } }], champ_secret: 2 }],
    }
    await (await passerelle(demande("anthropic", { corps }))).text()
    expect(recu(appels).brut).not.toContain("champ_secret")
    expect(journal.at(-1)?.champsRetires).toBe(3)
    expect(JSON.stringify(journal)).not.toContain("champ_secret")
  })

  test("champs qui coûtent ou gardent : retirés ou forcés", async () => {
    const interdits = {
      n: 4,
      store: true,
      background: true,
      service_tier: "priority",
      previous_response_id: "resp_1",
      conversation: "conv_1",
      prompt: { id: "p" },
      mcp_servers: [{ type: "url", url: "https://exemple.invalid" }],
      container: "c",
      speed: "fast",
      inference_geo: "us",
      fallbacks: "default",
      context_management: { edits: [] },
      metadata: { user_id: "u" },
      prompt_cache_options: { ttl: "12h" },
      prompt_cache_retention: "24h",
      enable_search: true,
      web_search_options: {},
      cachedContent: "cachedContents/1",
      serviceTier: "priority",
      candidateCount: 4,
    }
    const forces: Record<string, Objet> = {
      anthropic: { max_tokens: SORTIE_MAX },
      openai: { max_output_tokens: SORTIE_MAX, store: false },
      google: { generationConfig: { maxOutputTokens: SORTIE_MAX } },
      deepseek: { max_tokens: SORTIE_MAX, stream_options: { include_usage: true } },
      qwen: { max_completion_tokens: SORTIE_MAX, stream_options: { include_usage: true } },
    }
    for (const fournisseur of FOURNISSEURS)
      expect(await recuParAmont(fournisseur, avec(fournisseur, interdits))).toEqual({
        ...corpsCourt(fournisseur),
        ...forces[fournisseur],
      })
    const candidats = await recuParAmont("google", avec("google", { generationConfig: { candidateCount: 8 } }))
    expect(candidats.generationConfig).toEqual({ maxOutputTokens: SORTIE_MAX })
    const inclus = ["reasoning.encrypted_content", "web_search_call.action.sources"]
    expect((await recuParAmont("openai", avec("openai", { include: inclus }))).include).toEqual([inclus[0]])
  })

  test("l'usage est demandé dans les flux chat/completions, et seulement là", async () => {
    for (const fournisseur of ["deepseek", "qwen"] as const) {
      const refuse = avec(fournisseur, { stream_options: { include_usage: false } })
      expect((await recuParAmont(fournisseur, refuse)).stream_options).toEqual({ include_usage: true })
      const sansFlux = avec(fournisseur, { stream: false, stream_options: { include_usage: true } })
      expect(Object.hasOwn(await recuParAmont(fournisseur, sansFlux), "stream_options")).toBe(false)
    }
  })

  test("borne de sortie : chaque nom de champ, trop haut, absent, plus bas, ou glissé sous un autre nom", async () => {
    const TROP = 1_000_000
    const lire: Record<NomFournisseur, (corps: Objet) => unknown> = {
      anthropic: (corps) => corps.max_tokens,
      openai: (corps) => corps.max_output_tokens,
      google: (corps) => (corps.generationConfig as Objet).maxOutputTokens,
      deepseek: (corps) => corps.max_tokens,
      qwen: (corps) => corps.max_completion_tokens,
      openrouter: (corps) => corps.max_tokens,
    }
    const toutes = (valeur: number) => ({
      max_tokens: valeur,
      max_completion_tokens: valeur,
      max_output_tokens: valeur,
      maxOutputTokens: valeur,
      generationConfig: { maxOutputTokens: valeur },
      generation_config: { max_output_tokens: TROP },
    })
    for (const fournisseur of FOURNISSEURS) {
      const haut = await recuParAmont(fournisseur, avec(fournisseur, toutes(TROP)))
      expect(lire[fournisseur](haut)).toBe(SORTIE_MAX)
      expect(JSON.stringify(haut)).not.toContain(String(TROP))
      expect(lire[fournisseur](await recuParAmont(fournisseur, avec(fournisseur, toutes(12))))).toBe(12)
      expect(lire[fournisseur](await recuParAmont(fournisseur, avec(fournisseur, {})))).toBe(SORTIE_MAX)
    }
    const deux = avec("deepseek", { max_tokens: 700, max_completion_tokens: 300 })
    expect((await recuParAmont("deepseek", deux)).max_tokens).toBe(300)
    for (const valeur of [0, -1, 1.5, "1000", null, true]) {
      await attendreRefus("anthropic", avec("anthropic", { max_tokens: valeur }))
      await attendreRefus("google", avec("google", { generationConfig: { maxOutputTokens: valeur } }))
    }
  })

  test("le budget de réflexion d'Anthropic descend avec la borne", async () => {
    const reflexion = (budget: number, max: number) =>
      avec("anthropic", { max_tokens: max, thinking: { type: "enabled", budget_tokens: budget } })
    const table = TABLE_ESSAI.map((modele) => ({ ...modele, sortieMax: 25_000 }))
    const { passerelle, appels } = await creerBanc(amontNormal("anthropic"), { table })
    await (await passerelle(demande("anthropic", reflexion(31_999, 63_999)))).text()
    expect(recu(appels).corps.max_tokens).toBe(25_000)
    expect(recu(appels).corps.thinking).toEqual({ type: "enabled", budget_tokens: 12_500 })
    await (await passerelle(demande("anthropic", reflexion(16_000, 48_000)))).text()
    expect(recu(appels, 1).corps.thinking).toEqual({ type: "enabled", budget_tokens: 16_000 })
  })

  /** Le corps reçu par l'amont pour un modèle que la table décrit ainsi. */
  async function recuPour(ecart: Partial<Modele>, corps: Objet): Promise<Objet> {
    const { passerelle, appels } = await creerBanc(amontNormal("anthropic"), { table: [{ ...TABLE_ESSAI[0]!, ...ecart }] })
    const reponse = await passerelle(demande("anthropic", avec("anthropic", corps)))
    expect(reponse.status).toBe(200)
    await reponse.text()
    return recu(appels).corps
  }

  test("format anthropic : la réflexion part comme le modèle l'accepte, d'après la table", async () => {
    const toujours = { reflexion: { niveaux: ["low"], interrupteur: false } }
    const coupable = { reflexion: { niveaux: ["low"], interrupteur: true } }
    const liaison = { block_binding: { prefix_mismatch_behavior: "drop_block" } }
    const cas: [Partial<Modele>, envoyee: Objet, recue: Objet | undefined][] = [
      [toujours, { type: "disabled" }, undefined],
      [coupable, { type: "disabled" }, { type: "disabled" }],
      [toujours, { type: "enabled", budget_tokens: 500, display: "summarized" }, { type: "adaptive", display: "summarized" }],
      [coupable, { type: "enabled", budget_tokens: 500 }, { type: "adaptive" }],
      [toujours, { type: "adaptive", ...liaison }, { type: "adaptive", ...liaison }],
    ]
    for (const [ecart, envoyee, recue] of cas)
      expect((await recuPour(ecart, { thinking: envoyee })).thinking).toEqual(recue)
  })

  test("format anthropic : un outil imposé devient un choix libre pour un modèle qui le refuse", async () => {
    const impose = { type: "tool", name: "read", disable_parallel_tool_use: true }
    const refuse = { outilImpose: false } as const
    expect((await recuPour(refuse, { tool_choice: { type: "any" } })).tool_choice).toEqual({ type: "auto" })
    expect((await recuPour(refuse, { tool_choice: impose })).tool_choice).toEqual({ type: "auto", disable_parallel_tool_use: true })
    expect((await recuPour(refuse, { tool_choice: { type: "none" } })).tool_choice).toEqual({ type: "none" })
    expect((await recuPour({}, { tool_choice: impose })).tool_choice).toEqual(impose)
  })

  test("format anthropic : température et voisins ne partent pas vers un modèle qui les refuse", async () => {
    const reglages = { temperature: 0.2, top_p: 0.9, top_k: 20 }
    expect(await recuPour({ temperature: false }, reglages)).not.toContainAnyKeys(Object.keys(reglages))
    expect(await recuPour({ temperature: true }, reglages)).toMatchObject(reglages)
  })

  test("format anthropic : ce qui est adapté au modèle est compté au journal, sans être nommé ni confondu avec un champ retiré", async () => {
    const strict: Partial<Modele> = {
      reflexion: { niveaux: ["low"], interrupteur: false },
      outilImpose: false,
      temperature: false,
    }
    const cas: [Partial<Modele>, envoyee: Objet, adaptes: number][] = [
      [strict, { thinking: { type: "disabled" }, tool_choice: { type: "any" }, temperature: 0.2, top_k: 20 }, 4],
      [strict, { thinking: { type: "enabled", budget_tokens: 500 } }, 1],
      [strict, { thinking: { type: "adaptive" }, tool_choice: { type: "auto" } }, 0],
      [{ temperature: true }, { tool_choice: { type: "any" }, temperature: 0.2 }, 0],
      [{}, {}, 0],
    ]
    for (const [ecart, envoyee, adaptes] of cas) {
      const { passerelle, journal } = await creerBanc(amontNormal("anthropic"), { table: [{ ...TABLE_ESSAI[0]!, ...ecart }] })
      const reponse = await passerelle(demande("anthropic", avec("anthropic", envoyee)))
      expect(reponse.status).toBe(200)
      await reponse.text()
      expect(journal.at(-1)).toMatchObject({ champsAdaptes: adaptes, champsRetires: 0 })
      expect(JSON.stringify(journal)).not.toContain("tool_choice")
    }
  })

  test("format anthropic : les blocs de réflexion repartent tels quels, même vides ; un arrêt « refusal » arrive entier et se règle", async () => {
    const reflexion = [
      { type: "thinking", thinking: "", signature: "c2lnbmF0dXJl" },
      { type: "redacted_thinking", data: "Y2FjaGU=" },
    ]
    const messages = [
      { role: "user", content: "Lis." },
      { role: "assistant", content: [...reflexion, { type: "tool_use", id: "a", name: "read", input: {} }] },
      { role: "user", content: [{ type: "tool_result", tool_use_id: "a", content: "x" }] },
    ]
    expect((await recuPour({}, { messages })).messages).toEqual(messages)

    const usage = { input_tokens: 7, output_tokens: 1 }
    const arret = { stop_reason: "refusal", stop_details: { type: "refusal", category: "cyber" }, stop_sequence: null }
    const flux = [
      { type: "message_start", message: { type: "message", content: [], stop_reason: null, usage } },
      { type: "message_delta", delta: arret, usage: { output_tokens: 3 } },
      { type: "message_stop" },
    ].map((evenement) => `event: ${evenement.type}\ndata: ${JSON.stringify(evenement)}\n\n`)
    const banc = await creerBanc(() => new Response(flux.join(""), { headers: { "content-type": "text/event-stream" } }))
    const reponse = await banc.passerelle(demande("anthropic", { corps: corpsCourt("anthropic") }))
    expect(await reponse.text()).toBe(flux.join(""))
    expect(banc.journal.at(-1)).toMatchObject({ interrompue: false, usage: { entree: 7, sortie: 3 } })
  })

  test("outil hébergé par le fournisseur : refusé, même mêlé à des outils de fonction", async () => {
    const fonction = { type: "function", name: "read", parameters: {} }
    await attendreRefus("anthropic", avec("anthropic", { tools: [{ type: "web_search_20260209", name: "web_search" }] }))
    await attendreRefus("anthropic", avec("anthropic", { tools: [{ name: "a", input_schema: {} }, { type: "mcp_toolset" }] }))
    for (const type of ["web_search", "code_interpreter", "file_search", "mcp", "image_generation", "shell", "namespace", "custom"])
      await attendreRefus("openai", avec("openai", { tools: [fonction, { type }] }))
    await attendreRefus("openai", avec("openai", { tools: [fonction], tool_choice: { type: "web_search" } }))
    for (const outil of ["googleSearch", "google_search", "codeExecution", "urlContext", "fileSearch", "googleMaps"])
      await attendreRefus("google", avec("google", { tools: [{ functionDeclarations: [], [outil]: {} }] }))
    for (const type of ["deepseek_web_search", "deepseek_read_url", undefined])
      await attendreRefus("deepseek", avec("deepseek", { tools: [{ type }] }))
  })

  test("image ou document par adresse ou identifiant, PDF : refusés où qu'ils soient", async () => {
    const adresse = "https://exemple.invalid/a.png"
    const url = { type: "image", source: { type: "url", url: adresse } }
    const fichier = { type: "image", source: { type: "file", file_id: "f" } }
    const pdf = { type: "document", source: { type: "base64", media_type: "application/pdf", data: PIXEL } }
    const deguise = { type: "image", source: { type: "base64", media_type: "application/pdf", data: PIXEL } }
    for (const bloc of [url, fichier, pdf, deguise]) {
      await attendreRefus("anthropic", avec("anthropic", message([bloc])))
      const resultat = { type: "tool_result", tool_use_id: "a", content: [{ type: "text", text: "a" }, bloc] }
      await attendreRefus("anthropic", avec("anthropic", message([resultat])))
    }
    const partiesOpenai = [
      { type: "input_image", image_url: adresse },
      { type: "input_image", file_id: "f" },
      { type: "input_image", image_url: `data:image/png;base64,${PIXEL}`, file_id: "f" },
      { type: "input_file", file_id: "f" },
      { type: "input_file", file_url: adresse },
      { type: "input_file", file_data: `data:application/pdf;base64,${PIXEL}` },
    ]
    for (const partie of partiesOpenai) {
      await attendreRefus("openai", avec("openai", entree([partie])))
      const sortie = { input: [{ type: "function_call_output", call_id: "a", output: [partie] }] }
      await attendreRefus("openai", avec("openai", sortie))
    }
    await attendreRefus("openai", avec("openai", { input: [{ type: "item_reference", id: "msg_1" }] }))
    const google = [
      { fileData: { fileUri: adresse, mimeType: "image/png" } },
      { file_data: { file_uri: adresse } },
      { text: "a", fileData: { fileUri: adresse } },
      { inlineData: { mimeType: "application/pdf", data: PIXEL } },
      { inline_data: { mime_type: "image/png", data: PIXEL } },
      { functionResponse: { name: "a", response: {}, parts: [{ fileData: { fileUri: adresse } }] } },
    ]
    for (const partie of google) await attendreRefus("google", avec("google", parties(partie)))
    const chat = [
      { type: "image_url", image_url: { url: adresse } },
      { type: "image_url", image_url: { url: `data:application/pdf;base64,${PIXEL}` } },
      { type: "file", file: { file_id: "f" } },
      { type: "input_audio", input_audio: { data: PIXEL, format: "mp3" } },
      { type: "video_url", video_url: { url: adresse } },
    ]
    for (const partie of chat) await attendreRefus("deepseek", avec("deepseek", message([partie])))
  })

  test("un schéma d'outil qui parle d'image_url ou de file_id n'est pas pris pour une image", async () => {
    const proprietes = { image_url: { type: "string" }, file_id: { type: "string" }, fileData: { type: "object" } }
    const outil = { type: "function", function: { name: "a", parameters: { type: "object", properties: proprietes } } }
    expect((await recuParAmont("deepseek", avec("deepseek", { tools: [outil] }))).tools).toEqual([outil])
  })

  test("chemin hors liste : 400 kua_route, sans appel", async () => {
    const chemins: [NomFournisseur, string][] = [
      ["anthropic", "/v1/anthropic/messages/batches"],
      ["anthropic", "/v1/anthropic/messages/"],
      ["anthropic", "/v1/anthropic/messages?beta=true"],
      ["anthropic", "/v1/anthropic/../openai/responses/compact"],
      ["openai", "/v1/openai/chat/completions"],
      ["openai", "/v1/openai/files"],
      ["google", `/v1/google/models/${modeleFort("google")}:countTokens`],
      ["google", `/v1/google/models/${modeleFort("google")}:streamGenerateContent`],
      ["google", `/v1/google/cachedContents`],
      ["google", `/v1/google/models/..%2F..%2Ffiles:generateContent`],
      ["deepseek", "/v1/deepseek/completions"],
      ["deepseek", "/v1/inconnu/chat/completions"],
      ["qwen", "/"],
    ]
    for (const [fournisseur, chemin] of chemins) {
      // Un chemin qui remonte change de fournisseur, donc d'en-tête de jeton : la demande porte les deux.
      await attendreRefus(fournisseur, { chemin, entetes: enteteJeton("openai", JETON) }, "kua_route")
    }
    await attendreRefus("openai", { methode: "GET" }, "kua_route")
  })

  test("modèle hors liste, d'un autre fournisseur ou sans prix : 400 kua_route, sans appel", async () => {
    for (const modele of ["inconnu", modeleFort("openai"), "__proto__", `${modeleFort("anthropic")} `])
      await attendreRefus("anthropic", avec("anthropic", { model: modele }), "kua_route")
    await attendreRefus("google", { chemin: CHEMINS.google.replace(modeleFort("google"), "inconnu") }, "kua_route")
    const table = TABLE_ESSAI.map((modele) => ({ ...modele, paliers: [] }))
    const { passerelle, appels } = await creerBanc(amontNormal("openai"), { table })
    const reponse = await passerelle(demande("openai"))
    expect(reponse.headers.get("x-kua-erreur")).toBe("kua_route")
    expect(appels.length).toBe(0)
  })

  test("clé JSON en double : ce qui est vérifié est ce qui part", async () => {
    const debut = `{"model":"inconnu","max_tokens":999999,"model":"${modeleFort("anthropic")}"`
    const brut = `${debut},"messages":[{"role":"user","content":"a"}],"max_tokens":10,"stream":true}`
    const { passerelle, appels } = await creerBanc(amontNormal("anthropic"))
    await (await passerelle(demande("anthropic", { brut }))).text()
    expect(recu(appels).brut).not.toContain("999999")
    expect(recu(appels).brut.split('"model"').length).toBe(2)
    expect(recu(appels).corps.max_tokens).toBe(10)
    const cache = `{"model":"${modeleFort("anthropic")}","messages":[],"tools":[{"name":"a","input_schema":{}}],"tools":[{"type":"bash_20250124"}]}`
    await attendreRefus("anthropic", { brut: cache })
  })

  test("corps illisible ou de type inattendu : 400 kua_demande, sans appel", async () => {
    const bruts: BodyInit[] = ["", "{", "null", "[]", '"texte"', "3", new Uint8Array([0x7b, 0xff, 0xfe, 0x7d])]
    for (const brut of bruts) await attendreRefus("openai", { brut })
    await attendreRefus("openai", { brut: "[".repeat(200_000) })
    const profond = `{"model":"${modeleFort("openai")}","input":"a","tools":[{"type":"function","name":"a","parameters":`
    const { passerelle } = await creerBanc(amontNormal("openai"))
    const brut = `${profond}${'{"a":'.repeat(100_000)}1${"}".repeat(100_000)}}]}`
    expect([200, 400]).toContain((await passerelle(demande("openai", { brut }))).status)
    const inattendus: [NomFournisseur, Objet][] = [
      ["anthropic", { messages: "texte" }],
      ["anthropic", { messages: [null] }],
      ["anthropic", { messages: [{ role: "system", content: "a" }] }],
      ["anthropic", { messages: [{ role: "user", content: 3 }] }],
      ["anthropic", { messages: [{ role: "user", content: [["text"]] }] }],
      ["anthropic", { messages: [{ role: "user", content: [{ type: ["image"], source: {} }] }] }],
      ["anthropic", { messages: [{ role: "user", content: [{ type: "constructor" }] }] }],
      ["anthropic", { tools: { type: "web_search" } }],
      ["anthropic", { stream: "true" }],
      ["anthropic", { thinking: true }],
      ["anthropic", { model: [modeleFort("anthropic")] }],
      ["openai", { input: 3 }],
      ["openai", { input: [{ role: "user", content: [{ type: "input_text", text: { a: 1 } }] }] }],
      ["google", { contents: { parts: [] } }],
      ["google", { contents: [{ role: "user", parts: [{}] }] }],
      ["deepseek", { messages: [{ role: "tool", tool_call_id: 3, content: "a" }] }],
      ["deepseek", { messages: undefined }],
    ]
    for (const [fournisseur, ajout] of inattendus) await attendreRefus(fournisseur, avec(fournisseur, ajout))
  })

  test("corps trop gros : 413 kua_contexte, annoncé ou non, sans appel", async () => {
    const TROP = 10 * 1024 * 1024 + 1
    await attendreRefus("openai", { brut: "a".repeat(TROP) }, "kua_contexte", 413)
    let lus = 0
    const morceau = octets("a".repeat(1024 * 1024))
    const sansFin = new ReadableStream<Uint8Array>({
      pull(controleur) {
        lus += 1
        controleur.enqueue(morceau)
      },
    })
    const { passerelle, appels } = await creerBanc(amontNormal("openai"))
    const requete = new Request(demande("openai"), { body: sansFin, duplex: "half" } as RequestInit)
    expect((await passerelle(requete)).status).toBe(413)
    expect(lus).toBeLessThan(20)
    expect(appels.length).toBe(0)
  })

  test("sans flux : la réponse JSON revient telle quelle", async () => {
    for (const fournisseur of FORMATS) {
      const complet = JSON_COMPLET[formatDe(fournisseur)]
      const { passerelle } = await creerBanc(() => reponseJson(200, complet))
      const options: OptionsDemande =
        fournisseur === "google"
          ? { corps: corpsCourt("google"), chemin: `/v1/google/models/${modeleFort("google")}:generateContent` }
          : avec(fournisseur, { stream: false })
      const reponse = await passerelle(demande(fournisseur, options))
      expect(reponse.headers.get("content-type")).toBe("application/json")
      expect(await reponse.text()).toBe(JSON.stringify(complet))
    }
  })

  test("le flux revient octet pour octet, sans attendre la fin", async () => {
    for (const fournisseur of FORMATS) {
      const morceaux = FLUX[formatDe(fournisseur)]
      let liberer = () => {}
      const barriere = new Promise<void>((resoudre) => (liberer = resoudre))
      let rang = 0
      const retenu = new ReadableStream<Uint8Array>({
        async pull(controleur) {
          if (rang === 1) await barriere
          const morceau = morceaux[rang++]
          if (morceau === undefined) return controleur.close()
          controleur.enqueue(octets(morceau))
        },
      })
      const { passerelle } = await creerBanc(() => reponseFlux(retenu))
      const lecteur = (await passerelle(demande(fournisseur))).body!.getReader()
      const decodeur = new TextDecoder()
      // L'amont est encore retenu : le premier morceau est pourtant déjà là.
      let recu = decodeur.decode((await lecteur.read()).value, { stream: true })
      expect(recu).toBe(morceaux[0]!)
      liberer()
      for (let lu = await lecteur.read(); !lu.done; lu = await lecteur.read())
        recu += decodeur.decode(lu.value, { stream: true })
      expect(recu).toBe(morceaux.join(""))
    }
  })

  test("commentaires, battements et fin annoncée ne sont pas des erreurs : le flux revient inchangé", async () => {
    const permis = [": keep-alive\n\n", "\r\n\r\n", "event: ping\n\n", "id: 1\nretry: 3\n\n", "data:\n\n", "data: [DONE]\r\n\r\n"]
    for (const fournisseur of FORMATS) {
      const flux = [...permis, FLUX[formatDe(fournisseur)][0]!, ...permis, "data: [DONE]"]
      const { passerelle } = await creerBanc(() => reponseFlux(fluxOctets(flux)))
      expect(await (await passerelle(demande(fournisseur))).text()).toBe(flux.join(""))
    }
  })
})
