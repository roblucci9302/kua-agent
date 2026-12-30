// Couture : la passerelle et son magasin. La complétion pendant la frappe a sa limite et ses places, à part de celles de
// l'agent ; qui l'annonce n'ouvre que ce qui ressemble à une complétion.
import { describe, expect, test } from "bun:test"
import { readFileSync } from "node:fs"
import choixDuBanc from "../../vrai-modele/choix.json" with { type: "json" }
import tableDuBanc from "../../vrai-modele/modeles-openrouter.json" with { type: "json" }
import { lireConfiguration } from "../config.ts"
import { creerMagasinMemoire } from "../magasin.ts"
import { TABLE } from "../prix.ts"
import type { Modele } from "../prix.ts"
import type { Enveloppe, NomFournisseur, Objet, Plafonds } from "../types.ts"
import {
  CHEMINS,
  COMPTE,
  DOLLAR,
  FOURNISSEURS,
  JETON,
  JOUR,
  JSON_COMPLET,
  PIECE_IMAGE,
  PIXEL,
  TABLE_ESSAI,
  TEMOIN,
  creerBanc,
  demande,
  empreinteDe,
  formatDe,
  lireListe,
  modeleFort,
  octets,
  recu,
  reponseJson,
} from "./outils.ts"
import type { Amont, NomFormatEssai, OptionsBanc, OptionsDemande } from "./outils.ts"

type Banc = Awaited<ReturnType<typeof creerBanc>>

const GRAND = 1000 * DOLLAR
const ANNONCE = { "x-kua-usage": "completion" }
const CORPS_MAX = 64 * 1024
/** Ceux du service, et l'intermédiaire du banc : tous les formats, avec leurs variantes. */
const TOUS: NomFournisseur[] = [...FOURNISSEURS, "openrouter"]
const petit = (fournisseur: NomFournisseur) => `petit-${fournisseur}`
/** Des prix de petit modèle, qui montent quand l'entrée est longue : ceux de Haiku. */
const PALIERS = [
  { jusqua: 100_000, entree: 0.1, cacheLecture: 0.01, cacheEcriture: 0.125, cacheEcritureLongue: 0.2, sortie: 0.5 },
  { jusqua: null, entree: 0.5, cacheLecture: 0.05, cacheEcriture: 0.625, cacheEcritureLongue: 1, sortie: 2.5 },
]
const PETITS: Modele[] = TOUS.map((fournisseur) => ({
  ...TABLE_ESSAI[0]!,
  fournisseur,
  id: petit(fournisseur),
  role: "economique",
  paliers: PALIERS,
}))
const FORTS: Modele[] = TOUS.map((fournisseur) => ({ ...TABLE_ESSAI[0]!, fournisseur, id: modeleFort(fournisseur) }))

const ouvrir = (amont: Amont, options: OptionsBanc = {}) =>
  creerBanc(amont, { table: [...PETITS, ...FORTS], ouverts: TOUS, ...options })
const normal =
  (fournisseur: NomFournisseur): Amont =>
  () =>
    reponseJson(200, JSON_COMPLET[formatDe(fournisseur)])
/** Une réponse sans usage : le maximum reste compté. */
const muet: Amont = () => reponseJson(200, {})

// --- Demandes ---------------------------------------------------------------------------------

const texteSeul = (texte: string): Record<NomFormatEssai, Objet> => ({
  anthropic: { type: "text", text: texte },
  openai: { type: "input_text", text: texte },
  google: { text: texte },
  chat: { type: "text", text: texte },
})

