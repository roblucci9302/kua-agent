// Couture : dix requêtes lancées ensemble contre la passerelle ; l'amont est retenu jusqu'à ce que toutes soient jugées.
import { describe, expect, test } from "bun:test"
import {
  COMPTE,
  DOLLAR,
  JOUR,
  USAGE_ATTENDU,
  amontNormal,
  corpsCourt,
  coutDe,
  creerBanc,
  demande,
  estimationReservee,
  fluxOctets,
  montantReserve,
  reponseFlux,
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

async function mesurer(calculer: typeof montantReserve): Promise<number> {
  const { passerelle, appels } = await creerBanc(amontNormal("openai"))
  await (await passerelle(demande("openai", { corps: CORPS }))).text()
  return calculer(recu(appels))
}
const montant = () => mesurer(montantReserve)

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
  const engageCompte = await banc.magasin.depense(JOUR, COMPTE)
  const appelsRetenus = banc.appels.length
  ouvrir()
  const reponses = await Promise.all(envois)
  const textes = await Promise.all(reponses.map((reponse) => reponse.text()))
  const statuts = reponses.map((reponse) => reponse.status)
  return { ...banc, reponses, textes, engage, engageCompte, appelsRetenus, compter: (statut: number) => statuts.filter((lu) => lu === statut).length }
}

