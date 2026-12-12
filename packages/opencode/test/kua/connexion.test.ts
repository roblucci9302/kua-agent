// kua_change: fichier propre à Kua (N6, « la connexion perdue »).
// Modèle injoignable : le moteur garde la demande et attend (SessionNetwork.ask), puis sonde toutes les 3 s avant de
// relancer le tour. Dans Kua (KUA_SONDE_LOCALE=1), la sonde vise le point d'accès du fournisseur (connexion TCP vers
// son hôte, sans repli sur la machine) quand son adresse est connue ; sans adresse, repli sur les interfaces de la
// machine. Coutures : la fonction de Kua (KuaSondeFournisseur.sonder, sondes injectées), puis l'attente réelle du
// moteur (SessionNetwork.ask, et KiloSessionProcessor.retryOpts pour le chemin du tour) avec de vrais ports locaux,
// `fetch` et les connexions TCP espionnés. Aucun accès hors de la machine.
import { afterEach, describe, expect, spyOn, test } from "bun:test"
import net from "node:net"
import { Effect } from "effect"
import { Bus } from "../../src/bus"
import { provideTestInstance, tmpdir } from "../fixture/fixture"
import { SessionNetwork } from "../../src/session/network"
import { SessionID } from "../../src/session/schema"
import { KiloSessionProcessor } from "../../src/kilocode/session/processor"
import { KuaSondeFournisseur } from "@/kua/sonde-fournisseur"
import { KuaSondeReseau } from "@/kua/sonde-reseau"

const VARIABLE = "KUA_SONDE_LOCALE"
const avant = process.env[VARIABLE]
const KUA = { [VARIABLE]: "1" }

afterEach(() => {
  if (avant === undefined) delete process.env[VARIABLE]
  else process.env[VARIABLE] = avant
})

// Deux périodes de sonde (3 s chacune) et la durée d'une connexion refusée.
const DEUX_SONDES_MS = 7_000
const DELAI_ESSAI_MS = 20_000
const PAS_MS = 100
const MESSAGE = "Unable to connect. Is the computer able to access the url?"

/** Un port local sur lequel rien n'écoute : ouvert puis refermé. */
async function portFerme(): Promise<number> {
  const serveur = net.createServer()
  await new Promise<void>((fin) => serveur.listen(0, "127.0.0.1", () => fin()))
  const { port } = serveur.address() as net.AddressInfo // as : listen sur un port TCP rend une AddressInfo
  await new Promise<void>((fin) => serveur.close(() => fin()))
  return port
}

/** Un serveur TCP local qui accepte les connexions (le fournisseur revenu). */
async function serveurOuvert() {
  const serveur = net.createServer((socket) => socket.destroy())
  await new Promise<void>((fin) => serveur.listen(0, "127.0.0.1", () => fin()))
  const { port } = serveur.address() as net.AddressInfo // as : idem
  return { port, fermer: () => new Promise<void>((fin) => serveur.close(() => fin())) }
}

/** Vrai si l'attente est restaurée par la sonde avant le délai. */
async function restauree(delaiMs: number) {
  const fin = Date.now() + delaiMs
  while (Date.now() < fin) {
    if ((await SessionNetwork.list())[0]?.restored) return true
    await Bun.sleep(PAS_MS)
  }
  return false
}

/** Hôte et port d'un appel à Socket.prototype.connect, quelle que soit la forme des arguments. */
function cible(args: unknown[]): string {
  const premier = Array.isArray(args[0]) ? args[0][0] : args[0]
  if (typeof premier === "object" && premier !== null) {
    const options = premier as { host?: unknown; port?: unknown; path?: unknown } // as : options de net.connect
    if (options.path !== undefined) return `chemin:${String(options.path)}`
    return `${String(options.host ?? "localhost")}:${String(options.port)}`
  }
  return `${String(args[1] ?? "localhost")}:${String(premier)}`
}

