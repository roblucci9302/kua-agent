// kua_change: relevé provisoire [DEBUG-m0d], jamais réuni : l'ordre des événements entre la connexion et la liste des modèles.
import { appendFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { workspace } from "vscode"

export function m0d(texte: string) {
  try {
    appendFileSync(join(process.env.XDG_STATE_HOME || tmpdir(), "m0d.txt"), `${Date.now()} [DEBUG-m0d] ${texte}\n`)
  } catch {
    return
  }
}

/** Un message envoyé à la page, sans rien de son contenu que ce que le relevé cherche. */
export function m0dMessage(qui: string, message: unknown) {
  const lu = message as { type?: string; [cle: string]: any } // as : relevé provisoire
  if (lu?.type === "providersLoaded") {
    const modeles = Object.values(lu.providers ?? {}).reduce((n: number, p: any) => n + Object.keys(p.models ?? {}).length, 0)
    m0d(`${qui} -> providersLoaded modeles=${modeles} connectes=${lu.connected?.join(",")} panne=${lu.kuaPanne} echec=${lu.loadFailed === true}`)
  }
  if (lu?.type === "configLoaded" || lu?.type === "configUpdated") m0d(`${qui} -> ${lu.type} modele=${lu.config?.model}`)
  if (lu?.type === "providersLoading" || lu?.type === "providersReset" || lu?.type === "extensionDataReady") m0d(`${qui} -> ${lu.type}`)
  if (lu?.type === "connectionState") m0d(`${qui} -> connectionState ${lu.state}`)
}

/** Une lecture au moteur : son départ, sa fin, sa durée, son échec. */
export async function m0dLire<T>(nom: string, lire: () => Promise<T>, dire: (rendu: T) => string = () => ""): Promise<T> {
  const debut = Date.now()
  m0d(`lecture ${nom} part`)
  try {
    const rendu = await lire()
    m0d(`lecture ${nom} finit en ${Date.now() - debut} ms ${dire(rendu)}`)
    return rendu
  } catch (erreur) {
    m0d(`lecture ${nom} ÉCHOUE en ${Date.now() - debut} ms : ${String(erreur).slice(0, 200)}`)
    throw erreur
  }
}

/** Le déclencheur vu au run 52112149892, provoqué : le flux du moteur se coupe quand la liste lui est donnée. Un dossier sur deux. */
export const m0dFlux = { couper: () => {} }
export function m0dCouper() {
  const nom = workspace.workspaceFolders?.[0]?.name ?? ""
  if (!/-m0d-\d*[02468]$/.test(nom)) return
  m0d("FLUX COUPÉ exprès")
  m0dFlux.couper()
}
