// Transmet la réponse de l'amont octet pour octet, au fil de l'eau, et montre une copie au compteur.
import type { Decoupeur } from "./sse.ts"

type Relais = {
  corps: ReadableStream<Uint8Array>
  observateur: Decoupeur
  /** Appelé une seule fois, quand plus rien ne sera lu : fin, coupure de l'amont ou départ du client. */
  clore: () => Promise<void>
  /** Coupe l'appel à l'amont. */
  couper: () => void
}

export function relayer({ corps, observateur, clore, couper }: Relais): ReadableStream<Uint8Array> {
  const lecteur = corps.getReader()
  let termine: Promise<void> | undefined
  /** Une panne du compteur ne touche pas la réponse : l'usage manque, le montant réservé reste compté. */
  const observer = (geste: () => void) => {
    try {
      geste()
    } catch {
      // rien à dire au client
    }
  }
  const terminer = () => {
    termine ??= (async () => {
      observer(() => observateur.finir())
      await clore()
    })()
    return termine
  }

  return new ReadableStream<Uint8Array>({
    async pull(controleur) {
      let lu: Awaited<ReturnType<typeof lecteur.read>>
      try {
        lu = await lecteur.read()
      } catch {
        await terminer()
        return controleur.error(new Error("réponse coupée"))
      }
      if (lu.done) {
        const dejaParti = termine !== undefined
        await terminer()
        if (!dejaParti) controleur.close()
        return
      }
      // Transmettre d'abord : le compteur ne retarde jamais ce morceau.
      controleur.enqueue(lu.value)
      const { value } = lu
      observer(() => observateur.ajouter(value))
    },
    async cancel() {
      const fin = terminer()
      couper()
      await lecteur.cancel().catch(() => undefined) // déjà coupé
      await fin
    },
  })
}
