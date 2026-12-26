// kua_change: essais de Kua : une page paraît dans la langue de l'utilisateur dès sa création, avant toute réponse du moteur.
import { afterEach, describe, expect, it } from "bun:test"
import fs from "node:fs"
import path from "node:path"
import * as vscode from "vscode"
import { buildWebviewHtml } from "../../../src/utils"
import { langueDeLaPage } from "../../../webview-ui/src/kua/langue"

const env: { language: string } = vscode.env
const espace: { getConfiguration: unknown } = vscode.workspace
const depart = { language: env.language, getConfiguration: espace.getConfiguration }

afterEach(() => {
  env.language = depart.language
  espace.getConfiguration = depart.getConfiguration
})

/** Ce que lit une page créée avec ce réglage, sur une application dans cette langue. */
function lue(application: string, reglage?: string) {
  env.language = application
  espace.getConfiguration = () => ({
    get: (nom: string, defaut?: unknown) => (nom === "language" ? reglage : defaut),
  })
  const uri = vscode.Uri.file("/extension/fichier")
  const html = buildWebviewHtml({ cspSource: "vscode-resource://essai" } as never, {
    scriptUri: uri,
    styleUri: uri,
    iconsBaseUri: uri,
    workerUri: uri,
    title: "Kua",
  })
  const script = html.match(/<script nonce="[^"]+">(window\.ICONS_BASE_URI[^<]*)<\/script>/)?.[1]
  if (!script) throw new Error("script de la page introuvable")
  const page: Record<string, unknown> = {}
  new Function("window", script)(page)
  return langueDeLaPage(page)
}

describe("kua langue a l'ouverture", () => {
  it("la page connaît la langue de l'application", () => {
    expect(lue("fr")).toBe("fr")
    expect(lue("de", "")).toBe("de")
  })

  it("la langue choisie dans Kua l'emporte", () => {
    expect(lue("en", "fr")).toBe("fr")
  })

  it("un réglage étrange ne sort pas de son texte", () => {
    const piege = "</script><script>mal()</script>"
    expect(lue("en", piege)).toBe(piege)
  })

  it("sans langue écrite, la page attend celle du moteur", () => {
    for (const page of [{}, { KUA_LANGUE: "" }, { KUA_LANGUE: 3 }]) expect(langueDeLaPage(page)).toBeUndefined()
  })

  it("le contexte du panneau part de cette langue", () => {
    const contexte = fs.readFileSync(path.resolve(import.meta.dir, "../../../webview-ui/src/context/server.tsx"), "utf8")
    expect(contexte).toMatch(/setVscodeLanguage\] = createSignal<string \| undefined>\(langueDeLaPage\(\)\)/)
  })
})
