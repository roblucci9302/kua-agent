// kua_change: fichier propre à Kua (« reprendre mes réglages »). Ce qui ressemble à un secret n'est pas repris. Le strict
// nécessaire, recopié de packages/opencode/src/kua/secrets-formats.ts : l'extension n'importe pas le moteur. Une règle changée
// là-bas est à reporter ici. Plus sévère que là-bas : un réglage laissé à tort est nommé et se recopie à la main.

const MINIMUM = 8
const SANS_NOM_PARLANT = 12
const LIGNE_DE_CLE = 16

const PARLANTS =
  /^(?:secrets?|tokens?|pass(?:word|wd|phrase|code)?s?|\w*passw(?:or)?d|pwd|pw|keys?|credentials?|auth|salt|jwt|(?:auth|access|refresh)token|api(?:key|secret|token)|(?:access|secret|private|master)key)$/
const NEUTRES =
  /^(?:id|ur[il]|(?:sub)?domains?|host(?:name)?|port|server|endpoint|region|zone|path|file|dir|name|label|email|user(?:name)?|provider|issuer|audience|realm|scopes?|driver|method|mode|model|type|version|env|alg(?:orithm)?|expiry|ttl|expires|length|size|count|limit|max|timeout|header|prefix)$/

function estParlant(nom: string) {
  const mots = nom
    .replace(/([a-z0-9])([A-Z])/g, "$1_$2")
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter(Boolean)
  return mots.some((mot) => PARLANTS.test(mot)) && !NEUTRES.test(mots.at(-1) ?? "")
}

const DEBUTS_CONNUS =
  /^(?:sk[-_]|rk_|gh[a-z]_|github_pat_|glpat-|AKIA|ASIA|xox[a-z]-|npm_|AIza|ya29\.|eyJ|SG\.|whsec_|hf_|shpat_)[\w./+=-]{12,}$/
const PAS_UNE_VALEUR = /^\$\{?\w+\}?$|^<.*>$|<[a-z]\w{0,20}[-_ ][\w -]{0,40}>$|^your[-_ ]|^x{6,}|^(?:0x)?(.)\1{7,}$/i

const ABSOLU = /^(?:~|\.{0,2})\/|^[a-z]:[\\/]/i
const AVEC_EXTENSION = /\/[^/]*\.[a-z]{1,5}$/
const RELATIF = /^[a-z0-9._@:-]+(?:\/[a-z0-9._@:-]+)+\/?$/

function estChemin(valeur: string, parlant: boolean) {
  if (!ABSOLU.test(valeur) && !AVEC_EXTENSION.test(valeur) && (parlant || !RELATIF.test(valeur))) return false
  const assezLong = parlant ? 1 : LIGNE_DE_CLE
  return !valeur
    .split(/[\\/]/)
    .some((segment) => segment.length >= assezLong && /[A-Z]/.test(segment) && /\d/.test(segment))
}

const FORMES_ORDINAIRES = [
  /^v?\d+(?:\.\d+)+(?:[-+.][\w.+-]{0,40})?$/i,
  /^\d{4}-\d{2}-\d{2}(?:[T ][\d:.]+(?:Z|[+-][\d:]+)?)?$/i,
  /^(?:[a-z0-9-]{1,40}\.)+[a-z]{2,12}(?::\d+)?$/,
  /^localhost:\d+$/,
  /^[\w.+-]+@[\w.-]+\.[a-z]{2,12}$/i,
]
const MOT = /^(?:[a-z]{1,15}|[A-Z]{1,15}|[A-Z][a-z]{1,14}|\d+)$/
const MOT_ET_CHIFFRES = /^(?:[a-z]\d{1,2}[a-z]|[a-z]{1,12}\d{1,4}|[A-Z]{1,8}\d{1,4}|v?\d{1,4}[a-z]{1,3})$/
const MOTS_CHIFFRES_MAX = 2

function estDeMots(valeur: string) {
  const autres = valeur.split(/[-_.:/,@=+]+/).filter((mot) => mot && !MOT.test(mot))
  return autres.length <= MOTS_CHIFFRES_MAX && autres.every((mot) => MOT_ET_CHIFFRES.test(mot))
}

