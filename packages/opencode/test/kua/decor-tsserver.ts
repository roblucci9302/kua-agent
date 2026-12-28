// kua_change: décor des essais « kua erreurs de code » (M12b-3c) : un faux `tsserver` qui se conduit mal sur demande, et une
// garde qui se dit tenue par un bac alors qu'ici aucun système n'en tient.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs"
import { createRequire } from "node:module"
import path from "node:path"
import type { Profile } from "@kilocode/sandbox"
import { Garde, garder, type Projet } from "@/kua/verificateurs-postes"
import { creerMonde } from "./decor-bac"

/** Dans l'application, l'exécutable de l'éditeur ; ici `node`, qui lit les mêmes options. */
export const NODE = (() => {
  const trouve = Bun.which("node")
  if (!trouve) throw new Error("ces essais demandent node")
  return trouve
})()

/** Le vrai, celui que le dépôt installe. */
export const VRAI = { executable: NODE, script: createRequire(import.meta.url).resolve("typescript/lib/tsserver.js") }

/** Sa conduite, relue à chaque demande. */
export interface Conduite {
  /** Occupé ce temps à chaque demande de types, sans rien entendre d'autre, comme le vrai. */
  attente?: number
  faire?: "mourir" | "se taire" | "bafouiller" | "deborder"
  /** Le nombre de fichiers qu'il dit avoir chargés. */
  fichiers?: number
  /** Ce qu'il dit d'une ligne qui contient « faute ». */
  message?: string
  /** Le numéro d'erreur de cette ligne. */
  code?: number
}

// Une erreur de types par ligne qui contient « faute », une faute d'écriture par ligne qui contient « syntaxe ».
const SOURCE = `
const fs = require("node:fs")
const path = require("node:path")
const noter = (nom, ligne) => fs.appendFileSync(path.join(__dirname, nom), ligne + "\\n")
const textes = new Map()
/** Comme le vrai : un texte lu sur le disque sert encore après la fermeture, sauf si le fichier a été retouché. */
const duDisque = new Map()
const lire = (file) => {
  try { return fs.readFileSync(file, "utf8") } catch { return "" }
}
/** Comme le vrai : ouvrir un fichier charge aussi ceux du même projet, et rien ici ne lui dit quand l'un d'eux change. */
const charger = (dossier) => {
  for (const nom of fs.readdirSync(dossier)) {
    const file = path.join(dossier, nom)
    if (nom.endsWith(".ts") && !textes.has(file) && !duDisque.has(file)) duDisque.set(file, lire(file))
  }
}
const ouvrir = ({ file, fileContent }) => {
  if (fileContent === undefined) {
    if (textes.has(file)) return // déjà ouvert, il garde son texte
    if (!duDisque.has(file)) duDisque.set(file, lire(file))
    return void textes.set(file, duDisque.get(file))
  }
  noter("recus", fileContent)
  if (fileContent !== duDisque.get(file)) duDisque.delete(file)
  textes.set(file, fileContent)
}
noter("departs", process.pid)
fs.writeFileSync(path.join(__dirname, "variables"), JSON.stringify(process.env))
const chercher = (file, mot, code, message) =>
  (textes.get(file) ?? "").split("\\n").flatMap((ligne, rang) =>
    ligne.includes(mot)
      ? [{ start: { line: rang + 1, offset: 1 }, end: { line: rang + 1, offset: 2 }, text: message ?? ligne.trim(), code, category: "error" }]
      : [])
const repondre = ({ command, arguments: args }, conduite) => {
  if (command === "updateOpen") {
    args.openFiles.forEach(ouvrir)
    for (const { file } of args.openFiles) charger(path.dirname(file))
    for (const { fileName } of args.changedFiles) duDisque.delete(fileName)
    for (const file of args.closedFiles) textes.delete(file)
    noter("ouverts", textes.size)
    return true
  }
  if (command === "projectInfo")
    return { configFileName: "tsconfig.json", ...(args.needFileNameList ? { fileNames: Array(conduite.fichiers ?? 1).fill("x.ts") } : {}) }
  if (command === "syntacticDiagnosticsSync") return chercher(args.file, "syntaxe", 1005)
  if (command === "semanticDiagnosticsSync") return chercher(args.file, "faute", conduite.code ?? 2304, conduite.message)
}
require("node:readline").createInterface({ input: process.stdin }).on("line", (ligne) => {
  const demande = JSON.parse(ligne)
  const conduite = JSON.parse(fs.readFileSync(path.join(__dirname, "conduite.json"), "utf8"))
  if (demande.command === "semanticDiagnosticsSync") {
    if (conduite.attente) Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, conduite.attente)
    if (conduite.faire === "mourir") process.exit(3)
    if (conduite.faire === "se taire") return
    if (conduite.faire === "bafouiller") return void process.stdout.write("panne interne\\r\\n\\r\\n{}")
    if (conduite.faire === "deborder") return void process.stdout.write("Content-Length: 900000000\\r\\n\\r\\n")
  }
  const corps = JSON.stringify({ seq: 0, type: "response", request_seq: demande.seq, success: true, body: repondre(demande, conduite) })
  process.stdout.write("Content-Length: " + (Buffer.byteLength(corps) + 1) + "\\r\\n\\r\\n" + corps + "\\n")
}).on("close", () => process.exit(0))
`

