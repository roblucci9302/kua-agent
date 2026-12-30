// kua_change: le texte commun à tous les projets part dans son propre bloc système, pour que la mémoire du fournisseur le
// relise d'un projet à l'autre au lieu de le réécrire.
//
// Deux coutures. La demande réelle : le vrai moteur face à la fausse passerelle (demande-kua.ts), lue à l'arrivée. Et la
// préparation seule (`LLMRequestPrep.prepare`, puis `ProviderTransform.message`) pour les cas que le moteur ne joue pas à
// la demande : autre bibliothèque, accroche d'une extension, outils déjà appelés.
import { afterAll, beforeAll, describe, expect, test } from "bun:test"
import { jsonSchema, tool as aiTool, type ModelMessage } from "ai"
import { Effect } from "effect"
import path from "node:path"
import { z } from "zod"
import { ModelV2 } from "@opencode-ai/core/model"
import { ProviderV2 } from "@opencode-ai/core/provider"
import { SessionV1 } from "@opencode-ai/core/v1/session"
import type { Agent } from "@/agent/agent"
import { RuntimeFlags } from "@/effect/runtime-flags"
import type { Plugin } from "@/plugin"
import type { Provider } from "@/provider/provider"
import { ProviderTransform } from "@/provider/transform"
import { LLMRequestPrep } from "@/session/llm/request"
import { MessageID, SessionID } from "@/session/schema"
import { SystemPrompt } from "@/session/system"
import { monter, toutFermer } from "./demande-kua"

const DELAI = 180_000
/** Ce qu'Anthropic accepte par demande. */
const REPERES_MAX = 4

// --- La demande partie du moteur --------------------------------------------------------------------

const Repere = z.object({ type: z.string() }).optional()
const Demande = z.object({
  system: z.array(z.object({ text: z.string(), cache_control: Repere })),
  messages: z.array(z.unknown()),
  tools: z.array(z.unknown()),
})
const lireDemande = (brut: string) => Demande.parse(JSON.parse(brut))

/** Les objets, à toute profondeur, pour lesquels `porte` dit oui. */
function compter(valeur: unknown, porte: (objet: object) => boolean): number {
  if (!valeur || typeof valeur !== "object") return 0
  const dedans = Object.values(valeur).reduce<number>((somme, un) => somme + compter(un, porte), 0)
  return dedans + (porte(valeur) ? 1 : 0)
}

// --- La préparation seule ---------------------------------------------------------------------------

const CONSIGNE_AGENT = "CONSIGNE-DE-L-AGENT"
const PROJET = ["ENVIRONNEMENT-DU-PROJET", "CONSIGNES-DU-PROJET"]
const DE_LA_DEMANDE = "CONSIGNE-DE-LA-DEMANDE"

const claude: Provider.Model = {
  id: ModelV2.ID.make("claude-haiku-4-5"),
  providerID: ProviderV2.ID.make("kua"),
  api: { id: "claude-haiku-4-5", url: "https://example.com/v1", npm: "@ai-sdk/anthropic" },
  name: "Claude de l'essai",
  capabilities: {
    temperature: true,
    reasoning: false,
    attachment: false,
    toolcall: true,
    input: { text: true, audio: false, image: false, video: false, pdf: false },
    output: { text: true, audio: false, image: false, video: false, pdf: false },
    interleaved: false,
  },
  cost: { input: 0, output: 0, cache: { read: 0, write: 0 } },
  limit: { context: 200_000, output: 32_000 },
  status: "active",
  options: {},
  headers: {},
  release_date: "2026-01-01",
}
const autre: Provider.Model = {
  ...claude,
  id: ModelV2.ID.make("un-autre-modele"),
  api: { ...claude.api, id: "un-autre-modele", npm: "@ai-sdk/openai-compatible" },
}

const agent: Agent.Info = { name: "code", mode: "primary", options: {}, permission: [], prompt: CONSIGNE_AGENT }

/** Le texte système tel qu'il partait d'un seul tenant : rien ne doit s'y perdre ni s'y doubler. */
const texteEntier = () => [SystemPrompt.soul(), CONSIGNE_AGENT, ...PROJET, DE_LA_DEMANDE].join("\n")

/** Une extension qui touche au texte système par son accroche. */
function extension(retoucher: (system: unknown[]) => void = () => {}): Plugin.Interface {
  return {
    init: () => Effect.void,
    trigger: (name, _input, output) =>
      Effect.sync(() => {
        if (name !== "experimental.chat.system.transform") return output
        if (output && typeof output === "object" && "system" in output && Array.isArray(output.system))
          retoucher(output.system)
        return output
      }),
    list: () => Effect.succeed([]),
  }
}

async function preparer(
  input: {
    model?: Provider.Model
    system?: string[]
    demande?: string
    plugin?: Plugin.Interface
    messages?: ModelMessage[]
  } = {},
) {
  const model = input.model ?? claude
  const user: SessionV1.User = {
    id: MessageID.make("msg_essai"),
    sessionID: SessionID.make("ses_essai"),
    role: "user",
    time: { created: Date.now() },
    agent: agent.name,
    model: { providerID: model.providerID, modelID: model.id },
    system: input.demande ?? DE_LA_DEMANDE,
  }
  const flags = await Effect.runPromise(
    RuntimeFlags.Service.pipe(Effect.provide(RuntimeFlags.layer({ client: "test" }))),
  )
  return Effect.runPromise(
    LLMRequestPrep.prepare({
      user,
      sessionID: "ses_essai",
      model,
      agent,
      system: input.system ?? PROJET,
      messages: input.messages ?? [{ role: "user", content: "Bonjour" }],
      tools: { lire: aiTool({ description: "Lit", inputSchema: jsonSchema({ type: "object", properties: {} }) }) },
      provider: { id: model.providerID, name: "Essai", source: "config", env: [], options: {}, models: {} },
      auth: undefined,
      plugin: input.plugin ?? extension(),
      flags,
      isWorkflow: false,
    }),
  )
}

