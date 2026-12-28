// kua_change: fichier propre à Kua (M12b-3c, « l'agent voit les erreurs de code »). Le moteur vérifie ce que l'agent écrit avec
// le `tsserver` livré dans l'application et l'exécutable de l'éditeur (`opencode/src/kua/tsserver.ts`) : il ne connaît que ces
// deux chemins, posés ici au lancement. Jamais le TypeScript du projet. Vides, ils effacent ceux d'un terminal : rien ne part.
import { existsSync } from "node:fs"
import * as path from "node:path"

const SCRIPT = ["extensions", "node_modules", "typescript", "lib", "tsserver.js"]

export interface Editeur {
  /** Le dossier de l'application (`vscode.env.appRoot`) : absent chez certains hôtes. */
  readonly appRoot: string | undefined
  readonly executable: string
  readonly plateforme: NodeJS.Platform
}

export function programmeDeVerification({ appRoot, executable, plateforme }: Editeur) {
  const script = appRoot ? path.join(appRoot, ...SCRIPT) : ""
  const pret = plateforme === "darwin" && path.isAbsolute(script) && existsSync(script)
  if (plateforme === "darwin" && !pret) console.warn("[Kua] tsserver.js introuvable dans l'application : l'agent ne verra pas ses erreurs de code")
  return { KUA_TSSERVER_EXECUTABLE: pret ? executable : "", KUA_TSSERVER_SCRIPT: pret ? script : "" }
}