/** Pose un faux `tsserver` dans ce dossier. */
export function fauxServeur(ou: string, depart: Conduite = {}) {
  mkdirSync(ou, { recursive: true })
  const script = path.join(ou, "tsserver.js")
  writeFileSync(script, SOURCE)
  const regler = (conduite: Conduite) => writeFileSync(path.join(ou, "conduite.json"), JSON.stringify(conduite))
  regler(depart)
  const trace = (nom: string) => {
    const chemin = path.join(ou, nom)
    return existsSync(chemin) ? readFileSync(chemin, "utf8") : ""
  }
  const lignes = (nom: string) => trace(nom).split("\n").filter(Boolean).map(Number)
  return {
    lieux: { executable: NODE, script },
    regler,
    /** Le numéro de processus de chaque départ. */
    departs: () => lignes("departs"),
    /** Combien de fichiers lui restent ouverts, après chaque ouverture ou fermeture. */
    ouverts: () => lignes("ouverts"),
    /** Tous les textes que le moteur lui a donnés, bout à bout. */
    recus: () => trace("recus"),
    variables: () => JSON.parse(readFileSync(path.join(ou, "variables"), "utf8")) as Record<string, string>, // as : écrit par SOURCE
  }
}

const vraiGarder = garder

/** Une garde qui se dit tenue par un bac, et laisse partir : le vrai bac est prouvé sur Mac (`erreurs-de-code-reel.test.ts`). */
export async function gardeSimulee(projet: Projet): Promise<Garde> {
  const garde = await vraiGarder(projet, { sorte: "bac", bac: {} as Profile }) // as : jamais lu, `preparer` est remplacé
  garde.preparer = (_, demande) => demande
  return garde
}

export async function sceneSimulee(conduite?: Conduite) {
  const { projet, racine } = creerMonde()
  return { projet, garde: await gardeSimulee({ directory: projet }), faux: fauxServeur(path.join(racine, "faux"), conduite) }
}

export function vivant(pid: number | undefined) {
  if (pid === undefined) throw new Error("il n'est jamais parti")
  try {
    process.kill(pid, 0)
    return true
  } catch {
    return false
  }
}

export async function attendre(quoi: string, vrai: () => boolean | Promise<boolean>, delai = 20_000) {
  const limite = Date.now() + delai
  while (!(await vrai())) {
    if (Date.now() > limite) throw new Error(`toujours pas : ${quoi}`)
    await Bun.sleep(20)
  }
}
