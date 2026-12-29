// Couture : le lanceur, lancé comme processus sous Node 22 devant le faux modèle du banc (python3) ;
// une vraie requête HTTP sur 127.0.0.1. Aucun vrai modèle.
import { afterEach, describe, expect, test } from "bun:test"
import { spawn } from "node:child_process"
import type { ChildProcess } from "node:child_process"
import fs from "node:fs/promises"
import http from "node:http"
import os from "node:os"
import path from "node:path"
import { fileURLToPath } from "node:url"
import { TABLE } from "../prix.ts"
import { JETON, TEMOIN, empreinteDe } from "./outils.ts"

const ICI = path.dirname(fileURLToPath(import.meta.url))
const LANCEUR = path.join(ICI, "..", "lancer.ts")
const FAUX_MODELE = path.join(ICI, "..", "..", "observer", "faux_modele.py")
/** Le même que dans faux_modele.py : quatre morceaux, un toutes les 1,5 s. */
const PAUSE_LENTE_MS = 1500
const MORCEAUX_LENTS = 4
const CLE = "cle-de-demonstration-du-serveur"
const DELAI_ESSAI_MS = 60_000
const ATTENTE_DEPART_MS = 20_000
const GROS_CORPS_OCTETS = 30 * 1024 * 1024

const processus: ChildProcess[] = []
const dossiers: string[] = []

afterEach(async () => {
  for (const lance of processus.splice(0)) lance.kill("SIGKILL")
  await Promise.all(dossiers.splice(0).map((dossier) => fs.rm(dossier, { recursive: true, force: true })))
})

/** Lance un programme et attend, sur sa sortie, la ligne qui annonce son port. */
async function lancer(commande: string, argumentsLances: string[], environnement: Record<string, string>) {
  const lance = spawn(commande, argumentsLances, {
    env: { PATH: process.env.PATH ?? "", ...environnement },
    stdio: ["ignore", "pipe", "pipe"],
  })
  processus.push(lance)
  const sortie = { texte: "" }
  const port = await new Promise<number>((resoudre, rejeter) => {
    const delai = setTimeout(() => rejeter(new Error(`aucun port annoncé : ${sortie.texte}`)), ATTENTE_DEPART_MS)
    const lire = (morceau: Buffer) => {
      sortie.texte += morceau.toString()
      const annonce = /127\.0\.0\.1:(\d+)/.exec(sortie.texte)
      if (annonce) resoudre(Number(annonce[1]))
    }
    lance.stdout.on("data", lire)
    lance.stderr.on("data", lire)
    lance.on("exit", (code) => rejeter(new Error(`arrêté avant d'écouter (${code}) : ${sortie.texte}`)))
    lance.on("error", rejeter)
    lance.on("close", () => clearTimeout(delai))
  })
  return { port, sortie, lance }
}

async function lancerEnsemble() {
  const dossier = await fs.mkdtemp(path.join(os.tmpdir(), "kua-passerelle-"))
  dossiers.push(dossier)
  const journal = path.join(dossier, "journal.jsonl")
  const fichierPort = path.join(dossier, "port")
  const faux = await lancer(
    "python3",
    ["-I", FAUX_MODELE, "--dossier", dossier, "--journal", journal, "--fichier-port", fichierPort, "--usage-sur-demande"],
    {},
  )
  const passerelle = await lancer("node", [LANCEUR], {
    KUA_PASSERELLE_PORT: "0",
    KUA_PASSERELLE_JETONS: JSON.stringify([{ empreinte: await empreinteDe(JETON), compte: "essai" }]),
    KUA_CLE_QWEN: CLE,
    KUA_AMONT_QWEN: `http://127.0.0.1:${faux.port}/v1`,
  })
  const lireJournal = async () => (await fs.readFile(journal, "utf8").catch(() => "")).trim().split("\n").filter(Boolean)
  return { ...passerelle, lireJournal }
}

type Envoi = { statut: number; entetes: http.IncomingHttpHeaders; texte: string; arrivees: number[] }

type Maniere = {
  /** Le client part après ce nombre de contenus. */
  quitterApres?: number
  /** Corps envoyé sans annoncer sa taille. */
  morcele?: boolean
}

/** POST par node:http : on note l'instant d'arrivée de chaque morceau. */
function envoyer(port: number, jeton: string, texte: string, { quitterApres, morcele }: Maniere = {}): Promise<Envoi> {
  const modele = TABLE.find((candidat) => candidat.fournisseur === "qwen")?.id ?? "modele-absent"
  const corps = JSON.stringify({ model: modele, stream: true, messages: [{ role: "user", content: texte }] })
  return new Promise((resoudre, rejeter) => {
    const requete = http.request(
      {
        host: "127.0.0.1",
        port,
        method: "POST",
        path: "/v1/qwen/chat/completions",
        headers: {
          authorization: `Bearer ${jeton}`,
          "content-type": "application/json",
          ...(morcele ? { "transfer-encoding": "chunked" } : {}),
        },
      },
      (reponse) => {
        const envoi: Envoi = { statut: reponse.statusCode ?? 0, entetes: reponse.headers, texte: "", arrivees: [] }
        reponse.on("data", (morceau: Buffer) => {
          envoi.texte += morceau.toString()
          if (morceau.toString().includes('"content": "')) envoi.arrivees.push(Date.now())
          if (envoi.arrivees.length === quitterApres) {
            requete.destroy()
            resoudre(envoi)
          }
        })
        // Un refus peut arriver avant la fin de l'envoi : on laisse partir le reste avant de rendre la main.
        reponse.on("end", () => (requete.writableFinished ? resoudre(envoi) : requete.on("finish", () => resoudre(envoi))))
        reponse.on("error", rejeter)
      },
    )
    requete.on("error", rejeter)
    requete.end(corps)
  })
}

