// kua_change: module de Kua (M1, « les noms du moteur »).
// Le moteur s'appelle « kua » : son exécutable est bin/kua de l'extension, et il range ses données,
// réglages et cache sous « kua » dans les dossiers XDG. L'extension range les siens à côté, sous le
// même nom. Les anciens dossiers « kilo » ne sont ni lus ni écrits.
// L'extension, elle, s'identifie `kua.agent` (M2).
import * as path from "path"

/** Nom du moteur : exécutable et dossier des dossiers XDG (données, réglages, cache, état). */
export const NOM_MOTEUR = "kua"

/**
 * Identifiant de l'extension dans Kua. kua/identite.json fait foi : il est écrit dans package.json à la
 * construction ; un essai compare les deux. Lancée depuis les sources, l'extension garde l'identité de Kilo.
 */
export const ID_EXTENSION = "kua.agent"

/** Nom du fichier de l'exécutable du moteur dans bin/ de l'extension. */
export function binaireMoteur(plateforme: NodeJS.Platform = process.platform): string {
  return plateforme === "win32" ? `${NOM_MOTEUR}.exe` : NOM_MOTEUR
}

/** Dossier du moteur sous une base XDG (`XDG_DATA_HOME`, `XDG_CACHE_HOME`, `XDG_CONFIG_HOME`…). */
export function dossierMoteur(base: string): string {
  return path.join(base, NOM_MOTEUR)
}
