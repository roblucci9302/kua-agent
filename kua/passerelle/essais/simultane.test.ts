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
  montantReserve,
  reponseJson,
  recu,
} from "./outils.ts"
import { creerHasard, reponseFacturee, tirerDemande } from "./facture.ts"
import { TABLE } from "../prix.ts"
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

  test("trente petites demandes ensemble, outils et appels compris : jamais plus que le plafond", async () => {
    const hasard = creerHasard(4_104)
    const comptes = Object.fromEntries(Array.from({ length: 5 }, (_, rang) => [`jeton-numero-${rang}`, `compte-${rang}`]))
    for (const modele of TABLE) {
      const { fournisseur } = modele
      // Au premier palier, 30 000 jetons d'entrée : deux ou trois petites demandes par compte, dix en tout.
      const compte = 30_000 * modele.paliers[0]!.cacheEcritureLongue * 1000
      const plafonds = { global: 3 * compte, compte }
      const amont: Amont = async (appel) => {
        await new Promise((resoudre) => setTimeout(resoudre, 1))
        return reponseFacturee(fournisseur, appel, 1)
      }
      const { passerelle, magasin, appels } = await creerBanc(amont, { table: TABLE, plafonds, comptes, magasin: lent })
      const envois = Array.from({ length: 30 }, () =>
        demande(fournisseur, { ...tirerDemande(hasard, modele, 1, true), jeton: `jeton-numero-${hasard(5)}` }),
      )
      const reponses = await Promise.all(envois.map(passerelle))
      await Promise.all(reponses.map((reponse) => reponse.text()))
      expect(appels.length).toBeGreaterThan(3)
      expect(appels.length).toBeLessThan(30)
      expect(await magasin.depense(JOUR)).toBeLessThanOrEqual(plafonds.global)
      for (const nom of Object.values(comptes)) expect(await magasin.depense(JOUR, nom)).toBeLessThanOrEqual(compte)
    }
  })
})
