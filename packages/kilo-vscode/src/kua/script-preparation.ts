// kua_change: fichier propre à Kua (M12b-2 bis). Le script de préparation d'un projet ne part jamais sans l'accord de
// l'utilisateur. Il est lu une seule fois, avant la question, et c'est ce contenu qui part : un script changé ou apparu
// entre-temps ne part pas. Sans accord, la copie de travail et la conversation se créent sans lui.
import { constants } from "node:fs"
import * as fs from "node:fs/promises"
import * as path from "node:path"
import type { SetupScriptInfo } from "../agent-manager/SetupScriptService"
import type { AgentManagerOutMessage } from "../agent-manager/types"
import { nommer } from "./projet"

/** Au-delà, `sh` ne reçoit plus le contenu d'un seul tenant (128 Ko par argument sous Linux). */
const TAILLE_MAX_KO = 100
const TAILLE_MAX = TAILLE_MAX_KO * 1024

export interface QuestionDeScript {
  message: string
  detail: string
  lancer: string
  sans: string
}

/** Ce qu'il faut pour demander : la fenêtre, les textes, un avertissement. */
export interface HoteDeScript {
  /** Vrai seulement si l'utilisateur a choisi `lancer`. */
  accordScript(question: QuestionDeScript): Promise<boolean>
  texteKua(cle: string, valeurs?: Record<string, string | number>): string
  notify(sorte: "warning", message: string): void
}

/** Les copies demandées d'un coup : une réponse vaut pour toutes, tant que le script lu est le même. */
export interface LotDeScripts {
  readonly copies: number
  readonly reponses: Map<string, Promise<boolean>>
  readonly avertis: Set<string>
}

export function lotDeScripts(copies: number): LotDeScripts {
  return { copies, reponses: new Map(), avertis: new Set() }
}

export interface ScriptALancer extends SetupScriptInfo {
  /** Le contenu accordé. Absent sous Windows, où le fichier lui-même est lancé, après `verifier`. */
  contenu?: string
  /** Échoue si le fichier n'est plus celui qui a été accordé. */
  verifier?: () => Promise<void>
}

export interface SourceDeScript {
  hasScript(): boolean
  resolveScript(): ScriptALancer | undefined
}

export interface DemandeDeScript {
  /** Absente : personne à qui demander, donc rien ne part. */
  question?: HoteDeScript
  lot?: LotDeScripts
  projectId?: string
  branch?: string
  worktreeId?: string
  log(message: string): void
  post(message: AgentManagerOutMessage): void
}

type Raison = "fichier" | "taille" | "encodage" | "lecture"
interface Lecture {
  reel: string
  octets: Buffer
}
interface Lu extends Lecture {
  etat: "lu"
  info: SetupScriptInfo
  /** Où se trouve vraiment le fichier, si ce n'est pas là où il est écrit. */
  emplacement?: string
  contenu?: string
}
export type ScriptLu = { etat: "absent" } | { etat: "inutilisable"; raison: Raison } | Lu

/** Lit un fichier ordinaire, et rien d'autre : ni dossier, ni tube, ni périphérique, qui pourraient bloquer. */
async function lire(chemin: string): Promise<Lecture | { raison: Raison }> {
  const reel = await fs.realpath(chemin)
  if (!(await fs.lstat(reel)).isFile()) return { raison: "fichier" }
  // Remplacé depuis ? Ne pas attendre un tube, ne pas suivre un lien. Windows n'a pas ces deux drapeaux.
  const fichier = await fs.open(reel, constants.O_RDONLY | constants.O_NONBLOCK | constants.O_NOFOLLOW)
  try {
    if (!(await fichier.stat()).isFile()) return { raison: "fichier" }
    const octets = Buffer.alloc(TAILLE_MAX + 1)
    let lus = 0
    while (lus < octets.length) {
      const { bytesRead } = await fichier.read(octets, lus, octets.length - lus, lus)
      if (bytesRead === 0) break
      lus += bytesRead
    }
    if (lus > TAILLE_MAX) return { raison: "taille" }
    return { reel, octets: octets.subarray(0, lus) }
  } finally {
    await fichier.close()
  }
}

/** Le texte exact du script, ou undefined : un argument de commande n'est que de l'UTF-8 sans octet nul. */
function decoder(octets: Buffer): string | undefined {
  if (octets.includes(0)) return undefined
  try {
    return new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(octets)
  } catch {
    return undefined
  }
}

async function situer(chemin: string, reel: string): Promise<string | undefined> {
  const projet = path.dirname(path.dirname(chemin))
  const relatif = path.relative(await fs.realpath(projet), reel)
  if (relatif === path.relative(projet, chemin)) return undefined
  const dehors = path.isAbsolute(relatif) || relatif.split(path.sep)[0] === ".."
  return barres(dehors ? reel : relatif)
}

const barres = (chemin: string) => chemin.split(path.sep).join("/")

