// kua_change: fichier propre à Kua. Refuser un changement sans jamais rien perdre : celui d'une demande, ou d'un seul
// morceau (`refuser`), et « Rétablir le fichier » dans la vue comparée à la base (`retablir`). L'état d'avant est mis de côté
// avant d'écrire, et « Annuler » le remet à l'identique. Au moindre doute, rien n'est écrit. Sans `vscode` : l'éditeur est
// derrière `HoteRefus` (refuser-hote.ts).
import { randomUUID } from "node:crypto"
import * as fs from "node:fs/promises"
import * as os from "node:os"
import * as path from "node:path"
import { contient, racineGit, reel } from "@opencode-ai/core/kua/racine"
import type { GitOps } from "../agent-manager/GitOps"
import { lireCorrectif, sansMorceaux, situer, type Correctif, type Place } from "./morceaux"

export type Quoi = "fichier" | "morceau" | "base"
export type Cas =
  | "fait"
  | "annule"
  | "deja"
  | "change"
  | "ambigu"
  | "present"
  | "ouvert"
  | "occupe"
  | "illisible"
  | "interdit"
  | "echec"
  | "abime"
/** `copie` : le fichier d'avant, mis de côté. */
export type Refus = { ok: boolean; cas: Cas; copie?: string; annuler?: () => Promise<Refus> }

export interface HoteRefus {
  /** Ce fichier est ouvert avec des modifications non enregistrées. */
  ouvert: (chemin: string) => boolean
  /** Le dit à l'utilisateur, avec « Annuler » si c'est fait ; rend la phrase. */
  annoncer: (refus: Refus, quoi: Quoi, fichier: string) => string
  /** Un git qui survit à la page : « Annuler » peut servir une fois la page fermée, et le sien arrêté. */
  git?: Pick<GitOps, "execGit">
  /** Le dossier des copies mises de côté ; sinon le dossier temporaire du système. */
  coffre?: string
}
export type OutilsRefus = { git: Pick<GitOps, "execGit">; hote?: HoteRefus; log?: (...args: unknown[]) => void }

type Changement = { patch?: string; status?: "added" | "deleted" | "modified" }
type Demande = OutilsRefus & { dossier: string; fichier: string }
type Cible = Demande & { racine: string; chemin: string; relatif: string; index: boolean }
/** `octets` absents : pas de fichier. `index` : ce que git a de préparé pour lui. */
type Etat = { octets?: Buffer; mode: number; index: string }

class Interdit extends Error {}
const PREFIXE = "kua-refus-"
const enCours = new Set<string>()
const non = (cas: Cas): Refus => ({ ok: false, cas })

/** Le fichier, dans le projet et sans lien en chemin. Git nomme depuis la racine du dépôt, qui peut être au-dessus. */
function viser(d: Demande, index: boolean): Cible | undefined {
  const segments = d.fichier.split(/[\\/]/)
  if (!d.fichier || path.isAbsolute(d.fichier) || segments.includes("..") || segments.includes(".git")) return undefined
  const projet = reel(d.dossier)
  const racine = racineGit(projet) ?? projet
  const chemin = [racine, projet].map((base) => path.join(base, d.fichier)).find((c) => c !== projet && contient(projet, c))
  if (!chemin) return undefined
  for (let ici = path.dirname(chemin); ici !== path.dirname(ici); ici = path.dirname(ici))
    if (reel(ici) !== ici) return undefined
  const git = d.hote?.git ?? d.git
  return { ...d, git, racine, chemin, relatif: path.relative(racine, chemin).split(path.sep).join("/"), index }
}

async function git(c: Cible, args: string[], stdin?: string): Promise<string> {
  const { code, stdout, stderr } = await c.git.execGit(["--literal-pathspecs", ...args], c.racine, { stdin })
  if (code !== 0) throw new Error(stderr)
  return stdout
}

const absent = (cause: unknown) =>
  cause instanceof Error && "code" in cause && (cause.code === "ENOENT" || cause.code === "ENOTDIR")

async function lireEtat(c: Cible): Promise<Etat> {
  const vu = await fs.lstat(c.chemin).catch((cause: unknown) => {
    if (absent(cause)) return undefined
    throw cause
  })
  if (vu && !vu.isFile()) throw new Interdit()
  const index = c.index ? await git(c, ["ls-files", "--stage", "-z", "--", c.relatif]) : ""
  return vu ? { octets: await fs.readFile(c.chemin), mode: vu.mode & 0o7777, index } : { mode: 0, index }
}

