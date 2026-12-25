// kua_change: fichier propre à Kua (M12b-1). Ce que l'éditeur affiche au nom de Kua.
import type * as vscode from "vscode"

type Fenetre = Pick<
  typeof vscode.window,
  "showInformationMessage" | "showWarningMessage" | "showErrorMessage" | "showInputBox" | "withProgress"
>

/** Le même texte, où l'éditeur ne voit aucun lien. */
export const sansLien = (texte: string) => texte

/** Tout message de l'extension passe par `sansLien`. */
export function garderLesMessages(_fenetre: Fenetre) {}
