// kua_change: fichier propre à Kua. Refuser un changement sans jamais rien perdre : celui d'une demande, ou d'un seul
// morceau (`refuser`), et « Rétablir le fichier » dans la vue comparée à la base (`retablir`). Une seule règle : l'état voulu
// se calcule à part, puis `remplacer` le pose si le fichier n'a pas bougé depuis la première lecture. Git n'écrit jamais
// lui-même dans le fichier. L'état d'avant est mis de côté, et « Annuler » le remet à l'identique, par le même chemin.
// Sans `vscode` : l'éditeur est derrière `HoteRefus` (refuser-hote.ts).
import { randomUUID } from "node:crypto"
import { lstatSync } from "node:fs"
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
/** `copie` : le dossier où l'état d'avant est mis de côté ; il y reste tant qu'« Annuler » n'a pas réussi. */
export type Refus = { ok: boolean; cas: Cas; copie?: string; annuler?: () => Promise<Refus> }

type Git = Pick<GitOps, "execGit" | "execGitBuffer">

export interface HoteRefus {
  /** Ce fichier est ouvert avec des modifications non enregistrées. */
  ouvert: (chemin: string) => boolean
  /** Le dit à l'utilisateur, avec « Annuler » si c'est fait ; rend la phrase. */
  annoncer: (refus: Refus, quoi: Quoi, fichier: string) => string
  /** Un git qui survit à la page : « Annuler » peut servir une fois la page fermée, et le sien arrêté. */
  git?: Git
  /** Le dossier des copies mises de côté ; sinon le dossier temporaire du système. */
  coffre?: string
}
export type OutilsRefus = { git: Git; hote?: HoteRefus; log?: (...args: unknown[]) => void }

type Changement = { patch?: string; status?: "added" | "deleted" | "modified" }
type Demande = OutilsRefus & { dossier: string; fichier: string }
type Cible = Demande & { depot: boolean; neuf: boolean; racine: string; chemin: string; relatif: string; index: boolean }
/** `octets` absents : pas de fichier. `index` : ce que git a de préparé pour lui, comme `ls-files --stage -z` le dit. */
type Etat = { octets?: Buffer; mode: number; index: string }

/** Il n'y a pas à écrire, et voici pourquoi. */
class Arret extends Error {
  constructor(readonly cas: Cas) {
    super(cas)
  }
}
const PREFIXE = "kua-refus-"
const ABSENT: Etat = { mode: 0, index: "" }
const enCours = new Set<string>()
const non = (cas: Cas): Refus => ({ ok: false, cas })

const existe = (chemin: string) => lstatSync(chemin, { throwIfNoEntry: false }) !== undefined

/** Le fichier, dans le projet et sans lien en chemin. Git nomme depuis la racine du dépôt, qui peut être au-dessus. */
function viser(d: Demande, index: boolean): Cible | Cas {
  const segments = d.fichier.split(/[\\/]/)
  if (!d.fichier || path.isAbsolute(d.fichier) || segments.includes("..") || segments.includes(".git")) return "interdit"
  const projet = reel(d.dossier)
  const depot = racineGit(projet)
  const racine = depot ?? projet
  // Un fichier neuf est nommé depuis le dossier ouvert : « x.py » peut alors en désigner deux, et Kua ne devine pas.
  const [auSommet, dedans] = [path.join(racine, d.fichier), path.join(projet, d.fichier)]
  const neuf = dedans !== auSommet && existe(dedans)
  if (neuf && existe(auSommet)) return "illisible"
  const chemin = neuf ? dedans : auSommet
  if (chemin === projet || !contient(projet, chemin)) return "interdit"
  // Par la nature de chaque dossier, pas par son nom : le disque peut écrire un accent autrement que git.
  for (let ici = path.dirname(chemin); ici !== projet && ici !== path.dirname(ici); ici = path.dirname(ici))
    if (lstatSync(ici, { throwIfNoEntry: false })?.isSymbolicLink()) return "interdit"
  const relatif = path.relative(racine, chemin).split(path.sep).join("/")
  return { ...d, git: d.hote?.git ?? d.git, depot: !!depot, neuf, racine, chemin, relatif, index }
}

// Les noms passent tels quels : sur Mac, git recompose sinon les accents de ses arguments, et ne trouve plus le fichier.
const NOMS_TELS_QUELS = ["-c", "core.precomposeunicode=false", "--literal-pathspecs"]

