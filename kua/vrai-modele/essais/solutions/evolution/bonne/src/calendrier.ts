import { temps } from "./outils.ts"

const DIMANCHE = 0
const LUNDI = 1
const SAMEDI = 6
const ETABLIS = 3
const ETABLIS_LE_SAMEDI = 2
/** En minutes depuis minuit : de 9 h à 12 h, et de 14 h à 18 h. */
const MATIN = { ouvre: 540, ferme: 720 }
const APRES_MIDI = { ouvre: 840, ferme: 1080 }

const jourDeSemaine = (instant: string) => new Date(temps(instant.slice(0, 10))).getUTCDay()

function plagesDe(instant: string) {
  const jour = jourDeSemaine(instant)
  if (jour === DIMANCHE || jour === LUNDI) return []
  return jour === SAMEDI ? [MATIN] : [MATIN, APRES_MIDI]
}

export const etablisDe = (instant: string) => (jourDeSemaine(instant) === SAMEDI ? ETABLIS_LE_SAMEDI : ETABLIS)

export const surUnQuartDHeure = (instant: string) => /^\d{4}-\d\d-\d\dT\d\d:(00|15|30|45)$/.test(instant)

export function dansLesHeures(debut: string, duree: number) {
  const [heures = 0, minutes = 0] = debut.slice(11).split(":").map(Number)
  const de = heures * 60 + minutes
  return plagesDe(debut).some(({ ouvre, ferme }) => de >= ouvre && de + duree <= ferme)
}

export const finDe = (debut: string, duree: number) => new Date(temps(debut) + duree * 60_000).toISOString().slice(0, 16)
