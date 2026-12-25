// kua_change: fichier propre à Kua (M12b-1). Ce que l'éditeur affiche au nom de Kua ne porte jamais de lien.
//
// L'éditeur rend cliquable `[texte](command:…)` dans ses notifications, leurs étapes et le texte d'une saisie. Or l'extension
// y cite le nom d'un serveur MCP, son erreur, un fichier du projet : en un clic, un message signé Kua lancerait une commande
// de l'éditeur (écrire dans un terminal), hors du bac. La barrière est posée une fois, sur les fonctions de l'éditeur, au
// tout début d'`activate` : elle vaut pour chaque appel de Kilo, présent et à venir. Nos messages n'ont aucun lien.
import type * as vscode from "vscode"

type Fenetre = Pick<
  typeof vscode.window,
  "showInformationMessage" | "showWarningMessage" | "showErrorMessage" | "showInputBox" | "withProgress"
>

/** Le même texte, où l'éditeur ne voit aucun lien : il lui faut `](` d'un seul tenant. */
export const sansLien = (texte: string) => texte.replaceAll("](", "] (")

/** Une saisie dont ni l'invite ni la réponse pendant la frappe ne portent de lien. */
function saisieSansLien(options: vscode.InputBoxOptions): vscode.InputBoxOptions {
  const dire = (refus: string | vscode.InputBoxValidationMessage | null | undefined) =>
    typeof refus === "string" ? sansLien(refus) : refus && { ...refus, message: sansLien(refus.message) }
  return {
    ...options,
    ...(options.prompt === undefined ? {} : { prompt: sansLien(options.prompt) }),
    ...(options.validateInput ? { validateInput: async (saisi: string) => dire(await options.validateInput?.(saisi)) } : {}),
  }
}

/** Dès cet appel, tout message de l'extension passe par `sansLien`. */
export function garderLesMessages(fenetre: Fenetre) {
  for (const nom of ["showInformationMessage", "showWarningMessage", "showErrorMessage"] as const) {
    const montrer = fenetre[nom]
    fenetre[nom] = (texte: string, ...reste: unknown[]) => Reflect.apply(montrer, fenetre, [sansLien(texte), ...reste])
  }

  const { showInputBox: saisir, withProgress: avancer } = fenetre
  fenetre.showInputBox = (options, jeton) => saisir(options && saisieSansLien(options), jeton)
  fenetre.withProgress = (options, tache) =>
    avancer(options.title === undefined ? options : { ...options, title: sansLien(options.title) }, (progres, jeton) =>
      tache(
        {
          report: (etape) =>
            progres.report(etape.message === undefined ? etape : { ...etape, message: sansLien(etape.message) }),
        },
        jeton,
      ),
    )
}
