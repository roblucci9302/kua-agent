// kua_change: fichier propre à Kua (« reprendre mes réglages »). Les fichiers de réglages portent des commentaires et des
// virgules finales : les lire, et y ajouter des entrées sans réécrire le reste. Aucune dépendance de l'extension ne le
// fait.

/** Une chaîne (gardée telle quelle) ou un commentaire. */
const COMMENTAIRES = /("(?:[^"\\\n]|\\.)*")|\/\/[^\n]*|\/\*[\s\S]*?\*\//g
const VIRGULES_FINALES = /("(?:[^"\\\n]|\\.)*")|,(?=\s*[}\]])/g

/** Commentaires et marque d'ordre remplacés par des espaces : chaque caractère reste à sa place. */
const blanchir = (texte: string) =>
  texte
    .replace(/^\uFEFF/, " ")
    .replace(COMMENTAIRES, (tout: string, chaine?: string) => chaine ?? tout.replace(/[^\r\n]/g, " "))

export const estVide = (texte: string) => blanchir(texte).trim() === ""

/** La valeur écrite dans ce texte, ou `undefined` s'il est abîmé. */
export function lireJsonc(texte: string): { valeur: unknown } | undefined {
  const net = blanchir(texte).replace(VIRGULES_FINALES, (_: string, chaine?: string) => chaine ?? " ")
  try {
    return { valeur: JSON.parse(net) }
  } catch {
    return undefined
  }
}

/**
 * Ajoute des entrées déjà écrites à la fin de l'objet (`{}`) ou de la liste (`[]`) d'un texte bien formé, sans toucher
 * au reste. Un texte absent ou fait de seuls commentaires reçoit son objet ou sa liste à la suite.
 */
export function ajouter(texte: string | null, forme: "{}" | "[]", entrees: string[]): string {
  const depart = texte ?? ""
  const tete = depart && !depart.endsWith("\n") ? `${depart}\n` : depart
  const base = estVide(depart) ? `${tete}${forme[0]}\n${forme[1]}\n` : depart
  const net = blanchir(base)
  const fin = net.lastIndexOf(forme[1]!)
  const dernier = net.slice(0, fin).trimEnd().length - 1
  // La virgule se pose après la dernière valeur, avant son éventuel commentaire.
  const virgule = net[dernier] !== forme[0] && net[dernier] !== ","
  const avec = virgule ? `${base.slice(0, dernier + 1)},${base.slice(dernier + 1)}` : base
  const place = virgule ? fin + 1 : fin
  const avant = avec.slice(0, place).replace(/[ \t]+$/, "")
  const bloc = entrees.map((entree) => `    ${entree.replaceAll("\n", "\n    ")}`).join(",\n")
  return `${avant}${avant.endsWith("\n") ? "" : "\n"}${bloc}\n${avec.slice(place)}`
}
