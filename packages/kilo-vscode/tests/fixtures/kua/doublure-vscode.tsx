// kua_change: fichier propre à Kua, sans essai. Remplace le contexte de l'éditeur : la fixture lit ce que la carte envoie
// et lui parle, sans le reste de l'application.
import type { ParentComponent } from "solid-js"

export const envois: unknown[] = []
const ecouteurs = new Set<(message: unknown) => void>()

export const dire = (message: unknown) => ecouteurs.forEach((ecouteur) => ecouteur(message))

const vscode = {
  postMessage: (message: unknown) => void envois.push(message),
  onMessage: (ecouteur: (message: unknown) => void) => {
    ecouteurs.add(ecouteur)
    return () => void ecouteurs.delete(ecouteur)
  },
  getState: () => undefined,
  setState: () => {},
}

export const useVSCode = () => vscode
export const getVSCodeAPI = () => vscode
export const VSCodeProvider: ParentComponent = (props) => <>{props.children}</>
