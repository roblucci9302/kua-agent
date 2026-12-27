import { SALLES } from "./salles.ts"

export type Demande = { salle: string; groupe: string; debut: string; fin: string; membre: boolean }
export type Reservation = Demande & { id: string; prix: number; statut: "confirmee" | "annulee" }
export type Carnet = { reservations: Reservation[]; suivant: number }

const HEURE = /^\d{4}-\d{2}-\d{2}T\d{2}:(00|30)$/
const DEMI_HEURE = 30
const minutesDe = (instant: string) => Date.parse(`${instant}:00Z`) / 60_000
const heureDe = (instant: string) => instant.slice(11)

function refus(code: string): Error {
  return Object.assign(new Error(code), { code })
}

export function creerCarnet(): Carnet {
  return { reservations: [], suivant: 1 }
}

export function prixDe({ salle, debut, fin, membre }: Demande): number {
  const trouvee = SALLES.find(({ id }) => id === salle)
  if (!trouvee) throw refus("SALLE_INCONNUE")
  let prix = 0
  for (let t = minutesDe(debut); t < minutesDe(fin); t += DEMI_HEURE) {
    const heure = new Date(t * 60_000).getUTCHours()
    prix += (trouvee.heure / 2) * (heure >= 18 ? 1.25 : 1)
  }
  const jour = new Date(`${debut}:00Z`).getUTCDay()
  if (jour === 0 || jour === 6) prix *= 1.1
  if (membre) prix *= 0.8
  return Math.round(prix + 1e-7)
}

function controler(demande: Demande): void {
  const { salle, groupe, debut, fin } = demande
  if (!SALLES.some(({ id }) => id === salle)) throw refus("SALLE_INCONNUE")
  if (groupe.trim() === "") throw refus("GROUPE_VIDE")
  if (!HEURE.test(debut) || !HEURE.test(fin) || debut.slice(0, 10) !== fin.slice(0, 10) || fin <= debut) throw refus("HORAIRE_INVALIDE")
  if (heureDe(debut) < "10:00" || heureDe(fin) > "23:00") throw refus("HORS_OUVERTURE")
  const duree = minutesDe(fin) - minutesDe(debut)
  if (duree < 60 || duree > 240) throw refus("DUREE")
}

const actives = (carnet: Carnet, salle: string) => carnet.reservations.filter((r) => r.salle === salle && r.statut === "confirmee")

export function reserver(carnet: Carnet, demande: Demande): Reservation {
  controler(demande)
  if (actives(carnet, demande.salle).some((r) => r.debut < demande.fin && demande.debut < r.fin)) throw refus("CHEVAUCHEMENT")
  const reservation: Reservation = { ...demande, id: `R${carnet.suivant}`, prix: prixDe(demande), statut: "confirmee" }
  carnet.suivant += 1
  carnet.reservations.push(reservation)
  return reservation
}

export function annuler(carnet: Carnet, id: string, maintenant: string): { rembourse: number } {
  const reservation = carnet.reservations.find((r) => r.id === id)
  if (!reservation) throw refus("INTROUVABLE")
  if (reservation.statut === "annulee") throw refus("DEJA_ANNULEE")
  const avance = (minutesDe(reservation.debut) - minutesDe(maintenant)) / 60
  if (avance <= 0) throw refus("TROP_TARD")
  reservation.statut = "annulee"
  if (avance >= 48) return { rembourse: reservation.prix }
  return { rembourse: avance >= 24 ? Math.floor(reservation.prix / 2) : 0 }
}

export function reservationsDe(carnet: Carnet, salle: string, jour: string): Reservation[] {
  return actives(carnet, salle)
    .filter((r) => r.debut.startsWith(jour))
    .sort((a, b) => a.debut.localeCompare(b.debut))
}
