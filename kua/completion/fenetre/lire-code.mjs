// kua_change: fichier propre à Kua (mesure de la complétion). Où, dans un fichier, un curseur peut se poser pour le jeu des fenêtres :
// entre deux mots d'une vraie ligne de code. Un petit lecteur, sans analyseur : il sépare le code, les chaînes et les commentaires.
// Module pur. TypeScript, JavaScript, Python et shell.

export const CODE = 0
const CHAINE = 1
const COMMENTAIRE = 2
export const REPONSE_MIN = 8

const GUILLEMETS = String.raw`"(?:[^"\\\n]|\\[\s\S])*"|'(?:[^'\\\n]|\\[\s\S])*'`
const LANGUES = {
  typescript: { commentaire: /\/\/[^\n]*|\/\*[\s\S]*?\*\//y, chaine: new RegExp(GUILLEMETS, "y"), gabarits: true },
  python: { commentaire: /#[^\n]*/y, chaine: new RegExp(`"""[\\s\\S]*?"""|'''[\\s\\S]*?'''|${GUILLEMETS}`, "y") },
  // Entre guillemets, le shell passe à la ligne.
  shellscript: { commentaire: /(?<=^|[\s;])#[^\n]*/my, chaine: /"(?:[^"\\]|\\[\s\S])*"|'[^']*'/y },
}
const EXTENSIONS = { ts: "typescript", tsx: "typescript", mjs: "typescript", cjs: "typescript", js: "typescript", jsx: "typescript", py: "python", sh: "shellscript" }
/** Les noms de langue que l'éditeur envoie au moteur. */
const NOMS = { tsx: "typescriptreact", jsx: "javascriptreact", mjs: "javascript", cjs: "javascript", js: "javascript" }
const extensionDe = (chemin) => chemin.split(".").at(-1)
export const lectureDe = (chemin) => EXTENSIONS[extensionDe(chemin)]
export const langueDe = (chemin) => NOMS[extensionDe(chemin)] ?? lectureDe(chemin)

const MOTIF = /\/(?![*/])(?:[^\\/\n[]|\\.|\[(?:[^\]\\\n]|\\.)*\])+\/[a-z]*/y
/** Après l'un d'eux, « / » ouvre un motif ; ailleurs, il divise. */
const AVANT_UN_MOTIF = /(?:^|[(,=:[!&|?{};+*%~^<>-]|=>|\b(?:return|typeof|case|in|of|await|yield))\s*$/
const MORCEAU_DE_GABARIT = /(?:[^`\\$]|\\[\s\S]|\$(?!\{))*(`|\$\{|$)/y

const lireA = (motif, texte, place) => {
  motif.lastIndex = place
  return motif.exec(texte)?.[0].length ?? 0
}

/** Pour chaque signe : code, chaîne (motif et gabarit compris) ou commentaire. */
export function marquer(texte, lecture) {
  const { commentaire, chaine, gabarits = false } = LANGUES[lecture]
  const marques = new Uint8Array(texte.length)
  /** Une accolade par gabarit ouvert : combien d'autres se sont ouvertes dedans. */
  const ouverts = []
  let place = 0
  const passer = (longueur, marque) => {
    marques.fill(marque, place, place + longueur)
    place += longueur
  }
  const lireGabarit = () => {
    const longueur = lireA(MORCEAU_DE_GABARIT, texte, place)
    passer(longueur, CHAINE)
    if (texte.startsWith("${", place - 2)) ouverts.push(0)
  }
  const lireSigne = (signe) => {
    passer(1, CODE)
    if (!gabarits) return
    if (signe === "`") {
      marques[place - 1] = CHAINE
      lireGabarit()
    } else if (ouverts.length > 0 && signe === "{") ouverts[ouverts.length - 1] += 1
    else if (ouverts.length > 0 && signe === "}") {
      if (ouverts.at(-1) > 0) ouverts[ouverts.length - 1] -= 1
      else {
        ouverts.pop()
        lireGabarit()
      }
    }
  }
  while (place < texte.length) {
    const note = lireA(commentaire, texte, place)
    if (note > 0) {
      passer(note, COMMENTAIRE)
      continue
    }
    const estUnMotif = gabarits && texte[place] === "/" && AVANT_UN_MOTIF.test(texte.slice(Math.max(0, place - 40), place))
    const longueur = lireA(chaine, texte, place) || (estUnMotif ? lireA(MOTIF, texte, place) : 0)
    if (longueur > 0) passer(longueur, CHAINE)
    else lireSigne(texte[place])
  }
  return marques
}

/** La part des signes, hors commentaires et blancs, qui est dans des chaînes. */
export function partDeChaines(texte, marques) {
  const comptes = [0, 0, 0]
  for (let place = 0; place < texte.length; place++) if (!/\s/.test(texte[place])) comptes[marques[place]] += 1
  return comptes[CHAINE] / Math.max(1, comptes[CODE] + comptes[CHAINE])
}

/**
 * Les coupes possibles de la ligne qui va de `debut` à `fin` : après un mot et son blanc, dans du code, avec au moins REPONSE_MIN
 * signes de code à trouver, sans commentaire.
 */
export function coupesDeLaLigne(texte, marques, debut, fin) {
  const bout = debut + texte.slice(debut, fin).trimEnd().length
  if (marques.subarray(debut, bout).includes(COMMENTAIRE)) return []
  const coupes = []
  for (let place = debut + 1; bout - place >= REPONSE_MIN; place++) {
    const entreDeuxMots = /\s/.test(texte[place - 1]) && !/\s/.test(texte[place]) && /\w/.test(texte.slice(debut, place)) && /\w/.test(texte.slice(place, bout))
    // Le premier signe d'une chaîne est encore devant le curseur du code ; un signe plus loin, il serait dedans.
    if (entreDeuxMots && marques[place - 1] === CODE) coupes.push(place)
  }
  return coupes
}
