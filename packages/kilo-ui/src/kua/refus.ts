// kua_change: fichier propre à Kua (« le refus dans la langue de l'utilisateur »).
// La carte d'un outil montre l'erreur telle que le moteur l'écrit (core/src/v1/permission.ts), en anglais ; ce texte
// est aussi lu par le modèle, il n'est donc traduit qu'à l'affichage. Les phrases sont celles du panneau
// (kilo-vscode/webview-ui/src/kua/textes.ts), lues par le `t` qu'il donne à kilo-ui.
import type { UiI18n, UiI18nKey } from "../context/i18n"

const REFUS = /^The user rejected permission to use this specific tool call(?:\.$| with the following feedback: ([\s\S]*)$)/

/**
 * Le bac refuse un dossier qui ne mène plus au même endroit, dont Kua ne sait plus où il menait, ou qu'il n'a pas pu noter
 * (`deplace`, kilo-sandbox/src/kua.ts) : lequel, et le remède, dit par son premier mot.
 */
const DEPLACE =
  /The folder "((?:[^"\\]|\\.)*)" (?:that Kua opened to|goes through a shortcut|could not be noted)[^"]*\. Nothing was run\..* What the user can do: (open|restart|put|choose|free) /
const REMEDES: Readonly<Record<string, string>> = {
  open: "projet",
  restart: "moteur",
  put: "reglage",
  choose: "perdu",
  free: "disque",
}

/** Des réglages abîmés, sans version correcte (`refus`, opencode/src/kua/reglages-illisibles.ts) : quel fichier. */
const REGLAGES = /The settings file "((?:[^"\\]|\\.)*)" is damaged and Kua has no correct version of it/

/** Le bac fermé d'une commande sans clic ne se prépare pas (`pasPrepare`, opencode/src/kua/bac-clic.ts). */
const PAS_PREPARE = "This command was not run: Kua could not prepare its protection."

/** Une demande de site qui ne peut pas se poser (`network_hosts`, opencode/src/kua/bac-sortie.ts). */
const PAS_UN_SITE = "This command was not run: `network_hosts` cannot be used as written"
const RESEAU_REGLE = "This command was not run: the user turned off or limited the network"

/** Le dossier d'un programme en arrière-plan n'existe plus (`preparer`, opencode/src/kua/bac-arriere-plan.ts). */
const DISPARU = /This command was not run: the folder "(.*)" it runs in no longer exists\./

/** L'agent demande un outil qu'il n'a pas : le mode le lui retire, ou il n'existe pas (`NoSuchToolError`, paquet `ai`). */
const OUTIL_ABSENT = /^Model tried to call unavailable tool '([^']+)'\. /

/** Interdite par une règle : celle du mode (« Plan » ne modifie rien), du projet ou de l'utilisateur (`DeniedError`). */
const INTERDITE = "The user has specified a rule which prevents you from using this specific tool call."

/** Une cellule de carnet qui n'a pas été exécutée (`carnets-executer.ts`, dans kilo-vscode/src/kua et opencode/src/kua). */
const CARNETS: readonly (readonly [phrase: RegExp, cle: string])[] = [
  [/No Jupyter kernel can run this notebook, so nothing was run\./, "jupyter"],
  [/No kernel was chosen for this notebook, so nothing was run\./, "noyau"],
  [/The Jupyter kernel of this notebook changed or is gone since the user was asked/, "noyauChange"],
  [/Kua could not check the kernels? of this notebook, so nothing was run\./, "verifier"],
  [/The notebook changed since you read it, so nothing was run\./, "change"],
  [/The cell is no longer the one that was shown\. Nothing was run/, "change"],
  [/The user has not trusted this folder in the editor, so no cell can run\./, "confiance"],
  [/Cell \d+ is not a code cell/, "texte"],
  [/(?:Cell \d+|This cell) is empty: there is nothing to run/, "vide"],
  [/Cell \d+ is too long to be shown to the user|This cell is too long for the user to check before running it/, "longue"],
  [/This cell holds invisible characters, so the user could not see what really runs\./, "invisible"],
  [/This cell was not prepared and shown to the user, so nothing was run\./, "change"],
  [/The notebook was closed\. Nothing was run/, "ferme"],
  [/Cell index \d+ is out of range/, "absente"],
  [/Kua could not show this notebook in the editor, so nothing was run\./, "afficher"],
  [/The user did not click to approve this run\. Nothing was run\./, "clic"],
  [/The user stopped before the cell started\. Nothing was run/, "avant"],
  [/The user stopped this run\. The cell may still be waiting behind another/, "arretee"],
  // Lire et modifier aussi (opencode/src/kua/carnets.ts).
  [/This notebook is outside the project: /, "dehors"],
  [/This notebook is ignored by the project /, "ignore"],
  [/(?:This notebook|The folder of this notebook) does not exist: /, "inexistant"],
  [/This file is not a notebook: /, "autre"],
]

