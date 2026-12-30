// Couture : la passerelle et son magasin. Un compte s'arrête quand sa limite est atteinte, pas avant ; ce qu'il porte pendant
// et après une demande se lit par `depense`.
import { describe, expect, test } from "bun:test"
import {
  COMPTE,
  DOLLAR,
  FORMATS,
  JOUR,
  SORTIE_MAX,
  USAGE_ATTENDU,
  amontNormal,
  corpsCourt,
  coutDe,
  creerBanc,
  demande,
  depenser,
  estimationReservee,
  fluxOctets,
  formatDe,
  lireListe,
  montantReserve,
  recu,
  reponseFlux,
} from "./outils.ts"
import { reponseFacturee } from "./facture.ts"
import type { Magasin } from "../magasin.ts"
import { TABLE, plafondNecessaire } from "../prix.ts"
import type { Amont, OptionsBanc } from "./outils.ts"

const GRAND = 1000 * DOLLAR
const LENDEMAIN = "2026-12-24"
const COUT = coutDe(USAGE_ATTENDU.openai)
const envoi = () => demande("openai", { corps: corpsCourt("openai") })

const RESERVATION = {
  compte: COMPTE,
  emploi: "agent" as const,
  jour: JOUR,
  fournisseur: "openai" as const,
  modele: "m",
  montant: 500,
  estimation: 100,
  plafonds: { global: GRAND, compte: GRAND },
  simultanees: 9,
  instant: 0,
  echeance: 1_000,
}

async function reserver(magasin: Magasin, ecart: Partial<typeof RESERVATION> = {}): Promise<string> {
  const reservation = await magasin.reserver({ ...RESERVATION, ...ecart })
  if (!reservation.accordee) throw new Error(`réservation refusée : ${reservation.motif}`)
  return reservation.id
}

/** Ce que portent l'ensemble, puis le compte. */
const porter = async (magasin: Magasin, jour = JOUR) => [await magasin.depense(jour), await magasin.depense(jour, COMPTE)]

