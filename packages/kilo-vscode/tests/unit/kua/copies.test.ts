// kua_change: essais de Kua (« les copies d'une conversation ») : la fenêtre à plusieurs agents fait comme la barre
// latérale (message remis en saisie, « (copie) »), une réponse en cours n'empêche plus la copie, une panne se dit.
import { afterAll, afterEach, describe, expect, it, mock } from "bun:test"
import * as fs from "node:fs"
import * as os from "node:os"
import * as path from "node:path"
import * as vscode from "vscode"
import { build } from "esbuild"
import { solidPlugin } from "esbuild-plugin-solid"
import { handleForkSession } from "../../../src/kilo-provider/fork-session"
import { t } from "../../../src/services/i18n"

const { AgentManagerProvider } = await import("../../../src/agent-manager/AgentManagerProvider")

const racine = path.resolve(import.meta.dir, "../../..")
const depot = path.resolve(racine, "../..")
const PANNE = "La conversation n'a pas été copiée. Réessaie dans un instant."

const poses: (() => void)[] = []
function poser(objet: object, cle: string, valeur: unknown) {
  const avant = Object.getOwnPropertyDescriptor(objet, cle)
  Object.defineProperty(objet, cle, { configurable: true, writable: true, value: valeur })
  poses.push(() => {
    if (avant) Object.defineProperty(objet, cle, avant)
    else Reflect.deleteProperty(objet, cle)
  })
}
afterEach(() => {
  for (const remettre of poses.splice(0).reverse()) remettre()
})
/** Kua en français ; rend les avis d'erreur que l'éditeur aurait montrés. */
function enFrancais() {
  const avis: string[] = []
  poser(vscode.workspace, "getConfiguration", () => ({
    get: (cle: string, repli?: unknown) => (cle === "language" ? "fr" : repli),
    inspect: () => undefined,
    update: async () => {},
  }))
  poser(vscode.window, "showErrorMessage", async (phrase: string) => {
    avis.push(phrase)
  })
  return avis
}

interface Msg {
  info: Record<string, unknown>
  parts: Record<string, unknown>[]
}
const demande = (id: string, parts: Record<string, unknown>[] = [{ type: "text", text: id }]): Msg => ({
  info: { id, role: "user" },
  parts,
})
const reponse = (id: string, parentID: string, fin: "stop" | "tool-calls" | "en cours"): Msg => ({
  info: {
    id,
    role: "assistant",
    parentID,
    ...(fin === "en cours" ? { time: { created: 1 } } : { time: { created: 1, completed: 2 }, finish: fin }),
  },
  parts: [],
})
/** Un premier échange fini, puis une réponse qui s'écrit. */
const EN_COURS = [demande("msg_1"), reponse("msg_2", "msg_1", "stop"), demande("msg_3"), reponse("msg_4", "msg_3", "en cours")]

function moteur(options: { messages?: Msg[]; etat?: string; panne?: "copie" | "etat" | "injoignable" | "historique" } = {}) {
  const fork = mock(async (_entree: { messageID?: string; directory?: string }, _opts?: unknown) => {
    if (options.panne === "copie") throw new Error("boom")
    return { data: { id: "copie", title: "Essai (fork #1)" } }
  })
  const client = {
    session: {
      fork,
      status: async () => {
        if (options.panne === "etat") throw new Error("boom")
        return { data: options.etat ? { source: { type: options.etat } } : {} }
      },
      messages: async () => {
        if (options.panne === "historique") throw new Error("boom")
        return { data: options.messages ?? [] }
      },
      list: async () => ({ data: [{ title: "Essai" }] }),
      update: async (entree: { title: string }) => ({ data: { id: "copie", title: entree.title } }),
      promptAsync: async () => ({}),
    },
  }
  const getClient = () => {
    if (options.panne === "injoignable") throw new Error("Not connected to CLI backend")
    return client
  }
  /** Le message devant lequel le moteur a coupé la copie ; `undefined` : la conversation entière. */
  const coupe = () => {
    expect(fork).toHaveBeenCalledTimes(1)
    return fork.mock.calls[0]![0].messageID
  }
  return { getClient, fork, coupe }
}

