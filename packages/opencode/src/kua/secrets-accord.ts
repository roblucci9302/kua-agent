// kua_change: module de Kua (« les secrets d'un projet, masqués ») : quels fichiers de secrets l'utilisateur a accepté de
// laisser voir, d'un clic ou par une règle écrite. Un accord vaut pour un fichier, à sa vraie place, pas pour un nom : un
// chemin qui ne mène à aucun fichier, ou qui peut en désigner deux, ne libère rien.
import { realpathSync } from "node:fs"
import path from "node:path"
import type { Permission } from "@/permission"
import { estFichierDeSecrets, nomme } from "./secrets"

/** Un mot tel que le shell le découpe, guillemets compris. */
const MOT = /(?:\\.|"[^"]*"|'[^']*'|[^\s;&|()<>`"'\\])+/g
const nu = (mot: string) => mot.replace(/"([^"]*)"|'([^']*)'|\\(.)/g, "$1$2$3")
/** `--env-file=.env` nomme aussi `.env`. */
const motsDe = (ligne: string) =>
  (ligne.match(MOT) ?? []).map(nu).flatMap((mot) => (mot.includes("=") ? [mot, mot.slice(mot.lastIndexOf("=") + 1)] : [mot]))

const DEPLACEMENT = /(?<![\w./-])(?:cd|pushd|popd|chdir)(?![\w.-])[ \t]*((?:\\.|"[^"]*"|'[^']*'|[^\s;&|()<>`"'\\])*)/g
/** `cd`, `cd -`, `cd ~/a`, `cd "$x"` : on ne sait pas où. */
const INCONNU = /^$|^[-~]|[$*?]/
const LIEUX_MAX = 16

/** Tous les dossiers où cette ligne peut se trouver ; aucun si elle va là où on ne sait pas la suivre. */
function lieuxDe(ligne: string, depart: string): readonly string[] {
  const lieux = new Set([depart])
  for (const [, cible = ""] of ligne.matchAll(DEPLACEMENT)) {
    if (INCONNU.test(nu(cible)) || lieux.size > LIEUX_MAX) return []
    for (const lieu of [...lieux]) lieux.add(path.resolve(lieu, nu(cible)))
  }
  return [...lieux]
}

function vraiChemin(chemin: string) {
  try {
    return [realpathSync.native(chemin)]
  } catch {
    return []
  }
}

/** Ce mot, lu depuis chacun de ces dossiers : le seul fichier qu'il désigne, ou aucun. */
function resoudre(mot: string, lieux: readonly string[]) {
  const trouves = new Set((path.isAbsolute(mot) ? [mot] : lieux.map((lieu) => path.resolve(lieu, mot))).flatMap(vraiChemin))
  return trouves.size === 1 ? [...trouves] : []
}

function nommesPar(ligne: string, lieux: readonly string[]): string[] {
  return motsDe(ligne).flatMap((mot) => {
    const trouves = estFichierDeSecrets(path.basename(mot)) ? resoudre(mot, lieux) : []
    // `sh -c 'cat .env'` : une ligne dans un mot.
    return trouves.length === 0 && /\s/.test(mot) ? nommesPar(mot, lieux) : trouves
  })
}

const JOKER = /[*?]/
/** Sous un joker, une règle nomme un fichier par sa sorte (`*.env`), dans le dossier qu'elle dit, si elle en dit un. */
const couvre = (motif: string, fichier: string, lieux: readonly string[]) =>
  motsDe(motif).some((mot) => {
    if (!JOKER.test(mot) || !nomme(mot, path.basename(fichier))) return false
    const dossier = path.dirname(mot)
    return dossier === "." || JOKER.test(dossier) || resoudre(dossier, lieux).includes(path.dirname(fichier))
  })

interface Accord {
  readonly permission: string
  readonly motifs: readonly string[]
  /** La ligne de commande entière, si l'appel en a une. */
  readonly commande: string | undefined
  /** D'où les motifs, ou la commande, se lisent. */
  readonly depart: string
  readonly clic: boolean
  /** Celles qui ont laissé passer quelque chose. */
  readonly regles: readonly Permission.Rule[]
}

/** Les fichiers, à leur vraie place, dont les valeurs passent pour cet appel. */
export function fichiersAcceptes({ permission, motifs, commande, depart, clic, regles }: Accord): string[] {
  // Un motif de `read` est un chemin entier, espaces compris.
  if (permission === "read") {
    const lus = motifs.filter((motif) => estFichierDeSecrets(path.basename(motif))).flatMap((motif) => resoudre(motif, [depart]))
    return lus.filter(
      (fichier) =>
        clic || regles.some(({ pattern }) => resoudre(pattern, [depart]).includes(fichier) || couvre(pattern, fichier, [depart])),
    )
  }
  const lignes = commande === undefined ? motifs : [commande]
  return lignes.flatMap((ligne) => {
    const lieux = lieuxDe(ligne, depart)
    return nommesPar(ligne, lieux).filter(
      (fichier) =>
        clic || regles.some(({ pattern }) => nommesPar(pattern, lieux).includes(fichier) || couvre(pattern, fichier, lieux)),
    )
  })
}
