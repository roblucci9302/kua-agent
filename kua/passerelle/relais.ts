// Transmet la réponse de l'amont au fil de l'eau, à travers le filtre qui montre chaque événement.
import type { Filtre } from "./sse.ts"

type Relais = {
  corps: ReadableStream<Uint8Array>
  filtre: Filtre
  /** Appelé une seule fois, quand plus rien ne sera lu : fin, coupure de l'amont ou départ du client. */
  clore: () => Promise<void>
  /** Coupe l'appel à l'amont. */
  couper: () => void
}

export function relayer({ corps, filtre, clore, couper }: Relais): ReadableStream<Uint8Array> {
  const lecteur = corps.getReader()
  let clos: Promise<void> | undefined
  let coupure = false

  /** Rend les derniers octets, une fois la dépense réglée. */
  const terminer = async (coupe: boolean): Promise<Uint8Array> => {
    const reste = filtre.finir(coupe)
    clos = clore()
    await clos
    return reste
  }

  return new ReadableStream<Uint8Array>({
    async pull(controleur) {
      if (coupure) return controleur.error(new Error("réponse coupée"))
      let partants: Uint8Array = new Uint8Array(0)
      // Un morceau sans fin d'événement ne donne rien à transmettre : on lit le suivant.
      while (partants.length === 0) {
        const lu = await lecteur.read().catch(() => undefined)
        if (clos) return // le client est parti pendant la lecture
        if (lu && !lu.done) {
          partants = filtre.ajouter(lu.value)
          continue
        }
        coupure = lu === undefined
        const reste = await terminer(coupure)
        if (reste.length > 0) controleur.enqueue(reste)
        // Signaler la coupure effacerait ces derniers octets : elle attend la lecture suivante.
        if (coupure && reste.length === 0) controleur.error(new Error("réponse coupée"))
        if (!coupure) controleur.close()
        return
      }
      controleur.enqueue(partants)
    },
    async cancel() {
      if (clos) return clos
      const fin = terminer(true)
      couper()
      await lecteur.cancel().catch(() => undefined) // déjà coupé
      await fin
    },
  })
}
