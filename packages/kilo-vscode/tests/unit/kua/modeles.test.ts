// kua_change: essais de Kua (M4b-1, « Kua répond par notre serveur ») : de la liste du serveur à la configuration du moteur.
// Couture : `configurerModeles`. Le moteur réel est éprouvé avec elle dans packages/opencode/test/kua/fournisseur-unique.test.ts.
import { describe, expect, it } from "bun:test"
import { configurerModeles } from "../../../src/kua/modeles"

const ADRESSE = "https://kua.invalid/base/"

const annonce = (ecart: Record<string, unknown> = {}) => ({
  fournisseur: "anthropic",
  format: "anthropic",
  modele: "zorglub-9",
  nom: "Zorglub 9",
  role: "fort",
  sortieMax: 40_000,
  contexte: 300_000,
  outils: true,
  images: true,
  pdf: true,
  temperature: false,
  vitesse: 2,
  ...ecart,
})
const configurer = (...modeles: unknown[]) => configurerModeles(ADRESSE, { modeles })
const kua = (...modeles: unknown[]) => configurer(...modeles).provider.kua
const seul = (ecart: Record<string, unknown> = {}) => Object.values(kua(annonce(ecart)).models)[0]
const variantes = (format: string, reflexion: unknown) => seul({ format, reflexion })?.variants

const AUCUN = {
  enabled_providers: ["kua"],
  model: null,
  small_model: null,
  provider: {
    kua: {
      name: "Kua",
      env: [],
      whitelist: [],
      blacklist: [],
      options: { apiKey: "remplacee-par-le-moteur" },
      models: {},
    },
  },
}

