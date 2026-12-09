// kua_change: essais de Kua (chantier 1.2) : l'extension attend un moteur vivant au lieu de l'abandonner à 30 s.
import { describe, it, expect } from "bun:test"
import {
  surveillerDemarrage,
  INTERVALLE_VERIFICATION_MS,
  type Horloge,
} from "../../../src/kua/demarrage"

const CINQ_MINUTES_MS = 5 * 60_000

type Tache = { tache: () => void; ms: number; prochain: number }

/** Horloge simulée : le temps n'avance que par `avancer`. */
class FausseHorloge implements Horloge {
  private temps = 0
  private readonly taches = new Set<Tache>()

  maintenant(): number {
    return this.temps
  }

  repeter(tache: () => void, ms: number): () => void {
    const entree: Tache = { tache, ms, prochain: this.temps + ms }
    this.taches.add(entree)
    return () => {
      this.taches.delete(entree)
    }
  }

  get actives(): number {
    return this.taches.size
  }

  avancer(ms: number): void {
    const fin = this.temps + ms
    for (;;) {
      const suivante = [...this.taches].sort((a, b) => a.prochain - b.prochain)[0]
      if (!suivante || suivante.prochain > fin) break
      this.temps = suivante.prochain
      suivante.prochain += suivante.ms
      suivante.tache()
    }
    this.temps = fin
  }
}

function moteur(etat: { pret: boolean; vivant: boolean }) {
  const horloge = new FausseHorloge()
  const abandons: number[] = []
  surveillerDemarrage({
    pret: () => etat.pret,
    vivant: () => etat.vivant,
    abandonner: (ecouleMs) => abandons.push(ecouleMs),
    horloge,
  })
  return { horloge, abandons }
}

describe("kua/demarrage : attente du port du moteur", () => {
  it("garde un moteur vivant qui annonce son port à 40 s", () => {
    const etat = { pret: false, vivant: true }
    const { horloge, abandons } = moteur(etat)
    horloge.avancer(40_000)
    etat.pret = true
    horloge.avancer(INTERVALLE_VERIFICATION_MS)
    expect(abandons).toEqual([])
    expect(horloge.actives).toBe(0)
  })

  it("n'abandonne pas un moteur vivant avant 5 minutes", () => {
    const { horloge, abandons } = moteur({ pret: false, vivant: true })
    horloge.avancer(CINQ_MINUTES_MS - INTERVALLE_VERIFICATION_MS)
    expect(abandons).toEqual([])
    expect(horloge.actives).toBe(1)
  })

  it("abandonne une seule fois, au plus tard à 5 minutes, un moteur vivant mais muet", () => {
    const { horloge, abandons } = moteur({ pret: false, vivant: true })
    horloge.avancer(CINQ_MINUTES_MS + 10 * INTERVALLE_VERIFICATION_MS)
    expect(abandons).toHaveLength(1)
    expect(abandons[0]).toBeLessThanOrEqual(CINQ_MINUTES_MS)
    expect(horloge.actives).toBe(0)
  })

  it("n'attend pas un moteur mort et ne l'abandonne pas une seconde fois", () => {
    const { horloge, abandons } = moteur({ pret: false, vivant: false })
    horloge.avancer(INTERVALLE_VERIFICATION_MS)
    expect(horloge.actives).toBe(0)
    expect(abandons).toEqual([])
  })

  it("s'arrête dès que le port est annoncé", () => {
    const etat = { pret: false, vivant: true }
    const { horloge, abandons } = moteur(etat)
    horloge.avancer(2_000)
    etat.pret = true
    horloge.avancer(INTERVALLE_VERIFICATION_MS)
    expect(horloge.actives).toBe(0)
    expect(abandons).toEqual([])
  })
})
