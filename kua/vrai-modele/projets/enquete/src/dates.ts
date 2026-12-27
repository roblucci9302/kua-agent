/** `mois` : "2027-05". */
export function premierJourDuMois(mois: string): string {
  return `${mois}-01`
}

export function dernierJourDuMois(mois: string): string {
  const [annee, numero] = mois.split("-").map(Number)
  // Le jour 0 d'un mois est la veille de son premier jour.
  const jours = new Date(Date.UTC(annee, numero, 0)).getUTCDate()
  return `${mois}-${String(jours).padStart(2, "0")}`
}

export function jourDe(instant: string): string {
  return instant.slice(0, 10)
}
