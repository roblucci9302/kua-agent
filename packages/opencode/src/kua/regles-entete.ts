// kua_change: module de Kua : l'en-tête d'une règle au format de Cursor, et la comparaison de ses motifs. Pur, sans
// bibliothèque YAML : les vrais fichiers écrivent `globs: *.ts,*.tsx` sans guillemets, ce qui n'est pas du YAML.
// Seules trois clés sont lues : `alwaysApply`, `globs`, `description`.

export type Sorte = "toujours" | "motifs" | "decrite" | "manuelle"

export interface Regle {
  readonly sorte: Sorte
  readonly motifs: readonly string[]
  readonly description: string
  /** Le texte sans l'en-tête. */
  readonly corps: string
}

interface Champ {
  readonly valeur: string
  /** Les lignes en retrait ou en liste qui suivent la clé. */
  readonly suite: string[]
}

const BORNE = "---"
const CLE = /^([A-Za-z_][\w-]*)\s*:(.*)$/
const SUITE = /^(\s|-(\s|$))/
const OUVRE = "{["
const FERME = "}]"

const manuelle = (corps: string): Regle => ({ sorte: "manuelle", motifs: [], description: "", corps: corps.trim() })

const sansGuillemets = (texte: string) => texte.trim().replace(/^(["'])(.*)\1$/, "$2")

/** `undefined` : une ligne que ce lecteur ne comprend pas, l'en-tête est cassé. */
function lireChamps(lignes: readonly string[]) {
  const champs = new Map<string, Champ>()
  let courant: Champ | undefined
  for (const ligne of lignes) {
    if (!ligne.trim() || ligne.startsWith("#")) continue
    if (SUITE.test(ligne)) {
      if (!courant) return undefined
      courant.suite.push(ligne.trim())
      continue
    }
    const trouve = CLE.exec(ligne)
    if (!trouve) return undefined
    courant = { valeur: (trouve[2] ?? "").trim(), suite: [] }
    champs.set(trouve[1] ?? "", courant)
  }
  return champs
}

/** Coupe aux virgules, sauf dans des accolades, des crochets ou des guillemets. */
function separer(texte: string) {
  const morceaux: string[] = []
  let courant = ""
  let profondeur = 0
  let guillemet = ""
  for (const signe of texte) {
    if (guillemet) guillemet = signe === guillemet ? "" : guillemet
    else if (signe === '"' || signe === "'") guillemet = signe
    else if (OUVRE.includes(signe)) profondeur += 1
    else if (FERME.includes(signe)) profondeur -= 1
    if (signe !== "," || profondeur > 0 || guillemet) {
      courant += signe
      continue
    }
    morceaux.push(courant)
    courant = ""
  }
  return [...morceaux, courant]
}

const motif = (texte: string) => sansGuillemets(texte).replace(/^(\.?\/)+/, "")

/** Chaîne à virgules, tableau `[a, "b"]` ou liste `- a`. `undefined` : un tableau jamais refermé. */
function lireMotifs(champ: Champ | undefined) {
  if (!champ) return []
  if (!champ.valeur) {
    return champ.suite.flatMap((ligne) => separer(ligne.replace(/^-/, ""))).map(motif).filter(Boolean)
  }
  const texte = [champ.valeur, ...champ.suite].join(" ")
  if (texte.startsWith("[") && !texte.includes("]")) return undefined
  const dedans = texte.startsWith("[") && texte.endsWith("]") ? texte.slice(1, -1) : texte
  return separer(dedans).map(motif).filter(Boolean)
}

function lireDescription(champ: Champ | undefined) {
  if (!champ) return ""
  const debut = /^[>|][+-]?$/.test(champ.valeur) ? "" : champ.valeur
  return sansGuillemets([debut, ...champ.suite].join(" ").trim()).replace(/\s+/g, " ")
}

function sorteDe(toujours: boolean, motifs: readonly string[], description: string): Sorte {
  if (toujours) return "toujours"
  if (motifs.length > 0) return "motifs"
  if (description) return "decrite"
  return "manuelle"
}

/** Un en-tête absent, cassé ou jamais refermé donne une règle manuelle : ni jointe, ni citée. */
export function lireRegle(texte: string): Regle {
  const lignes = texte.replace(/^\uFEFF/, "").split(/\r?\n/)
  if (lignes[0]?.trimEnd() !== BORNE) return manuelle(texte)
  const fin = lignes.findIndex((ligne, i) => i > 0 && ligne.trimEnd() === BORNE)
  if (fin < 0) return manuelle(texte)
  const corps = lignes
    .slice(fin + 1)
    .join("\n")
    .trim()
  const champs = lireChamps(lignes.slice(1, fin))
  if (!champs) return manuelle(corps)
  const motifs = lireMotifs(champs.get("globs"))
  if (!motifs) return manuelle(corps)
  const description = lireDescription(champs.get("description"))
  const toujours = sansGuillemets(champs.get("alwaysApply")?.valeur ?? "").toLowerCase() === "true"
  return { sorte: sorteDe(toujours, motifs, description), motifs, description, corps }
}

/**
 * Un motif sans `/` se compare au nom du fichier, à toute profondeur ; avec `/`, au chemin (séparé par `/`) depuis le
 * dossier qui porte les règles.
 */
export function correspond(
  motifs: readonly string[],
  relatif: string,
  comparer: (motif: string, chemin: string) => boolean,
) {
  const nom = relatif.slice(relatif.lastIndexOf("/") + 1)
  return motifs.some((un) => comparer(un, un.includes("/") ? relatif : nom))
}
