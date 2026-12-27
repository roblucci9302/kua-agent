// kua_change: module de Kua (M12b-1) : les programmes fournis par un projet, et les places de réglages de l'utilisateur.
//
// Les deux lecteurs de réglages du moteur s'en servent : celui de `packages/opencode` (`src/kua/projet.ts`), et celui de
// ce paquet (`config.ts`, `config/plugin/external.ts`), qu'un terminal ou une recherche de fichier éveille. Le second ne
// sert pas à l'agent de Kua : dans l'application, sur Mac, il ne charge jamais un programme du projet, bac éteint compris.
import { lstatSync, realpathSync } from "node:fs"
import path from "node:path"
import { Flag } from "../flag/flag"
import { Global } from "../global"
import { concerneIci } from "./client"

function reel(chemin: string) {
  try {
    return realpathSync.native(chemin)
  } catch {
    return path.resolve(chemin)
  }
}

/**
 * Ce dossier de réglages est-il à l'utilisateur ? La liste est fermée : toute autre place est le projet, y compris un
 * dossier parent hors de git et la copie principale d'un dépôt. Les vrais chemins sont comparés : `/var` et `/private/var`
 * sont le même dossier.
 */
export function deConfiance(dossier: string) {
  const vise = reel(dossier)
  return places().some((place) => reel(place) === vise)
}

function places() {
  const { config, home } = Global.Path
  const siennes = [config, path.join(home, ".kilo"), path.join(home, ".kilocode"), Flag.KILO_CONFIG_DIR]
  return siennes.filter((place): place is string => place !== undefined && place !== "")
}

/** L'entrée elle-même, sans suivre le lien qu'elle peut être. */
const entree = (chemin: string) => path.join(reel(path.dirname(chemin)), path.basename(chemin))

/** Un lien vers une place de l'utilisateur, posé ailleurs que chez lui : un projet peut en livrer un. */
export function detourne(dossier: string) {
  const vu = lstatSync(dossier, { throwIfNoEntry: false })
  if (!vu?.isSymbolicLink() || !deConfiance(dossier)) return false
  return !places().some((place) => entree(place) === entree(dossier))
}

/** Un programme de ce dossier de réglages peut-il être chargé par le second lecteur ? */
export const chargeable = (dossier: string) => !concerneIci() || deConfiance(dossier)

// `provider` : un fournisseur peut nommer son paquet par un chemin `file://`, que le second lecteur importerait.
const PROGRAMMES = new Set(["shell", "plugin", "plugins", "provider", "providers"])

/** Second lecteur : un fichier de réglages, sans les programmes qu'il nomme s'il vient du projet. */
export function sansProgrammes(fichier: string, brut: unknown): unknown {
  if (typeof brut !== "object" || brut === null || Array.isArray(brut)) return brut
  if (chargeable(path.dirname(fichier))) return brut
  return Object.fromEntries(Object.entries(brut).filter(([cle]) => !PROGRAMMES.has(cle)))
}

export * as KuaProjet from "./projet"
