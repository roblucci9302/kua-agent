// kua_change: module de Kua (« les secrets d'un projet, masqués ») : ce qui, dans un fichier de secrets, est une valeur
// secrète, format par format. Pur : ni disque, ni moteur. Quels fichiers, et le masque : `secrets.ts`.
//
// Un secret se reconnaît à son AIR : lettres et chiffres mêlés, et rien qui ressemble à un mot, une version, une adresse ou un
// chemin. Un nom parlant (`API_KEY`) abaisse seulement la longueur demandée. Masquer trop gêne l'agent, masquer trop peu
// laisse partir une clé : dans le doute, une valeur mêlée est masquée. Limites connues : KUA.md, « Secrets masqués ».
import { isPair, isScalar, parseAllDocuments, visit } from "yaml"

/** Rien de plus court n'est cherché : un morceau si petit se trouverait partout. */
export const MINIMUM = 8
const SANS_NOM_PARLANT = 12
const LIGNE_DE_CLE = 16

// --- Ce qui est secret ----------------------------------------------------------------------------------------------

const PARLANTS =
  /^(?:secrets?|tokens?|pass(?:word|wd|phrase|code)?s?|\w*passw(?:or)?d|pwd|pw|keys?|credentials?|auth|salt|jwt|(?:auth|access|refresh)token|api(?:key|secret|token)|(?:access|secret|private|master)key)$/
/** `AUTH_USER`, `TOKEN_MODEL` : le dernier mot dit que ce n'est pas le secret lui-même. */
const NEUTRES =
  /^(?:id(?:entifier)?|ur[il]|(?:sub)?domains?|host(?:name)?|port|server|endpoint|region|zone|path|file|dir|(?:db)?name|label|email|user(?:name)?|provider|issuer|audience|realm|scopes?|driver|method|mode|model|type|version|env|alg(?:orithm)?|expiry|ttl|expires|length|size|count|limit|max|timeout|header|prefix)$/

export const motsDuNom = (nom: string) =>
  nom
    .replace(/([a-z0-9])([A-Z])/g, "$1_$2")
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter(Boolean)
const estNeutre = (nom: string) => NEUTRES.test(motsDuNom(nom).at(-1) ?? "")
export const estParlant = (nom: string) => motsDuNom(nom).some((mot) => PARLANTS.test(mot)) && !estNeutre(nom)

/** Le début d'une clé d'un service connu ; `completion-cles.ts` le cherche au milieu d'un texte. */
export const DEBUT_CONNU =
  /(?:sk[-_]|rk_|gh[a-z]_|github_pat_|glpat-|AKIA|ASIA|xox[a-z]-|npm_|AIza|ya29\.|eyJ|SG\.|whsec_|hf_|shpat_)/.source
const DEBUTS_CONNUS = new RegExp(`^${DEBUT_CONNU}[\\w./+=-]{12,}$`)
/** `$AUTRE`, `${AUTRE}` ; `<ta clé>`, `v1,<ta_clé>`, `your-key`, `xxxxxx`, `0x000000000`. */
const PAS_UNE_VALEUR = /^\$\{?\w+\}?$|^<.*>$|<[a-z]\w{0,20}[-_ ][\w -]{0,40}>$|^your[-_ ]|^x{6,}|^(?:0x)?(.)\1{7,}$/i

const ABSOLU = /^(?:~|\.{0,2})\/|^[a-z]:[\\/]/i
const AVEC_EXTENSION = /\/[^/]*\.[a-z]{1,5}$/
const RELATIF = /^[a-z0-9._@:-]+(?:\/[a-z0-9._@:-]+)+\/?$/

/** Une clé en base64 porte aussi des « / » : un segment qui mêle majuscules et chiffres n'est pas un dossier. */
function estChemin(valeur: string, parlant: boolean) {
  if (!ABSOLU.test(valeur) && !AVEC_EXTENSION.test(valeur) && (parlant || !RELATIF.test(valeur))) return false
  const assezLong = parlant ? 1 : LIGNE_DE_CLE
  return !valeur
    .split(/[\\/]/)
    .some((segment) => segment.length >= assezLong && /[A-Z]/.test(segment) && /\d/.test(segment))
}

