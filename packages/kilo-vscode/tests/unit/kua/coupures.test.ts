// kua_change: essais de Kua (chantier 1.4) : le moteur part avec les services de Kilo coupés,
// posés après l'environnement de l'utilisateur, et trouve le `rg` embarqué.
import { describe, it, expect } from "bun:test"
import * as path from "path"
import { appliquerCoupures, ADRESSE_COUPEE } from "../../../src/kua/coupures"

const BIN = path.join(path.sep, "Applications", "Kua.app", "extensions", "kilocode.kilo-code", "bin")
const D = path.delimiter

const DRAPEAUX = {
  KILO_TELEMETRY_LEVEL: "off",
  KILO_DISABLE_PRESENCE: "1",
  KILO_DISABLE_SESSION_INGEST: "1",
  KILO_DISABLE_SHARE: "1",
  KILO_DISABLE_MODELS_FETCH: "1",
  KILO_DISABLE_AUTOUPDATE: "1",
  KILO_DISABLE_LSP_DOWNLOAD: "1",
  KILO_DISABLE_DEFAULT_PLUGINS: "1",
}

const ADRESSES = [
  "KILO_API_URL",
  "KILO_AI_GATEWAY_URL",
  "KILO_AUTO_ROUTING_URL",
  "KILO_SESSION_INGEST_URL",
  "EVENT_SERVICE_URL",
  "KILO_MARKETPLACE_BASE_URL",
]

function configuration(env: Record<string, string | undefined>): Record<string, unknown> {
  const texte = env.KILO_CONFIG_CONTENT
  expect(typeof texte).toBe("string")
  return JSON.parse(texte as string) as Record<string, unknown>
}

