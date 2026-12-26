import { seChevauchent } from "./creneaux.ts"
import type { Creneau } from "./creneaux.ts"
import type { Velo } from "./velos.ts"

export type Reservation = { numero: string; client: string; creneau: Creneau }

export function velosLibres(velos: readonly Velo[], reservations: readonly Reservation[], creneau: Creneau): Velo[] {
  return velos.filter(
    ({ numero }) => !reservations.some((r) => r.numero === numero && seChevauchent(r.creneau, creneau)),
  )
}

/** Rend la liste avec la nouvelle réservation ; refuse un vélo déjà pris. */
export function reserver(
  velos: readonly Velo[],
  reservations: readonly Reservation[],
  demande: Reservation,
): Reservation[] {
  const libre = velosLibres(velos, reservations, demande.creneau).some(({ numero }) => numero === demande.numero)
  if (!libre) throw new Error(`Le vélo ${demande.numero} n'est pas libre`)
  return [...reservations, demande]
}
