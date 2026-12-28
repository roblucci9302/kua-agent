// kua_change: décor de Kua, pour kua-refuser-*.test.ts : de vrais dépôts jetables, le vrai git, et le correctif d'une demande
// tel que le moteur le garde (`git diff --unified=3`, `core.autocrlf=false`).
import { execFileSync } from "node:child_process"
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs"
import * as os from "node:os"
import * as path from "node:path"
import { GitOps } from "../../../src/agent-manager/GitOps"
import type { HoteRefus, Refus } from "../../../src/kua/refuser"

const dossiers: string[] = []
const outils: GitOps[] = []

export function dossierNeuf(): string {
  const dossier = realpathSync.native(mkdtempSync(path.join(os.tmpdir(), "kua-essai-refus-")))
  dossiers.push(dossier)
  return dossier
}

export function ranger(): void {
  for (const git of outils.splice(0)) git.dispose()
  for (const dossier of dossiers.splice(0)) rmSync(dossier, { recursive: true, force: true })
}

export function vraiGit(): GitOps {
  const git = new GitOps({ log: () => undefined })
  outils.push(git)
  return git
}

/** Un git absent de la machine. */
export function gitAbsent(): GitOps {
  const git = new GitOps({ log: () => undefined, binary: path.join(os.tmpdir(), "kua-aucun-git") })
  outils.push(git)
  return git
}

export const lancer = (dossier: string, ...args: string[]) =>
  execFileSync("git", ["-c", "core.autocrlf=false", "-c", "core.quotepath=false", ...args], { cwd: dossier, encoding: "utf8" })

export function ecrire(dossier: string, fichier: string, contenu: string | Buffer): string {
  const chemin = path.join(dossier, fichier)
  mkdirSync(path.dirname(chemin), { recursive: true })
  writeFileSync(chemin, contenu)
  return chemin
}

export const lire = (dossier: string, fichier: string) => {
  const chemin = path.join(dossier, fichier)
  return existsSync(chemin) ? readFileSync(chemin, "utf8") : undefined
}

/** Un dépôt dont ces fichiers sont validés sur `main`, avec `base` au même endroit. */
export function depot(fichiers: Record<string, string>): string {
  const dossier = dossierNeuf()
  lancer(dossier, "init", "-q", "-b", "main")
  lancer(dossier, "config", "user.email", "essai@example.invalid")
  lancer(dossier, "config", "user.name", "Essai")
  lancer(dossier, "config", "commit.gpgsign", "false")
  for (const [fichier, contenu] of Object.entries(fichiers)) ecrire(dossier, fichier, contenu)
  lancer(dossier, "add", "-A")
  lancer(dossier, "commit", "-q", "--allow-empty", "-m", "départ")
  lancer(dossier, "branch", "base")
  return dossier
}

/** Ce que le moteur garde d'une demande qui a fait passer ce fichier de `avant` à `apres`. */
export function changement(file: string, avant: string | undefined, apres: string | undefined) {
  const dossier = depot(avant === undefined ? {} : { [file]: avant })
  if (apres === undefined) rmSync(path.join(dossier, file))
  else ecrire(dossier, file, apres)
  lancer(dossier, "add", "-A")
  const patch = lancer(dossier, "diff", "--cached", "--no-color", "--no-ext-diff", "--no-renames", "--unified=3", "HEAD", "--", file)
  const status = avant === undefined ? ("added" as const) : apres === undefined ? ("deleted" as const) : ("modified" as const)
  return { file, patch, status, additions: 1, deletions: 1 }
}

/** Les morceaux d'un correctif, tels que la page les renvoie. */
export const morceauxDe = (patch: string) =>
  patch
    .replace(/\n$/, "")
    .split(/\n(?=@@ )/)
    .slice(1)

export function hote(plus: Partial<HoteRefus> = {}) {
  const annonces: { refus: Refus; quoi: string; fichier: string }[] = []
  const lui: HoteRefus = {
    ouvert: () => false,
    annoncer: (refus, quoi, fichier) => {
      annonces.push({ refus, quoi, fichier })
      return refus.cas
    },
    ...plus,
  }
  return { lui, annonces }
}

/** Rien de Kua ne traîne dans le dossier de l'utilisateur. */
export const restes = (dossier: string) => readdirSync(dossier).filter((nom) => nom.startsWith(".kua-"))