const FORMES_ORDINAIRES = [
  /^v?\d+(?:\.\d+)+(?:[-+.][\w.+-]{0,40})?$/i, // version
  /^\d{4}-\d{2}-\d{2}(?:[T ][\d:.]+(?:Z|[+-][\d:]+)?)?$/i, // date
  /^(?:[a-z0-9-]{1,40}\.)+[a-z]{2,12}(?::\d+)?$/, // machine
  /^localhost:\d+$/,
  /^[\w.+-]+@[\w.-]+\.[a-z]{2,12}$/i, // adresse électronique
]
export const estOrdinaire = (valeur: string) => FORMES_ORDINAIRES.some((forme) => forme.test(valeur))
const MOT = /^(?:[a-z]{1,15}|[A-Z]{1,15}|[A-Z][a-z]{1,14}|\d+)$/
/** `s3`, `db1`, `4o`, `v20`, `k8s`, `e2e`. */
const MOT_ET_CHIFFRES = /^(?:[a-z]\d{1,2}[a-z]|[a-z]{1,12}\d{1,4}|[A-Z]{1,8}\d{1,4}|v?\d{1,4}[a-z]{1,3})$/
const MOTS_CHIFFRES_MAX = 2

/** `eu-central-1`, `claude-sonnet-4-5-20250929` : des mots et des nombres. */
export function estDeMots(valeur: string) {
  const autres = valeur.split(/[-_.:/,@=+]+/).filter((mot) => mot && !MOT.test(mot))
  return autres.length <= MOTS_CHIFFRES_MAX && autres.every((mot) => MOT_ET_CHIFFRES.test(mot))
}

export function aLAir(valeur: string, parlant: boolean) {
  if (DEBUTS_CONNUS.test(valeur)) return true
  if (valeur.length < (parlant ? MINIMUM : SANS_NOM_PARLANT)) return false
  if (!/\d/.test(valeur) || !/\p{L}/u.test(valeur)) return false
  if (PAS_UNE_VALEUR.test(valeur) || estChemin(valeur, parlant)) return false
  if (parlant) return true
  return !/\s/.test(valeur) && !estDeMots(valeur) && !estOrdinaire(valeur)
}

