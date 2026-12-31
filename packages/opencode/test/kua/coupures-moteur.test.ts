// kua_change: essais de Kua (coupures du moteur, voie stricte) : lancé à la main, sans l'extension, le moteur pose lui-même
// les coupures de Kua, avant tout autre code, et une variable contraire ne les annule pas.
// Coutures : le vrai moteur (`src/index.ts`), un processus à part, face à un faux modèle de cette machine ; il est observé
// par `temoin-coupures.ts`. Puis la liste de ses programmes (`script/build.ts`), et les listes de l'extension et du banc.
import { afterAll, describe, expect, test } from "bun:test"
import { chmodSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import path from "node:path"
import { fileURLToPath } from "node:url"
import { AppNodeBuilder } from "@opencode-ai/core/effect/app-node-builder"
import { RipgrepBinary } from "@opencode-ai/core/ripgrep/binary"
import { Effect } from "effect"
import { appliquerCoupures } from "../../../kilo-vscode/src/kua/coupures"
import { dossierJetable, ecrire, servirPiege } from "./moteur-kua"
import type { Fait } from "./temoin-coupures"

const RACINE_MOTEUR = path.resolve(import.meta.dir, "../..")
const DELAI = 120_000
const REPONSE = "REPONSE-ibis"
const lire = (chemin: string) => readFileSync(path.join(RACINE_MOTEUR, chemin), "utf8")

/** La liste écrite, tenue égale à celles du moteur et de l'extension par le dernier essai. */
const COUPURES = (
  JSON.parse(lire("../../kua/banc-public/coupures.json")) as { environnement: Record<string, string> }
).environnement // as : fichier du dépôt, comparé plus bas

// --- Faux modèle --------------------------------------------------------------------------------

const morceau = (reste: object) =>
  `data: ${JSON.stringify({ id: "c", object: "chat.completion.chunk", created: 1, model: "m", ...reste })}\n\n`
const FLUX = [
  morceau({ choices: [{ index: 0, delta: { role: "assistant", content: REPONSE }, finish_reason: null }] }),
  morceau({ choices: [{ index: 0, delta: {}, finish_reason: "stop" }] }),
  morceau({ choices: [], usage: { prompt_tokens: 10, completion_tokens: 5, total_tokens: 15 } }),
  "data: [DONE]\n\n",
].join("")
const modele = Bun.serve({
  hostname: "127.0.0.1",
  port: 0,
  fetch: () => new Response(FLUX, { headers: { "content-type": "text/event-stream" } }),
})
const ADRESSE_MODELE = `http://127.0.0.1:${modele.port}`
afterAll(() => modele.stop(true))

// --- Le moteur lancé à la main ------------------------------------------------------------------

/** Lance `kua <args>` jusqu'à sa fin, avec PATH, des dossiers jetables et `ajouts` : aucune coupure n'est posée ici. */
async function lancerALaMain(args: string[], ajouts: Record<string, string> = {}) {
  const maison = await dossierJetable()
  try {
    const { chemin } = maison
    const temoin = path.join(chemin, "temoin.jsonl")
    await ecrire(chemin, {
      "temoin.jsonl": "",
      "projet/lisez-moi.txt": "essai\n",
      ".config/kua/kilo.json": JSON.stringify({
        provider: {
          banc: {
            npm: "@ai-sdk/openai-compatible",
            name: "Banc",
            options: { baseURL: `${ADRESSE_MODELE}/v1`, apiKey: "cle-factice" },
            models: { modele: { name: "Banc", tool_call: true } },
          },
        },
      }),
    })
    const processus = Bun.spawn(
      [
        process.execPath,
        "run",
        "--conditions=browser",
        `--preload=${fileURLToPath(import.meta.resolve("@opentui/solid/preload"))}`,
        `--preload=${path.join(import.meta.dir, "temoin-coupures.ts")}`,
        path.join(RACINE_MOTEUR, "src/index.ts"),
        ...args,
      ],
      {
        cwd: path.join(chemin, "projet"),
        env: {
          PATH: process.env.PATH ?? "",
          HOME: chemin,
          XDG_CONFIG_HOME: path.join(chemin, ".config"),
          XDG_DATA_HOME: path.join(chemin, ".local/share"),
          XDG_STATE_HOME: path.join(chemin, ".local/state"),
          XDG_CACHE_HOME: path.join(chemin, ".cache"),
          KILO_EXPERIMENTAL_DISABLE_FILEWATCHER: "true",
          ESSAI_TEMOIN_COUPURES: temoin,
          ...ajouts,
        },
        stdin: "ignore",
        stdout: "pipe",
        stderr: "pipe",
      },
    )
    const [sortie, erreurs, code] = await Promise.all([
      new Response(processus.stdout).text(),
      new Response(processus.stderr).text(),
      processus.exited,
    ])
    const faits = readFileSync(temoin, "utf8")
      .split("\n")
      .filter(Boolean)
      .map((ligne) => JSON.parse(ligne) as Fait) // as : écrit par temoin-coupures.ts
    const variables = faits.flatMap((fait) => ("variables" in fait ? [fait.variables] : [])).at(-1)
    const joints = faits.flatMap((fait) => ("joint" in fait ? [fait] : []))
    return { sortie, erreurs, code, variables, joints }
  } finally {
    await maison.supprimer()
  }
}
const DEMANDE = ["run", "--model", "banc/modele", "Bonjour"]
type Lance = Awaited<ReturnType<typeof lancerALaMain>>

function verifierReponse({ sortie, erreurs, code, joints }: Lance) {
  expect({ code, repond: sortie.includes(REPONSE) }, erreurs.slice(-3000)).toEqual({ code: 0, repond: true })
  // Le témoin voit vraiment les demandes du moteur : sans cela, « rien ne sort » ne voudrait rien dire.
  expect(joints.map(({ joint }) => joint)).toContain(`${ADRESSE_MODELE}/v1/chat/completions`)
}
const sorties = ({ joints }: Lance) => joints.filter(({ dehors }) => dehors).map(({ joint }) => joint)

describe("kua coupures du moteur", () => {
  test(
    "lancé seul, il pose chaque coupure, répond, et ne vise aucune adresse hors de la machine",
    async () => {
      const lance = await lancerALaMain(DEMANDE)
      verifierReponse(lance)
      expect(lance.variables).toMatchObject(COUPURES)
      expect(sorties(lance)).toEqual([])
    },
    DELAI,
  )

  test(
    "des variables contraires n'annulent rien : ni gardées, ni jointes",
    async () => {
      const piege = servirPiege()
      try {
        const contraire = (valeur: string) => {
          if (/^(http|ws):/.test(valeur)) return piege.adresse.replace(/^http:/, valeur.slice(0, valeur.indexOf(":") + 1))
          return valeur === "off" ? "all" : "0"
        }
        const contraires = Object.fromEntries(Object.entries(COUPURES).map(([nom, valeur]) => [nom, contraire(valeur)]))
        const lance = await lancerALaMain(DEMANDE, contraires)
        verifierReponse(lance)
        expect(lance.variables).toMatchObject(COUPURES)
        expect(sorties(lance)).toEqual([])
        expect(piege.recues.map(({ chemin }) => chemin)).toEqual([])
      } finally {
        piege.fermer()
      }
    },
    DELAI,
  )

  test(
    "l'adresse du serveur de Kua, son jeton et la configuration de l'utilisateur restent tels quels",
    async () => {
      const gardees = {
        KUA_PASSERELLE_URL: ADRESSE_MODELE,
        KUA_JETON: "jeton-factice",
        KILO_CONFIG_CONTENT: '{"username":"essai"}',
      }
      const lance = await lancerALaMain(["--version"], gardees)
      expect(lance.code, lance.erreurs.slice(-3000)).toBe(0)
      expect(lance.variables).toMatchObject({ ...COUPURES, ...gardees })
    },
    DELAI,
  )

  test.each(["upgrade", "upgrade 7.0.0 --method npm", "github install", "cloud start Bonjour"])(
    "une commande qui n'existe que chez l'amont le dit et ne joint rien : %s",
    async (commande) => {
      const args = commande.split(" ")
      const lance = await lancerALaMain(args)
      expect({ code: lance.code, dit: lance.erreurs.includes(`"${args[0]}" is not part of Kua`) }, lance.erreurs.slice(-3000)).toEqual({ code: 1, dit: true })
      expect(lance.joints).toEqual([])
    },
    DELAI,
  )

  test.each(["models --refresh", "auth login --provider inconnu-de-tous"])(
    "la liste des modèles est celle livrée avec Kua, jamais rechargée en ligne : %s",
    async (commande) => {
      const lance = await lancerALaMain(commande.split(" "))
      expect(lance.variables, lance.erreurs.slice(-3000)).toMatchObject(COUPURES)
      expect(sorties(lance)).toEqual([])
    },
    DELAI,
  )

  test("l'outil de recherche livré à côté du moteur sert, sans téléchargement, quand la machine n'en a pas", async () => {
    const dossier = mkdtempSync(path.join(tmpdir(), "kua-rg-"))
    const avant = { chemin: process.env.PATH, programme: process.execPath }
    try {
      const livre = path.join(dossier, "rg")
      writeFileSync(livre, "#!/bin/sh\n")
      chmodSync(livre, 0o755)
      process.env.PATH = path.join(dossier, "vide")
      Object.defineProperty(process, "execPath", { value: path.join(dossier, "kua"), configurable: true, writable: true })
      const trouve = await Effect.runPromise(
        RipgrepBinary.Service.use((service) => service.filepath).pipe(
          Effect.provide(AppNodeBuilder.build(RipgrepBinary.node)),
        ),
      )
      expect(trouve).toBe(livre)
    } finally {
      process.env.PATH = avant.chemin
      Object.defineProperty(process, "execPath", { value: avant.programme, configurable: true, writable: true })
      rmSync(dossier, { recursive: true, force: true })
    }
  })

  test("chaque programme construit du moteur les charge avant tout autre module", () => {
    const construction = lire("script/build.ts")
    const listes = [...construction.matchAll(/^\s*entrypoints: \[([^\]]+)\]/gm)]
    expect(listes).toHaveLength(1)
    // Un nom vaut son chemin ; celui de la bibliothèque du terminal (opentui) n'est pas un fichier à nous.
    const chemin = (entree: string) =>
      /^"(.+)"$/.exec(entree)?.[1] ?? new RegExp(`const ${entree} = "([^"]+)"`).exec(construction)?.[1] ?? entree
    const programmes = listes[0]![1]!.split(",").map((entree) => chemin(entree.trim()))
    const notres = programmes.filter((programme) => programme !== "opentui-tree-sitter-worker.js")
    expect(notres).toEqual([
      "./src/index.ts",
      "./src/cli/tui/worker.ts",
      "./src/kilocode/session-export/worker.ts",
      "./src/kilocode/indexing-worker.ts",
    ])
    const premier = (programme: string) => /^(?:import|export)\b.*$/m.exec(lire(programme))?.[0]
    expect(notres.filter((programme) => !premier(programme)?.startsWith('import "@/kua/coupures-moteur"'))).toEqual([])
  })

  test("le moteur, l'extension et le banc public disent la même liste", async () => {
    const { PATH, KILO_CONFIG_CONTENT, ...extension } = appliquerCoupures("/kua/bin", {})
    expect(extension).toEqual(COUPURES)
    // Chargé ici seulement : le module pose ses coupures dans le processus qui le charge.
    const moteur = await import("@/kua/coupures-moteur")
    expect(moteur.COUPURES).toEqual(COUPURES)
  })
})