/** La demande d'une complétion, telle que le moteur l'écrit : une consigne, un message, rien d'autre. */
function corpsCompletion(fournisseur: NomFournisseur, pieces: Objet[] = [], autres: Objet[] = []): Objet {
  const format = formatDe(fournisseur)
  const contenu = [texteSeul(TEMOIN)[format], ...pieces]
  const model = petit(fournisseur)
  const consigne = "Complète le code."
  return {
    anthropic: {
      model,
      max_tokens: 128,
      thinking: { type: "disabled" },
      system: [{ type: "text", text: consigne }],
      messages: [{ role: "user", content: contenu }, ...autres],
    },
    openai: {
      model,
      max_output_tokens: 128,
      store: false,
      input: [{ role: "developer", content: consigne }, { role: "user", content: contenu }, ...autres],
    },
    google: {
      generationConfig: { maxOutputTokens: 128 },
      systemInstruction: { parts: [{ text: consigne }] },
      contents: [{ role: "user", parts: contenu }, ...autres],
    },
    chat: {
      model,
      max_tokens: 128,
      enable_thinking: false,
      messages: [{ role: "system", content: consigne }, { role: "user", content: contenu }, ...autres],
    },
  }[format]
}

const cheminGoogle = (modele: string, action = "generateContent") => `/v1/google/models/${modele}:${action}`
const sansAnnonce = (fournisseur: NomFournisseur, options: OptionsDemande = {}) =>
  demande(fournisseur, {
    corps: corpsCompletion(fournisseur),
    chemin: fournisseur === "google" ? cheminGoogle(petit("google")) : CHEMINS[fournisseur],
    ...options,
  })
const completion = (fournisseur: NomFournisseur, options: OptionsDemande = {}) =>
  sansAnnonce(fournisseur, { ...options, entetes: { ...options.entetes, ...ANNONCE } })

async function envoyer({ passerelle }: Banc, requete: Request) {
  const reponse = await passerelle(requete)
  return { statut: reponse.status, code: reponse.headers.get("x-kua-erreur"), reponse, texte: await reponse.text() }
}

/** Le montant que porte l'ensemble pour cette demande, si son usage n'arrive jamais. */
async function maximumDe(requete: Request): Promise<number> {
  const banc = await ouvrir(muet)
  expect((await envoyer(banc, requete)).statut).toBe(200)
  return banc.magasin.depense(JOUR)
}

type Mensonge = {
  motif: string
  options: OptionsDemande
  /** Refusée à l'agent aussi, avec ce motif. */
  agentAussi?: true
}
/** Refusée sans que rien ne soit réservé ni envoyé ; sans l'annonce, la même demande passe. */
async function refuser(fournisseur: NomFournisseur, { motif, options, agentAussi }: Mensonge): Promise<void> {
  let reservations = 0
  const banc = await ouvrir(normal(fournisseur), {
    magasin: (magasin) => ({
      ...magasin,
      reserver: (reservation) => {
        reservations += 1
        return magasin.reserver(reservation)
      },
    }),
  })
  const { statut, code } = await envoyer(banc, completion(fournisseur, options))
  expect([fournisseur, statut, code, banc.journal.at(-1)?.cause]).toEqual([fournisseur, 400, "kua_demande", motif])
  expect(banc.journal.at(-1)?.emploi).toBe("completion")
  expect([reservations, banc.appels.length, await banc.magasin.depense(JOUR)]).toEqual([0, 0, 0])
  if (agentAussi) return
  expect([fournisseur, (await envoyer(banc, sansAnnonce(fournisseur, options))).statut]).toEqual([fournisseur, 200])
}

