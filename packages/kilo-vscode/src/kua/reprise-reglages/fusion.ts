// kua_change: fichier propre à Kua (« reprendre mes réglages »). Ajouter, jamais écraser : ce que Kua a déjà gagne.
import { estObjet, type Laisse, type Objet, type Raccourci, type Themes } from "./types"

/** Ces réglages nomment un thème, qui doit être fourni pour être repris. */
const THEMES: Record<string, keyof Themes> = {
  "workbench.colorTheme": "couleurs",
  "workbench.preferredDarkColorTheme": "couleurs",
  "workbench.preferredLightColorTheme": "couleurs",
  "workbench.preferredHighContrastColorTheme": "couleurs",
  "workbench.preferredHighContrastLightColorTheme": "couleurs",
  "workbench.iconTheme": "icones",
  "workbench.productIconTheme": "produit",
}

const entree = (cle: string, valeur: unknown) => `${JSON.stringify(cle)}: ${JSON.stringify(valeur, null, 4)}`

const sansTheme = (cle: string, valeur: unknown, themes: Themes) => {
  const sorte = Object.hasOwn(THEMES, cle) ? THEMES[cle] : undefined
  return sorte !== undefined && typeof valeur === "string" && !themes[sorte].includes(valeur)
}

export function reglagesAAjouter(source: Objet, kua: Objet, themes: Themes, laisses: Laisse[]): string[] {
  return Object.entries(source).flatMap(([cle, valeur]) => {
    const raison = Object.hasOwn(kua, cle) ? "deja" : sansTheme(cle, valeur, themes) ? "theme" : undefined
    if (!raison) return [entree(cle, valeur)]
    laisses.push({ partie: "reglages", nom: cle, raison })
    return []
  })
}

export function extraitsAAjouter(source: Objet, kua: Objet, laisses: Laisse[]): string[] {
  return Object.entries(source).flatMap(([nom, contenu]) => {
    if (!Object.hasOwn(kua, nom)) return [entree(nom, contenu)]
    laisses.push({ partie: "extraits", nom, raison: "deja" })
    return []
  })
}

const touche = (r: Objet) => [String(r.key ?? "").toLowerCase(), String(r.when ?? "")].join("\n")
const identite = (r: Objet) => JSON.stringify([touche(r), r.command, r.args ?? null])

/** La même touche sert déjà à autre chose dans Kua, ou ce retrait déferait un raccourci posé dans Kua. */
function prise(neuf: Raccourci, existants: Objet[]) {
  const retire = neuf.command.startsWith("-") ? neuf.command.slice(1) : undefined
  return existants.some((ancien) => {
    if (touche(ancien) !== touche(neuf)) return false
    if (retire !== undefined) return ancien.command === retire
    return !String(ancien.command).startsWith("-") && ancien.command !== neuf.command
  })
}

export function raccourcisAAjouter(source: Raccourci[], kua: unknown[], laisses: Laisse[]): string[] {
  const existants = kua.filter(estObjet)
  const connus = new Set(existants.map(identite))
  // Un doublon de la source elle-même tombe sans rien dire.
  const neufs = new Map(source.map((r) => [identite(r), r]))
  return [...neufs].flatMap(([cle, raccourci]) => {
    const raison = connus.has(cle) ? "deja" : prise(raccourci, existants) ? "touche" : undefined
    if (!raison) return [JSON.stringify(raccourci, null, 4)]
    laisses.push({ partie: "raccourcis", nom: raccourci.command, raison })
    return []
  })
}
