import type { Compte, Depot, Mouvement } from "./types.ts"

/** Le dépôt de la cantine, en mémoire. Chaque lecture rend une copie, comme le ferait une base. */
export class DepotMemoire implements Depot {
  comptes = new Map<string, Compte>()
  journal: Mouvement[] = []

  async lire(id: string): Promise<Compte | undefined> {
    const compte = this.comptes.get(id)
    return compte && { ...compte }
  }

  async ecrire(compte: Compte): Promise<void> {
    this.comptes.set(compte.id, { ...compte })
  }

  async noter(mouvement: Mouvement): Promise<void> {
    this.journal.push({ ...mouvement })
  }

  async mouvements(id: string): Promise<Mouvement[]> {
    return this.journal.filter((m) => m.compte === id).map((m) => ({ ...m }))
  }
}