/** Arrêtés avec les autres, par Stop ou par un refus (opencode/src/tool/task.ts et session/processor.ts). */
const ARRETES: Readonly<Record<string, string>> = {
  "Task cancelled by the user": "arrete.agent",
  "Tool execution aborted": "arrete.outil",
  Aborted: "arrete.outil",
}

/**
 * Ce que le moteur ajoute à l'erreur d'un agent secondaire, pour le modèle seul (opencode/src/kilocode/task-resume.ts) : une
 * fois par agent traversé.
 */
const POUR_LE_MODELE = /(?:\nThis subagent session can be resumed: .*)+$/

type Lu = readonly [cle: string, valeurs?: Record<string, string>]

/** La phrase de Kua pour cette erreur du moteur, et ce qu'elle nomme. */
function lire(erreur: string): Lu | undefined {
  const [, deplace, remede] = DEPLACE.exec(erreur) ?? []
  if (deplace !== undefined && remede !== undefined) return [`deplace.${REMEDES[remede]}`, { dossier: deplace }]
  const fichier = REGLAGES.exec(erreur)?.[1]
  if (fichier !== undefined) return ["reglages", { fichier }]
  if (erreur.includes(PAS_PREPARE)) return ["ferme"]
  if (erreur.includes(PAS_UN_SITE)) return ["site"]
  if (erreur.includes(RESEAU_REGLE)) return ["reseau"]
  const dossier = DISPARU.exec(erreur)?.[1]
  if (dossier !== undefined) return ["disparu", { dossier }]
  const outil = OUTIL_ABSENT.exec(erreur)?.[1]
  if (outil !== undefined) return ["outil", { outil }]
  if (erreur.startsWith(INTERDITE)) return ["regle"]
  const arrete = ARRETES[erreur]
  if (arrete !== undefined) return [arrete]
  const refus = REFUS.exec(erreur)
  if (!refus) {
    const carnet = CARNETS.find(([phrase]) => phrase.test(erreur))
    return carnet && [`carnet.${carnet[1]}`]
  }
  return refus[1] === undefined ? ["seul"] : ["message", { message: refus[1] }]
}

/** Un refus de l'utilisateur, sans message (« seul ») ou avec ; undefined pour toute autre erreur d'outil. */
export function formeDuRefus(erreur: string): "seul" | "message" | undefined {
  const cle = lire(erreur.replace("Error: ", ""))?.[0]
  return cle === "seul" || cle === "message" ? cle : undefined
}

/** Le refus dans la langue du panneau, ou undefined pour tout autre texte (et hors du panneau). */
export function traduireRefus(erreur: string, t: UiI18n["t"]): string | undefined {
  const lu = lire(erreur.replace(POUR_LE_MODELE, ""))
  if (!lu) return undefined
  // as : les clés « kua.refus. » ne sont pas dans le dictionnaire typé de l'amont.
  const cle = `kua.refus.${lu[0]}` as UiI18nKey
  const texte = t(cle, lu[1])
  return texte === cle ? undefined : texte
}