const systemes = (messages: ModelMessage[]) =>
  messages.flatMap((message) => (message.role === "system" ? [message.content] : []))

/** Une conversation où deux outils ont déjà été appelés. */
const APRES_DES_OUTILS: ModelMessage[] = [
  { role: "user", content: "Lis les deux fichiers" },
  ...["un", "deux"].flatMap((nom): ModelMessage[] => [
    { role: "assistant", content: [{ type: "tool-call", toolCallId: nom, toolName: "lire", input: {} }] },
    {
      role: "tool",
      content: [{ type: "tool-result", toolCallId: nom, toolName: "lire", output: { type: "text", value: nom } }],
    },
  ]),
]

let tenu: Awaited<ReturnType<typeof monter>>

beforeAll(async () => {
  tenu = await monter()
}, DELAI)

afterAll(toutFermer, 30_000)

describe("kua texte commun", () => {
  test(
    "nominal : deux projets, la même IA : outils et premier bloc identiques, le second porte le projet et le jour",
    async () => {
      const envoyer = async (nom: string, consigne: string) => {
        const dossier = tenu.projet(nom, { "AGENTS.md": `${consigne}\n` })
        return lireDemande(await tenu.envoyer(dossier, await tenu.session(dossier)))
      }
      const un = await envoyer("projet-quetzal", "CONSIGNE-quetzal")
      const deux = await envoyer("projet-tapir", "CONSIGNE-tapir")

      expect(JSON.stringify(un.tools)).toBe(JSON.stringify(deux.tools))
      expect(un.system).toHaveLength(2)
      expect(deux.system).toHaveLength(2)
      expect(un.system[0]).toEqual(deux.system[0])
      expect(un.system[0]!.cache_control).toBeDefined()

      const [commun, projet] = [un.system[0]!.text, un.system[1]!.text]
      for (const propre of [path.join("projet-quetzal", "AGENTS.md"), "CONSIGNE-quetzal", "Today's date:"]) {
        expect(projet).toContain(propre)
        expect(commun).not.toContain(propre)
      }
      expect(projet).not.toContain("CONSIGNE-tapir")
    },
    DELAI,
  )

  test(
    "limite : une conversation longue porte quatre repères de mémoire, pas cinq, outils compris",
    async () => {
      const dossier = tenu.projet("long")
      const session = await tenu.session(dossier)
      await tenu.envoyer(dossier, session, "Un")
      await tenu.envoyer(dossier, session, "Deux")
      const demande = lireDemande(await tenu.envoyer(dossier, session, "Trois"))

      expect(demande.tools.length).toBeGreaterThan(0)
      expect(demande.messages.length).toBeGreaterThanOrEqual(5)
      expect(compter(demande, (objet) => "cache_control" in objet)).toBe(REPERES_MAX)
      expect(demande.system.map((bloc) => bloc.cache_control !== undefined)).toEqual([true, true])
    },
    DELAI,
  )

  test("limite : après des appels d'outils, les deux blocs et les deux derniers messages font quatre repères", async () => {
    const prete = await preparer({ messages: APRES_DES_OUTILS })
    const parties = ProviderTransform.message(prete.messages, claude, prete.messageTransformOptions)
    const marques = compter(parties, (objet) => "anthropic" in objet && JSON.stringify(objet.anthropic).includes("cacheControl"))
    expect(marques).toBe(REPERES_MAX)
  })

  test("nominal : le commun puis le reste, sans rien perdre ni doubler (agent personnalisé, consigne de la demande)", async () => {
    const prete = await preparer()
    const commun = [SystemPrompt.soul(), CONSIGNE_AGENT].join("\n")
    expect(systemes(prete.messages)).toEqual([commun, [...PROJET, DE_LA_DEMANDE].join("\n")])
    expect(prete.system.join("\n")).toBe(texteEntier())
  })

  test("nominal : une IA qui n'est pas Claude reçoit un seul message système, le même texte qu'avant", async () => {
    const prete = await preparer({ model: autre })
    expect(systemes(prete.messages)).toEqual([texteEntier()])
    expect(prete.system).toEqual([texteEntier()])
  })

  test("limite : sans rien de propre au projet, un seul bloc et aucun vide", async () => {
    const prete = await preparer({ system: [], demande: "" })
    expect(systemes(prete.messages)).toEqual([[SystemPrompt.soul(), CONSIGNE_AGENT].join("\n")])
  })

  test("limite : quand la mémoire automatique d'Anthropic est demandée, sans repères explicites, un seul bloc", async () => {
    const prete = await preparer({ model: { ...claude, options: { cacheControl: { type: "ephemeral" } } } })
    expect(systemes(prete.messages)).toEqual([texteEntier()])
  })

  test("limite : un morceau ajouté par une extension rejoint le second bloc", async () => {
    const prete = await preparer({ plugin: extension((system) => system.push("AJOUT")) })
    expect(prete.system).toHaveLength(2)
    expect(prete.system.join("\n")).toBe(`${texteEntier()}\nAJOUT`)
  })

  test("échec : une extension qui réécrit le texte commun : son texte part tel quel, en un bloc", async () => {
    const prete = await preparer({ plugin: extension((system) => system.splice(0, 1, "REECRIT")) })
    expect(systemes(prete.messages)).toEqual(["REECRIT"])
  })
})
