// Octets : assemblage, et lecture bornée d'un corps HTTP.

export function assembler(morceaux: Uint8Array[]): Uint8Array {
  if (morceaux.length === 1 && morceaux[0]) return morceaux[0]
  const entier = new Uint8Array(morceaux.reduce((total, { length }) => total + length, 0))
  let position = 0
  for (const morceau of morceaux) {
    entier.set(morceau, position)
    position += morceau.length
  }
  return entier
}

/** Lit au plus `max` octets ; `entier` dit si le corps tenait dedans. Le reste n'est pas lu. */
export async function lireAuPlus(
  corps: ReadableStream<Uint8Array> | null,
  max: number,
): Promise<{ octets: Uint8Array; entier: boolean }> {
  const morceaux: Uint8Array[] = []
  let total = 0
  const lecteur = corps?.getReader()
  for (let lu = await lecteur?.read(); lu && !lu.done; lu = await lecteur?.read()) {
    morceaux.push(lu.value)
    total += lu.value.length
    if (total <= max) continue
    lecteur?.cancel().catch(() => undefined) // on ne l'attend pas : le client peut encore envoyer
    break
  }
  return { octets: assembler(morceaux).subarray(0, max), entier: total <= max }
}

export const peser = (texte: string) => new TextEncoder().encode(texte).length

/**
 * Les octets que la normalisation NFC, par laquelle commence le découpage de Qwen, peut ajouter aux textes d'une
 * valeur. Texte par texte, une fois décodés : dans le JSON, un accent se poserait sur la lettre d'un échappement.
 */
export function allongementNfc(valeur: unknown): number {
  if (typeof valeur === "string") return Math.max(0, peser(valeur.normalize("NFC")) - peser(valeur))
  if (typeof valeur !== "object" || valeur === null) return 0
  return Object.entries(valeur).reduce((total, [cle, contenu]) => total + allongementNfc(cle) + allongementNfc(contenu), 0)
}
