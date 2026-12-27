import { TARIFS } from "./formules.ts"
import type { Adherent } from "./types.ts"

export function cotisationDe({ formule }: Adherent): number {
  return TARIFS[formule]
}
