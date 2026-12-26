// kua_change: fichier propre à Kua (« les copies d'une conversation »).
// La copie dans la vraie fenêtre à plusieurs agents (AgentManagerApp, ses fournisseurs et son composeur), sous
// happy-dom. L'extension est simulée par `post`. Un scénario par lancement (premier argument).
import assert from "node:assert/strict"
import { Window } from "happy-dom"
import type { WebviewMessage } from "../../../webview-ui/src/types/messages"

const window = new Window({ url: "http://localhost" })
Object.defineProperty(window, "origin", { value: window.location.origin })
Object.defineProperty(window.document, "hasFocus", { value: () => true })
const sent: WebviewMessage[] = []
const api = {
  postMessage: (message: WebviewMessage) => {
    sent.push(message)
  },
  getState: () => undefined,
  setState: () => {},
}

Object.assign(globalThis, {
  window,
  document: window.document,
  navigator: window.navigator,
  localStorage: window.localStorage,
  Node: window.Node,
  Element: window.Element,
  HTMLElement: window.HTMLElement,
  HTMLHeadElement: window.HTMLHeadElement,
  HTMLInputElement: window.HTMLInputElement,
  HTMLTextAreaElement: window.HTMLTextAreaElement,
  SVGElement: window.SVGElement,
  MutationObserver: window.MutationObserver,
  IntersectionObserver: window.IntersectionObserver,
  ResizeObserver: window.ResizeObserver,
  CustomEvent: window.CustomEvent,
  customElements: window.customElements,
  Event: window.Event,
  MessageEvent: window.MessageEvent,
  requestAnimationFrame: window.requestAnimationFrame.bind(window),
  cancelAnimationFrame: window.cancelAnimationFrame.bind(window),
  getComputedStyle: window.getComputedStyle.bind(window),
  acquireVsCodeApi: () => api,
})

const { render } = await import("solid-js/web")
const { AgentManagerApp } = await import("../../../webview-ui/agent-manager/AgentManagerApp")
const { post } = await import("../../../webview-ui/src/utils/webview-message")

// Voir copie.tsx : le `postMessage` de la page à elle-même est tenu pour sûr par le navigateur, pas par happy-dom.
Object.defineProperty(window, "postMessage", {
  value: (message: unknown) => window.setTimeout(() => post(message), 0),
})

const host = document.createElement("div")
document.body.append(host)
const dispose = render(() => <AgentManagerApp />, host)

// Des minuteries de la fenêtre se répètent sans fin : on attend un temps fixe, pas « que tout soit fini ».
const settle = () => new Promise<void>((fin) => setTimeout(fin, 50))
const emit = async (data: { type: string; [key: string]: unknown }) => {
  post(structuredClone(data))
  await settle()
}
const input = () => {
  const element = host.querySelector<HTMLTextAreaElement>("textarea.prompt-input")
  assert(element, "composeur absent")
  return element
}
const type = async (text: string) => {
  input().value = text
  input().dispatchEvent(new window.Event("input", { bubbles: true }))
  await settle()
}
const enter = async () => {
  input().dispatchEvent(new window.KeyboardEvent("keydown", { key: "Enter", bubbles: true }))
  await settle()
}
const envois = () => sent.filter((message) => message.type === "sendMessage" || message.type === "sendCommand")

const IMAGE = "data:image/png;base64,iVBORw0KGgo="
const date = "2026-01-02T03:04:05.000Z"
const conversation = (id: string) => ({ id, title: id, createdAt: date, updatedAt: date })
const demande = (id: string, parts: Record<string, unknown>[]) => ({
  id,
  sessionID: "source",
  role: "user",
  createdAt: date,
  time: { created: 1 },
  parts: parts.map((part, rang) => ({ id: `${id}-${rang}`, sessionID: "source", messageID: id, ...part })),
})
const messages = [
  demande("msg_1", [{ type: "text", text: "Premier message" }]),
  demande("msg_2", [
    { type: "text", text: "Regarde cette image" },
    { type: "file", mime: "image/png", url: IMAGE, filename: "ecran.png" },
  ]),
]

