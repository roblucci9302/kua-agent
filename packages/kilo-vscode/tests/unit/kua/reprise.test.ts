// kua_change: fichier propre à Kua (N5a, « Réessayer qui marche »).
// La règle de reprise du panneau (continuation(), qui pilote Réessayer, le bouton « Continuer » et Entrée à vide)
// accepte une erreur du modèle que le moteur sait réessayer, arrivée en fin de tour : APIError marquée réessayable
// ou de statut 5xx. Un accès refusé (401, 403) se reprend aussi (M6b-2). Jamais un ProviderAuthError, un 402, une autre 4xx non
// réessayable, ni un tour de mission (demande sans texte
// de l'utilisateur). Même table que le moteur (packages/opencode/test/kua/reprise.test.ts). Puis la carte
// d'erreur réelle, rendue par la fixture tests/fixtures/kua/reprise.tsx dans un processus Bun à part
// (construite comme celle de carte-accord.test.ts) : Réessayer présent ou absent, carte cachée après le clic.
import { describe, expect, it } from "bun:test"
import { unlinkSync } from "node:fs"
import path from "node:path"
import { build } from "esbuild"
import { solidPlugin } from "esbuild-plugin-solid"
import { continuation } from "../../../webview-ui/src/context/session-continuation"
import type { Message, Part } from "../../../webview-ui/src/types/messages"

const root = path.resolve(import.meta.dir, "../../..")
const webview = path.join(root, "webview-ui")
const fixture = path.join(root, "tests/fixtures/kua/reprise.tsx")

// Table partagée avec le moteur : nom du cas, erreur du message de l'assistant, demande écrite par l'utilisateur
// (sinon : seulement du texte synthétique, comme un tour de /goal), reprise attendue.
const PANNE = { message: "Internal Server Error", statusCode: 500, isRetryable: true }
const TABLE: { cas: string; erreur: { name: string; data: Record<string, unknown> }; ecrite: boolean; reprise: boolean }[] = [
  { cas: "panne épuisée (500 réessayable)", erreur: { name: "APIError", data: PANNE }, ecrite: true, reprise: true },
  {
    cas: "connexion coupée réessayable",
    erreur: { name: "APIError", data: { message: "Connection refused", isRetryable: true } },
    ecrite: true,
    reprise: true,
  },
  {
    cas: "5xx que le fournisseur ne marque pas réessayable",
    erreur: { name: "APIError", data: { message: "Bad Gateway", statusCode: 502, isRetryable: false } },
    ecrite: true,
    reprise: true,
  },
  { cas: "abandon (inchangé)", erreur: { name: "MessageAbortedError", data: { message: "Aborted" } }, ecrite: true, reprise: true },
  {
    cas: "accès refusé (401)",
    erreur: { name: "APIError", data: { message: "Invalid API key", statusCode: 401, isRetryable: false } },
    ecrite: true,
    reprise: true,
  },
  {
    cas: "accès refusé (403)",
    erreur: { name: "APIError", data: { message: "Forbidden", statusCode: 403, isRetryable: false } },
    ecrite: true,
    reprise: true,
  },
  {
    cas: "accès refusé pendant un tour de mission",
    erreur: { name: "APIError", data: { message: "Forbidden", statusCode: 403, isRetryable: false } },
    ecrite: false,
    reprise: false,
  },
  {
    cas: "limite du jour (402)",
    erreur: { name: "APIError", data: { message: "Plafond", statusCode: 402, isRetryable: false } },
    ecrite: true,
    reprise: false,
  },
  {
    cas: "402 marqué réessayable",
    erreur: { name: "APIError", data: { message: "Plafond", statusCode: 402, isRetryable: true } },
    ecrite: true,
    reprise: false,
  },
  {
    cas: "429 non réessayable",
    erreur: { name: "APIError", data: { message: "Too Many Requests", statusCode: 429, isRetryable: false } },
    ecrite: true,
    reprise: false,
  },
  {
    cas: "erreur d'authentification du fournisseur",
    erreur: { name: "ProviderAuthError", data: { providerID: "faux", message: "Clé refusée" } },
    ecrite: true,
    reprise: false,
  },
  {
    cas: "4xx non réessayable (400)",
    erreur: { name: "APIError", data: { message: "Bad Request", statusCode: 400, isRetryable: false } },
    ecrite: true,
    reprise: false,
  },
  {
    cas: "contexte dépassé",
    erreur: { name: "ContextOverflowError", data: { message: "context length exceeded" } },
    ecrite: true,
    reprise: false,
  },
  { cas: "erreur inconnue", erreur: { name: "UnknownError", data: { message: "boom" } }, ecrite: true, reprise: false },
  { cas: "tour de mission en panne", erreur: { name: "APIError", data: PANNE }, ecrite: false, reprise: false },
]

