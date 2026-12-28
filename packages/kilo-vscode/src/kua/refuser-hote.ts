// kua_change: fichier propre à Kua. Ce que refuser.ts demande à l'éditeur : les fichiers non enregistrés, et le message qui dit
// ce qui a été fait, avec « Annuler ». Textes : `kua.refuser.*` de textes-hote.ts.
import * as path from "node:path"
import * as vscode from "vscode"
import { reel } from "@opencode-ai/core/kua/racine"
import { t } from "../services/i18n"
import type { HoteRefus, Refus } from "./refuser"

function phrase(refus: Refus, cle: string, fichier: string) {
  const dite = t(`kua.refuser.${cle}`, { nom: path.basename(fichier) })
  return refus.cas === "abime" && refus.copie ? `${dite} ${t("kua.refuser.copie", { copie: refus.copie })}` : dite
}

/** `echecs` : le Gestionnaire d'agents montre déjà les siens. `apresAnnuler` : la page se relit. */
export function hoteRefus({ echecs, apresAnnuler }: { echecs: boolean; apresAnnuler?: () => void }): HoteRefus {
  return {
    ouvert: (chemin) =>
      [...vscode.workspace.textDocuments, ...vscode.workspace.notebookDocuments].some(
        (d) => d.isDirty && d.uri.scheme === "file" && reel(d.uri.fsPath) === chemin,
      ),
    annoncer: (refus, quoi, fichier) => {
      const dite = phrase(refus, refus.cas === "fait" ? `fait.${quoi}` : refus.cas, fichier)
      const { annuler } = refus
      if (annuler) void proposer(dite, fichier, annuler, apresAnnuler)
      // Un second clic pendant le premier n'est pas un échec à montrer.
      else if (echecs && refus.cas !== "occupe") void vscode.window.showWarningMessage(dite)
      return dite
    },
  }
}

async function proposer(dite: string, fichier: string, annuler: () => Promise<Refus>, apres?: () => void) {
  const bouton = t("kua.refuser.annuler")
  if ((await vscode.window.showInformationMessage(dite, bouton)) !== bouton) return
  const refus = await annuler()
  const issue = phrase(refus, refus.cas, fichier)
  if (!refus.ok) return void vscode.window.showWarningMessage(issue)
  apres?.()
  void vscode.window.showInformationMessage(issue)
}