function memes(a: Etat, b: Etat) {
  if (a.mode !== b.mode || a.index !== b.index) return false
  return a.octets && b.octets ? a.octets.equals(b.octets) : a.octets === b.octets
}

/** À côté, puis à la place : une écriture qui échoue laisse l'original intact. */
async function ecrire(chemin: string, octets: Buffer, mode: number) {
  const neuf = path.join(path.dirname(chemin), `.kua-${randomUUID()}`)
  await fs.mkdir(path.dirname(chemin), { recursive: true })
  try {
    await fs.writeFile(neuf, octets, { flag: "wx", mode })
    await fs.chmod(neuf, mode)
    await fs.rename(neuf, chemin)
  } catch (cause) {
    await fs.rm(neuf, { force: true }).catch(() => undefined) // l'erreur qui compte est la première
    throw cause
  }
}

async function remettre(c: Cible, etat: Etat) {
  if (etat.octets) await ecrire(c.chemin, etat.octets, etat.mode)
  else await fs.rm(c.chemin, { force: true })
  if ((await lireEtat(c)).index === etat.index) return
  await git(c, ["update-index", "--force-remove", "--", c.relatif])
  if (etat.index) await git(c, ["update-index", "-z", "--index-info"], etat.index)
}

async function garder(c: Cible, { octets }: Etat): Promise<string | undefined> {
  if (!octets) return undefined
  const copie = path.join(await fs.mkdtemp(path.join(c.hote?.coffre ?? os.tmpdir(), PREFIXE)), path.basename(c.chemin))
  await fs.writeFile(copie, octets, { mode: 0o600 })
  return copie
}

const jeter = async (copie: string | undefined) => {
  if (copie) await fs.rm(path.dirname(copie), { recursive: true, force: true }).catch(() => undefined) // une copie de trop ne gêne pas
}

/** Un seul geste à la fois sur un fichier, et jamais par-dessus ce qui n'est pas enregistré dans l'éditeur. */
async function seul(c: Cible, geste: () => Promise<Refus>): Promise<Refus> {
  if (enCours.has(c.chemin)) return non("occupe")
  enCours.add(c.chemin)
  try {
    return c.hote?.ouvert(c.chemin) ? non("ouvert") : await geste()
  } catch (cause) {
    c.log?.("Refus arrêté avant d'écrire :", cause)
    return non(cause instanceof Interdit ? "interdit" : "echec")
  } finally {
    enCours.delete(c.chemin)
  }
}

/** `faire` change le fichier, ou dit pourquoi il n'y touche pas. Seul git (`retablir`) peut s'arrêter au milieu. */
const avecRetour = (c: Cible, faire: (avant: Etat) => Promise<Cas>) =>
  seul(c, async () => {
    const avant = await lireEtat(c)
    const copie = await garder(c, avant)
    const cas = await faire(avant).catch((cause: unknown): Cas => {
      c.log?.("Refus arrêté :", cause)
      return cause instanceof Interdit ? "interdit" : "echec"
    })
    try {
      const apres = await lireEtat(c)
      if (cas === "fait") return { ok: true, cas, copie, annuler: () => annuler(c, avant, apres, copie) }
      // Nos propres écritures se font d'un coup : si le fichier a changé pendant un échec, c'est l'utilisateur, et on n'y touche pas.
      if (cas === "echec" && c.index && !memes(apres, avant)) await remettre(c, avant)
    } catch (cause) {
      c.log?.("État d'avant non remis :", cause)
      return { ok: false, cas: "abime", copie }
    }
    await jeter(copie)
    return non(cas)
  })

const annuler = (c: Cible, avant: Etat, apres: Etat, copie: string | undefined) =>
  seul(c, async () => {
    if (!memes(await lireEtat(c), apres)) return non("change")
    try {
      await remettre(c, avant)
    } catch (cause) {
      c.log?.("Annulation arrêtée :", cause)
      return { ok: false, cas: "abime", copie }
    }
    await jeter(copie)
    return { ok: true, cas: "annule" }
  })

/** « Rétablir le fichier » : `faire` lit le statut puis rétablit, depuis la racine du dépôt ; `undefined`, statut illisible. */
export async function retablir(
  d: Demande & { faire: (racine: string, relatif: string) => Promise<{ ok: boolean; message: string } | undefined> },
): Promise<Refus> {
  const c = viser(d, true)
  if (!c) return non("interdit")
  return avecRetour(c, async () => {
    const fait = await d.faire(c.racine, c.relatif)
    if (!fait) return "illisible"
    if (!fait.ok) throw new Error(fait.message)
    return "fait"
  })
}