export const ADRESSE = /^[a-z][\w+.:-]*:\/\//i
const ACCES = /^([^:@/?#\s]*)(?::(\S+))?@[^@\s]*$/
const PORT = /^\d+(?:\/|$)/
const PARAMETRE = /[?&;]([\w.-]+)=([^&;#\s]+)/g

function decoder(texte: string) {
  try {
    return decodeURIComponent(texte)
  } catch {
    return texte
  }
}

/** D'une adresse, le mot de passe seul, tel qu'écrit et tel que le programme le lit. */
export function deLAdresse(valeur: string) {
  const [, utilisateur = "", passe = ""] = ACCES.exec(valeur.replace(ADRESSE, "")) ?? []
  const parametres = [...valeur.matchAll(PARAMETRE)].flatMap(([, nom = "", donnee = ""]) => (estParlant(nom) ? [donnee] : []))
  return [...(PORT.test(passe) ? [] : [passe]), ...parametres]
    .filter((un) => aLAir(un, true))
    .concat(DEBUTS_CONNUS.test(utilisateur) ? [utilisateur] : [])
    .flatMap((un) => [un, decoder(un)])
}

// --- Lire un fichier ------------------------------------------------------------------------------------------------

export interface Trouvee {
  readonly nom: string
  readonly texte: string
}

const TETE = /-----BEGIN ([A-Z0-9 ]+)-----/
/** Ce que tout le monde peut lire. */
const PUBLIC = /CERTIFICATE|PUBLIC|CRL|PARAMETERS/
/** Une fin de ligne, ou celle qu'un fichier JSON ou `.env` écrit en deux caractères. */
const FIN_DE_LIGNE = /\r?\n|\\r|\\n/

function lignesDeCle(texte: string) {
  const lignes: string[] = []
  let dedans = false
  for (const ligne of texte.split(FIN_DE_LIGNE).map((une) => une.trim())) {
    if (ligne.includes("-----")) {
      const sorte = TETE.exec(ligne)?.[1]
      dedans = sorte !== undefined && !PUBLIC.test(sorte)
      continue
    }
    // `Proc-Type: 4,…` : un en-tête, pas la clé.
    if (dedans && ligne.length >= LIGNE_DE_CLE && !ligne.includes(": ")) lignes.push(ligne)
  }
  return lignes
}

/** Cette valeur, sous ce nom, est-elle un secret ? Une clé en bloc et le mot de passe d'une adresse ne le demandent pas. */
type Juge = (nom: string, valeur: string) => boolean
const ordinaire: Juge = (nom, valeur) => aLAir(valeur, estParlant(nom))

const TERRAFORM = /\.tf(?:vars|state)(?:\.|$)/
/** Un identifiant de ressource (`arn:…`) et une clé SSH publique se montrent. */
const MONTRABLE = /^arn:|^(?:ssh-(?:rsa|dss|ed25519)|ecdsa-sha2-[\w-]{1,20}) AAAA[\w+/=]+(?: \S+)?$/
/**
 * Terraform est plein d'identifiants mêlés (`ami-…`, `vpc-…`) dont l'agent a besoin : là, l'air ne suffit pas, il faut un nom
 * parlant ou un début connu. `index_key` est le rang d'une ressource (`eu-west-1a`).
 */
const deTerraform: Juge = (nom, valeur) =>
  !MONTRABLE.test(valeur) &&
  (estParlant(nom) && nom !== "index_key" ? aLAir(valeur, true) : DEBUTS_CONNUS.test(valeur))
/** Une sortie que Terraform dit confidentielle l'est, quel que soit son nom. */
const confidentielle: Juge = (_, valeur) => !MONTRABLE.test(valeur) && aLAir(valeur, true)
/** `auth.json` est souvent une traduction : une phrase, ou un texte qui n'est pas en ASCII, n'y est jamais un secret. */
const deTraduction: Juge = (nom, valeur) => /^[!-~]+$/.test(valeur) && ordinaire(nom, valeur)

function jugeDe(nom: string) {
  if (TERRAFORM.test(nom)) return deTerraform
  return nom === "auth.json" ? deTraduction : ordinaire
}

/**
 * Combien de JSON rangés l'un dans l'autre se lisent encore : celui qu'est une valeur, puis celui que contient une de ses
 * chaînes. Sans borne, un fichier ferait relire son texte autant de fois qu'il le veut.
 */
const NIVEAUX = 2

function deLaValeur(nom: string, brute: string, juge: Juge, niveaux = NIVEAUX): Trouvee[] {
  const valeur = brute.trim()
  if (valeur.length < MINIMUM) return []
  const cles = TETE.test(valeur) ? lignesDeCle(valeur).map((texte) => ({ nom, texte })) : []
  if (niveaux > 0 && /^[{[]/.test(valeur)) {
    const lu = analyser(valeur)
    if (lu) return desFeuilles(nom, lu.valeur, juge, niveaux - 1)
    const paires = desPaires(valeur, juge, niveaux - 1)
    // Sinon ce n'est pas un JSON : un mot de passe peut commencer ainsi.
    if (paires.length > 0) return [...paires, ...cles]
  }
  if (TETE.test(valeur)) return cles
  if (valeur.includes("\n")) return valeur.split("\n").flatMap((ligne) => deLaValeur(nom, ligne, juge, niveaux))
  return textesDe(nom, valeur, juge).map((texte) => ({ nom, texte }))
}

/** D'une adresse, le mot de passe seul ; l'adresse entière aussi, si Terraform la dit confidentielle. */
function textesDe(nom: string, valeur: string, juge: Juge) {
  if (!ADRESSE.test(valeur)) return juge(nom, valeur) ? [valeur] : []
  return [...(juge === confidentielle ? [valeur] : []), ...deLAdresse(valeur)]
}

// JSON

function analyser(texte: string): { readonly valeur: unknown } | undefined {
  try {
    return { valeur: JSON.parse(texte) }
  } catch {
    return undefined
  }
}

/** Bornée : sans cela, un fichier fait de guillemets se relirait en entier à chacun d'eux. */
const PAIRE_JSON = /"((?:[^"\\]|\\.){1,100})"\s{0,20}:\s{0,20}"((?:[^"\\]|\\.){0,8000})"/g

/** Un JSON abîmé, ou coupé parce que trop gros, se lit paire par paire : telle qu'écrite, et telle que le programme la lit. */
const desPaires = (texte: string, juge: Juge, niveaux: number) =>
  [...texte.matchAll(PAIRE_JSON)].flatMap(([, nom = "", ecrite = ""]) => {
    const lue = analyser(`"${ecrite}"`)?.valeur
    const valeurs = new Set([typeof lue === "string" ? lue : ecrite, ecrite])
    return [...valeurs].flatMap((valeur) => deLaValeur(nom, valeur, juge, niveaux))
  })

const estObjet = (valeur: unknown): valeur is Readonly<Record<string, unknown>> => typeof valeur === "object" && valeur !== null

/**
 * Sans récursion : un fichier peut imbriquer autant de listes qu'il veut. Une liste porte le nom de ce qui la contient. Un JSON
 * rangé dans la chaîne d'un autre y ajoute le sien, s'il est parlant : dans `secret_string`, tout est secret sauf ce qu'un nom
 * neutre désigne (`host`, `username`).
 */
function desFeuilles(racine: string, contenu: unknown, juge: Juge, niveaux: number): Trouvee[] {
  const legue = niveaux === 0 && estParlant(racine)
  const trouvees: Trouvee[] = []
  const reste: [string, unknown][] = [[racine, contenu]]
  for (let un = reste.pop(); un !== undefined; un = reste.pop()) {
    const [nom, valeur] = un
    if (typeof valeur === "string")
      trouvees.push(...deLaValeur(legue && !estParlant(nom) && !estNeutre(nom) ? racine : nom, valeur, juge, niveaux))
    if (!estObjet(valeur)) continue
    const dedans = Array.isArray(valeur) ? valeur.map((une): [string, unknown] => [nom, une]) : Object.entries(valeur)
    for (const suivant of dedans.reverse()) reste.push(suivant)
  }
  return trouvees
}

const liste = (valeur: unknown): readonly unknown[] => (Array.isArray(valeur) ? valeur : [])
/** Le mot de passe que Terraform tire au sort, sous le nom `result` : la façon la plus courante d'en créer un. */
const TIRE_AU_SORT = "random_password"

/**
 * Ce qu'un état Terraform dit lui-même secret : ses sorties confidentielles, dont la valeur porte le nom de la sortie et pas
 * `value`, et ses mots de passe tirés au sort.
 */
function deLEtat(etat: unknown): Trouvee[] {
  if (!estObjet(etat)) return []
  const sorties = (estObjet(etat.outputs) ? Object.entries(etat.outputs) : []).flatMap(([nom, sortie]) =>
    estObjet(sortie) ? desFeuilles(nom, sortie.value, sortie.sensitive === true ? confidentielle : deTerraform, 1) : [],
  )
  const tires = liste(etat.resources)
    .flatMap((une) => (estObjet(une) && une.type === TIRE_AU_SORT ? liste(une.instances) : []))
    .flatMap((une) => (estObjet(une) && estObjet(une.attributes) ? [une.attributes.result] : []))
  return [...sorties, ...desFeuilles(TIRE_AU_SORT, tires, confidentielle, 1)]
}

// Ligne à ligne

/** `fichier` : son nom tel qu'il est écrit, pour le dire dans la marque. */
type Lecteur = (fichier: string, texte: string, juge: Juge) => Trouvee[]

/** `[^]` et non `.`, qui s'arrête à un retour chariot : l'expression se rejouerait alors depuis chaque blanc. */
const LIGNE_ENV = /^[ \t]*(?:#[ \t]*)?(?:export[ \t]+)?([^\s=]+?)(?:[ \t]*=|:[ \t])[ \t]*([^]*)/

function fermeture(texte: string, debut: number, guillemet: string) {
  let fin = texte.indexOf(guillemet, debut)
  while (fin > 0 && texte[fin - 1] === "\\" && guillemet !== "'") fin = texte.indexOf(guillemet, fin + 1)
  return fin
}

/**
 * `.env`, `.envrc`, `.npmrc`. Les outils ne s'accordent pas sur la fin d'une valeur : toutes ses lectures sont gardées. Une
 * ligne en commentaire compte, un fichier affiché la montre. Une valeur sur plusieurs lignes ne fait pas sauter les suivantes :
 * une apostrophe orpheline les cacherait.
 */
function duEnv(_: string, texte: string, juge: Juge): Trouvee[] {
  const trouvees: Trouvee[] = []
  const sansFin = new Set<string>()
  let debut = 0
  for (const ligne of texte.split("\n")) {
    const [, cle = "", valeur = ""] = LIGNE_ENV.exec(ligne.replace(/\r$/, "")) ?? []
    const ici = debut + ligne.indexOf(valeur, ligne.indexOf(cle) + cle.length)
    debut += ligne.length + 1
    if (!valeur) continue
    const nom = cle.slice(cle.lastIndexOf(":") + 1)
    const guillemet = valeur[0] ?? ""
    if (`"'\``.includes(guillemet) && !sansFin.has(guillemet)) {
      const fin = fermeture(texte, ici + 1, guillemet)
      if (fin !== -1) {
        const dedans = texte.slice(ici + 1, fin)
        trouvees.push(...deLaValeur(nom, dedans, juge))
        trouvees.push(...deLaValeur(nom, dedans.replace(/\\n/g, "\n").replace(/\\(["'`\\$])/g, "$1"), juge))
        continue
      }
      sansFin.add(guillemet)
    }
    for (const une of [valeur, valeur.replace(/\s#[^]*/, ""), valeur.replace(/#[^]*/, "")])
      trouvees.push(...deLaValeur(nom, une, juge))
  }
  return trouvees
}

/** Un fichier de clé sans en-tête : une clé par ligne. */
const duFichierDeCle: Lecteur = (fichier, texte) =>
  TETE.test(texte)
    ? lignesDeCle(texte).map((ligne) => ({ nom: fichier, texte: ligne }))
    : texte.split("\n").flatMap((ligne) => (aLAir(ligne.trim(), true) ? [{ nom: fichier, texte: ligne.trim() }] : []))

/** `.token`, `.secret` : le secret seul sur sa ligne, ou `CLE=valeur`. Les « = » qui finissent un base64 n'en font pas une paire. */
const duJeton: Lecteur = (fichier, texte, juge) => {
  const seules = texte.split(/\r?\n/).filter((ligne) => !/[^=]/.test(LIGNE_ENV.exec(ligne)?.[2] ?? ""))
  return [...duEnv(fichier, texte, juge), ...duFichierDeCle(fichier, seules.join("\n"), juge)]
}

const PAIRE_EGALE =
  /(?<![\w.-])([\w.-]{1,100})"?[ \t]{0,20}=[ \t]{0,20}(?:"((?:[^"\\\n]|\\.){0,8000})"|'([^'\n]{0,8000})')/g

/** TOML et `.tfvars` : ce que lit le `.env`, et les `{ cle = "valeur" }` écrits sur une ligne. */
const duToml: Lecteur = (fichier, texte, juge) => [
  ...duEnv(fichier, texte, juge),
  ...[...texte.matchAll(PAIRE_EGALE)].flatMap(([, nom = "", double = "", simple = ""]) =>
    deLaValeur(nom, double || simple, juge),
  ),
]

/** Au-delà, un fichier fait pour cela retiendrait le moteur : il se lit seulement ligne à ligne. */
const ARBRE_MAX = 32 * 1024

/** L'arbre du fichier, sans déplier ses alias : ils pourraient ne jamais finir. */
function duArbreYaml(texte: string, juge: Juge) {
  const trouvees: Trouvee[] = []
  if (texte.length > ARBRE_MAX) return trouvees
  try {
    // `uniqueKeys` comparerait chaque clé à toutes les autres ; `prettyErrors` recopierait le texte à chaque erreur.
    for (const document of parseAllDocuments(texte, { uniqueKeys: false, prettyErrors: false }))
      visit(document, {
        Scalar(place, { value, source = "" }, chemin) {
          if (place === "key") return
          const cle = chemin.findLast(isPair)?.key
          const nom = isScalar(cle) ? String(cle.value) : ""
          // Un nombre se lit tel qu'il est écrit : `0x…` peut être une clé.
          trouvees.push(...deLaValeur(nom, typeof value === "string" ? value : source, juge))
        },
      })
  } catch {
    // Trop imbriqué pour ce lecteur : reste la lecture ligne à ligne.
  }
  return trouvees
}
/** Ligne à ligne aussi, sans le tiret d'une liste : pour un fichier gros ou abîmé, et pour les lignes en commentaire. */
const duYaml: Lecteur = (fichier, texte, juge) => [
  ...duArbreYaml(texte, juge),
  ...duEnv(fichier, texte.replace(/^[ \t]*(?:- +)+/gm, ""), juge),
]

const motsDePasse = (passes: readonly string[], juge: Juge) => passes.flatMap((passe) => deLaValeur("password", passe, juge))

const duNetrc: Lecteur = (_, texte, juge) =>
  motsDePasse(
    [...texte.matchAll(/(?<!\S)password\s+(?:"([^"\n]*)"|(\S+))/gi)].map(([, cite = "", nu = ""]) => cite || nu),
    juge,
  )

/** `machine:port:base:utilisateur:mot de passe`, où `\` protège un « : ». */
const LIGNE_PGPASS = /^(?:(?:\\.|[^\\:])*:){4}(.*)$/
const duPgpass: Lecteur = (_, texte, juge) =>
  texte.split(/\r?\n/).flatMap((ligne) => {
    const [, passe = ""] = LIGNE_PGPASS.exec(ligne) ?? []
    return motsDePasse([passe, passe.replace(/\\(.)/g, "$1")], juge)
  })

const duHtpasswd: Lecteur = (_, texte, juge) =>
  motsDePasse(
    texte.split("\n").map((ligne) => ligne.slice(ligne.indexOf(":") + 1)),
    juge,
  )

/** Une adresse par ligne. */
const duGit: Lecteur = (fichier, texte, juge) => texte.split("\n").flatMap((ligne) => deLaValeur(fichier, ligne, juge))

/** PuTTY : la partie privée suit `Private-Lines`, jusqu'au champ suivant. */
const duPpk: Lecteur = (fichier, texte) => {
  const lignes = texte.split(/\r?\n/)
  const debut = lignes.findIndex((ligne) => ligne.startsWith("Private-Lines:"))
  if (debut === -1) return []
  const suite = lignes.slice(debut + 1)
  const fin = suite.findIndex((ligne) => ligne.includes(":"))
  return suite.slice(0, fin === -1 ? undefined : fin).map((ligne) => ({ nom: fichier, texte: ligne.trim() }))
}

/** Le premier qui convient ; sinon, comme un `.env`, qui lit aussi les fichiers INI. */
const LECTEURS: readonly (readonly [RegExp, Lecteur])[] = [
  [/\.json$|\.tfstate(?:\.|$)/, (_, texte, juge) => desPaires(texte, juge, 1)],
  [/\.(?:pem|key|p8)$|^id_/, duFichierDeCle],
  [/\.ppk$/, duPpk],
  [/\.(?:secrets?|token)$/, duJeton],
  [/\.ya?ml$/, duYaml],
  [/\.toml$|\.tfvars(?:\.|$)/, duToml],
  [/^[._]netrc$/, duNetrc],
  [/^\.pgpass$/, duPgpass],
  [/^\.htpasswd$/, duHtpasswd],
  [/^\.git-credentials$/, duGit],
]

const LIGNE_BASE64 = /^[A-Za-z0-9+/]+={0,2}$/
/** Une clé en bloc, où qu'elle soit dans le fichier. */
const desBlocs: Lecteur = (fichier, texte) =>
  lignesDeCle(texte).flatMap((ligne) => (LIGNE_BASE64.test(ligne) ? [{ nom: fichier, texte: ligne }] : []))

/**
 * Les valeurs secrètes de ce fichier, dans son ordre, chacune une fois. Le contenu parle d'abord (du JSON, une clé en bloc),
 * puis `nom` : celui du fichier, en minuscules et sans fin de copie, qui dit son format.
 */
export function lireLeFormat(nom: string, fichier: string, texte: string): Trouvee[] {
  const juge = jugeDe(nom)
  const json = nom.endsWith(".json") || /^\s*[{[]/.test(texte) ? analyser(texte) : undefined
  const lire = LECTEURS.find(([forme]) => forme.test(nom))?.[1] ?? duEnv
  const toutes = json
    ? [...(TERRAFORM.test(nom) ? deLEtat(json.valeur) : []), ...desFeuilles("", json.valeur, juge, 1)]
    : [...lire(fichier, texte, juge), ...desBlocs(fichier, texte, juge)]
  const vues = new Set<string>()
  return toutes.filter(({ texte }) => texte.length >= MINIMUM && !vues.has(texte) && vues.add(texte))
}
