// kua_change: fichier propre à Kua. Les morceaux d'un correctif de git, et leur place dans un fichier qui a pu changer depuis.
// Lu par l'extension (refuser.ts) et par la page des différences (webview-ui/src/kua/refuser-morceau.ts). Le paquet `diff`
// ne convient pas : il ne rend pas le texte exact d'un morceau, qui sert ici d'identité.

/** `debut` compte à partir de zéro ; chaque ligne garde sa fin, « \r » compris. */
export type Cote = { debut: number; lignes: string[] }
export type Morceau = {
  /** Le texte exact, titre compris : son identité entre la page et l'extension. */
  texte: string
  corps: string
  avant: Cote
  apres: Cote
  /** Lignes inchangées avant le premier changement, et après le dernier. */
  tete: number
  queue: number
  /** La dernière ligne changée, comptée à partir de un. */
  fin: { cote: "additions" | "deletions"; ligne: number }
}
export type Correctif = { entete: string; morceaux: Morceau[] }
export type Place = { morceau: Morceau; etat: "la" | "deja" | "change" | "ambigu"; ligne: number }

const TITRE = /^@@ -(\d+)(?:,(\d+))? \+(\d+)(?:,(\d+))? @@/
/** Les lignes inchangées que git met de chaque côté ; moins, c'est que le fichier commence ou finit là. */
const CONTEXTE = 3

type Ligne = { signe: string; contenu: string; pas: number }

/** Une ligne d'un morceau ; `pas` : deux quand « \\ No newline at end of file » la suit. */
function lireLigne(lignes: string[], i: number): Ligne | undefined {
  const ligne = lignes[i]
  if (ligne === undefined || (ligne === "" && i === lignes.length - 1)) return undefined
  const signe = ligne[0] ?? " "
  if (!" -+".includes(signe)) return undefined
  const sansFin = lignes[i + 1]?.startsWith("\\") ?? false
  return { signe, contenu: ligne.slice(1) + (sansFin ? "" : "\n"), pas: sansFin ? 2 : 1 }
}

/** Un côté du titre ; sans aucune ligne, git nomme celle d'avant. */
function lireCote(debut: string | undefined, nombre: string | undefined): { cote: Cote; n: number } {
  const n = Number(nombre ?? 1)
  return { cote: { debut: Number(debut) - (n === 0 ? 0 : 1), lignes: [] }, n }
}

function lireMorceau(lignes: string[], debut: number): { morceau: Morceau; suite: number } | undefined {
  const titre = TITRE.exec(lignes[debut] ?? "")
  if (!titre) return undefined
  const { cote: avant, n: nAvant } = lireCote(titre[1], titre[2])
  const { cote: apres, n: nApres } = lireCote(titre[3], titre[4])
  let [i, tete, queue] = [debut + 1, 0, 0]
  let fin: Morceau["fin"] | undefined
  while (avant.lignes.length < nAvant || apres.lignes.length < nApres) {
    const lue = lireLigne(lignes, i)
    if (!lue) return undefined
    const { signe, contenu, pas } = lue
    if (signe !== "+") avant.lignes.push(contenu)
    if (signe !== "-") apres.lignes.push(contenu)
    if (signe === "-") fin = { cote: "deletions", ligne: avant.debut + avant.lignes.length }
    if (signe === "+") fin = { cote: "additions", ligne: apres.debut + apres.lignes.length }
    queue = signe === " " ? queue + 1 : 0
    if (!fin) tete++
    i += pas
  }
  if (!fin || avant.lignes.length !== nAvant || apres.lignes.length !== nApres) return undefined
  const texte = lignes.slice(debut, i).join("\n")
  const corps = `${lignes.slice(debut + 1, i).join("\n")}\n`
  return { morceau: { texte, corps, avant, apres, tete, queue, fin }, suite: i }
}

