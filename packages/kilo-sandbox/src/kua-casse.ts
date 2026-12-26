// kua_change: module de Kua (M12b-3b) : comment le disque d'un Mac compare deux noms, pour le moteur et pour le système.
//
// Il confond les casses, un accent écrit à part ou avec sa lettre, et quelques signes qui en valent deux (« ß » et « ss »).
// Le moteur compare des noms (`plier`) ; `sandbox-exec` ne lit qu'une expression régulière (`motifDuChemin`), tirée de la
// même fonction pour que les deux ne se contredisent pas.

/** Les signes à protéger dans une expression régulière. */
export const SPECIAUX = /[.*+?^${}()|[\]\\]/g
/** Après ce signe, Unicode n'en a plus qui se plie ou se décompose. */
const DERNIER_SIGNE = 0x2fa1d
/** Au-delà, un groupe de signes confondus entre eux a trop d'écritures pour les nommer toutes. */
const GROUPE_MAX = 4
const NOM_QUELCONQUE = "[^/]+"

/** Le nom tel qu'un disque de Mac le compare. */
export function plier(nom: string) {
  // Le sigma final est le seul signe dont la minuscule dépend de sa place.
  return nom.normalize("NFC").toLowerCase().toUpperCase().toLowerCase().replaceAll("\u03c2", "\u03c3").normalize("NFC")
}

const decomposer = (nom: string) => plier(nom).normalize("NFD")

interface Ecriture {
  readonly signe: string
  readonly vaut: string
}

let connues: ReadonlyMap<string, ReadonlyArray<Ecriture>> | undefined

/** Chaque signe que le disque lit autrement qu'il n'est écrit, rangé par la première lettre de ce qu'il vaut. */
function ecritures() {
  if (connues) return connues
  const trouvees = new Map<string, Ecriture[]>()
  for (let code = 0; code <= DERNIER_SIGNE; code++) {
    const signe = String.fromCodePoint(code)
    const vaut = decomposer(signe)
    if (vaut === signe || vaut === "") continue
    const premier = premierSigne(vaut, 0)
    const liste = trouvees.get(premier)
    if (liste) liste.push({ signe, vaut })
    else trouvees.set(premier, [{ signe, vaut }])
  }
  connues = trouvees
  return trouvees
}

const premierSigne = (texte: string, rang: number) => String.fromCodePoint(texte.codePointAt(rang) ?? 0)

/** Ce qui peut s'écrire à cette place : la lettre elle-même, et tout signe qui vaut ce qui commence là. */
function possibles(texte: string, rang: number): Ecriture[] {
  const lettre = premierSigne(texte, rang)
  const autres = (ecritures().get(lettre) ?? []).filter(({ vaut }) => texte.startsWith(vaut, rang))
  return [{ signe: lettre, vaut: lettre }, ...autres]
}

/** La fin du groupe qui commence là : ni un signe double, ni un accent ne le dépasse. */
function finDuGroupe(texte: string, debut: number) {
  let fin = debut + premierSigne(texte, debut).length
  for (let rang = debut; rang < fin; rang += premierSigne(texte, rang).length) {
    fin = Math.max(fin, ...possibles(texte, rang).map(({ vaut }) => rang + vaut.length))
    while (fin < texte.length && /^\p{M}/u.test(premierSigne(texte, fin))) fin += premierSigne(texte, fin).length
  }
  return fin
}

/** Deux accents qui se suivent dans un ordre ou dans l'autre, sans que le nom change. */
function permutable(groupe: string) {
  const signes = Array.from(groupe)
  return signes.some((signe, rang) => {
    const suivant = signes[rang + 1]
    if (suivant === undefined || suivant === signe) return false
    const inverse = [...signes.slice(0, rang), suivant, signe, ...signes.slice(rang + 2)].join("")
    return inverse.normalize("NFD") === groupe
  })
}

const unDe = (choix: readonly string[]) => (choix.length === 1 ? choix.join("") : `(${choix.join("|")})`)

/** Toutes les écritures de ce groupe, à partir de ce rang. */
function motifDuGroupe(groupe: string, rang = 0): string {
  if (rang >= groupe.length) return ""
  const choix = possibles(groupe, rang)
  const longueurs = [...new Set(choix.map(({ vaut }) => vaut.length))]
  return unDe(
    longueurs.map((longueur) => {
      const signes = choix.filter(({ vaut }) => vaut.length === longueur).map(({ signe }) => signe.replace(SPECIAUX, "\\$&"))
      return unDe(signes) + motifDuGroupe(groupe, rang + longueur)
    }),
  )
}

/** L'expression régulière de tous les chemins que le disque lit comme celui-ci : parfois un voisin de plus, jamais un de moins. */
export function motifDuChemin(chemin: string) {
  const texte = decomposer(chemin)
  let motif = ""
  for (let rang = 0; rang < texte.length; ) {
    const fin = finDuGroupe(texte, rang)
    const groupe = texte.slice(rang, fin)
    motif += Array.from(groupe).length > GROUPE_MAX || permutable(groupe) ? NOM_QUELCONQUE : motifDuGroupe(groupe)
    rang = fin
  }
  return motif
}
