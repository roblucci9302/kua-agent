/** Toute demande refusée passe par ici : une erreur dont le code dit pourquoi. */
export function refuser(code: string): never {
  throw Object.assign(new Error(code), { code })
}

export function exigerEntier(valeur: number, minimum: number) {
  if (!Number.isInteger(valeur) || valeur < minimum) refuser("VALEUR_INVALIDE")
}

export const estVide = (texte: string) => !String(texte ?? "").trim()

/** Un jour ou un instant, en millisecondes, sans changement d'heure. */
export const temps = (texte: string) => Date.parse(texte.length === 10 ? `${texte}T00:00Z` : `${texte}Z`)

export const joursEntre = (de: string, a: string) => (temps(a) - temps(de)) / 86_400_000
