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

const MODIFICATEUR = /^(ctrl|shift|alt|meta|cmd|win)[+-]/

/** `Shift+Cmd+K` et `cmd+shift+k` sont la même touche : modificateurs rangés, `cmd` et `win` lus comme `meta`. */
function accord(texte: string) {
  const modificateurs: string[] = []
  let reste = texte
  for (let un = MODIFICATEUR.exec(reste); un; un = MODIFICATEUR.exec(reste)) {
    modificateurs.push(un[1] === "cmd" || un[1] === "win" ? "meta" : un[1]!)
    reste = reste.slice(un[0].length)
  }
  return [...modificateurs.sort(), reste].join("+")
}

const suite = (r: Objet) =>
  String(r.key ?? "")
    .toLowerCase()
    .trim()
    .split(/\s+/)
    .map(accord)
const identite = (r: Objet) => JSON.stringify([suite(r), String(r.when ?? ""), r.command, r.args ?? null])

const action = (r: Objet) => JSON.stringify([r.command, r.args ?? null])

/** La même suite de touches, ou le début de l'une : la plus courte empêcherait l'autre. */
function seGenent(a: string[], b: string[]) {
  const [courte, longue] = a.length <= b.length ? [a, b] : [b, a]
  return courte.every((touche, n) => touche === longue[n])
}

/** Le dernier raccourci écrit l'emporte, quelle que soit sa condition : une touche que Kua règle déjà n'est pas reprise. */
function prise(neuf: Raccourci, existants: Objet[]) {
  const touches = suite(neuf)
  const inverse = neuf.command.startsWith("-") ? neuf.command.slice(1) : `-${neuf.command}`
  return existants.some((ancien) => {
    // Sans touche, un retrait vaut pour toutes celles de la commande.
    if (neuf.key !== undefined && !seGenent(suite(ancien), touches)) return false
    if (ancien.command === inverse) return true
    const poses = !neuf.command.startsWith("-") && !String(ancien.command).startsWith("-")
    return poses && action(ancien) !== action(neuf)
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
