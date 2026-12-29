// kua_change: essais de Kua (chantier 1.4) : le moteur part avec les services de Kilo coupés,
// posés après l'environnement de l'utilisateur, et trouve le `rg` embarqué.
import { describe, it, expect } from "bun:test"
import { readFileSync } from "node:fs"
import * as path from "path"
import { appliquerCoupures, ADRESSE_COUPEE } from "../../../src/kua/coupures"
import { configurerModeles } from "../../../src/kua/modeles"
import { annoncerModeles } from "../../../../../kua/passerelle/liste"
import type { Modele } from "../../../../../kua/passerelle/prix"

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

  it("le banc public, qui lance le moteur sans l'extension, pose les mêmes coupures", () => {
    const fichier = path.join(import.meta.dir, "../../../../../kua/banc-public/coupures.json")
    const banc = JSON.parse(readFileSync(fichier, "utf8")) as { environnement: object; configuration: object }
    const { KILO_CONFIG_CONTENT, PATH, ...environnement } = appliquerCoupures(BIN, {})
    expect(banc.environnement).toEqual(environnement)
    const { disabled_providers, share, autoupdate, experimental } = configuration({ KILO_CONFIG_CONTENT })
    expect(banc.configuration).toEqual({ disabled_providers, share, autoupdate, experimental })
  })

  it("le banc public donne au moteur son modèle avec les réglages de l'application, au plafond d'un passage", () => {
    const texte = (nom: string) => readFileSync(path.join(import.meta.dir, "../../../../../kua", nom), "utf8")
    const lire = (nom: string) => JSON.parse(texte(nom))
    const plafond = Math.round(Number(/^PLAFOND=([\d.]+)$/m.exec(texte("banc-public/machine.sh"))![1]) * 1_000_000_000)
    const banc = lire("banc-public/modele.json") as { id: string }
    const table = (lire("vrai-modele/modeles-openrouter.json").modeles as Modele[]).filter(({ id }) => id === banc.id)
    const annonces = annoncerModeles(table, ["openrouter"], { global: plafond, compte: plafond })
    const { provider } = configurerModeles("http://127.0.0.1:1", { modeles: annonces })
    const { provider: paquet, ...attendu } = provider.kua.models[`openrouter/${banc.id}`]!
    expect(banc).toEqual(attendu)
    expect(paquet.npm).toBe("@ai-sdk/openai-compatible")
  })

  it("garde le reste de l'environnement", () => {
    const env = appliquerCoupures(BIN, { HOME: "/Users/essai", KILO_SERVER_PASSWORD: "secret" })
    expect(env.HOME).toBe("/Users/essai")
    expect(env.KILO_SERVER_PASSWORD).toBe("secret")
  })

  it("sans configuration de l'utilisateur, pose la nôtre seule", () => {
    const cfg = configuration(appliquerCoupures(BIN, {}))
    expect(cfg).toEqual({
      ...configurerModeles(undefined, undefined),
      disabled_providers: ["kilo"],
      share: "disabled",
      autoupdate: false,
      experimental: { openTelemetry: false },
    })
  })

  it("fusionne la configuration de l'utilisateur, la nôtre l'emporte", () => {
    const utilisateur = {
      username: "essai",
      disabled_providers: ["openai"],
      share: "auto",
      autoupdate: true,
      experimental: { openTelemetry: true, autre: 1 },
    }
    const cfg = configuration(appliquerCoupures(BIN, { KILO_CONFIG_CONTENT: JSON.stringify(utilisateur) }))
    expect(cfg.username).toBe("essai")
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
    const texte = '{\n  // nom choisi\n  "username": "essai",\n  "disabled_providers": ["mistral",],\n}'
    const cfg = configuration(appliquerCoupures(BIN, { KILO_CONFIG_CONTENT: texte }))
    expect(cfg.username).toBe("essai")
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

  // M4b-1 : les modèles viennent de notre serveur.
  const ADRESSE = "http://127.0.0.1:4100"
  const modeles = configurerModeles(ADRESSE, undefined)

  it("remplace les fournisseurs et les modèles de l'utilisateur, sans rien en garder", () => {
    const utilisateur = {
      provider: { kua: { models: { intrus: {} } }, anthropic: { options: { baseURL: "https://ailleurs.invalid" } } },
      enabled_providers: ["anthropic"],
      model: "anthropic/claude",
      small_model: "anthropic/petit",
    }
    const entree = { KILO_CONFIG_CONTENT: JSON.stringify(utilisateur) }
    for (const acces of [undefined, { adresse: ADRESSE, modeles }]) {
      const cfg = configuration(appliquerCoupures(BIN, entree, acces))
      expect(cfg.provider).toEqual(modeles.provider)
      expect(cfg.enabled_providers).toEqual(["kua"])
      expect(cfg.model).toBeNull()
      expect(cfg.small_model).toBeNull()
    }
  })

  it("n'écarte jamais le fournisseur de Kua", () => {
    const cfg = configuration(appliquerCoupures(BIN, { KILO_CONFIG_CONTENT: '{"disabled_providers":["kua","openai"]}' }))
    expect(cfg.disabled_providers).toEqual(["openai", "kilo"])
  })

  it("ne donne au moteur ni jeton, ni trace des demandes, ni une autre adresse que celle contrôlée", () => {
    const entree = {
      KUA_JETON: "a",
      KUA_JETON_FICHIER: "/b",
      kua_jeton_autre: "c",
      BUN_CONFIG_VERBOSE_FETCH: "curl",
      KUA_PASSERELLE_URL: "http://ailleurs.invalid",
      HOME: "/Users/essai",
    }
    const sans = appliquerCoupures(BIN, entree)
    expect(Object.keys(sans).filter((nom) => /kua_(jeton|passerelle)|verbose_fetch/i.test(nom))).toEqual([])
    expect(sans.HOME).toBe("/Users/essai")
    const avec = appliquerCoupures(BIN, entree, { adresse: ADRESSE, modeles })
    expect(Object.keys(avec).filter((nom) => /kua_(jeton|passerelle)|verbose_fetch/i.test(nom))).toEqual(["KUA_PASSERELLE_URL"])
    expect(avec.KUA_PASSERELLE_URL).toBe(ADRESSE)
  })

  it("serveur sur cette machine : joint sans proxy, les exceptions de l'utilisateur gardées", () => {
    const LOCALES = ["127.0.0.1", "localhost", "::1"]
    const lire = (env: Record<string, string | undefined>, adresse = ADRESSE) => {
      const { NO_PROXY, no_proxy } = appliquerCoupures(BIN, env, { adresse, modeles })
      return [NO_PROXY, no_proxy]
    }
    const deux = (...hotes: string[]) => [hotes.join(","), hotes.join(",")]
    expect(lire({})).toEqual(deux(...LOCALES))
    expect(lire({ NO_PROXY: "interne.invalid, localhost", no_proxy: ".autre.invalid" })).toEqual(
      deux("interne.invalid", "localhost", ".autre.invalid", "127.0.0.1", "::1"),
    )
    expect(lire({ NO_PROXY: "", no_proxy: "" }, "https://localhost:4100")).toEqual(deux(...LOCALES))
    // « * » seul : tout part déjà sans proxy, et une liste lui ferait perdre ce sens.
    expect(lire({ NO_PROXY: "*" })).toEqual(["*", "*"])
  })

  it("serveur distant, ou aucun : les exceptions au proxy ne changent pas", () => {
    for (const adresse of [undefined, "https://kua.invalid"]) {
      const env = appliquerCoupures(BIN, { NO_PROXY: "interne.invalid" }, { adresse, modeles })
      expect(env.NO_PROXY).toBe("interne.invalid")
      expect("no_proxy" in env).toBe(false)
    }
  })
})
