// kua_change: fichier propre à Kua. Ce que refuser.ts demande à l'éditeur : les fichiers non enregistrés, et le message qui dit
// ce qui a été fait, avec « Annuler ». Textes : `kua.refuser.*` de textes-hote.ts.
import * as path from "node:path"
import * as vscode from "vscode"
import { reel } from "@opencode-ai/core/kua/racine"
import { t } from "../services/i18n"
import type { Cas, HoteRefus, Refus } from "./refuser"

function phrase(refus: Refus, cle: string, fichier: string) {
  const dite = t(`kua.refuser.${cle}`, { nom: path.basename(fichier) })
  return !refus.ok && refus.copie ? `${dite} ${t("kua.refuser.copie", { copie: refus.copie })}` : dite
}

/** Le nom tel qu'il est sur le disque ; git, le disque et l'éditeur n'écrivent pas tous un accent de la même façon. */
const nomReel = (chemin: string) => reel(chemin).normalize("NFC")

/** `echecs` : le Gestionnaire d'agents montre déjà les siens. `apresAnnuler` : la page se relit. */
type Reglages = Pick<HoteRefus, "git"> & { echecs: boolean; apresAnnuler?: () => void }

export function hoteRefus({ git, echecs, apresAnnuler }: Reglages): HoteRefus {
  return {
    git,
    ouvert: (chemin) =>
      [...vscode.workspace.textDocuments, ...vscode.workspace.notebookDocuments].some(
        (d) => d.isDirty && d.uri.scheme === "file" && nomReel(d.uri.fsPath) === nomReel(chemin),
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

const ENCORE: Cas[] = ["ouvert", "occupe", "echec"]

async function proposer(dite: string, fichier: string, annuler: () => Promise<Refus>, apres?: () => void): Promise<void> {
  const bouton = t("kua.refuser.annuler")
  if ((await vscode.window.showInformationMessage(dite, bouton)) !== bouton) return
  const refus = await annuler()
  const issue = phrase(refus, refus.cas, fichier)
  // Rien n'a été fait et rien n'a changé : le bouton doit rester à portée.
  if (ENCORE.includes(refus.cas)) return proposer(issue, fichier, annuler, apres)
  if (!refus.ok) return void vscode.window.showWarningMessage(issue)
  apres?.()
  void vscode.window.showInformationMessage(issue)
}
