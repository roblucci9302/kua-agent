// kua_change: fichier propre à Kua (M12a, « le bac à sable », partie F ; M12c-a, les fichiers personnels ; M12c-2, un site).
// Ce que la carte d'une sortie du bac lit dans la demande, et la fin d'une commande trop longue pour un coup d'œil.
import { displayText } from "../components/chat/permission-dock-utils"
import { normalizeUrls } from "../../../../opencode/src/kilocode/util/url"
import { resolveTemplate } from "../context/language-utils"
import type { PermissionRequest } from "../types/messages"
import { texteKua } from "./textes"

export interface Sortie {
  raison?: string
  dossier?: string
  /** Kua a posé la question de lui-même : la commande joint un serveur git. */
  motif?: "serveur"
  /** La commande reste dans le bac : elle demande seulement à lire les fichiers personnels. */
  fichiers?: true
  /** La commande reste dans le bac : elle demande seulement à joindre ces sites. Vide : une demande mal formée. */
  sites?: string[]
  /** Ce programme survit à Kua, et garde cet accès. */
  persistant?: true
}

const LIGNES_COURTES = 4
const SIGNES_COURTS = 240
const SIGNES_DE_FIN = 160
/** Des blancs d'affilée, ou des lignes vides, servent à pousser une suite hors de la vue. */
const BLANCS = /[^\S\n]{4,}|\s*\n\s*\n\s*/g

type Cle =
  | "titre"
  | "titreFichiers"
  | "titreSites"
  | "avertissement"
  | "avertissementFichiers"
  | "avertissementSites"
  | "site"
  | "motif"
  | "raison"
  | "sansRaison"
  | "description"
  | "dossier"
  | "persistant"
  | "fin"

/** Un texte de cette carte. Il n'existe que chez Kua : le dictionnaire hérité ne connaît pas ces clés. */
export function texteSortie(langue: string, cle: Cle, valeurs?: Record<string, string | number>) {
  return resolveTemplate(texteKua(langue, `kua.sortie.${cle}`) ?? "", valeurs)
}

/** Le titre et l'avertissement de cette carte disent ce que le clic ouvre. */
export function texteDeLaCarte(langue: string, partie: "titre" | "avertissement", { sites, fichiers }: Sortie) {
  return texteSortie(langue, `${partie}${sites ? "Sites" : fichiers ? "Fichiers" : ""}`)
}

function texte(valeur: unknown) {
  return typeof valeur === "string" && valeur.trim() !== "" ? valeur : undefined
}

/** La demande que porte cette carte : sortir du bac, lire les fichiers personnels, ou joindre des sites ; `undefined` pour toute autre. */
export function lireSortie(demande: Pick<PermissionRequest, "toolName" | "args">): Sortie | undefined {
  const args: Record<string, unknown> = demande.args ?? {}
  if (demande.toolName === "bash" && "sitesDemandes" in args) {
    const lue: Record<string, unknown> = { ...(typeof args.sitesDemandes === "object" ? args.sitesDemandes : {}) }
    const sites = (Array.isArray(lue.sites) ? lue.sites : []).flatMap((site) => texte(site) ?? [])
    return { sites, raison: texte(lue.raison), dossier: texte(lue.dossier) }
  }
  if (demande.toolName === "bash" && "fichiersPersonnels" in args) {
    const lue: Record<string, unknown> = { ...(typeof args.fichiersPersonnels === "object" ? args.fichiersPersonnels : {}) }
    const persistant = lue.persistant === true ? { persistant: true as const } : {}
    return { fichiers: true, raison: texte(lue.raison), dossier: texte(lue.dossier), ...persistant }
  }
  if (demande.toolName !== "sandbox_escalation" || !("horsDuBac" in args)) return undefined
  // Mal formée, elle reste une sortie : l'avertissement paraît, sans la raison.
  const lue: Record<string, unknown> = { ...(typeof args.horsDuBac === "object" ? args.horsDuBac : {}) }
  return {
    raison: texte(lue.raison),
    dossier: texte(lue.dossier),
    motif: lue.motif === "serveur" ? lue.motif : undefined,
  }
}

/** Pour une commande qui ne tient pas d'un coup d'œil : son nombre de lignes, et ses derniers signes, tous visibles. */
export function finDeCommande(commande: string): { lignes: number; fin: string } | undefined {
  const lignes = commande.split("\n").length
  if (lignes <= LIGNES_COURTES && commande.length <= SIGNES_COURTS) return undefined
  const serree = normalizeUrls(commande)
    .trimEnd()
    .replace(BLANCS, (blancs) => ` [${blancs.length} × ␣] `)
  // Compté en signes entiers : une coupe au milieu d'un emoji montrerait autre chose.
  return { lignes, fin: displayText([...serree].slice(-SIGNES_DE_FIN).join("")) }
}
