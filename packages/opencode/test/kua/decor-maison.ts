// kua_change: décor des essais du vrai bac de macOS : de vrais programmes de cette machine, clonés dans un faux dossier
// personnel, comme les y rangent nvm, Rust ou Bun.
import { execFileSync } from "node:child_process"
import { mkdirSync, realpathSync, writeFileSync } from "node:fs"
import path from "node:path"
import type { Monde } from "./decor-bac"

/** Le PATH d'un Mac neuf. */
export const SYSTEME = "/usr/bin:/bin:/usr/sbin:/sbin"
/** Celui de la machine, avant qu'un essai ne le change. */
const PATH = process.env.PATH ?? ""

/** Le vrai programme de cette machine. */
export function trouver(nom: string) {
  const trouve = Bun.which(nom, { PATH })
  if (!trouve) throw new Error(`pas pu vérifier : ${nom} manque sur cette machine`)
  return realpathSync(trouve)
}

/** Une copie qui ne prend aucune place : le disque d'un Mac partage le contenu. */
export function cloner(source: string, monde: Monde, place: string) {
  const cible = path.join(monde.maison, place)
  mkdirSync(path.dirname(cible), { recursive: true })
  execFileSync("/bin/cp", ["-Rc", source, cible])
  return cible
}

export const clonerNode = (monde: Monde, place: string) =>
  cloner(path.dirname(path.dirname(trouver("node"))), monde, place)

export function poser(racine: string, fichiers: Record<string, string>) {
  for (const [nom, contenu] of Object.entries(fichiers)) {
    mkdirSync(path.dirname(path.join(racine, nom)), { recursive: true })
    writeFileSync(path.join(racine, nom), contenu, { mode: 0o755 })
  }
}