describe("kua connexion moteur", () => {
  test("adresse connue, fournisseur injoignable : faux, sans consulter la machine (interface active)", async () => {
    const joints: string[] = []
    let replis = 0
    const ok = await KuaSondeFournisseur.sonder(
      {
        adresse: () => Promise.resolve("http://127.0.0.1:9/v1"),
        joindre: (adresse) => {
          joints.push(adresse)
          return Promise.resolve(false)
        },
        repli: () => {
          replis++
          return Promise.resolve(true)
        },
      },
      KUA,
    )
    expect(ok).toBe(false)
    expect(joints).toEqual(["http://127.0.0.1:9/v1"])
    expect(replis).toBe(0)
  })

  test("adresse connue, fournisseur joignable : vrai", async () => {
    const ok = await KuaSondeFournisseur.sonder(
      { adresse: () => Promise.resolve("http://127.0.0.1:9/v1"), joindre: () => Promise.resolve(true), repli: () => Promise.resolve(false) },
      KUA,
    )
    expect(ok).toBe(true)
  })

  test("sans adresse (absente, vide ou illisible) : repli sur la sonde locale", async () => {
    const joindre = () => Promise.reject(new Error("aucune connexion attendue sans adresse"))
    for (const adresse of [undefined, () => Promise.resolve(undefined), () => Promise.resolve(""), () => Promise.reject(new Error("x"))]) {
      expect(await KuaSondeFournisseur.sonder({ adresse, joindre, repli: () => Promise.resolve(true) }, KUA)).toBe(true)
      expect(await KuaSondeFournisseur.sonder({ adresse, joindre, repli: () => Promise.resolve(false) }, KUA)).toBe(false)
    }
  })

  test("hors de Kua (sans la variable) : la sonde de Kilo, même avec une adresse", async () => {
    let joints = 0
    const ok = await KuaSondeFournisseur.sonder(
      {
        adresse: () => Promise.resolve("http://127.0.0.1:9/v1"),
        joindre: () => {
          joints++
          return Promise.resolve(false)
        },
        repli: () => Promise.resolve(true),
      },
      {},
    )
    expect(ok).toBe(true)
    expect(joints).toBe(0)
  })

  test(
    "attente du moteur, port du fournisseur fermé : jamais restaurée, même interface active",
    async () => {
      process.env[VARIABLE] = "1"
      expect(KuaSondeReseau.interfaceActive()).toBe(true)
      const port = await portFerme()
      await using tmp = await tmpdir({ git: true })
      await provideTestInstance({
        directory: tmp.path,
        fn: async () => {
          const abort = new AbortController()
          const { promise } = await SessionNetwork.ask({
            sessionID: SessionID.make("ses_kua_ferme"),
            message: MESSAGE,
            abort: abort.signal,
            adresse: () => Promise.resolve(`http://127.0.0.1:${port}/v1`),
          })
          const attendue = promise.catch((err: unknown) => err)
          expect(await restauree(DEUX_SONDES_MS)).toBe(false)
          abort.abort()
          expect(await attendue).toBeInstanceOf(DOMException)
        },
      })
    },
    DELAI_ESSAI_MS,
  )

  test(
    "attente du moteur, port du fournisseur ouvert : restaurée à la sonde suivante",
    async () => {
      process.env[VARIABLE] = "1"
      const serveur = await serveurOuvert()
      await using tmp = await tmpdir({ git: true })
      try {
        await provideTestInstance({
          directory: tmp.path,
          fn: async () => {
            const abort = new AbortController()
            const { promise } = await SessionNetwork.ask({
              sessionID: SessionID.make("ses_kua_ouvert"),
              message: MESSAGE,
              abort: abort.signal,
              adresse: () => Promise.resolve(`http://127.0.0.1:${serveur.port}/v1`),
            })
            const attendue = promise.catch((err: unknown) => err)
            expect(await restauree(DEUX_SONDES_MS)).toBe(true)
            abort.abort()
            await attendue
          },
        })
      } finally {
        await serveur.fermer()
      }
    },
    DELAI_ESSAI_MS,
  )

  test(
    "attente du moteur sans adresse : repli sur la machine (interface active : restaurée)",
    async () => {
      process.env[VARIABLE] = "1"
      expect(KuaSondeReseau.interfaceActive()).toBe(true)
      const appel = spyOn(globalThis, "fetch").mockResolvedValue(new Response(null, { status: 200 }))
      await using tmp = await tmpdir({ git: true })
      try {
        await provideTestInstance({
          directory: tmp.path,
          fn: async () => {
            const abort = new AbortController()
            const { promise } = await SessionNetwork.ask({
              sessionID: SessionID.make("ses_kua_sans"),
              message: MESSAGE,
              abort: abort.signal,
            })
            const attendue = promise.catch((err: unknown) => err)
            expect(await restauree(DEUX_SONDES_MS)).toBe(true)
            expect(appel).not.toHaveBeenCalled()
            abort.abort()
            await attendue
          },
        })
      } finally {
        appel.mockRestore()
      }
    },
    DELAI_ESSAI_MS,
  )
})

describe("kua connexion isolement", () => {
  test(
    "tour hors ligne, interface active, port du fournisseur fermé : aucun fetch, aucune connexion hors du fournisseur, aucune restauration",
    async () => {
      process.env[VARIABLE] = "1"
      expect(KuaSondeReseau.interfaceActive()).toBe(true)
      const port = await portFerme()
      const fetchs = spyOn(globalThis, "fetch").mockResolvedValue(new Response(null, { status: 200 }))
      const connexions = spyOn(net.Socket.prototype, "connect")
      await using tmp = await tmpdir({ git: true })
      try {
        await provideTestInstance({
          directory: tmp.path,
          fn: async () => {
            const restaurations: string[] = []
            const arret = Bus.subscribe(SessionNetwork.Event.Restored, (evenement) => {
              restaurations.push(evenement.properties.requestID)
            })
            const abort = new AbortController()
            const opts = KiloSessionProcessor.retryOpts({
              sessionID: SessionID.make("ses_kua_isolement"),
              abort: abort.signal,
              set: () => Effect.void,
              apiUrl: `http://127.0.0.1:${port}/v1`,
            })
            const tour = Effect.runPromise(opts.offline({ error: new Error(MESSAGE), message: MESSAGE }))
            try {
              await Bun.sleep(DEUX_SONDES_MS)
              const attentes = await SessionNetwork.list()
              expect(attentes).toHaveLength(1)
              expect(attentes[0]!.restored).toBe(false)
              expect(restaurations).toEqual([])
              expect(fetchs).not.toHaveBeenCalled()
              const cibles = connexions.mock.calls.map((args) => cible(args))
              expect(cibles.length).toBeGreaterThan(0)
              expect(cibles.filter((c) => c !== `127.0.0.1:${port}`)).toEqual([])
            } finally {
              abort.abort()
              arret()
            }
            expect(await tour).toBe("aborted")
          },
        })
      } finally {
        fetchs.mockRestore()
        connexions.mockRestore()
      }
    },
    DELAI_ESSAI_MS,
  )
})
