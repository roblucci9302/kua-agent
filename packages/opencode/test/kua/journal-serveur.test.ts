// kua_change: fichier propre à Kua. Le journal d'un serveur persistant dit chaque ligne une fois, dans l'ordre. Il arrivait par
// deux chemins à la fois (le tuyau du relais et son fichier) : des lignes paraissaient deux fois, une autre se perdait quand
// le relais recréait le fichier au départ. Couture : `BackgroundProcess`, un vrai programme et le vrai relais.
import { describe, expect, test } from "bun:test"
import path from "node:path"
import { BackgroundProcess } from "@/kilocode/background-process"
import { SessionID } from "@/session/schema"
import { provideTestInstance, tmpdir } from "../fixture/fixture"

const DELAI = 60_000
const ATTENTE = 15_000
const suite = (de: number, a: number) => Array.from({ length: a - de + 1 }, (_, i) => `ligne ${de + i}`)
const lignes = (journal: string): string[] => [...(journal.match(/ligne \d+/g) ?? [])]

type Info = Awaited<ReturnType<typeof BackgroundProcess.start>>
interface Lance {
  readonly dossier: string
  /** Ce que Kua savait du serveur au moment où il l'a dit prêt. */
  readonly pret: Info
  readonly journal: () => Promise<string>
  /** Attend ce fait ; rend ce que Kua sait alors du serveur. */
  readonly jusqua: (vrai: (info: Info) => boolean) => Promise<Info>
}

/** Lance ce programme, persistant, prêt quand il écrit « fin », et l'arrête après l'essai. */
async function avec(source: string, juger: (lance: Lance) => Promise<void>) {
  await using tmp = await tmpdir()
  await provideTestInstance({
    directory: tmp.path,
    fn: async () => {
      await Bun.write(path.join(tmp.path, "serveur.mjs"), OUTILS + source)
      const pret = await BackgroundProcess.start({
        sessionID: SessionID.descending(),
        command: `'${process.execPath}' serveur.mjs`,
        cwd: tmp.path,
        lifetime: "persistent",
        ready: { pattern: "fin", timeout: ATTENTE },
      })
      try {
        expect(pret.status).toBe("ready")
        await juger({
          dossier: tmp.path,
          pret,
          journal: async () => (await BackgroundProcess.logs(pret.id))?.output ?? "",
          jusqua: async (vrai) => {
            const limite = Date.now() + ATTENTE
            while (Date.now() < limite) {
              const info = await BackgroundProcess.get(pret.id)
              if (info && vrai(info)) return info
              await Bun.sleep(20)
            }
            throw new Error("le fait attendu n'est jamais venu")
          },
        })
      } finally {
        await BackgroundProcess.stop(pret.id)
      }
    },
  })
}

const OUTILS = `
import { existsSync } from "node:fs"
const dire = (texte) => new Promise((suite) => process.stdout.write(texte + "\\n", suite))
const pause = (ms) => new Promise((suite) => setTimeout(suite, ms))
`
const RESTER = `
setInterval(() => {}, 1000)
`

describe("kua journal d'un serveur", () => {
  test(
    "chaque ligne paraît une fois et dans l'ordre, prêt ou non",
    () =>
      avec(
        `
for (let i = 1; i <= 300; i++) { await dire("ligne " + i); await pause(4) }
await dire("fin")
for (let i = 301; i <= 500; i++) { await dire("ligne " + i); await pause(4) }
await dire("termine")${RESTER}`,
        async ({ pret, jusqua }) => {
          // La lecture qui apporte « fin » peut porter aussi les lignes d'après.
          expect(lignes(pret.output.split("fin")[0])).toEqual(suite(1, 300))
          expect(lignes((await jusqua((info) => info.output.includes("termine"))).output)).toEqual(suite(1, 500))
        },
      ),
    DELAI,
  )

  test(
    "un journal trop long garde sa fin, sans trou ni répétition",
    () =>
      avec(
        `
const long = "x".repeat(1000)
for (let i = 1; i <= 1500; i++) await dire("ligne " + i + " " + long)
await dire("fin")${RESTER}`,
        async ({ journal }) => {
          const vues = lignes(await journal())
          expect(vues.length).toBeGreaterThan(100)
          // La première peut être coupée par la limite ; les suivantes se suivent jusqu'à la dernière.
          expect(vues.slice(1)).toEqual(suite(1500 - vues.length + 2, 1500))
        },
      ),
    DELAI,
  )

  test(
    "les accents arrivent entiers, même en gros blocs",
    () =>
      avec(
        `
await dire(("é".repeat(999) + "\\n").repeat(90))
await dire("fin")${RESTER}`,
        async ({ journal }) => {
          const recu = await journal()
          expect(recu).not.toContain("\uFFFD")
          expect([...recu].filter((lettre) => lettre === "é").length).toBe(90 * 999)
        },
      ),
    DELAI,
  )

  test(
    "un serveur qui tombe laisse ses derniers mots, une fois",
    () =>
      avec(
        `
await dire("fin")
while (!existsSync("tomber")) await pause(10)
await dire(Array.from({ length: 3000 }, (_, i) => "ligne " + (i + 1)).join("\\n"))
process.exit(3)
`,
        async ({ dossier, jusqua }) => {
          await Bun.write(path.join(dossier, "tomber"), "")
          const tombe = await jusqua((info) => info.status !== "ready" && info.status !== "running")
          expect(tombe.status).toBe("failed")
          expect(lignes(tombe.output)).toEqual(suite(1, 3000))
        },
      ),
    DELAI,
  )
})
