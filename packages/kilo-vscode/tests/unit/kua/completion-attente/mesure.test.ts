// kua_change: essais de Kua, l'attente ressentie de la complétion : ce que la pause de frappe fait attendre, et ce qu'elle coûte
// en demandes. Frappe simulée, vrai code, horloge simulée.
import { describe, expect, it } from "bun:test"
import { mesurer, monter } from "./outil"

const FRAPPES = 24_000
const COURT = 1_500
/** Borne d'un calcul (aucune attente réelle : l'horloge est simulée), au-dessus des 5 s que bun donne par défaut. */
const BORNE = { timeout: 60_000 }

describe("kua completion attente : la mesure sait dire non", () => {
  it(
    "une pause de 1 000 ms fait attendre plus longtemps qu'une pause de 150 ms",
    async () => {
      const longue = await mesurer(1_000, 180, COURT)
      const courte = await mesurer(150, 180, COURT)
      expect(longue.rapides).toBeLessThan(courte.rapides)
      expect(longue.neuvieme).toBeGreaterThan(courte.neuvieme)
    },
    BORNE,
  )

  it(
    "un moteur qui ne répond pas donne « jamais »",
    async () => {
      const muette = await mesurer(undefined, 180, COURT, { muet: true })
      expect(muette.arrets).toBeGreaterThan(0)
      expect(muette.demandes).toBeGreaterThan(0)
      expect([muette.mediane, muette.neuvieme, muette.rapides]).toEqual([Infinity, Infinity, 0])
    },
    BORNE,
  )

  it(
    "des réponses plus souvent justes servent plus d'arrêts vite, avec moins de demandes",
    async () => {
      const peu = await mesurer(undefined, 180, COURT, { justes: 0.25 })
      const souvent = await mesurer(undefined, 180, COURT, { justes: 0.8 })
      expect(souvent.rapides).toBeGreaterThan(peu.rapides)
      expect(souvent.demandes).toBeLessThan(peu.demandes)
    },
    BORNE,
  )
})

describe("kua completion attente : l'extension", () => {
  it("demande 100 ms après la dernière touche, même quand les réponses sont lentes", async () => {
    const departs = new Map<string, number>()
    const fenetre = await monter(undefined, (_, debut) => {
      departs.set(debut, fenetre.horloge.maintenant)
      return { apres: debut.includes("lente") ? 900 : 1, texte: "x" }
    })
    try {
      const { horloge, frapper } = fenetre
      const taper = (debut: string) => void frapper("/projet/a.ts", "typescript", debut, "\n")
      // Assez de réponses lentes pour que la pause de Kilo s'allonge.
      for (let rang = 0; rang < 15; rang++) {
        taper(`const lente${rang} = `)
        await horloge.avancer(horloge.maintenant + 3_000)
      }
      expect(departs.size).toBe(15)
      taper("const avant = ")
      await horloge.avancer(horloge.maintenant + 10)
      const touche = horloge.maintenant
      taper("const derniere = ")
      await horloge.avancer(touche + 3_000)
      expect(departs.get("const derniere = ")).toBe(touche + 100)
    } finally {
      fenetre.demonter()
    }
  })

  for (const frappeur of [120, 180, 260]) {
    it(
      `frappe de ${frappeur} ms : neuf arrêts sur dix servis en moins de 800 ms, 80 demandes au plus pour 1 000 frappes`,
      async () => {
        const mesure = await mesurer(undefined, frappeur, FRAPPES)
        expect(mesure.neuvieme).toBeLessThan(800)
        expect(mesure.demandes).toBeLessThanOrEqual(80)
      },
      BORNE,
    )
  }
})
