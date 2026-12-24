// kua_change: fichier propre à Kua (N5b, « la carte d'erreur de Kua »).
// Le classement d'une erreur du modèle en trois cas (panne épuisée, clé refusée, autre erreur), les textes de Kua en
// français et en anglais, puis la carte réelle et la ligne d'activité rendues par la fixture
// tests/fixtures/kua/carte-erreur.tsx (construite comme celle de reprise.test.ts et jouée dans un processus Bun à
// part) : une phrase de Kua par cas, sans le texte brut du fournisseur ni « Kilo » ni « Détails », Réessayer
// principal seulement quand la reprise est possible, et pendant une nouvelle tentative « Nouvelle tentative… » sans
// texte brut, sans compte à rebours ni bouton rouge.
import { describe, expect, it } from "bun:test"
import { unlinkSync } from "node:fs"
import path from "node:path"
import { build } from "esbuild"
import { solidPlugin } from "esbuild-plugin-solid"
import { casErreur } from "../../../webview-ui/src/kua/erreur"
import { texteKua } from "../../../webview-ui/src/kua/textes"

const root = path.resolve(import.meta.dir, "../../..")
const webview = path.join(root, "webview-ui")
const fixture = path.join(root, "tests/fixtures/kua/carte-erreur.tsx")

const api = (data: Record<string, unknown>) => ({ name: "APIError", data })

describe("kua carte erreur", () => {
  it("classe une panne que le moteur a réessayée : 5xx, ou erreur marquée réessayable", () => {
    expect(casErreur(api({ message: "Internal Server Error", statusCode: 500, isRetryable: true }))).toBe("panne")
    expect(casErreur(api({ message: "Bad Gateway", statusCode: 502, isRetryable: false }))).toBe("panne")
    expect(casErreur(api({ message: "Connection refused", isRetryable: true }))).toBe("panne")
  })

  it("classe une clé refusée : APIError 401 ou 403, même marquée réessayable", () => {
    expect(casErreur(api({ message: "Invalid API key", statusCode: 401, isRetryable: false }))).toBe("cle")
    expect(casErreur(api({ message: "Forbidden", statusCode: 403, isRetryable: false }))).toBe("cle")
    expect(casErreur(api({ message: "Invalid API key", statusCode: 401, isRetryable: true }))).toBe("cle")
  })

  it("classe un 429 en modèle très demandé (M6b-2 : il n'est plus une « autre » erreur)", () => {
    expect(casErreur(api({ message: "Too Many Requests", statusCode: 429, isRetryable: false }))).toBe("sature")
  })

  it("classe tout le reste en autre erreur", () => {
    expect(casErreur(api({ message: "Bad Request", statusCode: 400, isRetryable: false }))).toBe("autre")
    expect(casErreur(api({}))).toBe("autre")
    expect(casErreur({ name: "UnknownError", data: { message: "boom" } })).toBe("autre")
    expect(casErreur({ name: "ContextOverflowError", data: { message: "context length exceeded" } })).toBe("autre")
    expect(casErreur(undefined)).toBe("autre")
  })

  it("textes de la carte en français", () => {
    expect(texteKua("fr", "kua.erreur.panne.titre")).toBe("Le modèle ne répond pas")
    expect(texteKua("fr", "kua.erreur.panne.phrase")).toBe(
      "Kua a réessayé plusieurs fois, sans succès. Ta demande est gardée : réessaie dans un moment.",
    )
    expect(texteKua("fr", "kua.erreur.cle.titre")).toBe("Kua n'a pas accès à ce modèle")
    expect(texteKua("fr", "kua.erreur.cle.phrase")).toBe("Le service a refusé ta demande. Réessaie dans un instant.")
    expect(texteKua("fr", "kua.erreur.autre.titre")).toBe("Le modèle a renvoyé une erreur")
    expect(texteKua("fr", "kua.erreur.autre.phrase")).toBe(
      "Kua n'a pas pu finir cette réponse. Reformule ta demande ou choisis un autre modèle.",
    )
    expect(texteKua("fr", "kua.erreur.reglages")).toBeUndefined()
    expect(texteKua("fr", "common.retry")).toBe("Réessayer")
  })

  it("textes de la carte en anglais, et pour une langue que Kua ne parle pas", () => {
    for (const langue of ["en", "de"]) {
      expect(texteKua(langue, "kua.erreur.panne.titre")).toBe("The model isn't responding")
      expect(texteKua(langue, "kua.erreur.panne.phrase")).toBe(
        "Kua tried several times without success. Your request is kept: try again in a moment.",
      )
      expect(texteKua(langue, "kua.erreur.cle.titre")).toBe("Kua doesn't have access to this model")
      expect(texteKua(langue, "kua.erreur.cle.phrase")).toBe(
        "The service refused your request. Try again in a moment.",
      )
      expect(texteKua(langue, "kua.erreur.autre.titre")).toBe("The model returned an error")
      expect(texteKua(langue, "kua.erreur.autre.phrase")).toBe(
        "Kua couldn't finish this answer. Rephrase your request or pick another model.",
      )
      expect(texteKua(langue, "kua.erreur.reglages")).toBeUndefined()
      expect(texteKua(langue, "common.retry")).toBe("Retry")
    }
  })

  it("carte réelle et ligne d'activité : phrase de Kua par cas, sans texte brut, Réessayer selon la reprise", async () => {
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
    const file = path.join(root, `.carte-erreur-${crypto.randomUUID()}.mjs`)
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
