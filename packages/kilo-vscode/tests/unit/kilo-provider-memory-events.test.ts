import { describe, expect, it } from "bun:test"
import type { KiloClient } from "@kilocode/sdk/v2/client"

// vscode mock is provided by the shared preload (tests/setup/vscode-mock.ts)
const { KiloProvider } = await import("../../src/KiloProvider")

type Internals = {
  currentSession: { id: string } | null
  trackedSessionIds: Set<string>
  webview: { postMessage(message: unknown): Promise<unknown> } | null
  handleEvent(event: unknown, directory?: string): void
  memory: { idle(): Promise<void> }
}

function status(root: string) {
  return {
    root: `${root}/.kilo/memory`,
    state: {
      enabled: true,
      autoConsolidate: true,
      stats: {
        lastInjectedSessionID: "",
        lastInjectedTokens: 0,
        lastOperationCount: 0,
      },
    },
    index: { estimatedTokens: 0 },
  }
}

describe("KiloProvider memory events", () => {
  it("routes tracked background memory events to their session directory", async () => {
    const calls: string[] = []
    const posts: unknown[] = []
    const client = {
      memory: {
        status: async (input: { directory: string }) => {
          calls.push(input.directory)
          return { data: status(input.directory) }
        },
      },
    } as unknown as KiloClient
    const provider = new KiloProvider(
      {} as never,
      {
        getClient: () => client,
      } as never,
    )
    const item = provider as unknown as Internals
    item.webview = { postMessage: async (message) => posts.push(message) }
    item.currentSession = { id: "ses_active" }
    item.trackedSessionIds.add("ses_active")
    item.trackedSessionIds.add("ses_bg")
    provider.setSessionDirectory("ses_bg", "/worktree")

    item.handleEvent(
      {
        type: "memory.updated",
        properties: {
          sessionID: "ses_bg",
          detail: { type: "saved", message: "Saved project memory" },
        },
      },
      "/worktree",
    )
    await item.memory.idle()

    expect(posts).toContainEqual({
      type: "memoryEvent",
      sessionID: "ses_bg",
      detail: { type: "saved", message: "Saved project memory" },
    })
    expect(posts).toContainEqual(expect.objectContaining({ type: "memoryLoaded", sessionID: "ses_bg" }))
    expect(posts).not.toContainEqual(expect.objectContaining({ type: "memoryEvent", sessionID: "ses_active" }))
    expect(calls).toEqual(["/worktree"])
  })

  it("also refreshes the active session for same-directory memory events", async () => {
    const calls: string[] = []
    const posts: unknown[] = []
    const client = {
      memory: {
        status: async (input: { directory: string }) => {
          calls.push(input.directory)
          return { data: status(input.directory) }
        },
      },
    } as unknown as KiloClient
    const provider = new KiloProvider(
      {} as never,
      {
        getClient: () => client,
      } as never,
    )
    const item = provider as unknown as Internals
    item.webview = { postMessage: async (message) => posts.push(message) }
    item.currentSession = { id: "ses_active" }
    item.trackedSessionIds.add("ses_active")
    item.trackedSessionIds.add("ses_bg")
    provider.setSessionDirectory("ses_active", "/repo")
    provider.setSessionDirectory("ses_bg", "/repo")

    item.handleEvent(
      {
        type: "memory.updated",
        properties: {
          sessionID: "ses_bg",
          detail: { type: "saved", message: "Saved project memory" },
        },
      },
      "/repo",
    )
    await item.memory.idle()

    expect(posts).toContainEqual({
      type: "memoryEvent",
      sessionID: "ses_bg",
      detail: { type: "saved", message: "Saved project memory" },
    })
    expect(posts).toContainEqual({
      type: "memoryEvent",
      sessionID: "ses_active",
      detail: { type: "saved", message: "Saved project memory" },
    })
    expect(posts).toContainEqual(expect.objectContaining({ type: "memoryLoaded", sessionID: "ses_bg" }))
    expect(posts).toContainEqual(expect.objectContaining({ type: "memoryLoaded", sessionID: "ses_active" }))
    expect(calls).toEqual(["/repo", "/repo"])
  })

  it("refreshes status without forwarding transient memory errors", async () => {
    const calls: string[] = []
    const posts: unknown[] = []
    const client = {
      memory: {
        status: async (input: { directory: string }) => {
          calls.push(input.directory)
          return { data: status(input.directory) }
        },
      },
    } as unknown as KiloClient
    const provider = new KiloProvider(
      {} as never,
      {
        getClient: () => client,
      } as never,
    )
    const item = provider as unknown as Internals
    item.webview = { postMessage: async (message) => posts.push(message) }
    item.currentSession = { id: "ses_active" }
    item.trackedSessionIds.add("ses_active")
    provider.setSessionDirectory("ses_active", "/repo")

    item.handleEvent(
      {
        type: "memory.error",
        properties: { sessionID: "ses_active", reason: "transient" },
      },
      "/repo",
    )
    await item.memory.idle()

    expect(posts).not.toContainEqual(expect.objectContaining({ type: "memoryEvent" }))
    expect(posts).toContainEqual(expect.objectContaining({ type: "memoryLoaded", sessionID: "ses_active" }))
    expect(calls).toEqual(["/repo"])
  })

  it("uses the project directory when toggling memory", async () => {
    const calls: unknown[] = []
    const client = {
      memory: {
        status: async (input: { directory: string }) => {
          calls.push(["status", input.directory])
          return { data: status(input.directory) }
        },
        disable: async (input: { directory: string }) => {
          calls.push(["disable", input.directory])
          return { data: { root: `${input.directory}/.kilo/memory`, state: status(input.directory).state } }
        },
      },
    } as unknown as KiloClient
    const posts: unknown[] = []
    const provider = new KiloProvider(
      {} as never,
      {
        getClient: () => client,
      } as never,
      undefined,
      { projectDirectory: "/repo/project" },
    )
    const item = provider as unknown as Internals
    item.webview = { postMessage: async (message) => posts.push(message) }
    item.currentSession = { id: "ses_active" }

    await provider.toggleMemory("ses_active")

    expect(calls).toEqual([
      ["status", "/repo/project"],
      ["disable", "/repo/project"],
      ["status", "/repo/project"],
    ])
    expect(posts).toContainEqual(expect.objectContaining({ type: "memoryLoaded", sessionID: "ses_active" }))
  })
})

