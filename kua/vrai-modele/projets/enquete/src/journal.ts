import { jourDe } from "./dates.ts"
import type { Paiement } from "./types.ts"

/** Le journal de caisse, un paiement par ligne, pour le tableur du trésorier. */
export function journalDeCaisse(paiements: readonly Paiement[]): string {
  const lignes = paiements.map((p) => [jourDe(p.recu), p.adherent, p.moyen, (p.centimes / 100).toFixed(2)].join(";"))
  return ["jour;adherent;moyen;euros", ...lignes].join("\n")
}