// Un caractère par octet : le fichier et le correctif se comparent sans rien décoder du fichier.
const enOctets = (texte: string) => Buffer.from(texte, "utf8").toString("latin1")
const couper = (texte: string) => texte.match(/[^\n]*\n|[^\n]+$/g) ?? []

/** Git range en LF un fichier qu'il pose en CRLF : son correctif prend alors les fins de ligne du fichier. */
function auxFinsDuFichier(patch: string, texte: string) {
  if (patch.includes("\r\n") || !texte.includes("\r\n") || /(^|[^\r])\n/.test(texte)) return patch
  return patch.replace(/\n(?!\\)/g, "\r\n")
}

/** Refuse ce que `lire` rapporte : tout le fichier, ou le seul morceau dont voici le texte exact. */
export async function refuser(
  d: Demande & {
    morceau?: string
    lire: (racine: string, relatif: string) => Promise<Changement | null | undefined>
  },
): Promise<Refus> {
  const c = viser(d, false)
  if (!c) return non("interdit")
  return avecRetour(c, async (avant) => {
    const { patch = "", status } = (await d.lire(c.racine, c.relatif)) ?? {}
    const vu = lireCorrectif(enOctets(patch))
    // « \uFFFD » : des octets que le moteur n'a pas su lire, donc un correctif qui ne dit pas le vrai contenu.
    if (!patch || !vu || patch.includes("\uFFFD") || /^(Binary files|GIT binary patch)/m.test(vu.entete)) return "illisible"
    if (/ 1[26]0000$/m.test(vu.entete)) return "interdit" // un lien, ou un autre dépôt
    if (d.morceau !== undefined && status !== "modified") return "illisible"
    const texte = avant.octets?.toString("latin1")
    const correctif = lireCorrectif(auxFinsDuFichier(enOctets(patch), texte ?? "")) ?? vu
    if (status === "added") return retirer(c, texte, correctif)
    if (status === "deleted") return recreer(c, texte, correctif)
    if (status !== "modified") return "illisible"
    const rang = d.morceau === undefined ? undefined : vu.morceaux.findIndex((m) => m.texte === enOctets(d.morceau ?? ""))
    return reprendre(c, avant, correctif, rang)
  })
}

async function retirer(c: Cible, texte: string | undefined, { morceaux }: Correctif): Promise<Cas> {
  if (texte === undefined) return "deja"
  if (texte !== morceaux.flatMap((m) => m.apres.lignes).join("")) return "change"
  await fs.rm(c.chemin)
  return "fait"
}

async function recreer(c: Cible, texte: string | undefined, { entete, morceaux }: Correctif): Promise<Cas> {
  const contenu = morceaux.flatMap((m) => m.avant.lignes).join("")
  if (texte !== undefined) return texte === contenu ? "deja" : "present"
  await fs.mkdir(path.dirname(c.chemin), { recursive: true })
  const mode = /^deleted file mode 100755$/m.test(entete) ? 0o755 : 0o644
  try {
    await fs.writeFile(c.chemin, contenu, { encoding: "latin1", flag: "wx", mode })
    return "fait"
  } catch (cause) {
    if (cause instanceof Error && "code" in cause && cause.code === "EEXIST") return "present"
    await fs.rm(c.chemin, { force: true })
    throw cause
  }
}

async function reprendre(c: Cible, avant: Etat, correctif: Correctif, rang: number | undefined): Promise<Cas> {
  if (!avant.octets || rang === -1) return "change"
  const places = situer(couper(avant.octets.toString("latin1")), correctif.morceaux).filter((_, i) => rang === undefined || i === rang)
  const mode = rang === undefined ? modeDavant(correctif.entete, avant.mode) : avant.mode
  if (!places.length && mode === avant.mode) return "illisible"
  if (places.some((p) => p.etat === "change")) return "change"
  const la = places.filter((p) => p.etat === "la")
  const melees = la.some((p, i) => i > 0 && p.ligne < la[i - 1].ligne + la[i - 1].morceau.apres.lignes.length)
  if (melees || places.some((p) => p.etat === "ambigu")) return "ambigu"
  if (!la.length && mode === avant.mode) return "deja"
  const octets = la.length ? await inverser(c, avant.octets, la) : avant.octets
  if (!memes(await lireEtat(c), avant)) return "change"
  await ecrire(c.chemin, octets, mode)
  return "fait"
}

