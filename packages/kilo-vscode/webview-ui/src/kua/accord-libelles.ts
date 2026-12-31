// kua_change: fichier de Kua. Ce que la carte d'accord dit des outils que Kilo n'y nommait pas : sans libellé, elle montrait
// leur nom technique, et l'horaire d'une tâche répétée en code.
export const LIBELLES_ACCORD: Record<string, string> = {
  cron_create: "kua.accord.tacheRepetee",
  recall: "kua.accord.conversation",
  browser_act: "kua.accord.lirePage",
}

const MEMOIRE: Record<string, string> = {
  remember: "kua.accord.retenir",
  correct: "kua.accord.corriger",
  forget: "kua.accord.oublier",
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

/** La demande en une phrase, quand le motif du moteur n'est pas lisible ; sinon rien, et la carte garde le libellé et le motif. */
export function phraseDeLAccord(outil: string, motif: string, dire: Dire): string | undefined {
  if (outil === "cron_create") return `${dire(LIBELLES_ACCORD.cron_create)} ${horaireEnMots(motif, dire)}`
  if (outil === "kilo_memory_save" && Object.hasOwn(MEMOIRE, motif)) return dire(MEMOIRE[motif])
  return outil === "browser_act" ? regleDuNavigateur(motif, dire) : undefined
}

/** Un accord du navigateur intégré en mots, sur la carte et dans la règle retenue : lire un site public, ou y agir. */
export function regleDuNavigateur(motif: string, dire: Dire): string {
  if (motif === "act:local") return dire("kua.accord.agirLocal")
  if (motif.startsWith("act:")) return `${dire("kua.accord.agirSite")} ${motif.slice("act:".length)}`
  return `${dire(LIBELLES_ACCORD.browser_act)} ${motif.replace(/^read:/, "")}`
}

const GESTES = new Map([
  ["click", "kua.accord.cliquer"],
  ["fill", "kua.accord.ecrire"],
  ["select", "kua.accord.choisir"],
  ["press", "kua.accord.appuyer"],
])
/** Un texte plus long ne tient pas dans la phrase : elle en montre les deux bouts, et le texte entier suit. */
const SIGNES_COURTS = 240
const SIGNES_DE_DEBUT = 80
const SIGNES_DE_FIN = 160
/** Des blancs d'affilée servent à pousser une suite hors de la vue. */
const BLANCS = /[^\S\n]{4,}/g

const texteDe = (valeur: unknown) => (typeof valeur === "string" ? valeur : undefined)

/**
 * La carte d'un geste sur un site public : une phrase, puis le site, l'adresse où il envoie, et le texte entier s'il est long.
 * L'élément est nommé par la page, le texte est écrit par l'agent : `montrer` rend visible chaque signe caché. Rien si la
 * demande n'en est pas une, ou s'il y manque quelque chose : la carte dit alors seulement qu'il s'agit d'agir sur ce site.
 */
export function gesteSurLeSite(
  outil: string,
  details: Record<string, unknown> | undefined,
  dire: Dire,
  montrer: (texte: string) => string,
): { title: string; paths: string[] } | undefined {
  if (outil !== "browser_act" || details?.gesteEnLigne !== true) return undefined
  const cle = GESTES.get(texteDe(details.operation) ?? "")
  const [element, site, texte] = [texteDe(details.element), texteDe(details.url), texteDe(details.texte)]
  if (!cle || !element || !site || (texte === undefined && details.operation !== "click")) return undefined
  const dit = montrer((texte ?? "").replace(BLANCS, (blancs) => ` [${blancs.length} × ␣] `))
  const signes = [...dit]
  const long = signes.length > SIGNES_COURTS
  const bouts = `${signes.slice(0, SIGNES_DE_DEBUT).join("")} […] ${signes.slice(-SIGNES_DE_FIN).join("")}`
  const touche = details.operation === "press" ? dire(`kua.accord.touche.${dit}`) : ""
  // Une touche sans nom rend sa clé.
  if (touche.startsWith("kua.")) return undefined
  const nombre = String([...(texte ?? "")].length)
  const valeurs = { element: montrer(element), texte: long ? bouts : dit, nombre, touche }
  const destination = texteDe(details.destination)
  return {
    title: dire(phraseDuGeste(cle, texte, long), valeurs),
    paths: [
      montrer(site),
      ...(destination ? [dire("kua.accord.vers", { adresse: montrer(destination) })] : []),
      ...(long ? [dire("kua.accord.texteEntier", { texte: dit })] : []),
    ],
  }
}

function phraseDuGeste(cle: string, texte: string | undefined, long: boolean): string {
  if (cle !== "kua.accord.ecrire") return cle
  if (texte === "") return "kua.accord.vider"
  return long ? "kua.accord.ecrireLong" : cle
}

/** Ce que l'agent veut faire exactement : sa description, ou pour la mémoire le texte à retenir, à corriger ou à effacer. */
export function detailDeLAccord(outil: string, details: Record<string, unknown> | undefined): string | undefined {
  const texte = outil === "kilo_memory_save" ? (details?.text ?? details?.query) : details?.description
  return typeof texte === "string" && texte.length > 0 ? texte : undefined
}

/** Un nombre écrit seul et dans ses bornes, sinon rien. */
const nombre = (champ: string, maximum: number) =>
  /^\d{1,2}$/.test(champ) && Number(champ) <= maximum ? Number(champ) : undefined

/** Les horaires courants en mots. Tout autre est montré tel quel : mieux vaut un code qu'une phrase fausse. */
function horaireEnMots(horaire: string, dire: Dire): string {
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
