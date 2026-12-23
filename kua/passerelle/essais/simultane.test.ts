// Couture : dix requêtes lancées ensemble contre la passerelle ; l'amont est retenu jusqu'à ce que toutes soient jugées.
import { describe, expect, test } from "bun:test"
import {
  DOLLAR,
  JOUR,
  USAGE_ATTENDU,
  amontNormal,
  corpsCourt,
  coutDe,
  creerBanc,
  demande,
  fluxOctets,
  montantReserve,
  reponseFlux,
  reponseJson,
  recu,
} from "./outils.ts"
import { TABLE, coutReel } from "../prix.ts"
import { USAGE_NUL } from "../types.ts"
import type { Amont, OptionsBanc } from "./outils.ts"
import type { Magasin } from "../magasin.ts"

const NOMBRE = 10
const PERMISES = 3
const GRAND = 1000 * DOLLAR
const CORPS = corpsCourt("openai")

async function montant(): Promise<number> {
  const { passerelle, appels } = await creerBanc(amontNormal("openai"))
  await (await passerelle(demande("openai", { corps: CORPS }))).text()
  return montantReserve(recu(appels))
}

/** Magasin qui rend la main avant chaque opération, comme une base distante. */
const lent = (magasin: Magasin): Magasin => ({
  ...magasin,
  reserver: async (reservation) => {
    await new Promise((resoudre) => setTimeout(resoudre, 1))
    return magasin.reserver(reservation)
  },
})

async function lancer(amont: Amont, options: OptionsBanc, jetons: (string | undefined)[]) {
  let ouvrir = () => {}
  const barriere = new Promise<void>((resoudre) => (ouvrir = resoudre))
  const banc = await creerBanc(async (appel) => {
    await barriere
    return amont(appel)
  }, { ...options, magasin: lent })
  const envois = jetons.map((jeton) => banc.passerelle(demande("openai", { corps: CORPS, ...(jeton ? { jeton } : {}) })))
  await new Promise((resoudre) => setTimeout(resoudre, 30))
  const engage = await banc.magasin.depense(JOUR)
  const appelsRetenus = banc.appels.length
  ouvrir()
  const reponses = await Promise.all(envois)
  await Promise.all(reponses.map((reponse) => reponse.text()))
  const statuts = reponses.map((reponse) => reponse.status)
  return { ...banc, engage, appelsRetenus, compter: (statut: number) => statuts.filter((lu) => lu === statut).length }
}