/** Le droit d'exécuter, quand la demande l'a changé. */
function modeDavant(entete: string, mode: number) {
  const lu = /^old mode 100(\d+)\r?\nnew mode 100\d+/m.exec(entete)
  if (!lu) return mode
  return lu[1] === "755" ? mode | 0o111 : mode & ~0o111
}

/**
 * `git apply --reverse`, sur une copie dans un dossier à part : ni l'index ni les noms de l'utilisateur ne comptent, et ses
 * réglages de fins de ligne ne s'appliquent pas. Chaque titre est réécrit avec la place trouvée, que git prend d'abord ;
 * `--unidiff-zero` permet un morceau de fin de fichier après lequel l'utilisateur a écrit.
 */
async function inverser(c: Cible, octets: Buffer, places: Place[]): Promise<Buffer> {
  const atelier = await fs.mkdtemp(path.join(reel(os.tmpdir()), PREFIXE))
  try {
    let decalage = 0
    const corps = places.map(({ morceau, ligne }) => {
      const [avant, apres] = [morceau.avant.lignes.length, morceau.apres.lignes.length]
      const titre = `@@ -${ligne + 1 + decalage},${avant} +${ligne + 1},${apres} @@\n`
      decalage += avant - apres
      return titre + morceau.corps
    })
    const copie = path.join(atelier, "fichier")
    await fs.writeFile(copie, octets)
    const entete = "diff --git a/fichier b/fichier\n--- a/fichier\n+++ b/fichier\n"
    await fs.writeFile(path.join(atelier, "correctif"), entete + corps.join(""), "latin1")
    const reglages = ["core.autocrlf=false", "core.safecrlf=false", "apply.ignoreWhitespace=no", `core.attributesFile=${path.join(atelier, "aucun")}`]
    const args = [...reglages.flatMap((r) => ["-c", r]), "apply", "--reverse", "--unidiff-zero", "--whitespace=nowarn", "correctif"]
    const env = { ...process.env, GIT_CEILING_DIRECTORIES: path.dirname(atelier), GIT_ATTR_NOSYSTEM: "1" }
    const { code, stderr } = await c.git.execGit(args, atelier, { env })
    const sorti = await fs.readFile(copie)
    if (code !== 0 || sorti.equals(octets)) throw new Error(`git apply : ${stderr}`)
    return sorti
  } finally {
    await fs.rm(atelier, { recursive: true, force: true })
  }
}

/** Ce que la page attend. « Déjà refusé » vaut un succès : elle se relit, et ne le montre plus. */
export function rendre(refus: Refus, quoi: Quoi, fichier: string, { hote, log }: Pick<OutilsRefus, "hote" | "log">) {
  if (refus.copie) log?.(`${fichier} : l'état d'avant est mis de côté dans ${refus.copie}`)
  return { ok: refus.ok || refus.cas === "deja", message: hote?.annoncer(refus, quoi, fichier) ?? refus.cas }
}

// Les différences d'une demande ne changent plus : ce qui y est refusé se retient ici, le temps que l'éditeur est ouvert.
const REFUSES = new Map<string, Set<string>>()
const TOUT = ""
const cle = (demande: string, fichier: string) => `${demande}\0${fichier}`

type Vu = Changement & { file?: string; additions: number; deletions: number }

/** Les changements de cette demande, sans ce que l'utilisateur en a refusé. */
export const encoreLa = <V extends Vu>(demande: string, vus: V[]): V[] =>
  vus.flatMap((vu) => {
    const otes = REFUSES.get(cle(demande, vu.file ?? ""))
    if (!otes?.size) return [vu]
    const reste = otes.has(TOUT) ? undefined : sansMorceaux(vu.patch ?? "", otes)
    return reste ? [{ ...vu, ...reste }] : []
  })

export async function refuserDansLaDemande(demande: string, d: Parameters<typeof refuser>[0]) {
  const refus = await refuser(d)
  const { morceau = TOUT, fichier } = d
  const otes = REFUSES.get(cle(demande, fichier)) ?? new Set<string>()
  if (refus.ok || refus.cas === "deja") REFUSES.set(cle(demande, fichier), otes.add(morceau))
  const annule = refus.annuler
  const retour = annule && {
    annuler: async () => {
      const fait = await annule()
      if (fait.ok) otes.delete(morceau)
      return fait
    },
  }
  return rendre({ ...refus, ...retour }, d.morceau === undefined ? "fichier" : "morceau", fichier, d)
}
