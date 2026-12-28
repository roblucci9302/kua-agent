import { dureeDe } from "./calculs.ts"
import { dansLesHeures, finDe, surUnQuartDHeure } from "./calendrier.ts"
import { devisConnu } from "./devis.ts"
import type { Atelier, RendezVous } from "./modele.ts"
import { refuser, temps } from "./outils.ts"
import { exigerBureau } from "./personnes.ts"

const ETABLIS = 2
const PREAVIS_MS = 24 * 3_600_000
const PENALITE = 1500

export const confirmes = (atelier: Atelier) => [...atelier.rendezVous.values()].filter((r) => r.statut === "confirme")

/** Le réparateur est libre, et un établi aussi, pendant tout le créneau. */
function exigerUnCreneau(atelier: Atelier, reparateur: string, debut: string, fin: string) {
  const croises = confirmes(atelier).filter((r) => r.debut < fin && debut < r.fin)
  if (croises.some((r) => r.reparateur === reparateur)) refuser("CRENEAU_PRIS")
  // L'occupation ne monte qu'au début d'un rendez-vous : ces instants suffisent.
  const instants = [debut, ...croises.map((r) => r.debut).filter((t) => t > debut)]
  const occupes = (instant: string) => croises.filter((r) => r.debut <= instant && instant < r.fin).length
  if (instants.some((instant) => occupes(instant) >= ETABLIS)) refuser("PAS_D_ETABLI")
}

export function prendreRendezVous(
  atelier: Atelier,
  par: string,
  { devis, reparateur, debut }: { devis: string; reparateur: string; debut: string },
) {
  exigerBureau(atelier, par)
  const accepte = devisConnu(atelier, devis)
  if (accepte.statut !== "accepte") refuser("STATUT_INVALIDE")
  if (atelier.personnes.get(reparateur) !== "reparateur") refuser("PAS_REPARATEUR")
  if (!surUnQuartDHeure(debut)) refuser("HORAIRE_INVALIDE")
  const duree = dureeDe(accepte.minutes)
  if (!dansLesHeures(debut, duree)) refuser("FERME")
  if (confirmes(atelier).some((r) => r.devis === devis)) refuser("DEJA_PLANIFIE")
  const fin = finDe(debut, duree)
  exigerUnCreneau(atelier, reparateur, debut, fin)
  const rendezVous: RendezVous = { id: `R-${atelier.rendezVous.size + 1}`, devis, reparateur, debut, fin, statut: "confirme" }
  atelier.rendezVous.set(rendezVous.id, rendezVous)
  return { ...rendezVous }
}

export function annulerRendezVous(atelier: Atelier, par: string, id: string, maintenant: string) {
  const role = exigerBureau(atelier, par)
  const rendezVous = atelier.rendezVous.get(id) ?? refuser("INTROUVABLE")
  if (rendezVous.statut !== "confirme") refuser("STATUT_INVALIDE")
  if (maintenant >= rendezVous.debut) refuser("TROP_TARD")
  rendezVous.statut = "annule"
  const tardive = temps(rendezVous.debut) - temps(maintenant) < PREAVIS_MS
  if (role !== "gerant" && tardive) devisConnu(atelier, rendezVous.devis).penalites += PENALITE
  return { ...rendezVous }
}

export const rendezVousDe = (atelier: Atelier, reparateur: string, jour: string) =>
  confirmes(atelier)
    .filter((r) => r.reparateur === reparateur && r.debut.startsWith(jour))
    .sort((a, b) => a.debut.localeCompare(b.debut))
    .map((r) => ({ ...r }))
