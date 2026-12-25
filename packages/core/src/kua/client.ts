// kua_change: module de Kua : comment le moteur reconnaît l'application Kua, et ce qu'elle lui coupe. Sans effet au
// chargement : l'extension et ses essais le lisent aussi.
import { Flag } from "../flag/flag"

export const CLIENT_DE_KUA = "vscode"

/** Posée par l'extension : le moteur n'installe rien depuis npm (décision 13). */
export const SANS_NPM = "KUA_SANS_NPM"

/** L'application Kua, sur Mac : là où le bac existe. */
export const concerneIci = () => process.platform === "darwin" && Flag.KILO_CLIENT === CLIENT_DE_KUA

export const npmCoupe = (env: Readonly<Record<string, string | undefined>> = process.env) => env[SANS_NPM] === "1"
