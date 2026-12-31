// kua_change: fichier propre à Kua. Ce que l'utilisateur lit pendant la mise à jour d'une copie de travail.
// La consigne envoyée à l'IA reste en anglais (agent-manager/base-update.ts).
import { getErrorMessage } from "../kilo-provider-utils"
import { t } from "../services/i18n"

// Écrit par agent-manager/orchestration-domain.ts, dont l'IA lit aussi le texte : traduit ici seulement.
const ACCORD_ATTENDU = "has a pending permission request"

export const titreMiseAJour = (base: string | undefined) => t("kua.miseAJour.titre", { base: String(base) })

/** Un refus de la mise à jour, déjà dit dans la langue de l'utilisateur. */
export class RefusMiseAJour extends Error {
  constructor(cle: string) {
    super(t(cle))
  }
}

export function messageMiseAJour(err: unknown, echec = "kua.miseAJour.echec"): string {
  if (err instanceof RefusMiseAJour) return err.message
  const detail = getErrorMessage(err)
  if (detail.includes(ACCORD_ATTENDU)) return t("kua.miseAJour.accord")
  return t(echec, { detail })
}
