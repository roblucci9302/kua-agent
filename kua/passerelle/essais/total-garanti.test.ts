// Couture : la passerelle et son magasin. L'ensemble ne dépasse jamais son plafond, même quand un compte dépasse le sien :
// le faux fournisseur facture un jeton par octet et la plus longue sortie permise.
import { describe, expect, test } from "bun:test"
import {
  COMPTE,
  DOLLAR,
  JOUR,
  amontNormal,
  corpsCourt,
  creerBanc,
  demande,
  depenser,
  fluxOctets,
  reponseFlux,
} from "./outils.ts"
import { reponseFacturee } from "./facture.ts"
import { TABLE, plafondNecessaire } from "../prix.ts"
import type { Modele } from "../prix.ts"
import type { Amont, OptionsDemande } from "./outils.ts"

const GRAND = 1000 * DOLLAR
/** Assez pour passer le palier cher de Haiku, que l'estimation ne voit pas. */
const OCTETS = 120_000
const A_LA_FOIS = 4
/** Ceux que n'importe quel plafond laisse servir. */
const SERVIS = TABLE.filter((modele) => plafondNecessaire(modele) === 0)
const SONNET = SERVIS.find(({ id }) => id === "claude-sonnet-5-6")!

function longue({ fournisseur, id }: Modele, octets = OCTETS): OptionsDemande {
  const texte = "a".repeat(octets)
  if (fournisseur === "google") {
    const corps = { contents: [{ role: "user", parts: [{ text: texte }] }] }
    return { corps, chemin: `/v1/google/models/${id}:streamGenerateContent?alt=sse` }
  }
  const messages = [{ role: "user", content: texte }]
  return { corps: { model: id, stream: true, ...(fournisseur === "openai" ? { input: messages } : { messages }) } }
}

/** Ce que `longue` engage sur l'ensemble, et sur son compte tant qu'elle est en route. */
async function mesurer(modele: Modele) {
  let estimation = 0
  const banc = await creerBanc(
    async () => {
      estimation = await banc.magasin.depense(JOUR, COMPTE)
      return reponseFlux(fluxOctets([": rien\n\n"]))
    },
    { table: [modele] },
  )
  await (await banc.passerelle(demande(modele.fournisseur, longue(modele)))).text()
  return { maximum: await banc.magasin.depense(JOUR), estimation }
}

describe("passerelle total garanti", () => {
  test("quatre demandes à la fois, au pire coût : le compte dépasse sa limite, l'ensemble jamais la sienne", async () => {
    for (const modele of SERVIS) {
      const { fournisseur, sortieMax } = modele
      const { maximum, estimation } = await mesurer(modele)
      // Le compte laisserait passer les quatre ; l'ensemble n'en paie que trois.
      const plafonds = { global: 3 * maximum, compte: 3 * estimation + 1 }
      const portes: number[] = []
      const banc = await creerBanc(
        async (appel) => {
          portes.push(await banc.magasin.depense(JOUR))
          return reponseFacturee(fournisseur, appel, sortieMax)
        },
        { table: [modele], plafonds, simultanees: A_LA_FOIS },
      )
      const envois = Array.from({ length: A_LA_FOIS }, () => banc.passerelle(demande(fournisseur, longue(modele))))
      const reponses = await Promise.all(envois)
      await Promise.all(reponses.map((reponse) => reponse.text()))
      expect(reponses.map(({ status }) => status).sort()).toEqual([200, 200, 200, 402])
      expect(banc.journal.find(({ evenement }) => evenement === "refus")?.cause).toBe("global")
      expect(Math.max(...portes, await banc.magasin.depense(JOUR))).toBeLessThanOrEqual(plafonds.global)
      expect(await banc.magasin.depense(JOUR, COMPTE)).toBeGreaterThan(plafonds.compte)
    }
  })

  test("cinq comptes, vingt demandes à la fois, une réponse sur deux coupée : l'ensemble tient à chaque instant", async () => {
    const jetons = Array.from({ length: 5 }, (_, rang) => `jeton-numero-${rang}`)
    const comptes = Object.fromEntries(jetons.map((jeton, rang) => [jeton, `compte-${rang}`]))
    for (const modele of SERVIS) {
      const { fournisseur, sortieMax } = modele
      const { maximum, estimation } = await mesurer(modele)
      const plafonds = { global: 7 * maximum, compte: 2 * estimation }
      const portes: number[] = []
      const amont: Amont = async (appel) => {
        portes.push(await banc.magasin.depense(JOUR))
        return portes.length % 2 === 0
          ? reponseFlux(fluxOctets([": début\n\n"], true))
          : reponseFacturee(fournisseur, appel, sortieMax)
      }
      const banc = await creerBanc(amont, { table: [modele], plafonds, comptes, simultanees: A_LA_FOIS })
      for (let tour = 0; tour < 2; tour += 1) {
        const envois = Array.from({ length: 20 }, (_, rang) =>
          banc.passerelle(demande(fournisseur, { ...longue(modele), jeton: jetons[rang % jetons.length]! })),
        )
        const reponses = await Promise.all(envois)
        await Promise.all(reponses.map((reponse) => reponse.text().catch(() => "coupée")))
      }
      expect(banc.appels.length).toBeGreaterThanOrEqual(7)
      expect(Math.max(...portes, await banc.magasin.depense(JOUR))).toBeLessThanOrEqual(plafonds.global)
      const parCompte = await Promise.all(Object.values(comptes).map((compte) => banc.magasin.depense(JOUR, compte)))
      expect(Math.max(...parCompte)).toBeGreaterThan(plafonds.compte)
    }
  })

  test("un compte qui prend presque tout l'ensemble : les autres sont refusés au plafond global, le temps de son règlement", async () => {
    const plafonds = { global: 3_500_000_000, compte: 1_000_000_000 }
    const options = { table: [SONNET], plafonds, comptes: { "jeton-deux": "compte-deux" } }
    const { passerelle, magasin, journal } = await creerBanc(amontNormal("anthropic"), options)
    const autre = () =>
      passerelle(demande("anthropic", { corps: { ...corpsCourt("anthropic"), model: SONNET.id }, jeton: "jeton-deux" }))
    const premiere = await passerelle(demande("anthropic", longue(SONNET, 1_200_000)))
    expect(premiere.status).toBe(200)
    const refus = await autre()
    expect([refus.status, refus.headers.get("x-kua-erreur")]).toEqual([402, "kua_plafond"])
    expect(journal.at(-1)?.cause).toBe("global")
    expect(await magasin.depense(JOUR, "compte-deux")).toBe(0)
    await premiere.text()
    expect((await autre()).status).toBe(200)
  })

  test("le plafond de l'ensemble se juge au nanodollar, quelle que soit la limite du compte", async () => {
    for (const modele of SERVIS) {
      const { maximum } = await mesurer(modele)
      for (const [global, dejaDepense, statut] of [
        [maximum, 0, 200],
        [maximum - 1, 0, 413], // trop chère à elle seule
        [maximum + 5, 5, 200],
        [maximum + 4, 5, 402],
      ] as const)
        for (const compte of [1, GRAND]) {
          const amont = amontNormal(modele.fournisseur)
          const { passerelle, magasin, appels } = await creerBanc(amont, { table: [modele], plafonds: { global, compte } })
          if (dejaDepense > 0) await depenser(magasin, dejaDepense, "un-autre")
          const reponse = await passerelle(demande(modele.fournisseur, longue(modele)))
          expect(reponse.status).toBe(statut)
          expect(appels.length).toBe(statut === 200 ? 1 : 0)
        }
    }
  })
})
