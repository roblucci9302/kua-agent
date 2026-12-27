// kua_change: fichier propre à Kua. Le journal d'un serveur persistant dit chaque ligne une fois, dans l'ordre. Il arrivait par
// deux chemins à la fois (le tuyau du relais et son fichier) : des lignes paraissaient deux fois, une autre se perdait quand
// le relais recréait le fichier au départ. Couture : `BackgroundProcess`, un vrai programme et le vrai relais.
import { describe, expect } from "bun:test"
import path from "node:path"
import { Effect } from "effect"
import { BackgroundProcess } from "@/kilocode/background-process"
import { SessionID } from "@/session/schema"
import { TestInstance } from "../fixture/fixture"
import { it } from "../lib/effect"

const DELAI = 60_000
const ATTENTE = 15_000
const LIGNE = /ligne \d+/g
const suite = (de: number, a: number) => Array.from({ length: a - de + 1 }, (_, i) => `ligne ${de + i}`)

type Info = Awaited<ReturnType<typeof BackgroundProcess.start>>

/** Lance ce programme, persistant, prêt quand il écrit « fin », et l'arrête après l'essai. */
const avec = (source: string, juger: (info: Info, journal: () => Promise<string>) => Promise<void>) =>
  Effect.gen(function* () {
    const { directory } = yield* TestInstance
    yield* Effect.promise(async () => {
      const sessionID = SessionID.descending()
      await Bun.write(path.join(directory, "serveur.mjs"), source)
      const info = await BackgroundProcess.start({
        sessionID,
        command: `'${process.execPath}' serveur.mjs`,
        cwd: directory,
        lifetime: "persistent",
        ready: { pattern: "fin", timeout: ATTENTE },
      })
      try {
        await juger(info, async () => (await BackgroundProcess.logs(info.id))?.output ?? "")
      } finally {
        await BackgroundProcess.stop(info.id)
        await BackgroundProcess.stopSession(sessionID)
      }
    })
  })

/** Attend que le journal porte ce texte ; rend le journal, ou le dernier lu. */
async function jusqua(journal: () => Promise<string>, texte: string) {
  const limite = Date.now() + ATTENTE
  while (!(await journal()).includes(texte) && Date.now() < limite) await Bun.sleep(20)
  return journal()
}

const DEBIT = `
const dire = (texte) => new Promise((suite) => process.stdout.write(texte + "\\n", suite))
const pause = (ms) => new Promise((suite) => setTimeout(suite, ms))
`

describe("kua journal d'un serveur", () => {
  it.instance(
    "chaque ligne paraît une fois et dans l'ordre, prêt ou non",
    () =>
      avec(
        `${DEBIT}
for (let i = 1; i <= 300; i++) { await dire("ligne " + i); await pause(4) }
await dire("fin")
for (let i = 301; i <= 500; i++) { await dire("ligne " + i); await pause(4) }
await dire("termine")
setInterval(() => {}, 1000)
`,
        async (info, journal) => {
          expect(info.status).toBe("ready")
          expect(info.output.match(LIGNE)).toEqual(suite(1, 300))
          expect((await jusqua(journal, "termine")).match(LIGNE)).toEqual(suite(1, 500))
        },
      ),
    DELAI,
  )

  it.instance(
    "un journal trop long garde sa fin, sans trou ni répétition",
    () =>
      avec(
        `${DEBIT}
const long = "x".repeat(1000)
for (let i = 1; i <= 1500; i++) await dire("ligne " + i + " " + long)
await dire("fin")
setInterval(() => {}, 1000)
`,
        async (_, journal) => {
          const vues = (await journal()).match(LIGNE) ?? []
          expect(vues.length).toBeGreaterThan(100)
          // La première peut être coupée par la limite ; les suivantes se suivent jusqu'à la dernière.
          expect(vues.slice(1)).toEqual(suite(1500 - vues.length + 2, 1500))
        },
      ),
    DELAI,
  )

  it.instance(
    "les accents arrivent entiers, même en gros blocs",
    () =>
      avec(
        `${DEBIT}
await dire(("é".repeat(999) + "\\n").repeat(90))
await dire("fin")
setInterval(() => {}, 1000)
`,
        async (_, journal) => {
          const recu = await journal()
          expect(recu).not.toContain("\uFFFD")
          expect(recu.match(/é/g)?.length).toBe(90 * 999)
        },
      ),
    DELAI,
  )

  it.instance(
    "un serveur mort au départ laisse tout ce qu'il a dit, une fois",
    () =>
      avec(
        `${DEBIT}
for (let i = 1; i <= 20; i++) await dire("ligne " + i)
await dire("panne")
process.exit(3)
`,
        async (info, journal) => {
          expect(info.ready).toBe(false)
          expect((await jusqua(journal, "panne")).match(LIGNE)).toEqual(suite(1, 20))
        },
      ),
    DELAI,
  )
})