/** La barre latérale, conversation en cours de réponse ; `clique` absent : « Dupliquer la conversation ». */
async function laterale(faux: ReturnType<typeof moteur>, clique?: string, etat: "busy" | "idle" | "inconnu" = "busy") {
  const annonces: { titre: string; messageID: string | undefined }[] = []
  await handleForkSession(
    {
      connection: { getClient: faux.getClient } as never,
      post: () => undefined,
      register: () => undefined,
      // Comme KiloProvider : sans précision, le message remis est celui cliqué.
      forked: (session: { title: string }, _source: string, remis = clique) =>
        annonces.push({ titre: session.title, messageID: remis }),
      status: () => (etat === "inconnu" ? undefined : etat),
      directory: () => "/projet",
    } as never,
    "source",
    clique,
  )
  return annonces
}

/** La fenêtre à plusieurs agents : le vrai `onForkSession`, sur un hôte factice. */
function gestionnaire(faux: ReturnType<typeof moteur>) {
  const messages: Record<string, unknown>[] = []
  const enregistrees: string[] = []
  const avis: string[] = []
  const projet = { id: "projet-a" }
  const hote = Object.create(AgentManagerProvider.prototype) as Record<string, unknown>
  Object.defineProperty(hote, "context", { configurable: true, get: () => ({ ...projet }) })
  Object.assign(hote, {
    connectionService: { getClient: faux.getClient },
    getStateManager: () => undefined,
    getRoot: () => "/projet",
    postToWebview: (message: Record<string, unknown>) => messages.push(message),
    registerWorktreeSession: () => undefined,
    pushState: () => undefined,
    log: () => undefined,
    panel: { sessions: { registerSession: (s: { title: string }) => enregistrees.push(s.title) } },
    host: { showError: (phrase: string) => avis.push(phrase), texteKua: (cle: string) => t(cle) },
  })
  const copier = (clique?: string) =>
    (hote as unknown as { onForkSession: (s: string, w?: string, m?: string) => Promise<unknown> }).onForkSession(
      "source",
      undefined,
      clique,
    )
  return { copier, messages, enregistrees, avis, projet }
}

// Comme finitions.test.ts : la fixture est construite une fois, puis jouée dans un processus Bun à part.
const webview = path.join(racine, "webview-ui")
let paquet: Promise<string> | undefined
type Greffon = NonNullable<Parameters<typeof build>[0]["plugins"]>[number]
async function construire() {
  const solid = path.dirname(Bun.resolveSync("solid-js/package.json", webview))
  const aliases: Record<string, string> = {
    "solid-js": path.join(solid, "dist/solid.js"),
    "solid-js/web": path.join(solid, "web/dist/web.js"),
    "solid-js/store": path.join(solid, "store/dist/store.js"),
  }
  const reglages: Greffon = {
    name: "comme-esbuild-js",
    setup(ctx) {
      ctx.onResolve({ filter: /^solid-js(\/web|\/store)?$/ }, (args) => ({ path: aliases[args.path] }))
      ctx.onResolve({ filter: /pierre\/worker$/ }, (args) =>
        args.path.includes("@pierre") ? undefined : { path: path.join(webview, "pierre-worker.ts") },
      )
      ctx.onResolve({ filter: /\?worker&url$/ }, (args) => ({ path: args.path, namespace: "worker-url" }))
      ctx.onLoad({ filter: /.*/, namespace: "worker-url" }, () => ({ contents: "export default undefined", loader: "js" }))
    },
  }
  const result = await build({
    entryPoints: [path.join(racine, "tests/fixtures/kua/copie-gestionnaire.tsx")],
    bundle: true,
    conditions: ["browser"],
    external: ["happy-dom"],
    format: "esm",
    logLevel: "silent",
    loader: { ".css": "empty", ".svg": "dataurl", ".woff": "empty", ".woff2": "empty", ".ttf": "empty" },
    platform: "node",
    plugins: [reglages, solidPlugin()],
    target: "es2022",
    write: false,
  })
  // Des paquets en CommonJS demandent `require` : le fichier est en ESM.
  const fichier = path.join(racine, `.copies-${crypto.randomUUID()}.mjs`)
  const entete = 'import { createRequire } from "node:module"\nconst require = createRequire(import.meta.url)\n'
  await Bun.write(fichier, entete + result.outputFiles[0]!.text)
  return fichier
}
async function fenetre(scenario: string) {
  const fichier = await (paquet ??= construire())
  const joue = Bun.spawnSync(["bun", fichier, scenario], { cwd: webview, stdout: "pipe", stderr: "pipe", timeout: 45_000 })
  const sortie = (joue.stdout.toString() + joue.stderr.toString()).slice(-4000)
  expect(joue.exitCode, sortie).toBe(0)
}
afterAll(async () => {
  if (paquet) await paquet.then((fichier) => fs.rmSync(fichier, { force: true }))
})

