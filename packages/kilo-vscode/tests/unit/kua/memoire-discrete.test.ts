// kua_change: essais de Kua. Le résumé que la mémoire fait en arrière-plan rate parfois (réponse mal formée de l'IA) : un
// résumé de secours est gardé, il n'y a rien à faire ; aucune bulle ne couvre la saisie. Une vraie panne se montre encore.
import { describe, expect, it } from "bun:test"

// Le faux « vscode » vient de tests/setup/vscode-mock.ts.
const { KiloProvider } = await import("../../../src/KiloProvider")

type Interne = {
  currentSession: { id: string } | null
  trackedSessionIds: Set<string>
  webview: { postMessage(message: unknown): Promise<unknown> } | null
  handleEvent(event: unknown, directory?: string): void
  memory: { idle(): Promise<void> }
}

/** Ce que la page reçoit quand la mémoire annonce cette panne. */
async function recus(reason: string) {
  const posts: { type?: string }[] = []
  const status = async () => ({ data: { root: "", state: { enabled: true }, index: { estimatedTokens: 0 } } })
  // as never : le panneau ne lit ici que l'état de la mémoire.
  const provider = new KiloProvider({} as never, { getClient: () => ({ memory: { status } }) } as never)
  const interne = provider as unknown as Interne
  interne.webview = { postMessage: async (message) => posts.push(message as { type?: string }) }
  interne.currentSession = { id: "ses_1" }
  interne.trackedSessionIds.add("ses_1")
  provider.setSessionDirectory("ses_1", "/projet")
  interne.handleEvent({ type: "memory.error", properties: { sessionID: "ses_1", reason } }, "/projet")
  await interne.memory.idle()
  return posts.map((post) => post.type)
}

describe("kua mémoire discrète", () => {
  for (const reason of ["digest parse_error", "consolidate parse_error"])
    it(`« ${reason} » : aucune bulle, l'état de la mémoire est relu`, async () => {
      const types = await recus(reason)
      expect(types).not.toContain("memoryEvent")
      expect(types).toContain("memoryLoaded")
    })

  it("une autre panne se montre toujours", async () => {
    expect(await recus("disk is full")).toContain("memoryEvent")
  })
})
