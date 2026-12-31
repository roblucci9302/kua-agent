// kua_change: fichier propre à Kua. Tailles d'écran du navigateur intégré : la table et l'échelle, sans écran.

export interface Taille {
  width: number
  height: number
}

export const TAILLES = {
  telephone: { width: 390, height: 844 },
  tablette: { width: 820, height: 1180 },
  ordinateur: { width: 1440, height: 900 },
} as const satisfies Record<string, Taille>

export type NomTaille = keyof typeof TAILLES

export const NOMS_TAILLES: NomTaille[] = ["telephone", "tablette", "ordinateur"]

/** La valeur du choix « Taille du volet » dans le menu. */
export const VOLET = "volet"

export const lireChoix = (valeur: unknown): NomTaille | undefined => NOMS_TAILLES.find((nom) => nom === valeur)

export const tailleDe = (nom: NomTaille | undefined): Taille | undefined => (nom ? TAILLES[nom] : undefined)

/** Ce qu'il faut pour que la page tienne en entier dans le volet ; jamais agrandie, 0 pour un volet nul. */
export function echelle(taille: Taille, volet: Taille): number {
  const rapport = Math.min(1, volet.width / taille.width, volet.height / taille.height)
  return rapport > 0 ? rapport : 0
}

/** La place que la page réduite prend dans le volet. */
export function cadre(taille: Taille, volet: Taille): Taille {
  const rapport = echelle(taille, volet)
  return { width: taille.width * rapport, height: taille.height * rapport }
}