describe("kua copies", () => {
  it("fenêtre à plusieurs agents : la copie s'appelle « (copie) » et son annonce porte le message cliqué", async () => {
    enFrancais()
    const faux = moteur()
    const vue = gestionnaire(faux)
    await vue.copier("msg_3")
    expect(faux.coupe()).toBe("msg_3")
    expect(vue.enregistrees).toEqual(["Essai (copie)"])
    expect(vue.messages).toEqual([
      {
        type: "agentManager.sessionForked",
        projectId: "projet-a",
        sessionId: "copie",
        forkedFromId: "source",
        worktreeId: undefined,
        messageID: "msg_3",
      },
    ])
  })

  it("fenêtre à plusieurs agents : la copie reste au projet d'où elle a été demandée", async () => {
    enFrancais()
    const faux = moteur()
    const vue = gestionnaire(faux)
    const enCours = vue.copier()
    vue.projet.id = "projet-b"
    await enCours
    expect(vue.messages.map((m) => m.projectId)).toEqual(["projet-a"])
  })

  it("fenêtre à plusieurs agents : pendant une réponse, la copie s'arrête avant elle", async () => {
    enFrancais()
    const faux = moteur({ etat: "busy", messages: EN_COURS })
    const vue = gestionnaire(faux)
    await vue.copier()
    expect(faux.coupe()).toBe("msg_3")
    expect(vue.messages.map((m) => m.messageID)).toEqual(["msg_3"])
  })

  it("fenêtre à plusieurs agents : une panne se dit en une phrase simple", async () => {
    enFrancais()
    for (const panne of ["injoignable", "etat", "copie"] as const) {
      const vue = gestionnaire(moteur({ panne }))
      await vue.copier()
      expect(vue.avis).toEqual([PANNE])
      expect(vue.messages).toEqual([])
    }
  })

  it("barre latérale : une panne se dit en une phrase simple", async () => {
    for (const panne of ["injoignable", "etat", "copie"] as const) {
      const avis = enFrancais()
      expect(await laterale(moteur({ panne }), undefined, panne === "etat" ? "inconnu" : "idle")).toEqual([])
      expect(avis).toEqual([PANNE])
    }
  })

  it("pendant une réponse, historique illisible : pas de copie à l'aveugle, et l'attente est demandée", async () => {
    const avis = enFrancais()
    const faux = moteur({ panne: "historique" })
    expect(await laterale(faux)).toEqual([])
    expect(faux.fork).not.toHaveBeenCalled()
    expect(avis).toEqual(["Attends la fin de la réponse avant de dupliquer la conversation."])
  })

  it("dupliquer pendant une réponse : copie de l'état d'avant, la demande en cours revient en saisie", async () => {
    const avis = enFrancais()
    const faux = moteur({ messages: EN_COURS })
    expect(await laterale(faux)).toEqual([{ titre: "Essai (copie)", messageID: "msg_3" }])
    expect(faux.coupe()).toBe("msg_3")
    expect(avis).toEqual([])
  })

  it("repartir d'un message antérieur pendant une réponse : la coupe est à ce message", async () => {
    enFrancais()
    const faux = moteur({ messages: EN_COURS })
    expect((await laterale(faux, "msg_1")).map((a) => a.messageID)).toEqual(["msg_1"])
    expect(faux.coupe()).toBe("msg_1")
  })

  it("repartir d'un message en attente : la réponse en cours n'est pas copiée", async () => {
    enFrancais()
    const faux = moteur({ messages: [...EN_COURS, demande("msg_5")] })
    expect((await laterale(faux, "msg_5")).map((a) => a.messageID)).toEqual(["msg_5"])
    expect(faux.coupe()).toBe("msg_3")
  })

  it("entre deux étapes d'une réponse, avec un message en attente : la coupe reste au début de la réponse", async () => {
    enFrancais()
    const messages = [demande("msg_1"), reponse("msg_2", "msg_1", "tool-calls"), demande("msg_3")]
    const faux = moteur({ messages })
    await laterale(faux)
    expect(faux.coupe()).toBe("msg_1")
  })

  it("réponse finie, message suivant pas encore commencé : la coupe est à ce message", async () => {
    enFrancais()
    const faux = moteur({ messages: [demande("msg_1"), reponse("msg_2", "msg_1", "stop"), demande("msg_3")] })
    await laterale(faux)
    expect(faux.coupe()).toBe("msg_3")
  })

  it("réponse finie et rien en attente : la conversation entière", async () => {
    enFrancais()
    const faux = moteur({ messages: [demande("msg_1"), reponse("msg_2", "msg_1", "stop")] })
    expect((await laterale(faux)).map((a) => a.messageID)).toEqual([undefined])
    expect(faux.coupe()).toBeUndefined()
  })

  it("un résumé automatique en pleine réponse n'est pas pris pour la demande de l'utilisateur", async () => {
    enFrancais()
    const messages = [
      demande("msg_1"),
      reponse("msg_2", "msg_1", "tool-calls"),
      demande("msg_3", [{ type: "compaction" }]),
      reponse("msg_4", "msg_3", "stop"),
      demande("msg_5", [{ type: "text", text: "suite", synthetic: true }]),
      reponse("msg_6", "msg_5", "en cours"),
    ]
    const faux = moteur({ messages })
    await laterale(faux)
    expect(faux.coupe()).toBe("msg_1")
  })

  it("les avis de l'éditeur s'affichent par défaut en bas à gauche, loin de la zone de saisie", () => {
    const dossier = fs.mkdtempSync(path.join(os.tmpdir(), "kua-manifeste-"))
    const copie = path.join(dossier, "package.json")
    fs.copyFileSync(path.join(racine, "package.json"), copie)
    const joue = Bun.spawnSync(["bun", path.join(depot, "kua/filtrer-manifeste.ts"), copie])
    expect(joue.exitCode, joue.stderr.toString()).toBe(0)
    const livre = JSON.parse(fs.readFileSync(copie, "utf8")).contributes.configurationDefaults
    fs.rmSync(dossier, { recursive: true, force: true })
    expect(livre["workbench.notifications.position"]).toBe("bottom-left")
  }, 30_000)

  it("fenêtre à plusieurs agents, à l'écran : repartir d'un message le remet en saisie, sans partir", async () => {
    await fenetre("texte et image")
  }, 60_000)

  it("fenêtre à plusieurs agents, à l'écran : les brouillons des autres conversations restent intacts", async () => {
    await fenetre("brouillons intacts")
  }, 60_000)

  it("fenêtre à plusieurs agents, à l'écran : dupliquer la conversation laisse la zone de saisie vide", async () => {
    await fenetre("conversation entière")
  }, 60_000)

  it("fenêtre à plusieurs agents, à l'écran : la copie d'un autre projet ne prend pas la place", async () => {
    await fenetre("autre projet")
  }, 60_000)
})