const creer = (id: string) => emit({ type: "sessionCreated", session: conversation(id) })
const aller = (id: string) => emit({ type: "agentManager.revealSession", sessionId: id })
/** Ce que l'extension envoie après une copie (AgentManagerProvider.onForkSession, puis l'enregistrement). */
const copier = async (messageID?: string) => {
  await emit({ type: "agentManager.sessionForked", sessionId: "copie", forkedFromId: "source", messageID })
  await creer("copie")
  await emit({ type: "messagesLoaded", sessionID: "copie", messages: [] })
}
/** Envoie ce que porte la zone de saisie et rend le message parti, qui dit la conversation ouverte. */
const envoyer = async () => {
  await enter()
  const boutons = [...host.querySelectorAll("button")]
    .filter((b) => /send|envoy|prompt\.action/i.test(b.getAttribute("aria-label") ?? ""))
    .map((b) => `${b.getAttribute("aria-label")} disabled=${b.disabled} aria=${b.getAttribute("aria-disabled")}`)
  const composeurs = host.querySelectorAll("textarea.prompt-input").length
  const etat = `saisie « ${input().value} » bloquée=${input().disabled} composeurs=${composeurs} boutons=${boutons} envoyés=${sent.map((m) => m.type)}`
  assert.equal(envois().length, 1, `un seul envoi, sur Entrée ; ${etat}`)
  const parti = envois()[0]
  assert(parti?.type === "sendMessage")
  return parti
}

const scenarios: Record<string, () => Promise<void>> = {
  "texte et image": async () => {
    await copier("msg_2")
    assert.equal(input().value, "Regarde cette image")
    assert.equal(envois().length, 0, "rien ne part tout seul")
    const parti = await envoyer()
    assert.equal(parti.sessionID, "copie", "la copie doit être ouverte")
    assert.equal(parti.text, "Regarde cette image")
    assert.deepEqual(
      parti.files?.map((file) => file.url),
      [IMAGE],
    )
  },
  "brouillons intacts": async () => {
    await type("brouillon de la source")
    await creer("autre")
    await aller("autre")
    await type("brouillon d'une autre conversation")
    await copier("msg_2")
    assert.equal(input().value, "Regarde cette image")
    await aller("autre")
    assert.equal(input().value, "brouillon d'une autre conversation")
    await aller("source")
    assert.equal(input().value, "brouillon de la source")
    await aller("copie")
    assert.equal(input().value, "Regarde cette image")
    assert.equal(envois().length, 0, "rien ne part tout seul")
  },
  "conversation entière": async () => {
    await type("brouillon de la source")
    await copier()
    assert.equal(input().value, "")
    await aller("source")
    assert.equal(input().value, "brouillon de la source")
    await aller("copie")
    await type("suite")
    assert.equal((await envoyer()).sessionID, "copie")
  },
  "autre projet": async () => {
    await type("brouillon de la source")
    await emit({
      type: "agentManager.sessionForked",
      projectId: "autre-projet",
      sessionId: "copie",
      forkedFromId: "ailleurs",
      messageID: "msg_2",
    })
    assert.equal(input().value, "brouillon de la source")
    assert.equal((await envoyer()).sessionID, "source")
  },
}

try {
  await settle()
  const model = { providerID: "faux", modelID: "faux-modele" }
  await emit({ type: "ready", serverInfo: { port: 1 } })
  await emit({ type: "agentsLoaded", agents: [{ name: "code" }], defaultAgent: "code" })
  await emit({ type: "recentsLoaded", recents: [model] })
  await emit({
    type: "providersLoaded",
    ready: true,
    organizationId: null,
    providers: {
      faux: { id: "faux", name: "Faux", models: { "faux-modele": { id: "faux-modele", name: "Faux modele" } } },
    },
    connected: ["faux"],
    defaults: { faux: "faux-modele" },
    defaultSelection: model,
    authMethods: {},
    authStates: {},
  })
  // Sans les réglages, le composeur retient l'envoi (`pret`, PromptInput).
  const features = { indexing: false, sandboxControls: false, backgroundSubagents: false }
  await emit({ type: "configLoaded", config: {}, globalConfig: {}, projectConfig: {}, settings: {}, features })
  await creer("source")
  await aller("source")
  await emit({ type: "messagesLoaded", sessionID: "source", messages })
  assert.equal(input().value, "", "la conversation de départ est ouverte, zone de saisie vide")
  sent.length = 0

  const jouer = scenarios[process.argv[2]!]
  assert(jouer, "scénario inconnu")
  await jouer()
} finally {
  dispose()
}

process.exit(0)
