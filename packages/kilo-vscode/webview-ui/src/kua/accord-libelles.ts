// kua_change: fichier de Kua. Ce que la carte d'accord dit des outils que Kilo n'y nommait pas : sans libellé, elle montrait
// leur nom technique, et l'horaire d'une tâche répétée en code.
export const LIBELLES_ACCORD: Record<string, string> = {
  cron_create: "kua.accord.tacheRepetee",
  recall: "kua.accord.conversation",
}

const JOURS = [
  "kua.accord.dimanche",
  "kua.accord.lundi",
  "kua.accord.mardi",
  "kua.accord.mercredi",
  "kua.accord.jeudi",
  "kua.accord.vendredi",
  "kua.accord.samedi",
]

type Dire = (cle: string, valeurs?: Record<string, string>) => string

/** Un nombre écrit seul et dans ses bornes, sinon rien. */
const nombre = (champ: string, maximum: number) =>
  /^\d{1,2}$/.test(champ) && Number(champ) <= maximum ? Number(champ) : undefined

/** Les horaires courants en mots. Tout autre est montré tel quel : mieux vaut un code qu'une phrase fausse. */
export function horaireEnMots(horaire: string, dire: Dire): string {
  const brut = dire("kua.accord.horaire", { horaire })
  const [minutes = "", heures = "", jour, mois, semaine = "", ...reste] = horaire.trim().split(/\s+/)
  if (jour !== "*" || mois !== "*" || reste.length > 0) return brut
  if (heures === "*" && semaine === "*") return chaqueHeure(minutes, dire) ?? brut
  const minute = nombre(minutes, 59)
  const heure = nombre(heures, 23)
  if (minute === undefined || heure === undefined) return brut
  const quand = { heure: String(heure), minute: String(minute).padStart(2, "0") }
  if (semaine === "*") return dire("kua.accord.chaqueJour", quand)
  if (semaine === "1-5") return dire("kua.accord.enSemaine", quand)
  const rang = nombre(semaine, 7)
  return rang === undefined ? brut : dire("kua.accord.chaqueSemaine", { ...quand, jour: dire(JOURS[rang % 7]) })
}

function chaqueHeure(minutes: string, dire: Dire): string | undefined {
  if (minutes === "*") return dire("kua.accord.chaqueMinute")
  const minute = nombre(minutes, 59)
  if (minute !== undefined) return dire("kua.accord.chaqueHeure", { minute: String(minute) })
  // Un pas qui ne divise pas 60 laisse un intervalle plus court à chaque heure : la phrase serait fausse.
  const pas = minutes.startsWith("*/") ? nombre(minutes.slice(2), 30) : undefined
  return pas && pas > 1 && 60 % pas === 0 ? dire("kua.accord.chaquesMinutes", { minutes: String(pas) }) : undefined
}