async function attendre(condition: () => boolean): Promise<void> {
  for (let essai = 0; essai < 100 && !condition(); essai += 1) await new Promise((resoudre) => setTimeout(resoudre, 50))
}

describe("passerelle bout en bout", () => {
  test(
    "une demande complète traverse le serveur lancé et revient morceau par morceau",
    async () => {
      const { port, sortie, lireJournal } = await lancerEnsemble()
      const envoi = await envoyer(port, JETON, `kua-scenario:lent ${TEMOIN}`)
      expect(envoi.statut).toBe(200)
      expect(envoi.entetes["content-type"]).toBe("text/event-stream")
      expect(envoi.texte).toContain("[DONE]")
      expect(envoi.texte).toContain('"usage"')
      // Le premier contenu est vide (rôle) ; les quatre suivants arrivent chacun après sa pause.
      expect(envoi.arrivees.length).toBe(MORCEAUX_LENTS + 1)
      for (let rang = 1; rang < envoi.arrivees.length; rang += 1)
        expect(envoi.arrivees[rang]! - envoi.arrivees[rang - 1]!).toBeGreaterThan(PAUSE_LENTE_MS / 2)

      const [ligne] = await lireJournal()
      const recu = JSON.parse(ligne ?? "{}") as { autorisation?: string; corps?: { stream_options?: unknown } }
      expect(recu.autorisation).toBe(await empreinteDe(`Bearer ${CLE}`))
      expect(recu.corps?.stream_options).toEqual({ include_usage: true })
      expect(ligne ?? "").not.toContain(JETON)

      await attendre(() => sortie.texte.includes('"fin"'))
      expect(sortie.texte).toContain('"entree":10,')
      expect(sortie.texte).toContain('"sortie":5')
      for (const secret of [JETON, CLE, TEMOIN]) expect(sortie.texte).not.toContain(secret)
    },
    DELAI_ESSAI_MS,
  )

  test(
    "jeton inconnu : 401 sans appel ; client parti en plein flux : le serveur note la coupure et reste debout",
    async () => {
      const { port, sortie, lireJournal } = await lancerEnsemble()
      const refus = await envoyer(port, "jeton-inconnu", "a")
      expect(refus.statut).toBe(401)
      expect(refus.entetes["x-kua-erreur"]).toBe("kua_session")
      expect(await lireJournal()).toEqual([])
      await envoyer(port, JETON, "kua-scenario:lent", { quitterApres: 2 })
      await attendre(() => sortie.texte.includes('"interrompue":true'))
      expect(sortie.texte).toContain('"interrompue":true')
      expect(sortie.texte).toContain('"clientParti":true')
      expect((await envoyer(port, JETON, "kua-scenario:texte")).statut).toBe(200)
    },
    DELAI_ESSAI_MS,
  )

  test(
    "demande trop grosse ou jeton inconnu avec un gros corps : le client lit le refus, pas une coupure",
    async () => {
      const { port } = await lancerEnsemble()
      const gros = "a".repeat(GROS_CORPS_OCTETS)
      for (const morcele of [false, true]) {
        expect((await envoyer(port, JETON, gros, { morcele })).statut).toBe(413)
        expect((await envoyer(port, "jeton-inconnu", gros, { morcele })).statut).toBe(401)
      }
    },
    DELAI_ESSAI_MS,
  )

  test(
    "configuration invalide : le lanceur refuse de démarrer, sans citer la valeur",
    async () => {
      const code = await new Promise<{ code: number | null; texte: string }>((resoudre) => {
        const lance = spawn("node", [LANCEUR], {
          env: { PATH: process.env.PATH ?? "", KUA_PASSERELLE_PORT: "valeur-fautive" },
          stdio: ["ignore", "pipe", "pipe"],
        })
        processus.push(lance)
        let texte = ""
        lance.stdout.on("data", (morceau: Buffer) => (texte += morceau.toString()))
        lance.stderr.on("data", (morceau: Buffer) => (texte += morceau.toString()))
        lance.on("close", (sorti) => resoudre({ code: sorti, texte }))
        setTimeout(() => lance.kill(), ATTENTE_DEPART_MS / 4).unref()
      })
      expect(code.code).toBe(1)
      expect(code.texte).toContain("KUA_PASSERELLE_PORT")
      expect(code.texte).not.toContain("valeur-fautive")
    },
    DELAI_ESSAI_MS,
  )
})
