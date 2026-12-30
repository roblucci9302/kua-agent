// Couture : la passerelle devant un intermédiaire, qui choisit lui-même l'hébergeur du modèle. Il ne sert qu'au banc d'essai.
import { describe, expect, test } from "bun:test"
import tableDuBanc from "../../vrai-modele/modeles-openrouter.json" with { type: "json" }
import { TABLE } from "../prix.ts"
import type { Modele } from "../prix.ts"
import type { Objet } from "../types.ts"
import {
  JOUR,
  TABLE_ESSAI,
  amontNormal,
  corpsAgent,
  corpsCourt,
  creerBanc,
  demande,
  fluxOctets,
  lireListe,
  modeleFort,
  montantReserve,
  recu,
  reponseFlux,
  reponseJson,
} from "./outils.ts"
import type { Amont } from "./outils.ts"

const NOM = "openrouter"
const MODELES_DU_BANC = tableDuBanc.modeles as readonly Modele[]
/** Les prix de la table d'essai : 1 $ et 10 $ au premier palier, dix fois plus au second. */
const TABLE_INTERMEDIAIRE: Modele[] = TABLE_ESSAI.slice(0, 1).map((modele) => ({ ...modele, fournisseur: NOM, id: modeleFort(NOM) }))
const BORNES = { max_price: { prompt: 1, completion: 10 }, data_collection: "deny", require_parameters: true }
/** 100 jetons neufs, 40 lus du cache, 20 écrits, 30 de sortie, aux prix de la table d'essai. */
const USAGE = { prompt_tokens: 160, completion_tokens: 30, prompt_tokens_details: { cached_tokens: 40, cache_write_tokens: 20 } }
const COUT_TABLE = 100 * 1_000 + 40 * 100 + 20 * 2_000 + 30 * 10_000

const ouvrir = (amont: Amont) => creerBanc(amont, { table: TABLE_INTERMEDIAIRE, ouverts: [NOM] })
const flux = (...evenements: unknown[]): Amont => () =>
  reponseFlux(fluxOctets([": PROCESSING\n\n", ...evenements.map((un) => `data: ${JSON.stringify(un)}\n\n`), "data: [DONE]\n\n"]))
const morceau = (texte: string, fin: string | null = null) => ({
  id: "g",
  provider: "Hebergeur",
  choices: [{ index: 0, delta: { role: "assistant", content: texte }, finish_reason: fin }],
})

async function jouer(amont: Amont, corps: Objet = corpsCourt(NOM)) {
  const banc = await ouvrir(amont)
  const reponse = await banc.passerelle(demande(NOM, { corps }))
  const texte = await reponse.text()
  return { ...banc, reponse, texte, fin: banc.journal.at(-1), depense: await banc.magasin.depense(JOUR) }
}

