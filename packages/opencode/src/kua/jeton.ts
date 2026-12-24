// kua_change: module de Kua (M4b-1, « Kua répond par notre serveur ») : le jeton d'accès.
// Forme seule, pour que les essais échouent sur leurs assertions ; le code suit.
export function lireAdresse(_valeur: string | undefined): string | undefined {
  return ""
}

export type Acces = { recevoir: (texte: string) => boolean; appeler: (paquet: string) => typeof fetch }

export function creerAcces(_adresse: string | undefined): Acces {
  return { recevoir: () => false, appeler: () => globalThis.fetch }
}