// kua_change: start - le résumé que la mémoire fait en arrière-plan rate parfois (réponse mal formée de l'IA) : Kua se
// débrouille sans lui, il n'y a rien à faire ; aucune bulle ne couvre la saisie. Une vraie panne se montre encore. Écrit ici,
// où le panneau est déjà chargé : le charger plus tôt dans la suite donne son faux « vscode » aux essais suivants.
async function recusPour(reason: string) {
  const posts: { type?: string }[] = []
  const client = { memory: { status: async () => ({ data: status("/projet") }) } }
  const provider = new KiloProvider({} as never, { getClient: () => client } as never)
  const item = provider as unknown as Internals
  item.webview = { postMessage: async (message) => posts.push(message as { type?: string }) }
  item.currentSession = { id: "ses_1" }
  item.trackedSessionIds.add("ses_1")
  provider.setSessionDirectory("ses_1", "/projet")
  item.handleEvent({ type: "memory.error", properties: { sessionID: "ses_1", reason } }, "/projet")
  await item.memory.idle()
  return posts.map((post) => post.type)
}

describe("kua mémoire discrète", () => {
  for (const reason of ["digest parse_error", "consolidate parse_error"])
    it(`« ${reason} » : aucune bulle, l'état de la mémoire est relu`, async () => {
      const types = await recusPour(reason)
      expect(types).not.toContain("memoryEvent")
      expect(types).toContain("memoryLoaded")
    })

  it("une autre panne se montre toujours", async () => {
    expect(await recusPour("disk is full")).toContain("memoryEvent")
  })
})
// kua_change: end
