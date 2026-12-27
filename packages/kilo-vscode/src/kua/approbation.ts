// kua_change: module de Kua (M12c-c, « plus de carte dans le bac fermé ») : sur un Mac, la protection entoure les commandes, et
// les ordinaires ne demandent plus rien. Une carte qui paraît encore a une vraie raison : personne n'y répond à la place de
// l'utilisateur. Le raccourci de Kilo qui approuve tout n'y fait donc rien, et son réglage déjà enregistré ne se lit pas.
import * as vscode from "vscode"
import type { AutoApproveController } from "../commands/toggle-auto-approve"

/** La commande reste connue de l'éditeur : un raccourci que l'utilisateur a posé lui-même ne doit pas afficher d'erreur. */
export function sansApprobation(contexte: vscode.ExtensionContext, commande: string): AutoApproveController {
  contexte.subscriptions.push(vscode.commands.registerCommand(commande, () => undefined))
  return {
    active: () => false,
    approve: async () => false,
    toggle: async () => false,
    onChange: () => ({ dispose: () => undefined }),
  }
}
