import { enEuros } from "./montants.ts"
import type { Mouvement } from "./types.ts"

const LIBELLES: Record<Mouvement["nature"], string> = {
  recharge: "Recharge",
  repas: "Repas",
  remboursement: "Repas annulé",
  virement: "Virement",
  bonus: "Bonus",
}

export const releve = (mouvements: Mouvement[]): string[] => mouvements.map((m) => `${LIBELLES[m.nature]} : ${enEuros(m.montant)}`)
