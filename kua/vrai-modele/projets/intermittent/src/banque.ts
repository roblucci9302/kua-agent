import type { Banque } from "./types.ts"

/** La banque d'essai : accepte tout ce qui ne dépasse pas 200 €. */
export class BanqueSimulee implements Banque {
  async encaisser(_compte: string, montant: number): Promise<{ accepte: boolean }> {
    return { accepte: montant <= 20000 }
  }
}
