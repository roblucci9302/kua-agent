// kua_change: fichier propre à Kua (« le refus dans la langue de l'utilisateur »).
// La carte d'un outil montre l'erreur telle que le moteur l'écrit (core/src/v1/permission.ts), en anglais ; ce texte
// est aussi lu par le modèle, il n'est donc traduit qu'à l'affichage. Les phrases sont celles du panneau
// (kilo-vscode/webview-ui/src/kua/textes.ts), lues par le `t` qu'il donne à kilo-ui.
import type { UiI18n, UiI18nKey } from "../context/i18n"

const REFUS = /^The user rejected permission to use this specific tool call(?:\.$| with the following feedback: ([\s\S]*)$)/

/** Le bac refuse un dossier qui ne mène plus au même endroit (`deplace`, kilo-sandbox/src/kua.ts) : lequel, et le remède. */
const DEPLACE =
  /The folder "((?:[^"\\]|\\.)*)" that Kua opened to commands no longer leads to the same place\..* What the user can do: (open|restart|put) /
const REMEDES: Readonly<Record<string, string>> = { open: "projet", restart: "moteur", put: "reglage" }

/** Des réglages abîmés, sans version correcte (`refus`, opencode/src/kua/reglages-illisibles.ts) : quel fichier. */
const REGLAGES = /The settings file "((?:[^"\\]|\\.)*)" is damaged and Kua has no correct version of it/

/** Le bac fermé d'une commande sans clic ne se prépare pas (`pasPrepare`, opencode/src/kua/bac-clic.ts). */
const PAS_PREPARE = "This command was not run: Kua could not prepare its protection."

/** Le dossier d'un programme en arrière-plan n'existe plus (`preparer`, opencode/src/kua/bac-arriere-plan.ts). */
const DISPARU = /This command was not run: the folder "(.*)" it runs in no longer exists\./

/** Le refus dans la langue du panneau, ou undefined pour tout autre texte (et hors du panneau). */
export function traduireRefus(erreur: string, t: UiI18n["t"]): string | undefined {
  const [, dossier, remede] = DEPLACE.exec(erreur) ?? []
  if (dossier !== undefined && remede !== undefined) {
    const cle = `kua.refus.deplace.${REMEDES[remede]}` as UiI18nKey // as : même raison que plus bas
    const texte = t(cle, { dossier })
    return texte === cle ? undefined : texte
  }
  const fichier = REGLAGES.exec(erreur)?.[1]
  if (fichier !== undefined) {
    const cle = "kua.refus.reglages" as UiI18nKey // as : même raison que plus bas
    const texte = t(cle, { fichier })
    return texte === cle ? undefined : texte
  }
  if (erreur.includes(PAS_PREPARE)) {
    const cle = "kua.refus.ferme" as UiI18nKey // as : même raison que plus bas
    const texte = t(cle)
    return texte === cle ? undefined : texte
  }
  const disparu = DISPARU.exec(erreur)?.[1]
  if (disparu !== undefined) {
    const cle = "kua.refus.disparu" as UiI18nKey // as : même raison que plus bas
    const texte = t(cle, { dossier: disparu })
    return texte === cle ? undefined : texte
  }
  const refus = REFUS.exec(erreur)
  if (!refus) return undefined
  const message = refus[1]
  // as : les clés « kua.refus. » ne sont pas dans le dictionnaire typé de l'amont.
  const cle = (message === undefined ? "kua.refus.seul" : "kua.refus.message") as UiI18nKey
  const texte = t(cle, message === undefined ? undefined : { message })
  return texte === cle ? undefined : texte
}
