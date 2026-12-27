export function exigerMontant(montant: number): void {
  if (!Number.isInteger(montant) || montant <= 0) throw new Error(`montant invalide : ${montant}`)
}

export const enEuros = (centimes: number): string => `${(centimes / 100).toFixed(2).replace(".", ",")} €`