async function git(c: Cible, args: string[], stdin?: string): Promise<string> {
  const { code, stdout, stderr } = await c.git.execGit([...NOMS_TELS_QUELS, ...args], c.racine, { stdin })
  if (code !== 0) throw new Error(stderr)
  return stdout
}

const absent = (cause: unknown) =>
  cause instanceof Error && "code" in cause && (cause.code === "ENOENT" || cause.code === "ENOTDIR")

const lireIndex = async (c: Cible) => (c.index ? git(c, ["ls-files", "--stage", "-z", "--", c.relatif]) : "")

async function lireEtat(c: Cible): Promise<Etat> {
  const vu = await fs.lstat(c.chemin).catch((cause: unknown) => {
    if (absent(cause)) return undefined
    throw cause
  })
  if (vu && !vu.isFile()) throw new Arret("interdit")
  // Un disque qui ignore la casse rend « LIRE.md » pour « Lire.md » : c'est un autre fichier.
  if (vu && reel(c.chemin).normalize("NFC") !== c.chemin.normalize("NFC")) throw new Arret("present")
  const index = await lireIndex(c)
  return vu ? { octets: await fs.readFile(c.chemin), mode: vu.mode & 0o7777, index } : { ...ABSENT, index }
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

/** Seulement si la place est encore libre. */
async function creer(chemin: string, octets: Buffer, mode: number): Promise<Cas> {
  await fs.mkdir(path.dirname(chemin), { recursive: true })
  const neuf = await fs.open(chemin, "wx", mode).catch((cause: unknown) => {
    if (cause instanceof Error && "code" in cause && cause.code === "EEXIST") return undefined
    throw cause
  })
  if (!neuf) return "present"
  try {
    await neuf.writeFile(octets)
    await neuf.chmod(mode)
    return "fait"
  } catch (cause) {
    await fs.rm(chemin, { force: true }).catch(() => undefined) // l'erreur qui compte est la première
    throw cause
  } finally {
    await neuf.close()
  }
}

/** En une seule commande : tout passe, ou rien. */
async function changerIndex(c: Cible, de: string, vers: string) {
  if (de === vers) return
  const longueur = /[0-9a-f]{40,}/.exec(de + vers)?.[0].length ?? 0
  const retrait = de ? `0 ${"0".repeat(longueur)}\t${c.relatif}\0` : ""
  await git(c, ["update-index", "--add", "-z", "--index-info"], retrait + vers)
}

/** Le dernier geste : le fichier est relu juste avant, et rien n'est écrit s'il a bougé ou s'il est ouvert et modifié. */
async function poser(c: Cible, vu: Etat, vers: Etat): Promise<Cas> {
  if (!memes(await lireEtat(c), vu)) return "change"
  if (c.hote?.ouvert(c.chemin)) return "ouvert"
  if (vers.octets && !vu.octets) return creer(c.chemin, vers.octets, vers.mode)
  if (vers.octets) await ecrire(c.chemin, vers.octets, vers.mode)
  else if (vu.octets) await fs.rm(c.chemin)
  return "fait"
}

/** L'index d'abord, le fichier ensuite : si le fichier n'a pas pu être posé, l'index revient, et rien n'a changé. */
async function remplacer(c: Cible, de: Etat, vers: Etat): Promise<Cas> {
  if (!memes(await lireEtat(c), de)) return "change"
  await changerIndex(c, de.index, vers.index)
  // Sauf si l'utilisateur vient d'y préparer autre chose.
  const rendreIndex = async () => {
    if ((await lireIndex(c)) === vers.index) await changerIndex(c, vers.index, de.index)
  }
  const cas = await poser(c, { ...de, index: vers.index }, vers).catch(async (cause: unknown) => {
    await rendreIndex()
    throw cause
  })
  if (cas !== "fait") await rendreIndex()
  return cas
}

/** Le fichier, et ce que git en avait de préparé quand cela va changer : cela peut n'exister nulle part ailleurs. */
async function garder(c: Cible, avant: Etat, neuf: Etat): Promise<string | undefined> {
  const prepare = avant.index === neuf.index ? undefined : /^\d{6} ([0-9a-f]+) 0\t/.exec(avant.index)?.[1]
  if (!avant.octets && !prepare) return undefined
  const copie = await fs.mkdtemp(path.join(c.hote?.coffre ?? os.tmpdir(), PREFIXE))
  const nom = path.basename(c.chemin)
  try {
    if (avant.octets) await fs.writeFile(path.join(copie, nom), avant.octets, { mode: 0o600 })
    if (prepare) await fs.writeFile(path.join(copie, `git-${nom}`), await contenuPose(c, prepare), { mode: 0o600 })
    return copie
  } catch (cause) {
    await jeter(copie)
    throw cause
  }
}

const jeter = async (copie: string | undefined) => {
  if (copie) await fs.rm(copie, { recursive: true, force: true }).catch(() => undefined) // une copie de trop ne gêne pas
}

/** Cet objet de git, tel que git le poserait à la place du fichier : fins de ligne, encodage et filtres du projet compris. */
async function contenuPose(c: Cible, objet: string): Promise<Buffer> {
  const args = [...NOMS_TELS_QUELS, "cat-file", "--filters", `--path=${c.relatif}`, objet]
  const { code, stdout, stderr } = await c.git.execGitBuffer(args, c.racine)
  if (code !== 0) throw new Error(stderr)
  return stdout
}

/** Un seul geste à la fois sur un fichier, et jamais par-dessus ce qui n'est pas enregistré dans l'éditeur. */
async function seul(c: Cible, geste: () => Promise<Refus>): Promise<Refus> {
  if (enCours.has(c.chemin)) return non("occupe")
  enCours.add(c.chemin)
  try {
    return c.hote?.ouvert(c.chemin) ? non("ouvert") : await geste()
  } catch (cause) {
    c.log?.("Refus arrêté avant d'écrire :", cause)
    return non(cause instanceof Arret ? cause.cas : "echec")
  } finally {
    enCours.delete(c.chemin)
  }
}

/** `calculer` dit l'état voulu, ou pourquoi il n'y en a pas ; il n'écrit rien dans le projet. */
const avecRetour = (c: Cible, calculer: (avant: Etat) => Promise<Cas | Etat>) =>
  seul(c, async () => {
    const avant = await lireEtat(c)
    const neuf = await calculer(avant)
    if (typeof neuf === "string") return non(neuf)
    const copie = await garder(c, avant, neuf)
    const cas = await remplacer(c, avant, neuf).catch(async (cause: unknown) => {
      await jeter(copie)
      throw cause
    })
    if (cas === "fait") return { ok: true, cas, copie, annuler: () => annuler(c, avant, neuf, copie) }
    await jeter(copie)
    return non(cas)
  })

const annuler = (c: Cible, avant: Etat, neuf: Etat, copie: string | undefined) =>
  seul(c, async () => {
    const cas = await remplacer(c, neuf, avant)
    if (cas !== "fait") return { ok: false, cas, copie }
    await jeter(copie)
    return { ok: true, cas: "annule" }
  })

/** Les droits d'un fichier neuf, comme git les donnerait. */
const droitsNeufs = (executable: boolean) => (executable ? 0o777 : 0o666) & ~process.umask()
const droits = (mode: number, executable: boolean) => (executable ? mode | 0o111 : mode & ~0o111)

type Entree = { executable: boolean; objet: string; index: string }

/** Ce que ce commit a pour ce fichier ; `index` : comme `ls-files --stage -z` le dirait. */
async function dansLeCommit(c: Cible, commit: string, nom = c.relatif): Promise<Entree | undefined> {
  const lu = await git(c, ["ls-tree", "-z", commit, "--", nom])
  if (!lu) return undefined
  const [, mode, sorte, objet] = /^(\d{6}) (\w+) ([0-9a-f]+)\t/.exec(lu) ?? []
  if (sorte !== "blob" || !objet || !mode?.startsWith("100")) throw new Arret("interdit") // un lien, un dossier ou un autre dépôt
  return { executable: mode === "100755", objet, index: `${mode} ${objet} 0\t${c.relatif}\0` }
}

/** « Rétablir le fichier » : tel qu'il était au départ de la branche, ou absent s'il n'y était pas. Seul le commit le dit. */
export async function retablir(d: Demande & { base: string }): Promise<Refus> {
  const c = viser(d, true)
  if (typeof c === "string") return non(c)
  return avecRetour(c, async (avant) => {
    const depart = (await git(c, ["merge-base", "HEAD", d.base])).trim()
    // Ce nom est aussi celui d'un fichier supprimé, au sommet du dépôt.
    if (c.neuf && (await dansLeCommit(c, depart, d.fichier))) return "illisible"
    const entree = await dansLeCommit(c, depart)
    if (!entree) return memes(avant, ABSENT) ? "deja" : ABSENT
    const { executable, objet } = entree
    const neuf = {
      octets: await contenuPose(c, objet),
      mode: avant.octets ? droits(avant.mode, executable) : droitsNeufs(executable),
      // Un fichier absent de l'index paraîtrait encore supprimé, ou nouveau.
      index: ((await dansLeCommit(c, "HEAD")) ?? entree).index,
    }
    return memes(neuf, avant) ? "deja" : neuf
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
  if (typeof c === "string") return non(c)
  return avecRetour(c, async (avant) => {
    const { patch = "", status } = (await d.lire(c.racine, c.relatif)) ?? {}
    const vu = lireCorrectif(enOctets(patch))
    // « \uFFFD » : des octets que le moteur n'a pas su lire, donc un correctif qui ne dit pas le vrai contenu.
    if (!patch || !vu || patch.includes("\uFFFD") || /^(Binary files|GIT binary patch)/m.test(vu.entete)) return "illisible"
    if (/ 1[26]0000$/m.test(vu.entete)) return "interdit" // un lien, ou un autre dépôt
    if (d.morceau !== undefined && status !== "modified") return "illisible"
    const texte = avant.octets?.toString("latin1")
    const correctif = lireCorrectif(auxFinsDuFichier(enOctets(patch), texte ?? "")) ?? vu
    if (status === "added") return retirer(texte, correctif)
    if (status === "deleted") return recreer(c, texte, correctif)
    if (status !== "modified") return "illisible"
    const rang = d.morceau === undefined ? undefined : vu.morceaux.findIndex((m) => m.texte === enOctets(d.morceau ?? ""))
    return reprendre(c, avant, correctif, rang)
  })
}

function retirer(texte: string | undefined, { morceaux }: Correctif): Cas | Etat {
  if (texte === undefined) return "deja"
  return texte === morceaux.flatMap((m) => m.apres.lignes).join("") ? ABSENT : "change"
}

/** Le correctif porte le contenu que git range : dans un dépôt, il repasse par git pour redevenir celui du disque. */
async function recreer(c: Cible, texte: string | undefined, { entete, morceaux }: Correctif): Promise<Cas | Etat> {
  const range = Buffer.from(morceaux.flatMap((m) => m.avant.lignes).join(""), "latin1")
  const octets = c.depot
    ? await contenuPose(c, (await git(c, ["hash-object", "-w", "--stdin"], range.toString("utf8"))).trim())
    : range
  if (texte !== undefined) return texte === octets.toString("latin1") ? "deja" : "present"
  return { octets, mode: droitsNeufs(/^deleted file mode 100755$/m.test(entete)), index: "" }
}

async function reprendre(c: Cible, avant: Etat, correctif: Correctif, rang: number | undefined): Promise<Cas | Etat> {
  if (!avant.octets || rang === -1) return "change"
  const places = situer(couper(avant.octets.toString("latin1")), correctif.morceaux).filter((_, i) => rang === undefined || i === rang)
  const mode = rang === undefined ? modeDavant(correctif.entete, avant.mode) : avant.mode
  if (!places.length && mode === avant.mode) return "illisible"
  if (places.some((p) => p.etat === "change")) return "change"
  const la = places.filter((p) => p.etat === "la")
  const melees = la.some((p, i) => i > 0 && p.ligne < la[i - 1].ligne + la[i - 1].morceau.apres.lignes.length)
  if (melees || places.some((p) => p.etat === "ambigu")) return "ambigu"
  if (!la.length && mode === avant.mode) return "deja"
  return { octets: la.length ? await inverser(c, avant.octets, la) : avant.octets, mode, index: "" }
}

/** Le droit d'exécuter, quand la demande l'a changé. */
function modeDavant(entete: string, mode: number) {
  const lu = /^old mode 100(\d+)\r?\nnew mode 100\d+/m.exec(entete)
  if (!lu) return mode
  return droits(mode, lu[1] === "755")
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