/** Le correctif d'un seul fichier ; `undefined` s'il est coupé ou mal formé. */
export function lireCorrectif(patch: string): Correctif | undefined {
  const lignes = patch.split("\n")
  const debut = lignes.findIndex((ligne) => TITRE.test(ligne))
  if (debut < 0) return { entete: patch, morceaux: [] }
  const morceaux: Morceau[] = []
  for (let i = debut; i < lignes.length && !(lignes[i] === "" && i === lignes.length - 1); ) {
    const lu = lireMorceau(lignes, i)
    if (!lu) return undefined
    morceaux.push(lu.morceau)
    i = lu.suite
  }
  return { entete: lignes.slice(0, debut).join("\n"), morceaux }
}

/** Le même correctif sans ces morceaux, et son nouveau compte ; `undefined` s'il n'en reste aucun. */
export function sansMorceaux(patch: string, otes: ReadonlySet<string>) {
  const lu = lireCorrectif(patch)
  const restent = lu?.morceaux.filter((m) => !otes.has(m.texte)) ?? []
  if (!lu || !restent.length) return undefined
  const compter = (signe: string) =>
    restent.reduce((n, m) => n + m.corps.split("\n").filter((ligne) => ligne.startsWith(signe)).length, 0)
  const texte = `${[lu.entete, ...restent.map((m) => m.texte)].join("\n")}\n`
  return { patch: texte, additions: compter("+"), deletions: compter("-") }
}

const porte = (lignes: string[], bloc: string[], i: number) =>
  bloc.length === 0 ? lignes.length === 0 : bloc.every((ligne, k) => lignes[i + k] === ligne)

/** Ce que le fichier montre à cette ligne : le changement, ou ce qu'il y avait avant lui. */
function forme(lignes: string[], m: Morceau, i: number): "la" | "deja" | undefined {
  const la = porte(lignes, m.apres.lignes, i)
  // Sans lignes inchangées d'un côté, seul le bord du fichier dit que rien n'a été retouché là.
  const bords = (m.tete >= CONTEXTE || i === 0) && (m.queue >= CONTEXTE || i + m.avant.lignes.length === lignes.length)
  const deja = bords && porte(lignes, m.avant.lignes, i)
  if (la && deja) return m.apres.lignes.length > m.avant.lignes.length ? "la" : "deja"
  return la ? "la" : deja ? "deja" : undefined
}

/**
 * Où est chaque morceau dans ce fichier. D'abord à sa place exacte, si tous y sont, refusés ou non : des passages
 * identiques ne se confondent alors pas. Sinon l'utilisateur a déplacé des lignes, et un morceau ne se retrouve que s'il
 * n'y a qu'un seul passage possible.
 */
export function situer(lignes: string[], morceaux: Morceau[]): Place[] {
  const exactes: Place[] = []
  let decalage = 0
  for (const morceau of morceaux) {
    const ligne = morceau.apres.debut + decalage
    const etat = forme(lignes, morceau, ligne)
    if (!etat) break
    if (etat === "deja") decalage += morceau.avant.lignes.length - morceau.apres.lignes.length
    exactes.push({ morceau, etat, ligne })
  }
  if (exactes.length === morceaux.length) return exactes
  const cle = (m: Morceau) => m.apres.lignes.join("")
  return morceaux.map((morceau) => {
    const vus = [...lignes.keys()].map((ligne) => ({ morceau, etat: forme(lignes, morceau, ligne), ligne }))
    const la = vus.filter((vu) => vu.etat === "la")
    const seul = morceaux.filter((m) => cle(m) === cle(morceau)).length === 1
    if (la.length > 1 || (la.length === 1 && !seul)) return { morceau, etat: "ambigu", ligne: 0 }
    // Trop court, un passage unique ne prouve rien.
    if (la[0] && morceau.apres.lignes.length >= CONTEXTE) return { morceau, etat: "la", ligne: la[0].ligne }
    return { morceau, etat: vus.some((vu) => vu.etat === "deja") ? "deja" : "change", ligne: 0 }
  })
}