describe("kua modeles du serveur", () => {
  it("écrit la configuration entière, champ par champ", () => {
    const reflexion = { niveaux: ["low", "high"], interrupteur: true }
    expect(configurer(annonce({ champReflexion: "pensees", reflexion }))).toStrictEqual({
      enabled_providers: ["kua"],
      model: "kua/anthropic/zorglub-9",
      small_model: "kua/anthropic/zorglub-9",
      provider: {
        kua: {
          name: "Kua",
          env: [],
          whitelist: ["anthropic/zorglub-9"],
          blacklist: [],
          options: { apiKey: "remplacee-par-le-moteur" },
          models: {
            "anthropic/zorglub-9": {
              id: "zorglub-9",
              name: "Zorglub 9",
              tool_call: true,
              temperature: false,
              reasoning: true,
              attachment: true,
              modalities: { input: ["text", "image"], output: ["text"] },
              interleaved: "pensees",
              limit: { context: 300_000, input: 280_000, output: 40_000 },
              provider: { npm: "@ai-sdk/anthropic", api: "https://kua.invalid/base/v1/anthropic" },
              variants: {
                none: { thinking: { type: "disabled" } },
                low: { thinking: { type: "adaptive", display: "summarized" }, effort: "low" },
                high: { thinking: { type: "adaptive", display: "summarized" }, effort: "high" },
              },
            },
          },
        },
      },
    })
  })

  it("dit aussi ce que le modèle ne sait pas faire, sans rien laisser deviner au moteur", () => {
    expect(seul({ outils: false, images: false })).toMatchObject({
      tool_call: false,
      temperature: false,
      reasoning: false,
      attachment: false,
      modalities: { input: ["text"], output: ["text"] },
      interleaved: false,
      variants: {},
    })
    expect(seul({ temperature: true })?.temperature).toBe(true)
  })

  it("donne à chaque forme son paquet et son chemin", () => {
    const formes = { anthropic: "anthropic", openai: "openai", google: "google", chat: "openai-compatible" }
    for (const [format, paquet] of Object.entries(formes))
      expect(seul({ format, fournisseur: "qwen" })?.provider).toEqual({
        npm: `@ai-sdk/${paquet}`,
        api: "https://kua.invalid/base/v1/qwen",
      })
  })

  it("garde la réserve du moteur sous la limite d'entrée, même pour une petite sortie", () => {
    expect(seul({ sortieMax: 700 })?.limit).toEqual({ context: 300_000, input: 300_000, output: 700 })
    expect(seul({ sortieMax: 20_000 })?.limit).toEqual({ context: 300_000, input: 300_000, output: 20_000 })
    expect(seul({ sortieMax: 128_000 })?.limit).toEqual({ context: 300_000, input: 192_000, output: 128_000 })
  })

  it("fait résumer un dixième avant l'entrée conseillée par le serveur, jamais plus tard que sans elle", () => {
    // Le moteur retire sa réserve de `input` : il résume à 90 000, puis à 260 000 (300 000 moins la sortie).
    expect(seul({ entreeConseillee: 100_000 })?.limit).toEqual({ context: 300_000, input: 110_000, output: 40_000 })
    expect(seul({ entreeConseillee: 100_000, sortieMax: 700 })?.limit).toEqual({ context: 300_000, input: 90_700, output: 700 })
    expect(seul({ entreeConseillee: 900_000 })?.limit).toEqual({ context: 300_000, input: 280_000, output: 40_000 })
  })

  it("ignore une entrée conseillée illisible ou trop courte, sans perdre le modèle ni résumer sans fin", () => {
    for (const entreeConseillee of [0, -1, 1.5, "100000", 49_999])
      expect(seul({ entreeConseillee })?.limit).toEqual({ context: 300_000, input: 280_000, output: 40_000 })
  })

  it("écrit chaque niveau annoncé dans la langue de sa forme", () => {
    const reflexion = { niveaux: ["high"], interrupteur: false }
    expect(variantes("openai", reflexion)).toEqual({
      high: { reasoningEffort: "high", reasoningSummary: "auto", include: ["reasoning.encrypted_content"] },
    })
    expect(variantes("google", reflexion)).toEqual({
      high: { thinkingConfig: { includeThoughts: true, thinkingLevel: "high" } },
    })
    expect(variantes("chat", reflexion)).toEqual({ high: { reasoningEffort: "high" } })
  })

  it("coupe la réflexion par l'interrupteur quand il existe, sans inventer de niveau", () => {
    expect(variantes("chat", { niveaux: [], interrupteur: true })).toEqual({ none: { enable_thinking: false } })
    expect(variantes("anthropic", { niveaux: [], interrupteur: true })).toEqual({ none: { thinking: { type: "disabled" } } })
    // Un « none » annoncé par le serveur est un niveau : c'est lui qui part.
    expect(variantes("chat", { niveaux: ["none"], interrupteur: true })).toEqual({ none: { reasoningEffort: "none" } })
  })

  it("propose la coupure en premier : les petites demandes prennent la première variante", () => {
    expect(Object.keys(variantes("chat", { niveaux: ["low", "high"], interrupteur: true }) ?? {})).toEqual([
      "none",
      "low",
      "high",
    ])
  })

  it("n'offre aucun niveau à un modèle qui réfléchit sans en annoncer : ceux que le moteur inventerait sont coupés", () => {
    const coupes = variantes("openai", { niveaux: [], interrupteur: false })
    const inventes = ["none", "minimal", "low", "medium", "high", "xhigh", "max", "thinking"]
    expect(coupes).toEqual(Object.fromEntries(inventes.map((nom) => [nom, { disabled: true }])))
  })

  it("écarte un niveau que le SDK d'Anthropic refuserait d'envoyer", () => {
    const reflexion = { niveaux: ["doux", "low"], interrupteur: false }
    expect(Object.keys(variantes("anthropic", reflexion) ?? {})).toEqual(["low"])
  })

  it("choisit par défaut le fort le moins vite consommé, et l'économique pour les petites demandes", () => {
    const table = [
      annonce({ modele: "fort-rapide", vitesse: 9 }),
      annonce({ modele: "fort-premier", vitesse: 3 }),
      annonce({ modele: "fort-second", vitesse: 3 }),
      annonce({ modele: "eco-cher", role: "economique", vitesse: 2 }),
      annonce({ modele: "eco", role: "economique", vitesse: 1 }),
    ]
    expect(configurer(...table)).toMatchObject({
      model: "kua/anthropic/fort-premier",
      small_model: "kua/anthropic/eco",
    })
    // Un seul rôle servi : il tient les deux places.
    expect(configurer(table[4])).toMatchObject({ model: "kua/anthropic/eco", small_model: "kua/anthropic/eco" })
    expect(configurer(table[1])).toMatchObject({
      model: "kua/anthropic/fort-premier",
      small_model: "kua/anthropic/fort-premier",
    })
  })

  it("sans réponse ou sur une réponse illisible, ne sert aucun modèle et le dit au moteur", () => {
    for (const reponse of [undefined, null, "", "<html>", 3, [], {}, { modeles: null }, { modeles: {} }, { modeles: [] }])
      expect(configurerModeles(ADRESSE, reponse)).toStrictEqual(AUCUN)
  })

  it("sans adresse sûre, ne sert aucun modèle", () => {
    for (const adresse of [undefined, "", "http://kua.invalid", "https://a@kua.invalid", "https://kua.invalid?a", "kua"])
      expect(configurerModeles(adresse, { modeles: [annonce()] })).toStrictEqual(AUCUN)
  })

  it("écarte seul un modèle illisible, et garde ses voisins", () => {
    const illisibles = [
      null,
      "zorglub",
      annonce({ modele: undefined }),
      annonce({ modele: "../autre" }),
      annonce({ fournisseur: "a/b" }),
      annonce({ fournisseur: ".." }),
      annonce({ format: "bedrock" }),
      annonce({ role: "moyen" }),
      annonce({ nom: "" }),
      annonce({ contexte: "300000" }),
      annonce({ contexte: 0 }),
      annonce({ sortieMax: 1.5 }),
      annonce({ vitesse: -1 }),
      annonce({ reflexion: { niveaux: "low" } }),
      // Sans place pour une question, le moteur résumerait sans fin.
      annonce({ contexte: 40_000 }),
    ]
    for (const illisible of illisibles)
      expect(kua(illisible, annonce({ modele: "voisin" })).whitelist).toEqual(["anthropic/voisin"])
  })

  it("ignore un champ inconnu : un serveur plus récent reste lisible", () => {
    const lue = configurer(annonce({ nouveau: { a: 1 } }))
    expect(lue.provider.kua.whitelist).toEqual(["anthropic/zorglub-9"])
    expect(lue).toStrictEqual(configurer(annonce()))
  })

  it("garde le premier de deux modèles de même nom", () => {
    expect(kua(annonce({ nom: "Premier" }), annonce({ nom: "Second" })).models["anthropic/zorglub-9"]?.name).toBe("Premier")
  })
})
