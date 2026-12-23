// Lecture bornée d'un corps HTTP.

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
  const octets = new Uint8Array(total)
  let position = 0
  for (const morceau of morceaux) {
    octets.set(morceau, position)
    position += morceau.length
  }
  return { octets: octets.subarray(0, max), entier: total <= max }
}