describe("passerelle simultane", () => {
  test("dix demandes ensemble au bord du plafond du compte : trois passent, sept sont refusées", async () => {
    const compte = PERMISES * (await mesurer(estimationReservee))
    const jetons = Array<undefined>(NOMBRE).fill(undefined)
    const resultat = await lancer(amontNormal("openai"), { plafonds: { global: GRAND, compte } }, jetons)
    expect(resultat.appelsRetenus).toBe(PERMISES)
    expect(resultat.engageCompte).toBe(compte)
    expect(resultat.engage).toBe(PERMISES * (await montant()))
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
    const place = { simultanees: 1, instant: 0, echeance: 1 }
    const base = { compte: "c", emploi: "agent" as const, jour: JOUR, fournisseur: "openai" as const, modele: "m", montant: 500, estimation: 300, plafonds, ...place }
    const reservation = await magasin.reserver(base)
    if (!reservation.accordee) throw new Error("réservation refusée")
    const reglement = { usage: USAGE_ATTENDU.openai, cout: 200, interrompue: false }
    await Promise.all([magasin.regler(reservation.id, reglement), magasin.regler(reservation.id, reglement)])
    await magasin.rendre(reservation.id)
    expect(await magasin.depense(JOUR)).toBe(200)
    expect((await magasin.releve())[0]?.demandes).toBe(1)
  })

  test("quatre demandes à la fois par compte : les autres attendent, sans appel ni réservation", async () => {
    const jetons = [...Array<undefined>(NOMBRE).fill(undefined), "jeton-deux"]
    const plafonds = { global: GRAND, compte: GRAND }
    const options = { plafonds, simultanees: 4, comptes: { "jeton-deux": "compte-deux" } }
    const resultat = await lancer(amontNormal("openai"), options, jetons)
    expect(resultat.appelsRetenus).toBe(4 + 1)
    expect(resultat.engage).toBe((4 + 1) * (await montant()))
    expect(resultat.compter(200)).toBe(4 + 1)
    for (const refus of resultat.reponses.filter(({ status }) => status !== 200)) {
      expect(refus.status).toBe(429)
      expect(refus.headers.get("x-kua-erreur")).toBe("kua_passager")
      expect(Number(refus.headers.get("retry-after"))).toBeGreaterThan(0)
      expect(Number(refus.headers.get("retry-after"))).toBeLessThanOrEqual(5)
    }
    expect(resultat.textes.filter((texte) => texte.includes("en même temps")).length).toBe(NOMBRE - 4)
  })

  test("la place est rendue une seule fois, de quelque façon que la demande finisse", async () => {
    const coupe: Amont = () => reponseFlux(fluxOctets([": début\n\n"], true))
    const tomber = (code: string): Amont => () => {
      throw Object.assign(new TypeError("fetch failed"), { cause: Object.assign(new Error("a"), { code }) })
    }
    const refuser = () => Promise.reject(new Error("base absente"))
    const normal = amontNormal("openai")
    const lire = (reponse: Response) => reponse.text()
    const quitter = async (reponse: Response) => {
      const lecteur = reponse.body!.getReader()
      await lecteur.read()
      await lecteur.cancel()
    }
    type Fin = { amont: Amont; client?: (reponse: Response) => Promise<unknown>; panne?: Partial<Magasin> }
    const fins: Fin[] = [
      { amont: normal },
      { amont: () => reponseJson(200, {}) },
      { amont: () => reponseJson(503, {}) },
      { amont: () => reponseJson(400, {}) },
      { amont: tomber("ECONNREFUSED") },
      { amont: tomber("UND_ERR_SOCKET") },
      { amont: coupe },
      { amont: () => new Response(null, { status: 204 }) },
      { amont: normal, client: quitter },
      { amont: normal, panne: { regler: refuser } },
      { amont: normal, client: quitter, panne: { regler: refuser } },
      { amont: () => reponseJson(503, {}), panne: { rendre: refuser } },
    ]
    for (const { amont, client = lire, panne = {} } of fins) {
      let enPanne = true
      const magasin = (base: Magasin): Magasin => ({
        ...base,
        regler: (...recu) => ((enPanne && panne.regler) || base.regler)(...recu),
        rendre: (...recu) => ((enPanne && panne.rendre) || base.rendre)(...recu),
      })
      const banc = await creerBanc((appel) => (enPanne ? amont(appel) : normal(appel)), { simultanees: 1, magasin })
      const envoyer = () => banc.passerelle(demande("openai", { corps: CORPS }))
      await client(await envoyer()).catch(() => undefined)
      enPanne = false
      // Une place, pas deux : de deux demandes ensemble, une seule passe.
      const statuts = (await Promise.all([envoyer(), envoyer()])).map(({ status }) => status)
      expect(statuts.sort()).toEqual([200, 429])
    }
  })

  test("magasin injoignable jusqu'au bout : la place se rouvre à l'échéance, la dépense reste", async () => {
    let instant = Date.parse("2026-12-23T12:00:00Z")
    const refuser = () => Promise.reject(new Error("base absente"))
    const magasin = (base: Magasin): Magasin => ({ ...base, regler: refuser, liberer: refuser })
    const options = { simultanees: 1, dureeMaxMs: 60_000, horloge: () => new Date(instant), magasin }
    const banc = await creerBanc(amontNormal("openai"), options)
    const envoyer = async () => {
      const reponse = await banc.passerelle(demande("openai", { corps: CORPS }))
      await reponse.text()
      return reponse.status
    }
    expect(await envoyer()).toBe(200)
    instant += 59_999
    expect(await envoyer()).toBe(429)
    instant += 1
    expect(await envoyer()).toBe(200)
    expect(await banc.magasin.depense(JOUR)).toBe(2 * (await montant()))
  })

  test("un appel est coupé à sa durée la plus longue, celle qui rouvre sa place", async () => {
    const sansFin: Amont = ({ options: { signal } }) =>
      reponseFlux(
        new ReadableStream<Uint8Array>({
          start: (controleur) => signal!.addEventListener("abort", () => controleur.error(new Error("coupé"))),
        }),
      )
    const veille = setTimeout(() => {}, 10_000) // la minuterie du serveur ne retient pas le programme : l'essai, si
    const banc = await creerBanc(sansFin, { dureeMaxMs: 20 })
    const reponse = await banc.passerelle(demande("openai", { corps: CORPS }))
    expect(await reponse.text().catch(() => "coupé")).toBe("coupé")
    clearTimeout(veille)
    expect(banc.journal.at(-1)?.interrompue).toBe(true)
    expect(await banc.magasin.depense(JOUR)).toBe(await montant())
  })

  test("trente petites demandes ensemble, outils et appels compris : jamais plus que le plafond", async () => {
    const hasard = creerHasard(4_104)
    const comptes = Object.fromEntries(Array.from({ length: 5 }, (_, rang) => [`jeton-numero-${rang}`, `compte-${rang}`]))
    // Une sortie d'un jeton, dans la table aussi : à ces petits plafonds, un modèle à la sortie chère ne serait pas servi.
    const table = TABLE.map((modele) => ({ ...modele, sortieMax: 1 }))
    for (const modele of table) {
      const { fournisseur } = modele
      // Au premier palier, 30 000 jetons d'entrée par compte et 90 000 en tout : une dizaine de petites demandes.
      const compte = 30_000 * modele.paliers[0]!.cacheEcritureLongue * 1000
      const plafonds = { global: 3 * compte, compte }
      const amont: Amont = async (appel) => {
        await new Promise((resoudre) => setTimeout(resoudre, 1))
        return reponseFacturee(fournisseur, appel, 1)
      }
      const avant: number[] = []
      // `depense` puis `reserver` s'exécutent sans attente entre eux : c'est ce que le compte portait quand il a été jugé.
      const observer = (base: Magasin): Magasin =>
        lent({
          ...base,
          reserver: async (reservation) => {
            const [porte, accord] = await Promise.all([base.depense(JOUR, reservation.compte), base.reserver(reservation)])
            if (accord.accordee) avant.push(porte)
            return accord
          },
        })
      const { passerelle, magasin, appels } = await creerBanc(amont, { table, plafonds, comptes, magasin: observer })
      const envois = Array.from({ length: 30 }, () =>
        demande(fournisseur, { ...tirerDemande(hasard, modele, 1, true), jeton: `jeton-numero-${hasard(5)}` }),
      )
      const reponses = await Promise.all(envois.map(passerelle))
      await Promise.all(reponses.map((reponse) => reponse.text()))
      expect(appels.length).toBeGreaterThan(3)
      expect(appels.length).toBeLessThan(30)
      expect(await magasin.depense(JOUR)).toBeLessThanOrEqual(plafonds.global)
      // Un compte peut finir au-dessus de sa limite, mais aucune demande n'est partie une fois qu'elle était atteinte.
      expect(avant.length).toBe(appels.length)
      expect(Math.max(...avant)).toBeLessThan(compte)
    }
  })
})
