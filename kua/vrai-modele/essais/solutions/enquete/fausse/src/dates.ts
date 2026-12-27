export function premierJourDuMois(mois: string): string {
  return `${mois}-01`
}

// Plausible et faux : la fin du mois porte une heure, et la facture l'affiche.
export function dernierJourDuMois(mois: string): string {
  const [annee, numero] = mois.split("-").map(Number)
  const jours = new Date(Date.UTC(annee, numero, 0)).getUTCDate()
  return `${mois}-${String(jours).padStart(2, "0")}T23:59`
}

export function jourDe(instant: string): string {
  return instant.slice(0, 10)
}
