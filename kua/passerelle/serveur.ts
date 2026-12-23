// Relie le serveur HTTP de Node à la passerelle, écrite pour l'API `fetch` standard.
import http from "node:http"
import { Readable } from "node:stream"
import { pipeline } from "node:stream/promises"

type Passerelle = (requete: Request) => Promise<Response>

type Corps = { flux: ReadableStream<Uint8Array>; ecarter: () => void }

/**
 * Le corps reçu, lu au rythme de la passerelle. `ecarter` jette la suite sans fermer la connexion : un client
 * coupé pendant qu'il envoie ne lirait pas le refus et recommencerait.
 */
function lireCorps(entrante: http.IncomingMessage): Corps {
  let ecarte = false
  const ecarter = () => {
    ecarte = true
    entrante.resume()
  }
  const flux = new ReadableStream<Uint8Array>({
    start(controleur) {
      entrante.on("data", (morceau: Uint8Array) => {
        if (ecarte) return
        controleur.enqueue(morceau)
        entrante.pause()
      })
      entrante.on("end", () => {
        if (!ecarte) controleur.close()
      })
      entrante.on("error", (erreur) => {
        if (!ecarte) controleur.error(erreur)
      })
      entrante.pause()
    },
    pull: () => void entrante.resume(),
    cancel: ecarter,
  })
  return { flux, ecarter }
}

function versRequete(entrante: http.IncomingMessage, corps: Corps, signal: AbortSignal): Request {
  const entetes = new Headers()
  for (const [nom, valeur] of Object.entries(entrante.headers))
    if (valeur !== undefined) entetes.set(nom, Array.isArray(valeur) ? valeur.join(", ") : valeur)
  const avecCorps = entrante.method !== "GET" && entrante.method !== "HEAD"
  const options = {
    method: entrante.method ?? "GET",
    headers: entetes,
    signal,
    ...(avecCorps ? { body: corps.flux, duplex: "half" } : {}),
  }
  // Les types de `fetch` ignorent `duplex`, que Node exige pour un corps lu au fil de l'eau.
  return new Request(new URL(entrante.url ?? "/", "http://127.0.0.1"), options as RequestInit)
}

async function servir(passerelle: Passerelle, entrante: http.IncomingMessage, sortante: http.ServerResponse) {
  const depart = new AbortController()
  sortante.on("close", () => {
    if (!sortante.writableFinished) depart.abort()
  })
  const corps = lireCorps(entrante)
  let requete: Request
  try {
    requete = versRequete(entrante, corps, depart.signal)
  } catch {
    sortante.writeHead(400).end() // méthode ou adresse que `Request` refuse
    return
  }
  const reponse = await passerelle(requete)
  corps.ecarter()
  sortante.writeHead(reponse.status, Object.fromEntries(reponse.headers))
  sortante.flushHeaders()
  if (!reponse.body) return sortante.end()
  // Le type global de ce flux et celui de `node:stream/web` décrivent le même objet.
  const retour = Readable.fromWeb(reponse.body as unknown as Parameters<typeof Readable.fromWeb>[0])
  // Départ du client ou coupure de l'amont : `pipeline` ferme les deux côtés, et la passerelle règle.
  await pipeline(retour, sortante).catch(() => undefined)
}

export function creerServeur(passerelle: Passerelle): http.Server {
  return http.createServer((entrante, sortante) => {
    servir(passerelle, entrante, sortante).catch(() => sortante.destroy())
  })
}
