// kua_change: module de Kua (M12b-3a) : à qui est le texte d'une commande « / ».
//
// Le texte d'une commande peut porter des lignes « !`…` » que le moteur lance aussitôt. Leur sort dépend de qui l'a écrit :
// l'utilisateur, ou le projet ouvert. Le moteur empile toutes ses sources de commandes en une seule liste ; l'origine s'y
// perd. Ici, on note dans le même ordre, nom par nom, le texte que l'utilisateur a fourni. Tout le reste est du projet : un
// texte posé ou changé plus tard par un greffon, une place inconnue, et un fichier rangé à une place de l'utilisateur mais
// qui mène dans le projet par un lien.
import path from "node:path"
import { Flag } from "@opencode-ai/core/flag/flag"
import { FSUtil } from "@opencode-ai/core/fs-util"
import { Global } from "@opencode-ai/core/global"
import { deConfiance } from "@opencode-ai/core/kua/projet"
import { dossierDuProjet, parcours, reel } from "@opencode-ai/core/kua/racine"
import type { Info } from "@/config/config"
import type { KilocodeMarkdown } from "@/kilocode/config/markdown"
import { origine } from "./autorisations-reglages"
import { concerne, contexte } from "./bac-defaut"

type Commandes = NonNullable<Info["command"]>

/** Les fichiers que Kilo réunit sous le nom du dossier de réglages de l'utilisateur (`loadGlobal`, `config.ts`). */
const REGLAGES = ["config.json", "kilo.json", "kilo.jsonc", "opencode.json", "opencode.jsonc", "config"]

/** Les places fixes de l'utilisateur, commandes et compétences, là où elles sont vraiment si aucune n'est un lien. */
function places() {
  const { config, home } = Global.Path
  return [config, ...[".kilo", ".kilocode", ".agents", ".claude"].map((nom) => path.join(home, nom))].map((place) => {
    const depuis = FSUtil.contains(home, place) ? home : path.dirname(place)
    return path.join(reel(depuis), path.relative(depuis, place))
  })
}

/**
 * Pour un fichier rangé à une place de l'utilisateur : le dossier du projet où il mène, ou `undefined` s'il est bien à lui.
 * Seul juge pour les commandes, les compétences et les anciens `workflows`.
 *
 * Chaque lien suivi compte, pas seulement l'arrivée : un lien du projet en chemin, et c'est le projet qui choisit le texte.
 * Un chemin qui ne se suit pas jusqu'au bout est du projet. Son dossier personnel, ouvert comme projet, ne retire pas à
 * l'utilisateur ses propres places ; un dossier ouvert rangé dans l'une d'elles est le projet.
 */
export function versLeProjet(directory: string) {
  const [siennes, { dossiers, situer }] = [places(), dossierDuProjet(directory)]
  const juger = (etape: string) => {
    const place = siennes.find((une) => FSUtil.contains(une, etape))
    if (place === undefined) return situer(etape)
    return dossiers.find((ouvert) => ouvert !== place && FSUtil.contains(place, ouvert) && FSUtil.contains(ouvert, etape))
  }
  return (fichier: string) => {
    // Ce qui mène au dossier personnel lui-même n'est au choix d'aucun projet.
    const { home } = Global.Path
    const suivi = parcours(fichier, FSUtil.contains(home, fichier) ? home : undefined)
    if (suivi === undefined) return path.dirname(path.resolve(fichier))
    // L'arrivée d'abord : dans le projet, le texte se lit encore. Atteint par un lien du projet, il est hors de sa portée.
    for (const etape of [suivi.arrivee, ...suivi.liens]) {
      const mene = juger(etape)
      if (mene !== undefined) return mene
    }
    return undefined
  }
}

/** Dans l'application : un fichier qui mène dans le projet se lit comme le projet, sans `{env:…}` ni fichier d'ailleurs. */
export function lectureDuProjet(mene: ReturnType<typeof versLeProjet>, fichier: string): KilocodeMarkdown.Options | undefined {
  const root = concerne(contexte()) ? mene(fichier) : undefined
  if (root === undefined) return undefined
  const portee = { root, source: fichier }
  return { trusted: false, fileScope: portee, sourceScope: portee }
}

/** Suit la lecture des commandes, source par source, dans l'ordre où le moteur les empile. */
export function suivre(directory: string) {
  const siens = new Map<string, string>()
  const mene = versLeProjet(directory)
  const noter = (nom: string, texte: string | undefined, sien: boolean) => {
    if (texte === undefined) return
    if (sien) siens.set(nom, texte)
    else siens.delete(nom)
  }

  return {
    /** Les anciens `workflows`, chacun avec le fichier qui l'a fourni. */
    workflows(commandes: Commandes, fichiers: Readonly<Record<string, { path: string; source: "global" | "project" }>>) {
      for (const [nom, { template }] of Object.entries(commandes)) {
        const fichier = Object.hasOwn(fichiers, nom) ? fichiers[nom] : undefined
        // Son dossier personnel ouvert comme projet : la même place y est lue deux fois.
        const place = fichier && (fichier.source === "global" || deConfiance(path.dirname(path.dirname(fichier.path))))
        noter(nom, template, !!fichier && !!place && mene(fichier.path) === undefined)
      }
    },

    /** Une source de réglages : un fichier, ou le nom que le moteur lui donne. */
    reglages(source: string, commandes: Commandes | undefined) {
      if (!commandes) return
      const fichiers =
        source === Global.Path.config
          ? REGLAGES.map((nom) => path.join(source, nom))
          : path.isAbsolute(source) || source === Flag.KILO_CONFIG
            ? [path.resolve(source)]
            : []
      const sien = origine(source) === "utilisateur" && fichiers.every((fichier) => mene(fichier) === undefined)
      for (const [nom, { template }] of Object.entries(commandes)) noter(nom, template, sien)
    },

    /** Les fichiers Markdown d'un dossier de réglages. */
    markdown(dossier: string) {
      const place = deConfiance(dossier)
      return {
        lecture: (fichier: string) => (place ? lectureDuProjet(mene, fichier) : undefined),
        noter: (nom: string, texte: string, fichier: string) => noter(nom, texte, place && mene(fichier) === undefined),
      }
    },

    /** Le texte de chaque commande de l'utilisateur. */
    finir: (): Readonly<Record<string, string>> => Object.fromEntries(siens),
  }
}

export type Suivi = ReturnType<ReturnType<typeof suivre>["markdown"]>

/** Chaque commande des réglages, avec son origine. Un texte qui n'est pas celui noté ici n'est pas de l'utilisateur. */
export function marquer({ command, commandes_siennes: siennes = {} }: Info) {
  return Object.entries(command ?? {}).map(([nom, commande]) => {
    const sienne = Object.hasOwn(siennes, nom) && siennes[nom] === commande.template
    return [nom, { ...commande, du_projet: !sienne }] as const
  })
}
