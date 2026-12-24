// kua_change: module de Kua (M12a, « le bac à sable »).
//
// Les règles que Kua ajoute au bac hérité : ce qui ne se lit pas, ce qui ne s'écrit pas même dans le projet, et les
// prises locales. Une seule description (`ReglesKua`), lue deux fois : par `interdit` dans le moteur (les outils qui
// écrivent eux-mêmes) et par `reglesFichiers` / `reglesPrises` pour les commandes (texte lu par `sandbox-exec`, où la
// dernière règle qui convient l'emporte). Un profil sans ces champs donne exactement le bac de Kilo.
import type { FilesystemProfile, PathRule, Profile } from "./profile"

/** Un dossier dont le contenu se rouvre, dit depuis un dossier sûr : s'il est devenu un lien, il reste fermé. */
export interface Rouvert {
  readonly depuis: string
  readonly chemin: string
}

export interface ReglesKua {
  /** Noms jamais écrits, quelle que soit la casse, à toute profondeur sous chaque dossier ouvert. */
  readonly noms: ReadonlyArray<string>
  /** Dossiers du projet : une entrée protégée qui y est un lien protège aussi le dossier visé. */
  readonly projets: ReadonlyArray<string>
  /** Jamais écrits, même quand le projet les contient (données du moteur). */
  readonly verrous: ReadonlyArray<PathRule>
  /** Dossiers personnels : leurs entrées cachées et `Library` ne s'écrivent pas quand le projet les contient. */
  readonly maisons: ReadonlyArray<string>
  /** Leur contenu, jamais le dossier lui-même, échappe aux règles du dessus ; les noms y restent refusés plus bas. */
  readonly rouverts: ReadonlyArray<Rouvert>
  /** Prises locales (sockets Unix) où une commande peut se brancher ; toutes les autres sont fermées. */
  readonly prises: ReadonlyArray<PathRule>
  /** Après un accord git : `.git` s'écrit, sauf ce qui ferait exécuter du code hors du bac. */
  readonly git?: { readonly communs: ReadonlyArray<string> } | undefined
}

/** Un profil de Kua dit toujours ce qui ne se lit pas : l'oublier ne passe pas le typage. */
export interface SealedProfile extends Profile {
  readonly filesystem: FilesystemProfile & { readonly denyRead: ReadonlyArray<PathRule> }
}

// Rouge d'abord : aucune règle n'est encore tenue.
export function illisible(_profil: { readonly filesystem: Pick<FilesystemProfile, "denyRead"> }, _cible: string) {
  return false
}

export function interdit(_profil: Profile, _cible: string) {
  return false
}
