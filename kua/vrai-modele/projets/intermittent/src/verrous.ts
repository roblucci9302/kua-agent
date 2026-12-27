// Un verrou par clé : les travaux d'une même clé passent l'un après l'autre.
const files = new Map<string, Promise<unknown>>()

export function avecVerrou<T>(cle: string, travail: () => Promise<T>): Promise<T> {
  const precedent = files.get(cle) ?? Promise.resolve()
  const suivant = precedent.then(travail)
  const fini = suivant.catch(() => {})
  files.set(cle, fini)
  fini.then(() => files.delete(cle))
  return suivant
}
