// kua_change: fichier propre à Kua (« reprendre mes réglages »). Où chaque autre éditeur range ses réglages et ses
// extensions, selon le système. Le dossier de maison est un paramètre. Les noms affichés ici désignent l'éditeur d'où
// l'on vient : seule exception écrite à la règle des noms (essai « kua textes », MARQUES_ECRITES).
import * as fs from "node:fs"
import * as path from "node:path"

export interface Source {
  id: "vscode" | "cursor" | "vscodium"
  nom: string
  utilisateur: string
  extensions: string
}

const EDITEURS = [
  { id: "vscode", nom: "VS Code", donnees: "Code", cache: ".vscode" },
  { id: "cursor", nom: "Cursor", donnees: "Cursor", cache: ".cursor" },
  { id: "vscodium", nom: "VSCodium", donnees: "VSCodium", cache: ".vscode-oss" },
] as const

/** Le dossier des données d'application, sous la maison. Tout autre système suit la règle de Linux. */
const DONNEES: Partial<Record<NodeJS.Platform, string>> = {
  darwin: "Library/Application Support",
  win32: "AppData/Roaming",
}

export function dossiersConnus(systeme: NodeJS.Platform, maison: string): Source[] {
  const base = path.join(maison, DONNEES[systeme] ?? ".config")
  return EDITEURS.map(({ id, nom, donnees, cache }) => ({
    id,
    nom,
    utilisateur: path.join(base, donnees, "User"),
    extensions: path.join(maison, cache, "extensions"),
  }))
}

function vrai(dossier: string) {
  try {
    return fs.statSync(dossier).isDirectory() ? fs.realpathSync.native(dossier) : undefined
  } catch {
    return undefined
  }
}

/** Les éditeurs trouvés sur cette machine. Le dossier de Kua n'est jamais une source. */
export function sourcesPresentes(systeme: NodeJS.Platform, maison: string, kua: string): Source[] {
  const moi = vrai(kua)
  return dossiersConnus(systeme, maison).filter((source) => {
    const dossier = vrai(source.utilisateur)
    return dossier !== undefined && dossier !== moi
  })
}

/** Le dossier utilisateur de Kua, d'après le rangement global de l'extension : `…/User/globalStorage/<id>`. */
export const dossierKua = (rangement: string) => path.dirname(path.dirname(rangement))