function aLAir(valeur: string, parlant: boolean) {
  if (DEBUTS_CONNUS.test(valeur)) return true
  if (valeur.length < (parlant ? MINIMUM : SANS_NOM_PARLANT)) return false
  if (!/\d/.test(valeur) || !/\p{L}/u.test(valeur)) return false
  if (PAS_UNE_VALEUR.test(valeur) || estChemin(valeur, parlant)) return false
  if (parlant) return true
  return !/\s/.test(valeur) && !estDeMots(valeur) && !FORMES_ORDINAIRES.some((forme) => forme.test(valeur))
}

/** Le dernier mot du nom dit que la valeur est un secret, même courte ou sans chiffre. */
const NOM_DE_SECRET =
  /(?:^|[^a-z])(?:\w*passw(?:or)?d|passphrase|pwd|secret|token|credentials?|authorization|cookie|(?:api|access|private|secret)[-_]?key)$/i
const VARIABLE = /^\$\{[^}]+\}$/
const EN_TETE = /^(?:bearer|basic|digest|token)\s+\S{8,}$/i
const COULEUR = /^#[0-9a-f]{3,8}$/i

const CLE_PRIVEE = /-----BEGIN [A-Z0-9 ]*PRIVATE [A-Z0-9 ]*-----/
const ADRESSE = /^[a-z][\w+.:-]*:\/\//i
const ACCES = /^([^:@/?#\s]*)(?::(\S+))?@[^@\s]*$/
const PARAMETRE = /[?&;]([\w.-]+)=([^&;#\s]+)/g

const PORT = /^\d+\//

function adresseSecrete(valeur: string) {
  const reste = valeur.replace(ADRESSE, "")
  const [, utilisateur = "", passe = ""] = ACCES.exec(reste) ?? []
  if (DEBUTS_CONNUS.test(utilisateur) || (passe && !PORT.test(passe) && !VARIABLE.test(passe))) return true
  const chemin = reste.split(/[?#]/)[0]!.split("/").slice(1)
  if (chemin.some((segment) => aLAir(segment, false))) return true
  return [...valeur.matchAll(PARAMETRE)].some(([, nom = "", donnee = ""]) => estParlant(nom) && aLAir(donnee, true))
}

function texteSecret(nom: string, brute: string) {
  const valeur = brute.trim()
  if (!valeur || VARIABLE.test(valeur) || COULEUR.test(valeur)) return false
  if (NOM_DE_SECRET.test(nom.replace(/([a-z0-9])([A-Z])/g, "$1_$2")) || EN_TETE.test(valeur)) return true
  if (CLE_PRIVEE.test(valeur)) return true
  // Une clé glissée au milieu d'une ligne de code ou d'une commande se reconnaît à son début.
  if (valeur.split(/[\s"'`]+/).some((mot) => DEBUTS_CONNUS.test(mot))) return true
  if (ADRESSE.test(valeur)) return adresseSecrete(valeur)
  return aLAir(valeur, estParlant(nom))
}

/** Une clé intérieure peut être une adresse ou porter elle-même un secret. */
const cleSecrete = (cle: string) => DEBUTS_CONNUS.test(cle) || (ADRESSE.test(cle) && adresseSecrete(cle))

/** Vrai si une chaîne ou une clé de cette valeur, à n'importe quelle profondeur, a l'air d'un secret. Sans récursion. */
export function ressembleASecret(nom: string, valeur: unknown): boolean {
  const reste: [string, unknown][] = [[nom, valeur]]
  for (let un = reste.pop(); un !== undefined; un = reste.pop()) {
    const [cle, contenu] = un
    if (typeof contenu === "string" && texteSecret(cle, contenu)) return true
    if (typeof contenu !== "object" || contenu === null) continue
    if (!Array.isArray(contenu) && Object.keys(contenu).some(cleSecrete)) return true
    const dedans = Array.isArray(contenu) ? contenu.map((v): [string, unknown] => [cle, v]) : Object.entries(contenu)
    for (const suivant of dedans) reste.push(suivant)
  }
  return false
}