/** Lit le script du projet, une fois pour toutes. N'échoue jamais : la copie de travail se crée dans tous les cas. */
export async function lireScript(source: SourceDeScript | undefined): Promise<ScriptLu> {
  try {
    const info = source?.resolveScript()
    if (!info) return { etat: "absent" }
    const lu = await lire(info.path)
    if ("raison" in lu) return { etat: "inutilisable", raison: lu.raison }
    const contenu = info.kind === "posix" ? decoder(lu.octets) : undefined
    if (info.kind === "posix" && contenu === undefined) return { etat: "inutilisable", raison: "encodage" }
    return { etat: "lu", info, ...lu, contenu, emplacement: await situer(info.path, lu.reel) }
  } catch {
    return { etat: "inutilisable", raison: "lecture" }
  }
}

function composer(hote: HoteDeScript, script: Lu, copie: string, copies: number): QuestionDeScript {
  const t = hote.texteKua.bind(hote)
  const nom = (valeur: string) => nommer([valeur], t("kua.script.inhabituel"))
  const chemin = path.relative(path.dirname(path.dirname(script.info.path)), script.info.path)
  const dossier = nom(path.basename(copie))
  const lignes = [
    t("kua.script.nom", { nom: nom(barres(chemin)) }),
    ...(script.emplacement === undefined ? [] : [t("kua.script.emplacement", { chemin: nom(script.emplacement) })]),
    copies > 1 ? t("kua.script.copies", { nombre: copies, copie: dossier }) : t("kua.script.copie", { copie: dossier }),
  ]
  return {
    message: t("kua.script.question"),
    detail: [t("kua.script.risque"), lignes.join("\n"), t("kua.script.sansLui")].join("\n\n"),
    lancer: t("kua.script.lancer"),
    sans: t("kua.script.sans"),
  }
}

/** Pose la question. Tout ce qui n'est pas un oui franc est un non : fenêtre fermée, réponse inconnue, erreur. */
async function poser(hote: HoteDeScript, script: Lu, copie: string, copies: number, log: (message: string) => void) {
  try {
    return (await hote.accordScript(composer(hote, script, copie, copies))) === true
  } catch (erreur) {
    const detail = erreur instanceof Error ? erreur.message : String(erreur)
    log(`Question sur le script de préparation impossible : ${detail}`)
    return false
  }
}

function source(hote: HoteDeScript, script: Lu): SourceDeScript {
  const verifier = async () => {
    const relu = await lire(script.info.path).catch(() => undefined)
    if (relu && "octets" in relu && relu.reel === script.reel && relu.octets.equals(script.octets)) return
    throw new Error(hote.texteKua("kua.script.change"))
  }
  const accorde: ScriptALancer =
    script.contenu === undefined ? { ...script.info, verifier } : { ...script.info, contenu: script.contenu }
  return { hasScript: () => true, resolveScript: () => accorde }
}

/** Le script accordé, à passer tel quel au lanceur ; undefined si rien ne doit partir. */
export async function accorder(
  script: ScriptLu,
  demande: DemandeDeScript,
  copie: string,
): Promise<SourceDeScript | undefined> {
  if (script.etat === "absent") return undefined
  const { question: hote, lot = lotDeScripts(1), projectId, branch, worktreeId } = demande
  if (!hote) {
    demande.log("Script de préparation non lancé : personne à qui demander l'accord")
    return undefined
  }
  if (script.etat === "inutilisable") {
    demande.log(`Script de préparation non lancé : ${script.raison}`)
    if (lot.avertis.has(script.raison)) return undefined
    lot.avertis.add(script.raison)
    const raison = hote.texteKua(`kua.script.${script.raison}`, { taille: TAILLE_MAX_KO })
    hote.notify("warning", hote.texteKua("kua.script.inutilisable", { raison }))
    return undefined
  }
  const annoncer = (cle: string) =>
    demande.post({
      type: "agentManager.worktreeSetup",
      projectId,
      status: "creating",
      message: hote.texteKua(cle),
      branch,
      worktreeId,
    })
  annoncer("kua.script.attente")
  // La réponse vaut pour ce fichier et ce contenu ; deux copies préparées en même temps partagent la même question.
  const cle = JSON.stringify([script.info.path, script.reel, script.octets.toString("base64")])
  const reponse = lot.reponses.get(cle) ?? poser(hote, script, copie, lot.copies, demande.log)
  lot.reponses.set(cle, reponse)
  if (await reponse) return source(hote, script)
  annoncer("kua.script.suite")
  return undefined
}

/** Recolle les morceaux, puis devient `sh -c <contenu> <chemin>` : le script garde son `$0`, et n'est pas relu. */
const RECOLLER = 'IFS=; exec sh -c -- "$*" "$0"'

/**
 * La commande qui joue le contenu accordé. L'éditeur remplace `${file}` et ses semblables dans les arguments d'une
 * tâche : le contenu est coupé entre `$` et `{`, pour qu'aucun argument n'en porte et que rien n'y soit changé.
 */
export function commandeAccordee(script: ScriptALancer): { command: string; args: string[] } | undefined {
  if (script.contenu === undefined) return undefined
  return { command: "sh", args: ["-c", RECOLLER, script.path, ...script.contenu.split(/(?<=\$)(?=\{)/)] }
}