describe("passerelle memoire", () => {
  test("près de sa limite, un compte peut encore envoyer une longue conversation", async () => {
    const plafonds = { global: 3_500_000_000, compte: 400_000_000 }
    const { passerelle, magasin, appels } = await creerBanc(amontNormal("anthropic"), { table: TABLE, plafonds })
    await depenser(magasin, 300_000_000)
    const messages = [{ role: "user", content: "a".repeat(260_000) }]
    const reponse = await passerelle(demande("anthropic", { corps: { model: "claude-haiku-5-5", messages, stream: true } }))
    await reponse.text()
    expect(reponse.status).toBe(200)
    expect(appels.length).toBe(1)
  })

  test("la mémoire annoncée est la même pour un petit et un grand compte, modèle par modèle", async () => {
    const table = TABLE.filter((modele) => plafondNecessaire(modele) === 0)
    for (const compte of [400_000_000, 1_000_000_000, 3_000_000_000]) {
      const plafonds = { global: 3_500_000_000, compte }
      const { passerelle } = await creerBanc(amontNormal("openai"), { table, plafonds })
      const entrees = (await lireListe(passerelle)).map(({ modele, contexte, sortieMax }) => [modele, contexte - sortieMax])
      expect(Object.fromEntries(entrees)).toEqual({
        "claude-sonnet-5-6": 200_000,
        "claude-haiku-5-5": 200_000,
        "gpt-6.2-sol": 128_000,
        "gpt-6-luna": 200_000,
        "gemini-4-neon": 171_466,
        "gemini-3.5-flash-lite": 200_000,
        "deepseek-v4-pro": 200_000,
        "deepseek-flash": 200_000,
        "qwen4-max": 200_000,
        "qwen3.8-flash": 200_000,
      })
    }
  })

  test("à sa limite exacte, un compte est refusé sans appel ; un nanodollar avant, il est servi", async () => {
    for (const [dejaDepense, statut] of [[399, 200], [400, 402], [401, 402]] as const) {
      const plafonds = { global: GRAND, compte: 400 }
      const { passerelle, magasin, appels, journal } = await creerBanc(amontNormal("openai"), { plafonds })
      await depenser(magasin, dejaDepense)
      const reponse = await passerelle(envoi())
      await reponse.text()
      expect(reponse.status).toBe(statut)
      expect(appels.length).toBe(statut === 200 ? 1 : 0)
      if (statut === 200) continue
      expect(reponse.headers.get("x-kua-erreur")).toBe("kua_plafond")
      expect(journal.at(-1)?.cause).toBe("compte")
      expect(await magasin.depense(JOUR, COMPTE)).toBe(dejaDepense)
    }
  })

  test("la dernière demande peut dépasser la limite ; son coût réel ferme alors le compte jusqu'au lendemain", async () => {
    let instant = new Date(`${JOUR}T23:59:59Z`)
    const compte = COUT - 1
    const options = { plafonds: { global: GRAND, compte }, horloge: () => instant }
    const { passerelle, magasin, appels } = await creerBanc(amontNormal("openai"), options)
    const statut = async () => {
      const reponse = await passerelle(envoi())
      await reponse.text()
      return reponse.status
    }
    expect(await statut()).toBe(200)
    expect(await magasin.depense(JOUR, COMPTE)).toBe(compte + 1)
    expect([await statut(), await statut()]).toEqual([402, 402])
    expect(appels.length).toBe(1)
    instant = new Date(`${LENDEMAIN}T00:00:00Z`)
    expect(await statut()).toBe(200)
  })

  test("en route, le compte porte l'estimation et l'ensemble le maximum ; à la fin, les deux portent le coût réel", async () => {
    for (const fournisseur of FORMATS) {
      let enRoute: number[] = []
      const banc = await creerBanc(async (appel) => {
        enRoute = await porter(banc.magasin)
        return amontNormal(fournisseur)(appel)
      })
      await (await banc.passerelle(demande(fournisseur, { corps: corpsCourt(fournisseur) }))).text()
      const appel = recu(banc.appels)
      expect(enRoute).toEqual([montantReserve(appel), estimationReservee(appel)])
      const cout = coutDe(USAGE_ATTENDU[formatDe(fournisseur)])
      expect(await porter(banc.magasin)).toEqual([cout, cout])
      // Avec l'usage, le journal permet de mesurer les octets par jeton en service.
      const note: Record<string, unknown> = { ...banc.journal.at(-1) }
      expect([note.maximumNanodollars, note.estimationNanodollars]).toEqual(enRoute)
    }
  })

  test("sans usage final, le compte porte le maximum : réponse coupée ou sans usage, client parti, règlement refusé", async () => {
    const sansUsage: Amont = () => reponseFlux(fluxOctets(Array<string>(9).fill(": suite\n\n")))
    const quitter = async (reponse: Response) => {
      const lecteur = reponse.body!.getReader()
      await lecteur.read()
      await lecteur.cancel()
    }
    const lireTout = (reponse: Response) => reponse.text().catch(() => "coupée")
    const reglementRefuse = (base: Magasin): Magasin => ({ ...base, regler: () => Promise.reject(new Error("base absente")) })
    type Cas = { amont: Amont; client?: (reponse: Response) => Promise<unknown>; magasin?: OptionsBanc["magasin"] }
    const cas: Cas[] = [
      { amont: () => reponseFlux(fluxOctets([": début\n\n"], true)) },
      { amont: sansUsage },
      { amont: sansUsage, client: quitter },
      { amont: amontNormal("openai"), magasin: reglementRefuse },
    ]
    for (const { amont, client = lireTout, magasin } of cas) {
      let enRoute = 0
      const banc = await creerBanc(
        async (appel) => {
          enRoute = await banc.magasin.depense(JOUR, COMPTE)
          return amont(appel)
        },
        { magasin },
      )
      await client(await banc.passerelle(envoi()))
      const appel = recu(banc.appels)
      expect(enRoute).toBe(estimationReservee(appel))
      expect(await porter(banc.magasin)).toEqual([montantReserve(appel), montantReserve(appel)])
    }
  })

  test("une place échue que personne n'a réglée compte au maximum avant de juger la demande suivante, à son jour", async () => {
    const { magasin } = await creerBanc(amontNormal("openai"))
    const id = await reserver(magasin)
    const suivante = { plafonds: { global: GRAND, compte: 500 }, echeance: 9_000 }
    await reserver(magasin, { ...suivante, instant: 999 })
    expect(await porter(magasin)).toEqual([1_000, 200])
    // La première place est échue : 500, et 100 pour la seconde, toujours en route.
    await reserver(magasin, { ...suivante, instant: 1_000, jour: LENDEMAIN })
    expect(await porter(magasin)).toEqual([1_000, 600])
    expect(await porter(magasin, LENDEMAIN)).toEqual([500, 100])
    const refus = await magasin.reserver({ ...RESERVATION, ...suivante, instant: 1_000 })
    expect(refus).toEqual({ accordee: false, motif: "compte" })
    // Un règlement tardif remplace ce maximum par le coût réel.
    await magasin.regler(id, { usage: USAGE_ATTENDU.openai, cout: 200, interrompue: false })
    expect(await porter(magasin)).toEqual([700, 300])
  })

  test("régler, rendre ou libérer deux fois ne compte qu'une fois, sur le compte comme sur l'ensemble", async () => {
    const reglement = { usage: USAGE_ATTENDU.openai, cout: 200, interrompue: false }
    type Geste = (magasin: Magasin, id: string) => Promise<void>
    const regler: Geste = (magasin, id) => magasin.regler(id, reglement)
    const rendre: Geste = (magasin, id) => magasin.rendre(id)
    const liberer: Geste = (magasin, id) => magasin.liberer(id)
    const cas: [gestes: Geste[], attendu: number][] = [
      [[regler, regler], 200],
      [[rendre, rendre], 0],
      [[liberer, liberer], 500],
      [[liberer, regler, rendre], 200],
      [[regler, liberer, rendre], 200],
      [[liberer, rendre, regler], 0],
    ]
    for (const [gestes, attendu] of cas) {
      const { magasin } = await creerBanc(amontNormal("openai"))
      const id = await reserver(magasin)
      expect(await porter(magasin)).toEqual([500, 100])
      await Promise.all(gestes.map((geste) => geste(magasin, id)))
      expect(await porter(magasin)).toEqual([attendu, attendu])
    }
  })

  test("couper sa réponse ne coûte jamais moins que la laisser finir, même à sa plus longue sortie", async () => {
    for (const fournisseur of FORMATS) {
      const coupee: Amont = () => reponseFlux(fluxOctets([": début\n\n"], true))
      const finie: Amont = (appel) => reponseFacturee(fournisseur, appel, SORTIE_MAX)
      const couts: number[] = []
      for (const amont of [coupee, finie]) {
        const { passerelle, magasin } = await creerBanc(amont, { plafonds: { global: GRAND, compte: 1 } })
        const reponse = await passerelle(demande(fournisseur, { corps: corpsCourt(fournisseur) }))
        await reponse.text().catch(() => "coupée")
        expect(reponse.status).toBe(200)
        couts.push(await magasin.depense(JOUR, COMPTE))
      }
      expect(couts[0]!).toBeGreaterThanOrEqual(couts[1]!)
    }
  })
})
