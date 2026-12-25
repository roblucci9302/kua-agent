// kua_change: module de Kua (M12b-1) : le `$` de Bun pour une commande git du moteur, qui reste dans la racine du projet
// (`@opencode-ai/core/kua/racine`). Un fichier de Kilo ne change que son import.
import { $ as coquille } from "bun"
import { environnementGit } from "@opencode-ai/core/kua/racine"

export const $ = (texte: TemplateStringsArray, ...valeurs: Parameters<typeof coquille>[1][]) => ({
  cwd: (ici: string) => coquille(texte, ...valeurs).env(environnementGit([], ici)).cwd(ici),
})