describe("kua/coupures : services de Kilo coupés au lancement du moteur", () => {
  it("pose chaque drapeau de coupure", () => {
    const env = appliquerCoupures(BIN, { PATH: "/usr/bin" })
    for (const [nom, valeur] of Object.entries(DRAPEAUX)) expect(env[nom]).toBe(valeur)
  })

  it("coupe npm pour les fournisseurs et les extensions, et la sonde réseau vers des sites extérieurs", () => {
    const env = appliquerCoupures(BIN, { KUA_SANS_NPM: "0", KUA_SONDE_LOCALE: "" })
    expect(env.KUA_SANS_NPM).toBe("1")
    expect(env.KUA_SONDE_LOCALE).toBe("1")
  })

  it("envoie chaque adresse de Kilo vers une adresse locale fermée", () => {
    expect(ADRESSE_COUPEE).toBe("http://127.0.0.1:9")
    const env = appliquerCoupures(BIN, {})
    for (const nom of ADRESSES) {
      const attendue = nom === "EVENT_SERVICE_URL" ? "ws://127.0.0.1:9" : ADRESSE_COUPEE
      expect(env[nom]).toBe(attendue)
    }
  })

  it("écrase les valeurs de l'utilisateur, une adresse vide comprise", () => {
    const env = appliquerCoupures(BIN, {
      KILO_API_URL: "",
      KILO_AI_GATEWAY_URL: "https://ai-gateway.kilo.ai/api/v1",
      EVENT_SERVICE_URL: "",
      KILO_TELEMETRY_LEVEL: "all",
      KILO_DISABLE_SHARE: "0",
    })
    expect(env.KILO_API_URL).toBe(ADRESSE_COUPEE)
    expect(env.KILO_AI_GATEWAY_URL).toBe(ADRESSE_COUPEE)
    expect(env.EVENT_SERVICE_URL).toBe("ws://127.0.0.1:9")
    expect(env.KILO_TELEMETRY_LEVEL).toBe("off")
    expect(env.KILO_DISABLE_SHARE).toBe("1")
  })

  it("garde le reste de l'environnement", () => {
    const env = appliquerCoupures(BIN, { HOME: "/Users/essai", KILO_SERVER_PASSWORD: "secret" })
    expect(env.HOME).toBe("/Users/essai")
    expect(env.KILO_SERVER_PASSWORD).toBe("secret")
  })

  it("sans configuration de l'utilisateur, pose la nôtre seule", () => {
    const cfg = configuration(appliquerCoupures(BIN, {}))
    expect(cfg).toEqual({
      disabled_providers: ["kilo"],
      share: "disabled",
      autoupdate: false,
      experimental: { openTelemetry: false },
    })
  })

  it("fusionne la configuration de l'utilisateur, la nôtre l'emporte", () => {
    const utilisateur = {
      model: "anthropic/claude",
      disabled_providers: ["openai"],
      share: "auto",
      autoupdate: true,
      experimental: { openTelemetry: true, autre: 1 },
      provider: { anthropic: { options: { baseURL: "{env:BASE}" } } },
    }
    const cfg = configuration(appliquerCoupures(BIN, { KILO_CONFIG_CONTENT: JSON.stringify(utilisateur) }))
    expect(cfg.model).toBe("anthropic/claude")
    expect(cfg.provider).toEqual(utilisateur.provider)
    expect(cfg.disabled_providers).toEqual(["openai", "kilo"])
    expect(cfg.share).toBe("disabled")
    expect(cfg.autoupdate).toBe(false)
    expect(cfg.experimental).toEqual({ openTelemetry: false, autre: 1 })
  })

  it("n'ajoute pas kilo deux fois et ignore une liste mal formée", () => {
    const deja = configuration(appliquerCoupures(BIN, { KILO_CONFIG_CONTENT: '{"disabled_providers":["kilo"]}' }))
    expect(deja.disabled_providers).toEqual(["kilo"])
    const texte = '{"disabled_providers":"openai"}'
    const pasUneListe = configuration(appliquerCoupures(BIN, { KILO_CONFIG_CONTENT: texte }))
    expect(pasUneListe.disabled_providers).toEqual(["kilo"])
  })

  it("lit une configuration JSONC (commentaires, virgule finale)", () => {
    const texte = '{\n  // modèle choisi\n  "model": "openai/gpt",\n  "disabled_providers": ["mistral",],\n}'
    const cfg = configuration(appliquerCoupures(BIN, { KILO_CONFIG_CONTENT: texte }))
    expect(cfg.model).toBe("openai/gpt")
    expect(cfg.disabled_providers).toEqual(["mistral", "kilo"])
  })

  it("configuration de l'utilisateur illisible : ne plante pas, pose la nôtre seule", () => {
    // Le moteur la rejetterait de toute façon (avertissement, config vide) : on ne peut rien en
    // garder, mais les coupures, elles, doivent tenir.
    for (const texte of ["{ pas du json", "[1, 2]", "42", "null"]) {
      const cfg = configuration(appliquerCoupures(BIN, { KILO_CONFIG_CONTENT: texte }))
      expect(cfg.disabled_providers).toEqual(["kilo"])
      expect(cfg.share).toBe("disabled")
    }
  })

  it("ajoute le dossier du moteur en fin de PATH", () => {
    const env = appliquerCoupures(BIN, { PATH: ["/opt/homebrew/bin", "/usr/bin"].join(D) })
    expect(env.PATH).toBe(["/opt/homebrew/bin", "/usr/bin", BIN].join(D))
  })

  it("n'ajoute pas le dossier du moteur s'il est déjà dans le PATH", () => {
    const deja = [BIN, "/usr/bin"].join(D)
    expect(appliquerCoupures(BIN, { PATH: deja }).PATH).toBe(deja)
  })

  it("PATH absent ou vide : le dossier du moteur seul", () => {
    expect(appliquerCoupures(BIN, {}).PATH).toBe(BIN)
    expect(appliquerCoupures(BIN, { PATH: "" }).PATH).toBe(BIN)
  })

  it("PATH écrit « Path » (Windows) : complète cette variable sans en créer une seconde", () => {
    const env = appliquerCoupures(BIN, { Path: "C:\\Windows" })
    expect(env.Path).toBe(["C:\\Windows", BIN].join(D))
    expect("PATH" in env).toBe(false)
  })

  it("ne modifie pas l'environnement reçu", () => {
    const entree = { PATH: "/usr/bin", KILO_API_URL: "", KILO_CONFIG_CONTENT: '{"model":"a/b"}' }
    const copie = { ...entree }
    const sortie = appliquerCoupures(BIN, Object.freeze(entree))
    expect(entree).toEqual(copie)
    expect(sortie).not.toBe(entree)
  })
})