describe("passerelle intermediaire", () => {
  test("le service ne l'annonce ni ne le sert, même avec une clé, et même si ses modèles entraient dans la table", async () => {
    expect(TABLE.some(({ fournisseur }) => fournisseur === NOM)).toBe(false)
    expect(MODELES_DU_BANC.length).toBeGreaterThan(0)
    expect(MODELES_DU_BANC.every(({ fournisseur }) => fournisseur === NOM)).toBe(true)
    for (const table of [TABLE, [...TABLE, ...MODELES_DU_BANC]]) {
      const { passerelle, appels, magasin } = await creerBanc(amontNormal(NOM), { table, fermeturesDuCode: true })
      const annonces = await lireListe(passerelle)
      expect(annonces.length).toBeGreaterThan(0)
      expect(annonces.filter(({ fournisseur }) => fournisseur === NOM)).toEqual([])
      const corps = { ...corpsCourt(NOM), model: MODELES_DU_BANC[0]?.id }
      const reponse = await passerelle(demande(NOM, { corps }))
      expect([reponse.status, reponse.headers.get("x-kua-erreur")]).toEqual([424, "kua_fournisseur"])
      expect([appels.length, await magasin.depense(JOUR)]).toEqual([0, 0])
    }
  })

  test("la demande de l'agent part entière, avec la réflexion à sa façon et l'hébergeur borné au premier palier", async () => {
    const { appels, fin, reponse } = await jouer(amontNormal(NOM), corpsAgent(NOM))
    expect(reponse.status).toBe(200)
    const { reasoning_effort: effort, ...reste } = corpsAgent(NOM)
    expect(recu(appels).corps).toEqual({ ...reste, reasoning: { effort }, provider: BORNES })
    expect(recu(appels).entetes.get("authorization")).toBe(`Bearer cle-serveur-${NOM}`)
    expect([fin?.champsRetires, fin?.champsAdaptes]).toEqual([0, 1])
  })

  test("réflexion coupée, laissée libre, ou réglée par des champs que des hébergeurs refuseraient", async () => {
    const cas: [Objet, unknown][] = [
      [{ enable_thinking: false }, { enabled: false }],
      [{ enable_thinking: false, reasoning_effort: "high" }, { enabled: false }],
      [{ reasoning_effort: "none" }, { effort: "none" }],
      [{ thinking: { type: "enabled" }, thinking_budget: 500 }, undefined],
      [{}, undefined],
    ]
    for (const [ajout, attendue] of cas) {
      const { appels } = await jouer(amontNormal(NOM), { ...corpsCourt(NOM), ...ajout })
      const { corps } = recu(appels)
      expect(corps.reasoning).toEqual(attendue)
      for (const champ of ["reasoning_effort", "enable_thinking", "thinking", "thinking_budget"]) expect(corps).not.toHaveProperty(champ)
    }
  })

  test("l'appelant ne choisit ni l'hébergeur, ni son prix, ni d'autres modèles, ni un service payant de plus", async () => {
    const siens = {
      provider: { max_price: { prompt: 99, completion: 99 }, data_collection: "allow", order: ["autre"] },
      models: ["autre/modele"],
      plugins: [{ id: "web" }],
      transforms: ["middle-out"],
      route: "fallback",
      reasoning: { effort: "max" },
      usage: { include: false },
    }
    const { appels, fin } = await jouer(amontNormal(NOM), { ...corpsCourt(NOM), ...siens })
    const { corps } = recu(appels)
    expect(corps.provider).toEqual(BORNES)
    for (const champ of ["models", "plugins", "transforms", "route", "reasoning", "usage"]) expect(corps).not.toHaveProperty(champ)
    expect(fin?.champsRetires).toBe(Object.keys(siens).length)
  })

  test("l'usage final se lit après la raison de fin, que le dernier morceau la répète, la taise ou n'ait plus de choix", async () => {
    const partiel = { ...morceau("é"), usage: { prompt_tokens: 1, completion_tokens: 1 } }
    for (const dernier of [morceau("", "stop"), morceau(""), { id: "g", choices: [] }]) {
      const { fin, depense } = await jouer(flux(partiel, morceau("", "stop"), { ...dernier, usage: USAGE }))
      expect(fin?.usage).toEqual({ entree: 100, cacheLecture: 40, cacheEcriture: 20, cacheEcritureLongue: 0, sortie: 30 })
      expect([fin?.interrompue, depense]).toEqual([false, COUT_TABLE])
    }
    // Un usage partiel seul ne règle rien : le montant réservé est gardé.
    const { fin, depense, appels } = await jouer(flux(partiel))
    expect([fin?.interrompue, depense]).toEqual([true, montantReserve(recu(appels))])
  })

  test("coût écrit par le fournisseur : noté ; plus bas ou absurde, il ne relâche rien ; plus haut, il compte et se dit", async () => {
    const avecCout = (cost: unknown) => jouer(flux(morceau("a"), { ...morceau("", "stop"), usage: { ...USAGE, cost } }))
    const dollars = (nanodollars: number) => nanodollars / 1_000_000_000
    const cas: [cost: unknown, compte: number, note: number | undefined, anormal: true | undefined][] = [
      [dollars(COUT_TABLE), COUT_TABLE, COUT_TABLE, undefined],
      [dollars(100_000), COUT_TABLE, 100_000, undefined],
      [0, COUT_TABLE, 0, undefined],
      // Un arrondi n'est pas une anomalie, mais compte.
      [dollars(COUT_TABLE + 500), COUT_TABLE + 500, COUT_TABLE + 500, undefined],
      [0.01, 10_000_000, 10_000_000, true],
      ...[undefined, null, -1, "0.5", true, {}, 1e300].map((cost): [unknown, number, undefined, undefined] => [cost, COUT_TABLE, undefined, undefined]),
    ]
    for (const [cost, compte, note, anormal] of cas) {
      const { fin, depense } = await avecCout(cost)
      expect([fin?.coutNanodollars, depense, fin?.coutFournisseurNanodollars, fin?.coutAnormal]).toEqual([compte, compte, note, anormal])
    }
    // Sans compte de jetons lisible, la réservation reste, sauf si le fournisseur a compté plus qu'elle.
    const { fin, depense } = await jouer(flux({ ...morceau("", "stop"), usage: { cost: 2 } }))
    expect([fin?.interrompue, depense, fin?.coutAnormal]).toEqual([true, 2_000_000_000, true])
  })

  test("quand le coût écrit fait foi (banc public), il règle la demande ; absent, nul ou sans usage final, rien n'est relâché", async () => {
    const regler = async (usage: unknown) => {
      const options = { table: TABLE_INTERMEDIAIRE, ouverts: [NOM] as const, coutEcritFaitFoi: true }
      const banc = await creerBanc(flux(morceau("a"), { ...morceau("", "stop"), usage }), { ...options, ouverts: [...options.ouverts] })
      await (await banc.passerelle(demande(NOM, { corps: corpsCourt(NOM) }))).text()
      return { compte: banc.journal.at(-1)?.coutNanodollars, depense: await banc.magasin.depense(JOUR), reserve: montantReserve(recu(banc.appels)) }
    }
    for (const [cost, compte] of [[0.0001, 100_000], [0.01, 10_000_000], [undefined, COUT_TABLE], [0, COUT_TABLE], [-1, COUT_TABLE], ["0.5", COUT_TABLE]] as const) {
      expect(await regler({ ...USAGE, cost })).toMatchObject({ compte, depense: compte })
    }
    const sansUsage = await regler({ cost: 0.0001 })
    expect(sansUsage.depense).toBe(sansUsage.reserve)
  })

  test("erreur au milieu d'un flux 200, crédit épuisé, trop de demandes : jamais un succès silencieux, jamais son texte", async () => {
    const AMONT = "TEXTE-DE-L-AMONT"
    const coupe = (error: unknown) => ({ ...morceau("", "error"), error })
    const cas: [unknown, string][] = [
      [coupe({ code: 502, message: AMONT }), "kua_passager"],
      [coupe({ code: "server_error", message: AMONT }), "kua_passager"],
      [coupe({ code: 429, message: AMONT }), "kua_passager"],
      [coupe({ code: 402, message: AMONT }), "kua_fournisseur"],
      [{ choices: [{ index: 0, delta: {}, finish_reason: "error", error: { code: 503, message: AMONT } }] }, "kua_passager"],
      // Finie en erreur sans dire laquelle : une panne, que l'agent reprend. La réservation reste comptée, comme pour les autres.
      [morceau("", "error"), "kua_passager"],
    ]
    for (const [evenement, code] of cas) {
      const { fin, texte, depense, appels } = await jouer(flux(morceau("début"), evenement))
      expect(texte).toContain("début")
      expect(texte).toContain(code)
      expect(texte).not.toContain(AMONT)
      expect([fin?.code, fin?.interrompue, depense]).toEqual([code as "kua_passager", true, montantReserve(recu(appels))])
    }
    for (const [statut, rendu, code] of [[402, 424, "kua_fournisseur"], [404, 424, "kua_fournisseur"], [429, 429, "kua_passager"]] as const) {
      const { reponse, texte, depense } = await jouer(() => reponseJson(statut, { error: { code: statut, message: AMONT } }))
      expect([reponse.status, reponse.headers.get("x-kua-erreur"), depense]).toEqual([rendu, code, 0])
      expect(texte).not.toContain(AMONT)
    }
  })
})
