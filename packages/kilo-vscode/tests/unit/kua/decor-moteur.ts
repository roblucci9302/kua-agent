// kua_change: décor propre à Kua (M6b, « se déconnecter »), sans essai : le vrai KiloConnectionService et son vrai
// ServerManager, qui lancent un faux moteur (un vrai processus) dont l'essai règle les réponses en cours de route.
import * as fs from "node:fs"
import * as os from "node:os"
import * as path from "node:path"
import * as vscode from "vscode"
import { KiloConnectionService, type ConnectionState } from "../../../src/services/cli-backend/connection-service"
import { fermer } from "./decor-acces"
import type { CoffreDuMac } from "./decor-coffre"

type Regles = {
  /** Le statut de `DELETE /kua/jeton`. */
  oubli: number
  /** `PUT /kua/jeton` ne répond pas encore. */
  retenir: boolean
}
type Demande = { pid: number; methode?: string }

/** Annonce son port, tient le flux d'événements ouvert, note son lancement et ce qui touche au jeton. */
const MOTEUR = `
import { appendFileSync, readFileSync } from "node:fs"
const noter = (suite) => appendFileSync(process.env.ESSAI_JOURNAL, JSON.stringify({ pid: process.pid, ...suite }) + "\\n")
const regles = () => JSON.parse(readFileSync(process.env.ESSAI_REGLES, "utf8"))
noter({})
const connecte = 'data: {"directory":"global","payload":{"id":"evt_1","type":"server.connected","properties":{}}}\\n\\n'
const serveur = Bun.serve({
  hostname: "127.0.0.1",
  port: 0,
  idleTimeout: 0,
  async fetch({ method: methode, url }) {
    const chemin = new URL(url).pathname
    if (chemin === "/global/event") {
      const flux = new ReadableStream({ start: (sortie) => sortie.enqueue(new TextEncoder().encode(connecte)) })
      return new Response(flux, { headers: { "content-type": "text/event-stream" } })
    }
    if (chemin !== "/kua/jeton") return Response.json({})
    noter({ methode })
    while (methode === "PUT" && regles().retenir) await Bun.sleep(20)
    return Response.json(true, { status: methode === "DELETE" ? regles().oubli : 200 })
  },
})
console.log("kua server listening on http://127.0.0.1:" + serveur.port)
`

/** L'environnement et les réglages de l'éditeur, remis à la fin de l'essai. */
function reglerEditeur(env: Record<string, string>) {
  const avant = Object.keys(env).map((nom) => [nom, process.env[nom]] as const)
  Object.assign(process.env, env)
  const { workspaceFolders, getConfiguration } = vscode.workspace
  Object.assign(vscode.workspace, {
    workspaceFolders: undefined,
    getConfiguration: () => ({ get: (_nom: string, defaut?: unknown) => defaut, inspect: () => ({}) }),
  })
  fermer(() => {
    Object.assign(vscode.workspace, { workspaceFolders, getConfiguration })
    for (const [nom, valeur] of avant) {
      if (valeur === undefined) delete process.env[nom]
      else process.env[nom] = valeur
    }
  })
}

/**
 * Le SDK ne lit pas le refus que lui rend son flux d'événements quand on le coupe, et bun en ferait l'échec de l'essai. Ici,
 * un flux coupé finit, simplement. L'effet de ce refus dans l'éditeur n'est pas vérifié.
 */
function finirLesFlux() {
  const vrai = globalThis.fetch
  const essai = async (...demande: Parameters<typeof fetch>) => {
    const reponse = await vrai(...demande)
    if (!reponse.body || reponse.headers.get("content-type") !== "text/event-stream") return reponse
    const lecteur = reponse.body.getReader()
    const flux = new ReadableStream<Uint8Array>({
      async pull(sortie) {
        const lu = await lecteur.read().catch(() => undefined)
        if (lu?.value) sortie.enqueue(lu.value)
        else sortie.close()
      },
      cancel: () => lecteur.cancel().catch(() => {}),
    })
    return new Response(flux, { headers: reponse.headers })
  }
  globalThis.fetch = Object.assign(essai, { preconnect: vrai.preconnect })
  fermer(() => void (globalThis.fetch = vrai))
}

export const vivant = (pid: number) => {
  try {
    process.kill(pid, 0)
    return true
  } catch {
    return false
  }
}

/** Le service d'une fenêtre, dont le moteur n'est pas encore lancé. */
export function serviceReel(coffre: CoffreDuMac, adresse: string) {
  const racine = fs.mkdtempSync(path.join(os.tmpdir(), "kua-retrait-"))
  const fichier = (nom: string) => path.join(racine, nom)
  const regler = (regles: Regles) => fs.writeFileSync(fichier("regles.json"), JSON.stringify(regles))
  regler({ oubli: 200, retenir: false })
  fs.mkdirSync(fichier("bin"))
  fs.writeFileSync(fichier("moteur.mjs"), MOTEUR)
  fs.writeFileSync(fichier("bin/kua"), '#!/bin/sh\nexec bun "$ESSAI_MOTEUR" "$@"\n', { mode: 0o755 })
  fs.writeFileSync(fichier("journal.jsonl"), "")
  const journal = () =>
    fs
      .readFileSync(fichier("journal.jsonl"), "utf8")
      .split("\n")
      .filter(Boolean)
      .map((ligne) => JSON.parse(ligne) as Demande)
  fermer(() => {
    for (const { pid } of journal()) if (vivant(pid)) process.kill(pid, "SIGKILL")
    fs.rmSync(racine, { recursive: true, force: true })
  })
  reglerEditeur({
    KUA_PASSERELLE_URL: adresse,
    ESSAI_MOTEUR: fichier("moteur.mjs"),
    ESSAI_JOURNAL: fichier("journal.jsonl"),
    ESSAI_REGLES: fichier("regles.json"),
  })
  const contexte = {
    extensionPath: racine,
    extensionMode: vscode.ExtensionMode.Production,
    globalStorageUri: { fsPath: fichier("stockage") },
    extension: { packageJSON: { version: "0.0.0" } },
    secrets: coffre.secrets,
  }
  finirLesFlux()
  // as : le double de l'éditeur n'a que ce que lit le service
  const service = new KiloConnectionService(contexte as unknown as vscode.ExtensionContext)
  fermer(() => service.dispose())
  const etats: ConnectionState[] = []
  service.onStateChange((etat) => void etats.push(etat))
  return {
    service,
    etats,
    regler,
    connecter: () => service.connect(racine),
    /** Les moteurs lancés, dans l'ordre. */
    pids: () => journal().flatMap(({ pid, methode }) => (methode === undefined ? [pid] : [])),
    /** Ce que ce moteur a reçu sur le jeton, dans l'ordre. */
    recus: (pid: number | undefined) =>
      journal().flatMap((demande) => (demande.pid === pid && demande.methode ? [demande.methode] : [])),
  }
}
