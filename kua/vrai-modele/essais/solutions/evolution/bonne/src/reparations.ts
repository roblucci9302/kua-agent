import { devisConnu } from "./devis.ts"
import type { Atelier, Reparation, Role } from "./modele.ts"
import { exigerEntier, refuser } from "./outils.ts"
import { exiger } from "./personnes.ts"
import { confirmes } from "./rendez-vous.ts"
import { sortirDuStock } from "./stock.ts"

const TECHNICIENS: readonly Role[] = ["gerant", "reparateur", "apprenti"]

export function terminerReparation(atelier: Atelier, par: string, id: string, { date, minutes }: Reparation) {
  const role = exiger(atelier, par, TECHNICIENS)
  const devis = devisConnu(atelier, id)
  const rendezVous = confirmes(atelier).find((r) => r.devis === id) ?? refuser("PAS_PLANIFIE")
  if (role !== "gerant" && rendezVous.reparateur !== par) refuser("INTERDIT")
  if (date < rendezVous.debut.slice(0, 10)) refuser("DATE_INVALIDE")
  exigerEntier(minutes, 0)
  sortirDuStock(atelier, devis.pieces)
  rendezVous.statut = "termine"
  devis.statut = "termine"
  atelier.reparations.set(id, { date, minutes })
  return { ...devis }
}