describe("passerelle simultane", () => {
  test("dix demandes ensemble au bord du plafond du compte : trois passent, sept sont refusées", async () => {
    const compte = PERMISES * (await montant())
    const jetons = Array<undefined>(NOMBRE).fill(undefined)
    const resultat = await lancer(amontNormal("openai"), { plafonds: { global: GRAND, compte } }, jetons)
    expect(resultat.appelsRetenus).toBe(PERMISES)
    expect(resultat.engage).toBe(compte)
    expect(resultat.compter(200)).toBe(PERMISES)
    expect(resultat.compter(402)).toBe(NOMBRE - PERMISES)
    expect(await resultat.magasin.depense(JOUR)).toBe(PERMISES * coutDe(USAGE_ATTENDU.openai))
  })

  test("dix comptes ensemble au bord du plafond global : trois passent, sept sont refusés", async () => {
    const global = PERMISES * (await montant())
    const jetons = Array.from({ length: NOMBRE }, (_, rang) => `jeton-numero-${rang}`)
    const comptes = Object.fromEntries(jetons.map((jeton, rang) => [jeton, `compte-${rang}`]))
    const resultat = await lancer(amontNormal("openai"), { plafonds: { global, compte: GRAND }, comptes }, jetons)
    expect(resultat.appelsRetenus).toBe(PERMISES)
    expect(resultat.engage).toBe(global)
    expect(resultat.compter(200)).toBe(PERMISES)
    expect(resultat.compter(402)).toBe(NOMBRE - PERMISES)
  })

  test("un refus au plafond global n'entame pas le compte refusé", async () => {
    const un = await montant()
    const comptes = { "jeton-deux": "compte-deux" }
    const resultat = await lancer(amontNormal("openai"), { plafonds: { global: un, compte: GRAND }, comptes }, [
      undefined,
      "jeton-deux",
    ])
    expect(resultat.compter(200)).toBe(1)
    const total = coutDe(USAGE_ATTENDU.openai)
    const parCompte = [
      await resultat.magasin.depense(JOUR, "compte-un"),
      await resultat.magasin.depense(JOUR, "compte-deux"),
    ]
    expect(parCompte.sort((a, b) => a - b)).toEqual([0, total])
  })

  test("dix erreurs de l'amont ensemble : tout est rendu, à zéro exactement", async () => {
    const jetons = Array<undefined>(NOMBRE).fill(undefined)
    const plafonds = { global: GRAND, compte: GRAND }
    const resultat = await lancer(() => reponseJson(503, {}), { plafonds }, jetons)
    expect(resultat.engage).toBe(NOMBRE * (await montant()))
    expect(resultat.compter(503)).toBe(NOMBRE)
    expect(await resultat.magasin.depense(JOUR)).toBe(0)
    expect(await resultat.magasin.releve()).toEqual([])
  })

  test("régler ou rendre deux fois la même réservation ne compte qu'une fois", async () => {
    const { magasin } = await creerBanc(amontNormal("openai"))
    const plafonds = { global: GRAND, compte: GRAND }
    const base = { compte: "c", jour: JOUR, fournisseur: "openai" as const, modele: "m", montant: 500, plafonds }
    const reservation = await magasin.reserver(base)
    if (!reservation.accordee) throw new Error("réservation refusée")
    const reglement = { usage: USAGE_ATTENDU.openai, cout: 200, interrompue: false }
    await Promise.all([magasin.regler(reservation.id, reglement), magasin.regler(reservation.id, reglement)])
    await magasin.rendre(reservation.id)
    expect(await magasin.depense(JOUR)).toBe(200)
    expect((await magasin.releve())[0]?.demandes).toBe(1)
  })

  test("texte dense compté au-dessus du palier : le plafond n'est dépassé que de la marge annoncée", async () => {
    const lettres = 180_000
    const compte = DOLLAR
    const modele = TABLE.find(({ id }) => id === "claude-haiku-5-5")!
    // Marge annoncée : l'entrée réelle vaut au plus le double de l'entrée estimée (un jeton pour deux lettres).
    const marge = coutReel(modele, { ...USAGE_NUL, cacheEcriture: lettres }) / 2
    // Le pire : un jeton par lettre, tout écrit dans le cache, et la sortie entière.
    const usage = { input_tokens: 0, cache_creation_input_tokens: lettres, output_tokens: modele.sortieMax }
    const detail = { cache_creation: { ephemeral_5m_input_tokens: lettres } }
    const flux = [
      { type: "message_start", message: { usage: { ...usage, ...detail, output_tokens: 1 } } },
      { type: "message_delta", delta: { stop_reason: "max_tokens" }, usage: { output_tokens: modele.sortieMax } },
    ]
    const amont = () => reponseFlux(fluxOctets(flux.map((evenement) => `data: ${JSON.stringify(evenement)}\n\n`)))
    const corps = { model: modele.id, stream: true, messages: [{ role: "user", content: "q".repeat(lettres) }] }
    for (const nombre of [1, 30]) {
      const banc = await creerBanc(amont, { table: TABLE, plafonds: { global: GRAND, compte }, magasin: lent })
      const envois = Array.from({ length: nombre }, () => banc.passerelle(demande("anthropic", { corps })))
      const reponses = await Promise.all(envois)
      const passees = reponses.filter(({ status }) => status === 200).length
      expect(passees).toBeGreaterThan(0)
      const reserve = await banc.magasin.depense(JOUR)
      expect(reserve).toBeLessThanOrEqual(compte)
      await Promise.all(reponses.map((reponse) => reponse.text()))
      expect(await banc.magasin.depense(JOUR)).toBeLessThanOrEqual(reserve + passees * marge)
    }
  })
})
