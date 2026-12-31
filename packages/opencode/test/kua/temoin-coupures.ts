// kua_change: décor de `coupures-moteur.test.ts`, sans essai. Chargé par `--preload` avant le moteur, dans son processus :
// note chaque adresse visée par `fetch` et `WebSocket`, refuse celles qui sortent de la machine, et note à la fin les
// variables de Kilo et de Kua que le moteur a vraiment. Ne voit ni `node:http`, ni les programmes lancés par le moteur.
import { appendFileSync } from "node:fs"

/** Une ligne du journal : une adresse visée, ou les variables à la fin du processus. */
export type Fait = { joint: string; dehors: boolean } | { variables: Record<string, string> }

const LOCALES = ["127.0.0.1", "localhost", "[::1]"]
const PROTOCOLES = ["http:", "https:", "ws:", "wss:"]
const VARIABLE = /^(KILO_|KUA_|EVENT_SERVICE_URL$)/

const journal = process.env.ESSAI_TEMOIN_COUPURES
if (!journal) throw new Error("ESSAI_TEMOIN_COUPURES manquante : le témoin n'a pas de journal")
const noter = (fait: Fait) => appendFileSync(journal, `${JSON.stringify(fait)}\n`)

/** Note l'adresse ; lève si elle est hors de la machine. */
function controler(cible: string | URL) {
  const url = new URL(cible)
  if (!PROTOCOLES.includes(url.protocol)) return
  const dehors = !LOCALES.includes(url.hostname)
  noter({ joint: `${url.origin}${url.pathname}`, dehors })
  if (dehors) throw new TypeError(`essai : sortie refusée vers ${url.host}`)
}

const vraiFetch = globalThis.fetch
globalThis.fetch = Object.assign(
  async (cible: string | URL | Request, options?: RequestInit) => {
    controler(cible instanceof Request ? cible.url : cible)
    return vraiFetch(cible, options)
  },
  { preconnect: vraiFetch.preconnect },
)

const VraiWebSocket = globalThis.WebSocket
globalThis.WebSocket = new Proxy(VraiWebSocket, {
  construct(cible, args: ConstructorParameters<typeof WebSocket>, nouveau) {
    controler(args[0])
    return Reflect.construct(cible, args, nouveau)
  },
})

process.on("exit", () => {
  const variables: Record<string, string> = {}
  for (const [nom, valeur] of Object.entries(process.env))
    if (valeur !== undefined && VARIABLE.test(nom)) variables[nom] = valeur
  noter({ variables })
})