describe("passerelle completion", () => {
  test("la vraie demande passe dans chaque format, et le fabricant ne reçoit pas l'annonce", async () => {
    for (const fournisseur of TOUS) {
      const banc = await ouvrir(normal(fournisseur))
      expect([fournisseur, (await envoyer(banc, completion(fournisseur))).statut]).toEqual([fournisseur, 200])
      const { entetes, brut, corps } = recu(banc.appels)
      expect([...entetes.keys()].filter((nom) => nom.startsWith("x-kua"))).toEqual([])
      expect(brut).not.toContain("x-kua")
      expect(brut).toContain(TEMOIN)
      expect(JSON.stringify(corps)).toMatch(/"(max_tokens|max_completion_tokens|max_output_tokens|maxOutputTokens)":128[,}]/)
      expect(banc.journal.at(-1)).toMatchObject({ evenement: "fin", emploi: "completion", champsRetires: 0, interrompue: false })
    }
  })

  test("sans annonce, la demande est à l'agent ; toute autre valeur est refusée, sans appel ni réservation", async () => {
    const banc = await ouvrir(normal("qwen"))
    expect((await envoyer(banc, sansAnnonce("qwen"))).statut).toBe(200)
    expect(banc.journal.at(-1)?.emploi).toBe("agent")
    const depense = await banc.magasin.depense(JOUR)
    for (const valeur of ["", "agent", "Completion", "completion, completion", "completions", "autre"]) {
      const { statut, code } = await envoyer(banc, sansAnnonce("qwen", { entetes: { "x-kua-usage": valeur } }))
      expect([valeur, statut, code, banc.journal.at(-1)?.cause]).toEqual([valeur, 400, "kua_demande", "emploi"])
    }
    expect([banc.appels.length, await banc.magasin.depense(JOUR)]).toEqual([1, depense])
    // L'annonce n'est lue que sur les appels de modèle.
    const liste = sansAnnonce("openai", { methode: "GET", chemin: "/v1/modeles", entetes: { "x-kua-usage": "autre" } })
    expect((await envoyer(banc, liste)).statut).toBe(200)
  })

  test("la complétion à sa limite : 402 avec sa phrase, et l'agent passe encore", async () => {
    for (const fournisseur of TOUS) {
      const banc = await ouvrir(normal(fournisseur), { completion: { plafond: 1, simultanees: 4 } })
      expect((await envoyer(banc, completion(fournisseur))).statut).toBe(200)
      const refus = await envoyer(banc, completion(fournisseur))
      expect([fournisseur, refus.statut, refus.code]).toEqual([fournisseur, 402, "kua_plafond"])
      expect(refus.reponse.headers.get("retry-after")).toBe(null)
      expect(refus.texte).toContain("La complétion a atteint sa limite")
      expect(banc.journal.at(-1)).toMatchObject({ evenement: "refus", emploi: "completion", cause: "completion" })
      expect(banc.appels.length).toBe(1)
      expect((await envoyer(banc, sansAnnonce(fournisseur))).statut).toBe(200)
    }
  })

  test("l'agent à sa limite : 402 avec la sienne, et la complétion passe encore", async () => {
    const banc = await ouvrir(normal("qwen"), { plafonds: { global: GRAND, compte: 1 } })
    expect((await envoyer(banc, sansAnnonce("qwen"))).statut).toBe(200)
    const refus = await envoyer(banc, sansAnnonce("qwen"))
    expect([refus.statut, refus.code]).toEqual([402, "kua_plafond"])
    expect(refus.texte).not.toContain("complétion")
    expect(banc.journal.at(-1)).toMatchObject({ emploi: "agent", cause: "compte" })
    expect((await envoyer(banc, completion("qwen"))).statut).toBe(200)
  })

  test("quatre demandes en route d'un côté laissent passer l'autre, et arrêtent la cinquième du même côté", async () => {
    const PLACES = 4
    for (const [occupant, autre] of [[sansAnnonce, completion], [completion, sansAnnonce]] as const) {
      let ouvrirTout = () => {}
      const barriere = new Promise<void>((resoudre) => (ouvrirTout = resoudre))
      let prevenir = () => {}
      const toutesEnRoute = new Promise<void>((resoudre) => (prevenir = resoudre))
      const amont: Amont = async (appel) => {
        if (banc.appels.length === PLACES) prevenir()
        if (banc.appels.length <= PLACES) await barriere
        return normal("qwen")(appel)
      }
      const completes = { plafond: GRAND, simultanees: PLACES }
      const banc: Banc = await ouvrir(amont, { simultanees: PLACES, completion: completes })
      const retenues = Array.from({ length: PLACES }, () => envoyer(banc, occupant("qwen")))
      await toutesEnRoute
      const cinquieme = await envoyer(banc, occupant("qwen"))
      const voisine = await envoyer(banc, autre("qwen"))
      ouvrirTout()
      expect((await Promise.all(retenues)).map(({ statut }) => statut)).toEqual(Array(PLACES).fill(200))
      expect([cinquieme.statut, cinquieme.code]).toEqual([429, "kua_passager"])
      expect(voisine.statut).toBe(200)
    }
  })

  test("l'ensemble compte les deux emplois, et les arrête tous les deux", async () => {
    const global = (await maximumDe(sansAnnonce("qwen"))) + (await maximumDe(completion("qwen")))
    const banc = await ouvrir(muet, { plafonds: { global, compte: GRAND } })
    for (const envoi of [sansAnnonce, completion]) expect((await envoyer(banc, envoi("qwen"))).statut).toBe(200)
    expect(await banc.magasin.depense(JOUR)).toBe(global)
    for (const envoi of [sansAnnonce, completion]) {
      const { statut, code } = await envoyer(banc, envoi("qwen"))
      expect([statut, code, banc.journal.at(-1)?.cause]).toEqual([402, "kua_plafond", "global"])
    }
    expect(banc.appels.length).toBe(2)
  })

  test("quand il reste moins qu'une estimation, une seule demande passe encore, même à quatre ensemble", async () => {
    const essai = await ouvrir(normal("qwen"))
    await envoyer(essai, completion("qwen"))
    const plafond = (await essai.magasin.depense(JOUR)) + 1
    const banc = await ouvrir(normal("qwen"), { completion: { plafond, simultanees: 4 } })
    expect((await envoyer(banc, completion("qwen"))).statut).toBe(200)
    const quatre = await Promise.all(Array.from({ length: 4 }, () => envoyer(banc, completion("qwen"))))
    expect(quatre.map(({ statut }) => statut).sort()).toEqual([200, 402, 402, 402])
    expect(banc.appels.length).toBe(2)
  })

  test("un plafond ou un nombre de places absent refuse la demande : jamais « sans limite »", async () => {
    // Ce que donnerait un réglage oublié : les types l'interdisent, d'où les `as`.
    const incompletes = [{ plafond: GRAND } as Enveloppe, { simultanees: 4 } as Enveloppe, {} as Enveloppe]
    for (const enveloppe of incompletes) {
      const banc = await ouvrir(normal("qwen"), { completion: enveloppe })
      expect((await envoyer(banc, completion("qwen"))).statut).toBeGreaterThanOrEqual(400)
      expect([banc.appels.length, await banc.magasin.depense(JOUR)]).toEqual([0, 0])
      expect((await envoyer(banc, sansAnnonce("qwen"))).statut).toBe(200)
    }
    const magasin = creerMagasinMemoire([])
    for (const emploi of ["agent", "completion"] as const) {
      const bonne = {
        compte: COMPTE,
        emploi,
        jour: JOUR,
        fournisseur: "qwen" as const,
        modele: "m",
        montant: 5,
        estimation: 5,
        plafonds: { global: GRAND, compte: GRAND },
        simultanees: 4,
        instant: 0,
        echeance: 1,
      }
      const manques = [
        { plafonds: { global: GRAND } as Plafonds }, // as : la limite de l'emploi manque
        { plafonds: { compte: GRAND } as Plafonds }, // as : celle de l'ensemble manque
        { simultanees: undefined as unknown as number }, // as : le nombre de places manque
        { simultanees: Number.NaN },
      ]
      for (const manque of manques) expect((await magasin.reserver({ ...bonne, ...manque })).accordee).toBe(false)
      expect(await magasin.depense(JOUR, COMPTE, emploi)).toBe(0)
      expect((await magasin.reserver(bonne)).accordee).toBe(true)
    }
  })

  test("un modèle fort est refusé", async () => {
    for (const fournisseur of TOUS) {
      const model = modeleFort(fournisseur)
      const options =
        fournisseur === "google" ? { chemin: cheminGoogle(model) } : { corps: { ...corpsCompletion(fournisseur), model } }
      await refuser(fournisseur, { motif: "completion_modele", options })
    }
  })

  test("une sortie de plus de 128 jetons, ou sans borne demandée, est refusée", async () => {
    for (const fournisseur of TOUS)
      for (const sortie of [129, undefined]) {
        const champs = {
          anthropic: { max_tokens: sortie },
          openai: { max_output_tokens: sortie },
          google: { generationConfig: { maxOutputTokens: sortie } },
          chat: { max_tokens: sortie },
        }[formatDe(fournisseur)]
        const corps = { ...corpsCompletion(fournisseur), ...champs }
        await refuser(fournisseur, { motif: "completion_sortie", options: { corps } })
      }
  })

  test("un outil, proposé, choisi ou déjà appelé, est refusé", async () => {
    const nom = { name: "lire" }
    const parameters = { type: "object" }
    const appelEcrit = { ...nom, arguments: "{}" }
    const ajouts: Record<NomFormatEssai, Objet[]> = {
      anthropic: [{ tools: [{ ...nom, input_schema: parameters }] }, { tool_choice: { type: "auto" } }],
      openai: [{ tools: [{ type: "function", ...nom, parameters }] }, { tool_choice: "auto" }],
      google: [
        { tools: [{ functionDeclarations: [{ ...nom, parameters }] }] },
        { toolConfig: { functionCallingConfig: { mode: "AUTO" } } },
      ],
      chat: [{ tools: [{ type: "function", function: { ...nom, parameters } }] }, { tool_choice: "auto" }],
    }
    const passes: Record<NomFormatEssai, Objet[]> = {
      anthropic: [
        { role: "assistant", content: [{ type: "tool_use", id: "a", ...nom, input: {} }] },
        { role: "user", content: [{ type: "tool_result", tool_use_id: "a", content: "b" }] },
      ],
      openai: [
        { type: "function_call", call_id: "a", ...appelEcrit },
        { type: "function_call_output", call_id: "a", output: "b" },
      ],
      google: [
        { role: "model", parts: [{ functionCall: { ...nom, args: {} } }] },
        { role: "user", parts: [{ functionResponse: { ...nom, response: {} } }] },
      ],
      chat: [
        { role: "assistant", content: null, tool_calls: [{ id: "a", type: "function", function: appelEcrit }] },
        { role: "tool", tool_call_id: "a", content: "b" },
      ],
    }
    for (const fournisseur of TOUS) {
      const format = formatDe(fournisseur)
      const corps = [
        ...ajouts[format].map((ajout) => ({ ...corpsCompletion(fournisseur), ...ajout })),
        ...passes[format].map((message) => corpsCompletion(fournisseur, [], [message])),
      ]
      for (const un of corps) await refuser(fournisseur, { motif: "completion_outil", options: { corps: un } })
    }
  })

  test("une image est refusée", async () => {
    for (const fournisseur of TOUS) {
      const corps = corpsCompletion(fournisseur, [PIECE_IMAGE[formatDe(fournisseur)]])
      await refuser(fournisseur, { motif: "completion_image", options: { corps } })
    }
  })

  test("un document est refusé, comme à l'agent", async () => {
    const pdf = "application/pdf"
    const documents: Record<NomFormatEssai, Objet> = {
      anthropic: { type: "document", source: { type: "base64", media_type: pdf, data: PIXEL } },
      openai: { type: "input_file", filename: "a.pdf", file_data: `data:${pdf};base64,${PIXEL}` },
      google: { inlineData: { mimeType: pdf, data: PIXEL } },
      chat: { type: "file", file: { file_data: `data:${pdf};base64,${PIXEL}` } },
    }
    for (const fournisseur of TOUS) {
      const corps = corpsCompletion(fournisseur, [documents[formatDe(fournisseur)]])
      await refuser(fournisseur, { motif: "piece", options: { corps }, agentAussi: true })
    }
  })

  test("un cache d'une heure est refusé ; celui de cinq minutes passe", async () => {
    const corps = (ttl: string) =>
      corpsCompletion("anthropic", [{ type: "text", text: "a", cache_control: { type: "ephemeral", ttl } }])
    await refuser("anthropic", { motif: "completion_cache", options: { corps: corps("1h") } })
    const banc = await ouvrir(normal("anthropic"))
    expect((await envoyer(banc, completion("anthropic", { corps: corps("5m") }))).statut).toBe(200)
  })

  test("une réflexion chiffrée renvoyée est refusée : sa longueur facturée n'est pas celle du texte", async () => {
    const cas: [NomFournisseur, Objet][] = [
      ["anthropic", { role: "assistant", content: [{ type: "thinking", thinking: "", signature: "YQ==" }] }],
      ["anthropic", { role: "assistant", content: [{ type: "redacted_thinking", data: "YQ==" }] }],
      ["openai", { type: "reasoning", encrypted_content: "YQ==", summary: [] }],
      ["google", { role: "model", parts: [{ text: "a", thoughtSignature: "YQ==" }] }],
    ]
    for (const [fournisseur, message] of cas) {
      const corps = corpsCompletion(fournisseur, [], [message])
      await refuser(fournisseur, { motif: "completion_reflexion", options: { corps } })
    }
  })

  test("un flux est refusé, demandé dans le corps ou, chez Google, dans le chemin", async () => {
    for (const fournisseur of TOUS) {
      const options =
        fournisseur === "google"
          ? { chemin: `${cheminGoogle(petit("google"), "streamGenerateContent")}?alt=sse` }
          : { corps: { ...corpsCompletion(fournisseur), stream: true } }
      await refuser(fournisseur, { motif: "completion_flux", options })
    }
    const banc = await ouvrir(normal("qwen"))
    const corps = { ...corpsCompletion("qwen"), stream: false }
    expect((await envoyer(banc, completion("qwen", { corps }))).statut).toBe(200)
  })

  test("un corps de 64 Ko passe ; un octet de plus est refusé, annoncé ou non", async () => {
    for (const fournisseur of TOUS) {
      const ecrit = JSON.stringify(corpsCompletion(fournisseur))
      const juste = ecrit.replace(TEMOIN, TEMOIN + "a".repeat(CORPS_MAX - octets(ecrit).length))
      expect(octets(juste).length).toBe(CORPS_MAX)
      const banc = await ouvrir(normal(fournisseur))
      expect([fournisseur, (await envoyer(banc, completion(fournisseur, { brut: juste }))).statut]).toEqual([fournisseur, 200])
      const long = juste.replace(TEMOIN, `${TEMOIN}a`)
      await refuser(fournisseur, { motif: "completion_corps", options: { brut: long } })
      const annonce = { entetes: { "content-length": String(CORPS_MAX + 1) } }
      await refuser(fournisseur, { motif: "completion_corps", options: annonce })
    }
  })

  test("un petit corps au prix gonflé est refusé : par le nombre de pièces, ou par des signes que le fabricant allonge", async () => {
    for (const fournisseur of TOUS) {
      const piece = texteSeul("a")[formatDe(fournisseur)]
      const corps = corpsCompletion(fournisseur, Array.from({ length: 1_800 }, () => piece))
      // Une note que NFC allonge, une ligature arabe que NFKC allonge onze fois.
      for (const long of ["\u{1D160}".repeat(15_000), "\uFDFA".repeat(15_000)]) {
        const signes = corpsCompletion(fournisseur, [texteSeul(long)[formatDe(fournisseur)]])
        expect(octets(JSON.stringify(signes)).length).toBeLessThan(CORPS_MAX)
        await refuser(fournisseur, { motif: "completion_prix", options: { corps: signes } })
      }
      // Les pièces, dans le format où elles suffisent à passer au prix fort sous 64 Ko.
      if (fournisseur !== "google") continue
      const nombreuses = corpsCompletion(fournisseur, Array.from({ length: 4_000 }, () => piece))
      expect(octets(JSON.stringify(nombreuses)).length).toBeLessThan(CORPS_MAX)
      await refuser(fournisseur, { motif: "completion_prix", options: { corps: nombreuses } })
      expect((await envoyer(await ouvrir(normal(fournisseur)), completion(fournisseur, { corps }))).statut).toBe(200)
    }
  })

  test("le prix maximum d'une complétion est de 0,0175 $ : à un jeton près", async () => {
    const PRIX_JETON = 0.3 * 1_000
    const palier = { jusqua: null, entree: 0.3, cacheLecture: 0.3, cacheEcriture: 0.3, cacheEcritureLongue: 0.3, sortie: 0.9 }
    const table = PETITS.map((modele) => ({ ...modele, paliers: [palier] }))
    const essayer = async (ajout: number) => {
      const banc = await ouvrir(muet, { table })
      const { statut } = await envoyer(banc, completion("qwen", { corps: corpsCompletion("qwen", [texteSeul("a".repeat(ajout)).chat]) }))
      return { statut, montant: await banc.magasin.depense(JOUR), cause: banc.journal.at(-1)?.cause }
    }
    const reste = 0.0175 * DOLLAR - (await essayer(0)).montant
    const juste = Math.floor(reste / PRIX_JETON)
    const passe = await essayer(juste)
    expect(passe.statut).toBe(200)
    expect(0.0175 * DOLLAR - passe.montant).toBeLessThan(PRIX_JETON)
    const refusee = await essayer(juste + 1)
    expect([refusee.statut, refusee.montant, refusee.cause]).toEqual([400, 0, "completion_prix"])
  })

  test("un schéma de réponse imposé est refusé : le fabricant peut le recopier", async () => {
    const schema = { type: "object", properties: {} }
    const cas: [NomFournisseur, Objet][] = [
      ["anthropic", { output_config: { format: { type: "json_schema", schema } } }],
      ["openai", { text: { format: { type: "json_schema", name: "a", schema } } }],
      ["google", { generationConfig: { maxOutputTokens: 128, responseMimeType: "application/json", responseSchema: schema } }],
      ["qwen", { response_format: { type: "json_schema", json_schema: { name: "a", schema } } }],
    ]
    for (const [fournisseur, ajout] of cas) {
      const corps = { ...corpsCompletion(fournisseur), ...ajout }
      await refuser(fournisseur, { motif: "completion_schema", options: { corps } })
    }
  })

  test("un corps trop long n'est pas lu jusqu'au bout", async () => {
    const MORCEAU = "a".repeat(1024)
    let lus = 0
    // Fini, mais bien au-delà de la borne : le lire en entier se verrait.
    const corps = new ReadableStream<Uint8Array>({
      pull(controleur) {
        lus += 1
        if (lus > 4 * 64) return controleur.close()
        controleur.enqueue(octets(MORCEAU))
      },
    })
    const banc = await ouvrir(normal("qwen"))
    const { statut } = await envoyer(banc, completion("qwen", { brut: corps }))
    expect([statut, banc.journal.at(-1)?.cause]).toEqual([400, "completion_corps"])
    expect(lus).toBeLessThan(2 * 64)
  })

  test("chaque modèle du banc de complétion a le rôle économique, et le nôtre sert la plus longue demande de l'éditeur", async () => {
    const workflow = readFileSync(new URL("../../../.github/workflows/kua-completion.yml", import.meta.url), "utf8")
    const noms = (/imite: \[([^\]]+)\]/.exec(workflow)?.[1] ?? "").split(",").map((nom) => nom.trim())
    expect(noms).toContain("codestral")
    // as : le JSON donne un type par nom, et ces noms viennent du workflow.
    const choix = choixDuBanc.choix as Record<string, { fournisseur: string; modele: string }>
    const table = [...TABLE, ...(tableDuBanc.modeles as readonly Modele[])]
    for (const nom of noms) {
      const modele = table.find(({ fournisseur, id }) => fournisseur === choix[nom]?.fournisseur && id === choix[nom]?.modele)
      expect([nom, modele?.role]).toEqual([nom, "economique"])
      const { fournisseur, id: model } = modele!
      const banc = await ouvrir(normal(fournisseur), { table })
      // Trois octets par signe, et six une fois échappé.
      for (const signe of ["語", "\u0001"]) {
        const longue = texteSeul(signe.repeat(8_000))[formatDe(fournisseur)]
        const corps = { ...corpsCompletion(fournisseur, [longue]), model }
        expect([nom, signe, (await envoyer(banc, completion(fournisseur, { corps }))).statut]).toEqual([nom, signe, 200])
      }
    }
  })

  test("le relevé ne mêle jamais les deux emplois, et la dépense se lit par emploi ou au total", async () => {
    const banc = await ouvrir(normal("qwen"))
    for (const envoi of [sansAnnonce, completion, completion]) await envoyer(banc, envoi("qwen"))
    const releve = await banc.magasin.releve()
    expect(releve.map(({ emploi, demandes }) => [emploi, demandes])).toEqual([["agent", 1], ["completion", 2]])
    const un = releve[0]!.cout
    const lire = banc.magasin.depense
    expect([await lire(JOUR, COMPTE, "agent"), await lire(JOUR, COMPTE, "completion")]).toEqual([un, 2 * un])
    expect([await lire(JOUR, COMPTE), await lire(JOUR)]).toEqual([3 * un, 3 * un])
  })

  test("sans usage final, le maximum se compte dans l'enveloppe de la demande ; rendue, elle n'y laisse rien", async () => {
    const maximum = await maximumDe(completion("qwen"))
    const banc = await ouvrir(muet, { magasin: (base) => ({ ...base, regler: () => Promise.reject(new Error("base absente")) }) })
    await envoyer(banc, completion("qwen"))
    const lire = banc.magasin.depense
    expect([await lire(JOUR, COMPTE, "completion"), await lire(JOUR, COMPTE, "agent")]).toEqual([maximum, 0])
    const enPanne = await ouvrir(() => reponseJson(503, {}))
    expect((await envoyer(enPanne, completion("qwen"))).statut).toBe(503)
    expect(await enPanne.magasin.depense(JOUR, COMPTE, "completion")).toBe(0)
  })

  test("réglages : 0,25 $ et quatre places d'office, une valeur fautive arrête le démarrage", async () => {
    const jetons = JSON.stringify([{ empreinte: await empreinteDe(JETON), compte: "essai" }])
    const lire = (plafond?: string) =>
      lireConfiguration({ KUA_PASSERELLE_PORT: "0", KUA_PASSERELLE_JETONS: jetons, KUA_PLAFOND_COMPLETION_DOLLARS: plafond }).reglages
    expect(lire().completion).toEqual({ plafond: 250_000_000, simultanees: 4 })
    expect(lire("0.1").completion.plafond).toBe(100_000_000)
    expect(lire("0.1").plafonds).toEqual({ global: 3_500_000_000, compte: 1_000_000_000 })
    for (const faux of ["", "0", "-1", "valeur-fautive"]) expect(() => lire(faux)).toThrow("KUA_PLAFOND_COMPLETION_DOLLARS")
  })

  test("la liste des modèles ne dépend pas de la limite de la complétion", async () => {
    const annonces = async (plafond: number) => {
      const { passerelle } = await creerBanc(normal("openai"), {
        table: TABLE,
        plafonds: { global: 3.5 * DOLLAR, compte: DOLLAR },
        completion: { plafond, simultanees: 4 },
      })
      return lireListe(passerelle)
    }
    const large = await annonces(GRAND)
    expect(large.length).toBeGreaterThan(0)
    expect(await annonces(1)).toEqual(large)
  })
})
