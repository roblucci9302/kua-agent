// kua_change: fichier propre à Kua (N6, « la connexion perdue »).
// Modèle injoignable : le moteur met la session « offline » et garde la demande. Le panneau le dit par la carte de la
// panne A dans le fil (titre et phrase de Kua en français et en anglais, Réessayer), sans texte brut ; Réessayer
// répond tout de suite à l'attente du moteur. Coutures : les textes de Kua (texteKua), la réponse de l'extension aux
// attentes d'une session (reessayerConnexion, client du moteur simulé), puis la carte et la ligne d'activité réelles
// rendues par la fixture tests/fixtures/kua/connexion.tsx (construite comme celle de carte-erreur.test.ts et jouée
// dans un processus Bun à part).
import { describe, expect, it } from "bun:test"
import { unlinkSync } from "node:fs"
import path from "node:path"
import { build } from "esbuild"
import { solidPlugin } from "esbuild-plugin-solid"
import type { KiloClient } from "@kilocode/sdk/v2/client"
import { reessayerConnexion } from "../../../src/kua/connexion"
import { routeEarlyMessage } from "../../../src/kilo-provider/early-message"
import { texteKua } from "../../../webview-ui/src/kua/textes"

const root = path.resolve(import.meta.dir, "../../..")
const webview = path.join(root, "webview-ui")
const fixture = path.join(root, "tests/fixtures/kua/connexion.tsx")

type Attente = { id: string; sessionID: string }

// Client du moteur simulé : la liste des attentes réseau, et les réponses reçues.
function client(attentes: Attente[] | undefined) {
  const reponses: { requestID: string; directory?: string }[] = []
  const listes: { directory?: string }[] = []
  const faux = {
    network: {
      list: async (p: { directory?: string }) => {
        listes.push(p)
        return attentes ? { data: attentes } : { data: undefined, error: { message: "boom" } }
      },
      reply: async (p: { requestID: string; directory?: string }) => {
        reponses.push(p)
        return { data: true }
      },
    },
  }
  // as : seul `network` du client du SDK sert ici ; le reste du client n'est pas simulé.
  return { client: faux as unknown as KiloClient, reponses, listes }
}

describe("kua connexion panneau", () => {
  it("textes de la carte en français", () => {
    expect(texteKua("fr", "kua.erreur.connexion.titre")).toBe("Kua ne joint pas ses modèles")
    expect(texteKua("fr", "kua.erreur.connexion.phrase")).toBe("Vérifie ta connexion. Ta demande est gardée.")
    expect(texteKua("fr", "common.retry")).toBe("Réessayer")
  })

  it("textes de la carte en anglais, et pour une langue que Kua ne parle pas", () => {
    for (const langue of ["en", "de"]) {
      expect(texteKua(langue, "kua.erreur.connexion.titre")).toBe("Kua can't reach its models")
      expect(texteKua(langue, "kua.erreur.connexion.phrase")).toBe("Check your connection. Your request is kept.")
      expect(texteKua(langue, "common.retry")).toBe("Retry")
    }
  })

  it("Réessayer répond aux attentes réseau de la session, et à elles seules", async () => {
    const { client: c, reponses, listes } = client([
      { id: "que_1", sessionID: "ses_a" },
      { id: "que_2", sessionID: "ses_b" },
      { id: "que_3", sessionID: "ses_a" },
    ])
    expect(await reessayerConnexion(c, "ses_a", "/dossier")).toBe(2)
    expect(listes).toEqual([{ directory: "/dossier" }])
    expect(reponses).toEqual([
      { requestID: "que_1", directory: "/dossier" },
      { requestID: "que_3", directory: "/dossier" },
    ])
  })

  it("Réessayer sans attente, sans client ou sur une liste en erreur : aucune réponse, aucune exception", async () => {
    const vide = client([{ id: "que_9", sessionID: "ses_b" }])
    expect(await reessayerConnexion(vide.client, "ses_a", "/dossier")).toBe(0)
    expect(vide.reponses).toEqual([])
    expect(await reessayerConnexion(null, "ses_a", "/dossier")).toBe(0)
    const erreur = client(undefined)
    expect(await reessayerConnexion(erreur.client, "ses_a", "/dossier")).toBe(0)
    expect(erreur.reponses).toEqual([])
  })

  it("le message de Réessayer est routé vers la réponse aux attentes de sa session, et seulement lui", async () => {
    const appels: string[] = []
    // as : seul le rappel de Kua sert ; un autre champ lu ferait échouer l'essai.
    const ctx = { kuaReessayerConnexion: (id: string) => appels.push(id) } as unknown as Parameters<typeof routeEarlyMessage>[1]
    expect(await routeEarlyMessage({ type: "kuaReessayerConnexion", sessionID: "ses_a" } as { type: string }, ctx)).toBe(true)
    expect(appels).toEqual(["ses_a"])
    expect(await routeEarlyMessage({ type: "kuaReessayerConnexion" }, ctx)).toBe(true)
    expect(await routeEarlyMessage({ type: "kuaReessayerConnexion", sessionID: 42 } as { type: string }, ctx)).toBe(true)
    expect(appels).toEqual(["ses_a"])
  })

  it("carte réelle de la panne A pendant l'attente, sans texte brut ; Réessayer envoie la réponse à l'attente", async () => {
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
    const file = path.join(root, `.connexion-${crypto.randomUUID()}.mjs`)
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
