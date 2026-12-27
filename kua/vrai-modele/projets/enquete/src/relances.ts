import { euros } from "./montants.ts"
import type { Ligne } from "./recap.ts"

export function relances(lignes: readonly Ligne[]): string[] {
  return lignes.filter(({ reste }) => reste > 0).map(({ nom, reste }) => `Bonjour ${nom}, il reste ${euros(reste)} à régler.`)
}
