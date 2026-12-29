// kua_change: fichier propre à Kua (« reprendre mes réglages »). Écrire sans rien perdre : sauvegarde à côté, écriture
// à côté puis renommage, rien si le fichier a changé ; et annuler, seulement si rien n'a changé depuis.
import * as fs from "node:fs"
import * as path from "node:path"
import { lireFichier } from "./lecture"
import type { Changement } from "./types"

export interface Ecrit extends Changement {
  copie?: string
}

/** Le contenu présent : `null` si absent, `undefined` s'il ne peut pas être comparé. */
function present(chemin: string) {
  const lecture = lireFichier(chemin)
  if (lecture.etat === "absent") return null
  return lecture.etat === "lu" ? lecture.texte : undefined
}

/** Écrit à côté puis renomme, sauf si le fichier n'est plus `attendu`. */
function remplacer(chemin: string, attendu: string | null, contenu: string): boolean {
  const provisoire = `${chemin}.kua-tmp-${process.pid}`
  const mode = attendu === null ? undefined : fs.statSync(chemin).mode
  try {
    fs.writeFileSync(provisoire, contenu, { mode })
    if (present(chemin) !== attendu) return false
    fs.renameSync(provisoire, chemin)
    return true
  } finally {
    fs.rmSync(provisoire, { force: true })
  }
}

function sauvegarder(chemin: string, quand: Date) {
  const base = `${chemin}.avant-reprise-${quand.toISOString().replace(/[:.]/g, "-")}`
  let copie = base
  for (let rang = 2; fs.existsSync(copie); rang++) copie = `${base}-${rang}`
  fs.copyFileSync(chemin, copie, fs.constants.COPYFILE_EXCL)
  return copie
}

/** `undefined` : le fichier a changé depuis sa lecture, il est laissé tel quel. */
export function ecrire(changement: Changement, quand = new Date()): Ecrit | undefined {
  const { chemin, lu, nouveau } = changement
  if (present(chemin) !== lu) return undefined
  fs.mkdirSync(path.dirname(chemin), { recursive: true })
  const copie = lu === null ? undefined : sauvegarder(chemin, quand)
  return remplacer(chemin, lu, nouveau) ? { ...changement, copie } : undefined
}

function remettre({ chemin, lu, nouveau }: Ecrit): boolean {
  if (present(chemin) !== nouveau) return false
  if (lu !== null) return remplacer(chemin, nouveau, lu)
  fs.unlinkSync(chemin)
  return true
}

/** Remet chaque fichier resté tel que la reprise l'a écrit ; `changes` : ceux qui sont laissés. */
export function annuler(ecrits: Ecrit[]) {
  const changes = ecrits.flatMap((ecrit) => {
    try {
      return remettre(ecrit) ? [] : [ecrit.chemin]
    } catch {
      return [ecrit.chemin]
    }
  })
  return { changes }
}
