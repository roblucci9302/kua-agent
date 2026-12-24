// kua_change: module de Kua (M12a). Rouge d'abord : sans effet.
import type { Profile } from "@kilocode/sandbox"

export function bacDeReprise(demande: Profile | undefined, _connu: Profile | undefined, _dansLeBac: boolean) {
  return demande
}