// Un refus arrête l'agent (« refus en conversation pleine »). Table partagée avec le moteur : nom du cas, erreur de chaque
// outil du dernier message, abandon par Stop, reprise attendue. Les textes sont écrits en dur, comme le moteur les range : s'ils
// changent d'un côté, les essais le disent.
const SEUL = "The user rejected permission to use this specific tool call."
const AVEC = `${SEUL.slice(0, -1)} with the following feedback: lance les essais`
const REFUS: { cas: string; outils: string[]; stop?: boolean; reprise: boolean }[] = [
  { cas: "refus sans message", outils: [SEUL], reprise: false },
  { cas: "refus avec message", outils: [AVEC], reprise: true },
  { cas: "refus avec message, l'autre carte refusée avec lui", outils: [AVEC, SEUL], reprise: false },
  { cas: "commande ratée", outils: ["Command exited with code 1"], reprise: true },
  { cas: "commande ratée dont l'erreur cite un refus", outils: [`make: ${SEUL}`], reprise: true },
  { cas: "refus puis Stop", outils: [SEUL], stop: true, reprise: false },
  { cas: "Stop sans refus", outils: ["Tool execution aborted"], stop: true, reprise: true },
  { cas: "question écartée", outils: ["The user dismissed this question"], reprise: true },
]
const ABANDON = { name: "MessageAbortedError", data: { message: "Aborted" } }

const user: Message = { id: "user", sessionID: "session", role: "user", createdAt: "2026-01-01" }
const base = {
  id: "session",
  status: "idle",
  submitting: false,
  blocked: false,
  loading: false,
  reverted: false,
}

function entree(
  erreur: { name: string; data: Record<string, unknown> } | undefined,
  ecrite: boolean,
  outils: string[] = [],
) {
  const assistant: Message = {
    id: "assistant",
    sessionID: "session",
    role: "assistant",
    parentID: user.id,
    createdAt: "2026-01-01",
    ...(erreur ? { error: erreur } : {}),
    ...(outils.length > 0 ? { finish: "tool-calls" } : {}),
  }
  const texte: Part = {
    id: "texte",
    sessionID: "session",
    messageID: user.id,
    type: "text",
    text: ecrite ? "Explique ce code" : "Continue working toward the goal.",
    ...(ecrite ? {} : { synthetic: true }),
  }
  const refus = outils.map(
    (error, rang): Part => ({
      id: `outil-${rang}`,
      sessionID: "session",
      messageID: assistant.id,
      type: "tool",
      tool: "bash",
      state: { status: "error", input: {}, error },
    }),
  )
  return { ...base, messages: [user, assistant], parts: (id: string): Part[] => (id === user.id ? [texte] : refus) }
}

describe("kua reprise panneau", () => {
  for (const ligne of TABLE) {
    it(`continuation() : ${ligne.cas} → ${ligne.reprise ? "reprise" : "refus"}`, () => {
      expect(continuation(entree(ligne.erreur, ligne.ecrite))).toBe(ligne.reprise ? "assistant" : undefined)
    })
  }

  it("continuation() : la panne n'est reprise qu'en fin de tour, session au repos", () => {
    const panne = entree({ name: "APIError", data: PANNE }, true)
    expect(continuation({ ...panne, messages: [...panne.messages, { ...user, id: "suivante" }] })).toBeUndefined()
    expect(continuation({ ...panne, status: "busy" })).toBeUndefined()
  })

  it("carte réelle : Réessayer après une panne épuisée, absent pour une mission, carte cachée après le clic", async () => {
    const solid = path.dirname(Bun.resolveSync("solid-js/package.json", webview))
    const aliases: Record<string, string> = {
      "solid-js": path.join(solid, "dist/solid.js"),
      "solid-js/web": path.join(solid, "web/dist/web.js"),
      "solid-js/store": path.join(solid, "store/dist/store.js"),
    }
    const dedupe = {
      name: "solid-dedupe",
      setup(ctx: Parameters<NonNullable<Parameters<typeof build>[0]["plugins"]>[number]["setup"]>[0]) {
        ctx.onResolve({ filter: /^solid-js(\/web|\/store)?$/ }, (args) => ({ path: aliases[args.path] }))
        ctx.onResolve({ filter: /\?worker&url$/ }, (args) => ({ path: args.path, namespace: "worker-url" }))
        ctx.onLoad({ filter: /.*/, namespace: "worker-url" }, () => ({
          contents: "export default undefined",
          loader: "js",
        }))
      },
    }
    const result = await build({
      entryPoints: [fixture],
      bundle: true,
      conditions: ["browser"],
      external: ["happy-dom"],
      format: "esm",
      logLevel: "silent",
      loader: { ".css": "empty", ".svg": "dataurl" },
      platform: "node",
      plugins: [dedupe, solidPlugin()],
      target: "es2022",
      write: false,
    })
    const file = path.join(root, `.reprise-${crypto.randomUUID()}.mjs`)
    await Bun.write(file, result.outputFiles[0]!.contents)
    try {
      const child = Bun.spawnSync(["bun", file], { cwd: webview, stdout: "pipe", stderr: "pipe" })
      const output = child.stdout.toString() + child.stderr.toString()
      expect(child.exitCode, output).toBe(0)
    } finally {
      unlinkSync(file)
    }
  }, 30_000)
})

describe("kua refus arrete", () => {
  for (const ligne of REFUS) {
    it(`continuation() : ${ligne.cas} → ${ligne.reprise ? "reprise" : "arrêt"}`, () => {
      const cible = continuation(entree(ligne.stop ? ABANDON : undefined, true, ligne.outils))
      expect(cible).toBe(ligne.reprise ? "assistant" : undefined)
    })
  }
})
