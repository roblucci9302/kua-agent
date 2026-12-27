// kua_change: fichier propre à Kua. Le journal d'un serveur persistant : le fichier que son relais écrit, et lui seul. Le relais
// recrée ce fichier au départ, puis quand il devient trop long ; taille et contenu viennent donc du même fichier ouvert, et une
// lecture commence quand la précédente est finie. Sans cela, une ligne manquait un moment ou paraissait deux fois.
import { open } from "node:fs/promises"
import { StringDecoder } from "node:string_decoder"

/** Ce qui est nouveau. `reprend` : le fichier a été refait, ce texte remplace ce qui a été lu avant. */
export type Suite = { texte: string; reprend: boolean }

/** Lit la suite de ce journal à chaque appel, et la donne à `recevoir`. Des appels rapprochés partagent une même lecture. */
export function suivreJournal(chemin: string, recevoir: (suite: Suite) => void) {
  let fichier: string | undefined
  let lu = 0
  let texte = new StringDecoder("utf8")
  let enCours: Promise<void> = Promise.resolve()
  let prochaine: Promise<void> | undefined

  async function lire() {
    const ouvert = await open(chemin, "r").catch((err: unknown) => {
      if (err instanceof Error && "code" in err && err.code === "ENOENT") return undefined
      throw err
    })
    if (!ouvert) return
    try {
      const { dev, ino, size } = await ouvert.stat()
      const cle = `${dev}:${ino}`
      const refait = (fichier !== undefined && fichier !== cle) || size < lu
      const debut = refait ? 0 : lu
      const octets = Buffer.alloc(size - debut)
      const bytesRead = octets.length ? (await ouvert.read(octets, 0, octets.length, debut)).bytesRead : 0
      // Rien n'est retenu avant que la lecture ait réussi : une panne laisse la suite à l'appel d'après.
      const reprend = refait && lu > 0
      if (refait) texte = new StringDecoder("utf8")
      fichier = cle
      lu = debut + bytesRead
      const nouveau = texte.write(octets.subarray(0, bytesRead))
      if (nouveau || reprend) recevoir({ texte: nouveau, reprend })
    } finally {
      await ouvert.close()
    }
  }

  return () => {
    if (prochaine) return prochaine
    const lecture = enCours.then(() => {
      prochaine = undefined
      return lire()
    })
    prochaine = lecture
    enCours = lecture.catch(() => undefined) // la panne va à celui qui a demandé cette lecture
    return lecture
  }
}
