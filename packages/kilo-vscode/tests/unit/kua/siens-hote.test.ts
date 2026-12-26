// Essai de Kua (M12b-2). Le moteur joint `siens` à sa configuration ; elle doit arriver au panneau par chaque chemin de
// l'hôte : ouverture, relecture, enregistrement, fournisseur ajouté ou retiré. Sinon l'écran repart de la liste mêlée.
import { describe, expect, it } from "bun:test"
import { handleWorkStyleApplyMessage } from "../../../src/kilo-provider/work-style-apply-handler"
import { disconnectProvider, saveCustomProvider } from "../../../src/provider-actions"
import { type Recue, sienne } from "../../../webview-ui/src/kua/siens"

// vscode mock is provided by the shared preload (tests/setup/vscode-mock.ts)
const { KiloProvider } = await import("../../../src/KiloProvider")

type Message = { type: string; config: Recue; collections?: unknown; bindings: { global: { id: string } } }

const SIENS = { permission: { bash: { "*": "ask" } } } as const
const PROVIDER = { name: "Essai", options: { baseURL: "https://example.invalid/v1" }, models: { un: { name: "Un" } } }
const melee = { permission: { bash: { "*": "allow" } }, provider: { essai: PROVIDER } }
const recue = { ...melee, siens: SIENS }

function moteur(config: object = recue) {
  const cible = (scope: string) => ({ scope, path: `/${scope}`, revision: "1", exists: true, writable: true, raw: {} })
  const collections = { mcp: [{ key: "s", source: "project", local: { type: "local" } }] }
  const overlay = { effective: config, global: {}, project: {}, collections, targets: { global: cible("global"), project: cible("project") } }
  const ecrits: Array<{ config: { permission?: unknown } }> = []
  const lire = async () => ({ data: config })
  const vrai = async () => ({ data: true })
  const client = {
    global: {
      config: {
        get: async () => ({ data: { provider: { essai: PROVIDER } } }),
        update: async (ecrit: { config: { permission?: unknown } }) => (ecrits.push(ecrit), { data: {} }),
      },
    },
    config: {
      get: lire,
      update: vrai,
      overlay: async () => ({ data: overlay }),
      overlayUpdate: async () => ({ data: overlay }),
    },
    auth: { set: vrai, remove: vrai },
    experimental: { capabilities: { get: async () => ({ data: {} }) } },
  }
  return { client, ecrits }
}

/** Chaque message porte de quoi montrer les autorisations de l'utilisateur, pas celles du projet. */
function verifier(messages: Message[], types: string[]) {
  const configs = messages.filter((un) => un.type.startsWith("config"))
  expect(configs.map((un) => un.type)).toEqual(types)
  for (const { config } of configs) expect(sienne(config, {}).permission).toEqual(SIENS.permission)
}

describe("kua projet : reglages de l'utilisateur, hote", () => {
  it("à l'ouverture, à la relecture et après un enregistrement", async () => {
    const { client } = moteur()
    const provider = new KiloProvider({} as never, { drainPendingPrompts: async () => {}, getClient: () => client } as never)
    const messages: Message[] = []
    provider.postMessage = (message) => void messages.push(message as Message)
    const interne = provider as unknown as {
      fetchAndSendConfig(): Promise<void>
      fetchAndSendConfigUpdated(): Promise<void>
      handleUpdateConfig(...args: unknown[]): Promise<void>
      cachedConfigMessage: Message
    }
    Object.assign(interne, { connectionState: "connected", configSettings: () => ({}) })
    await interne.fetchAndSendConfig()
    await interne.fetchAndSendConfigUpdated()
    await interne.handleUpdateConfig({ model: "a/b" }, {}, [], [], messages.at(-1)!.bindings.global.id)
    verifier([...messages, interne.cachedConfigMessage], ["configLoaded", "configUpdated", "configUpdated", "configLoaded"])
    // À qui est chaque serveur, et ce qui en est écrit : après un enregistrement aussi, la page montre l'état du fichier.
    for (const { collections } of [...messages, interne.cachedConfigMessage]) expect(collections).toHaveProperty("mcp.0.key", "s")
  })

  it("après l'ajout et le retrait d'un fournisseur", async () => {
    const { client } = moteur()
    const messages: Message[] = []
    const garder = (message: unknown) => void messages.push(message as Message)
    const ctx = {
      client,
      postMessage: garder,
      getErrorMessage: String,
      workspaceDir: "/projet",
      disposeGlobal: async () => {},
      fetchAndSendProviders: async () => {},
    } as never
    await saveCustomProvider(ctx, "1", "essai", PROVIDER, undefined, false, null, garder)
    verifier(messages.splice(0), ["configLoaded", "configUpdated"])
    await disconnectProvider(ctx, "2", "essai", null, garder)
    verifier(messages, ["configLoaded", "configUpdated"])
  })

  it("un projet n'annule pas le style prudent choisi à l'accueil ; un choix de l'utilisateur est gardé", async () => {
    const choisir = async (config: object) => {
      const { client, ecrits } = moteur(config)
      await handleWorkStyleApplyMessage({
        message: { type: "applyWorkStyle", style: "human-in-the-loop" },
        connection: { getClientAsync: async () => client } as never,
        directory: "/projet",
        post: () => {},
      })
      return ecrits.at(-1)?.config.permission
    }
    expect(await choisir({ ...melee, siens: {} })).toMatchObject({ edit: "ask", external_directory: "ask" })
    expect(await choisir(recue)).toBeUndefined()
    expect(await choisir(melee)).toBeUndefined()
  })
})
