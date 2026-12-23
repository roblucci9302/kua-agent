// kua_change: fichier propre à Kua (M3, la passerelle de modèles, kua/passerelle/).
// Le moteur face à la passerelle : les vrais SDK embarqués envoient leur demande à la vraie passerelle
// (amont factice), puis ses vraies erreurs passent par l'analyse et la décision de réessai du moteur.
// Coutures : doStream de chaque SDK, ProviderError.parseAPICallError, MessageV2.fromError,
// SessionRetry.retryable. Aucun réseau.
import { describe, expect, test } from "bun:test"
import { createAnthropic } from "@ai-sdk/anthropic"
import { createGoogleGenerativeAI } from "@ai-sdk/google"
import { createOpenAI } from "@ai-sdk/openai"
import { createOpenAICompatible } from "@ai-sdk/openai-compatible"
import type { LanguageModelV3, LanguageModelV3CallOptions } from "@ai-sdk/provider"
import { APICallError } from "ai"
import { ProviderV2 } from "@opencode-ai/core/provider"
import { ProviderError } from "@/provider/error"
import { MessageV2 } from "@/session/message-v2"
import { SessionRetry } from "@/session/retry"
import {
  DOLLAR,
  FOURNISSEURS,
  JETON,
  PIXEL,
  TEMOIN_REPONSE,
  amontNormal,
  creerBanc,
  modeleFort,
  recu,
  reponseJson,
} from "../../../../kua/passerelle/essais/outils.ts"
import type { Amont, OptionsBanc } from "../../../../kua/passerelle/essais/outils.ts"

type Banc = Awaited<ReturnType<typeof creerBanc>>
type Nom = (typeof FOURNISSEURS)[number]

/** Le modèle, par le SDK et les options que le moteur emploie pour ce fournisseur (provider.ts, transform.ts). */
function modele(nom: Nom, passerelle: Banc["passerelle"], options: { jeton?: string; id?: string } = {}): LanguageModelV3 {
  // `typeof fetch` de Bun porte aussi `preconnect`, dont les SDK ne se servent pas.
  const joindre = ((adresse: string, init: RequestInit) => passerelle(new Request(adresse, init))) as unknown as typeof fetch
  const reglages = {
    baseURL: `http://passerelle.invalid/v1/${nom}`,
    apiKey: options.jeton ?? JETON,
    fetch: joindre,
  }
  const id = options.id ?? modeleFort(nom)
  if (nom === "anthropic") return createAnthropic(reglages).languageModel(id)
  if (nom === "openai") return createOpenAI(reglages).responses(id)
  if (nom === "google") return createGoogleGenerativeAI(reglages).languageModel(id)
  return createOpenAICompatible({ ...reglages, name: nom, includeUsage: true }).languageModel(id)
}

const OPTIONS_FOURNISSEUR = {
  anthropic: { thinking: { type: "adaptive", display: "summarized" }, effort: "high" },
  openai: {
    store: false,
    forceReasoning: true,
    include: ["reasoning.encrypted_content"],
    promptCacheKey: "ses_1",
    reasoningEffort: "medium",
    reasoningSummary: "auto",
    textVerbosity: "low",
  },
  google: { thinkingConfig: { includeThoughts: true, thinkingLevel: "high" } },
  deepseek: { reasoningEffort: "high" },
  qwen: { enable_thinking: true },
}

const CACHE = { anthropic: { cacheControl: { type: "ephemeral" } } }

/** Un tour d'agent : consigne, question avec image, appel d'outil, résultat. */
const TOUR: LanguageModelV3CallOptions = {
  maxOutputTokens: 800,
  prompt: [
    { role: "system", content: "Tu es Kua.", providerOptions: CACHE },
    {
      role: "user",
      content: [
        { type: "text", text: "Lis a.ts" },
        { type: "file", mediaType: "image/png", data: PIXEL },
      ],
    },
    {
      role: "assistant",
      content: [
        { type: "text", text: "Je lis." },
        { type: "tool-call", toolCallId: "appel_1", toolName: "read", input: { chemin: "a.ts" } },
      ],
    },
    {
      role: "tool",
      content: [
        { type: "tool-result", toolCallId: "appel_1", toolName: "read", output: { type: "text", value: "contenu" } },
      ],
      providerOptions: CACHE,
    },
  ],
  tools: [
    {
      type: "function",
      name: "read",
      description: "Lire",
      inputSchema: { type: "object", properties: { chemin: { type: "string" } }, required: ["chemin"] },
    },
  ],
  toolChoice: { type: "auto" },
  providerOptions: OPTIONS_FOURNISSEUR,
}

