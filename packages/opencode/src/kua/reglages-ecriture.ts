// kua_change: module de Kua. Réécrire un fichier de réglages de l'utilisateur : le seul contrôle, avant toute réécriture, et la
// seule façon d'écrire. Un fichier que le moteur écarte n'est jamais réécrit : ce serait enregistrer par-dessus ce que
// l'utilisateur doit encore corriger, ou lever une interdiction qu'il y a mise.
import { constants } from "node:fs"
import fs from "node:fs/promises"
import path from "node:path"
import { FSUtil } from "@opencode-ai/core/fs-util"
import { Global } from "@opencode-ai/core/global"
import { detourne } from "@opencode-ai/core/kua/projet"
import { dossierDuProjet } from "@opencode-ai/core/kua/racine"
import { ConfigV1 } from "@opencode-ai/core/v1/config/config"
import { ConfigParse } from "@/config/parse"
import { ConfigV2Compat } from "@/config/v2-compat"
import { ConfigVariable } from "@/config/variable"
import { ProviderModels } from "@/kilocode/config/provider-models"
import { Filesystem } from "@/util/filesystem"
import { origine } from "./autorisations-reglages"
import { blanc, etat, gardee, queDesCommentaires, refuse, rienAPerdre } from "./reglages-illisibles"

/** Échoue, avec la raison, si le moteur écarte ce fichier de l'utilisateur. Un fichier absent peut s'écrire. */
export async function exigerSain(fichier: string) {
  const ou = etat(fichier)
  if (ou === "absent") return
  if (ou === "ferme") throw refuse(fichier, "this file cannot be read")
  const text = (await fs.readFile(fichier, "utf8")).replace(/^\uFEFF/, "")
  if (blanc(text)) {
    if (rienAPerdre(await gardee(fichier))) return
    throw refuse(fichier, "this file is empty; delete it or write {} in it to start over")
  }
  if (queDesCommentaires(text)) return
  // Comme `loadConfig` (config/config.ts), sans rien en garder ni rien en dire.
  const complet = await ConfigVariable.substitute({ text, type: "path", path: fichier, trusted: true, absente: () => {} })
  const { config } = ProviderModels.sanitize(ConfigParse.jsonc(complet, fichier), fichier)
  ConfigParse.schema(ConfigV1.Info, ConfigV2Compat.lower(config, fichier).value, fichier)
}

export const sain = (fichier: string) =>
  exigerSain(fichier).then(
    () => true,
    () => false,
  )

/** Les dossiers où un projet range ses réglages. */
const RANGEMENTS = [".kilo", ".kilocode", ".opencode"]

/** Le vrai chemin d'un fichier, qu'il existe ou non. */
async function vraiChemin(fichier: string): Promise<string> {
  const parent = path.dirname(fichier)
  return fs.realpath(fichier).catch(async () => (parent === fichier ? fichier : path.join(await vraiChemin(parent), path.basename(fichier))))
}

const duProjet = (fichier: string) => origine(fichier) === "projet" || detourne(path.dirname(fichier))

/**
 * Où s'écrit un fichier de projet : dans ce projet, et nulle part ailleurs, que le lien soit le fichier ou son dossier. Sinon
 * échoue : le suivre changerait un fichier d'ailleurs, le remplacer recopierait dans le projet ce qu'il vise, clés comprises.
 */
async function placeDansLeProjet(fichier: string) {
  const vrai = await vraiChemin(fichier)
  const dossier = path.dirname(fichier)
  const ouvert = RANGEMENTS.includes(path.basename(dossier)) ? path.dirname(dossier) : dossier
  const [ici, ...autour] = dossierDuProjet(ouvert).dossiers
  // Le dossier personnel peut être un dépôt : il n'est pas pour autant le projet reçu dedans.
  const maison = await vraiChemin(Global.Path.home)
  const siens = [ici, ...autour.filter((un) => !FSUtil.contains(un, maison))]
  const entree = await fs.lstat(fichier).catch(() => undefined)
  const rompu = entree?.isSymbolicLink() && vrai === path.join(await vraiChemin(dossier), path.basename(fichier))
  if (!rompu && origine(vrai) === "projet" && siens.some((un) => un !== undefined && FSUtil.contains(un, vrai))) return vrai
  throw refuse(fichier, "this project file is a link that leaves the project; edit the file it points to")
}

/**
 * Ce fichier peut-il recevoir un réglage du projet ouvert dans `dossier` ? Hors de git, la recherche remonte jusqu'aux
 * réglages de l'utilisateur : y écrire « pour ce projet » vaudrait pour tous les autres.
 */
export const recoitDuProjet = (dossier: string, fichier: string) =>
  duProjet(fichier) || FSUtil.contains(dossier, fichier)

/** Pour qui réécrit des fichiers de toute origine : ceux d'un projet ont leurs propres règles. */
export async function exigerSienSain(fichier: string) {
  await (duProjet(fichier) ? placeDansLeProjet : exigerSain)(fichier)
}

/** Le texte où écrire un réglage : un fichier vide, ou réduit à des commentaires, gagne un objet où le mettre. */
export function aCompleter(texte: string) {
  if (blanc(texte)) return "{}"
  return queDesCommentaires(texte) ? `${texte.trimEnd()}\n{}\n` : texte
}

/** L'état d'un fichier à remplacer. Échoue s'il est protégé en écriture : un renommage passerait outre. */
async function modifiable(fichier: string) {
  const avant = await fs.stat(fichier).catch(() => undefined)
  if (avant) await fs.access(fichier, constants.W_OK)
  return avant
}

/** Remplace le fichier d'un coup : personne ne le lit à moitié écrit. Un lien reste un lien, les droits restent les mêmes. */
export async function ecrire(fichier: string, texte: string) {
  const cible = await fs.realpath(fichier).catch(() => fichier)
  const avant = await modifiable(cible)
  const droits = avant ? avant.mode & 0o777 : 0o600
  await Filesystem.write(cible, texte, droits)
  // Le masque du système a pu en retirer.
  if (((await fs.stat(cible)).mode & 0o777) !== droits) await fs.chmod(cible, droits)
}

/** Pour qui réécrit des fichiers de toute origine. */
export async function ecrireSien(fichier: string, texte: string) {
  if (!duProjet(fichier)) return ecrire(fichier, texte)
  const cible = await placeDansLeProjet(fichier)
  const avant = await modifiable(cible)
  await Filesystem.write(cible, texte, avant && avant.mode & 0o777)
}