async function erreurDuSdk(nom: Nom, amont: Amont, banc: OptionsBanc = {}, options: { jeton?: string; id?: string } = {}) {
  const { passerelle } = await creerBanc(amont, banc)
  const erreur = await Promise.resolve(modele(nom, passerelle, options).doStream(TOUR)).then(
    () => undefined,
    (rejet: unknown) => rejet,
  )
  if (!APICallError.isInstance(erreur)) throw new Error(`${nom} : erreur du SDK attendue`)
  const providerID = ProviderV2.ID.make(nom)
  return {
    erreur,
    analyse: ProviderError.parseAPICallError({ providerID, error: erreur }),
    reessai: SessionRetry.retryable(MessageV2.fromError(erreur, { providerID })),
  }
}

describe("passerelle moteur", () => {
  test("la demande de chaque SDK embarqué passe entière et la réponse arrive", async () => {
    for (const nom of FOURNISSEURS) {
      const { passerelle, journal, appels } = await creerBanc(amontNormal(nom))
      const { stream } = await modele(nom, passerelle).doStream(TOUR)
      let texte = ""
      const lecteur = stream.getReader()
      for (let lu = await lecteur.read(); !lu.done; lu = await lecteur.read()) {
        expect(lu.value.type).not.toBe("error")
        if (lu.value.type === "text-delta") texte += lu.value.delta
      }
      if (nom !== "openai") expect(texte).toContain(TEMOIN_REPONSE)
      expect(recu(appels).brut).toContain("appel_1")
      expect(journal.at(-1)?.champsRetires).toBe(0)
      expect(journal.at(-1)?.interrompue).toBe(false)
    }
  })

  test("plafond (402), panne du fournisseur (424), route et demande (400), session (401) : jamais réessayés", async () => {
    const plein = { global: 1000 * DOLLAR, compte: 1 }
    for (const nom of FOURNISSEURS) {
      const normal = amontNormal(nom)
      const cas = [
        { statut: 402, code: "kua_plafond", obtenu: await erreurDuSdk(nom, normal, { plafonds: plein }) },
        {
          statut: 402,
          code: "kua_plafond",
          obtenu: await erreurDuSdk(nom, normal, { plafonds: { global: 1, compte: 1000 * DOLLAR } }),
        },
        { statut: 424, code: "kua_fournisseur", obtenu: await erreurDuSdk(nom, () => reponseJson(401, {})) },
        { statut: 424, code: "kua_fournisseur", obtenu: await erreurDuSdk(nom, normal, { sansCle: nom }) },
        { statut: 400, code: "kua_demande", obtenu: await erreurDuSdk(nom, () => reponseJson(422, {})) },
        { statut: 400, code: "kua_route", obtenu: await erreurDuSdk(nom, normal, {}, { id: "inconnu" }) },
        { statut: 401, code: "kua_session", obtenu: await erreurDuSdk(nom, normal, {}, { jeton: "jeton-inconnu" }) },
      ]
      for (const { statut, code, obtenu } of cas) {
        expect(obtenu.erreur.statusCode).toBe(statut)
        expect(obtenu.erreur.responseHeaders?.["x-kua-erreur"]).toBe(code)
        // Le SDK a lu notre message dans la forme du fournisseur, pas la ligne de statut HTTP.
        expect(obtenu.erreur.message).toMatch(/[a-z] .*\.$/)
        expect(obtenu.analyse.type).toBe("api_error")
        expect(obtenu.reessai).toBeUndefined()
      }
    }
  })

  test("contexte dépassé (413) : le moteur le lit comme un contexte trop long", async () => {
    for (const nom of FOURNISSEURS) {
      const amont = () => reponseJson(400, { error: { message: "prompt is too long: 9 tokens > 8 maximum" } })
      const { analyse, reessai } = await erreurDuSdk(nom, amont)
      expect(analyse.type).toBe("context_overflow")
      expect(reessai).toBeUndefined()
    }
  })

  test("panne passagère de l'amont (429, 503) : le moteur réessaie, avec l'attente demandée", async () => {
    for (const nom of FOURNISSEURS)
      for (const statut of [429, 503]) {
        const { erreur, reessai } = await erreurDuSdk(nom, () => reponseJson(statut, {}, { "retry-after": "7" }))
        expect(erreur.statusCode).toBe(statut)
        expect(erreur.responseHeaders?.["retry-after"]).toBe("7")
        expect(typeof reessai?.message).toBe("string")
      }
  })
})
