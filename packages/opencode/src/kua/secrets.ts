// kua_change: module de Kua (« les secrets d'un projet, masqués ») : ce qui est un secret dans un fichier, et comment un texte
// en est débarrassé avant de partir chez le fabricant du modèle. Pur : ni disque, ni moteur. La lecture : `secrets-projet.ts`.
//
// Un secret se reconnaît à son AIR : lettres et chiffres mêlés, et rien qui ressemble à un mot, une version, une adresse ou un
// chemin. Un nom parlant (`API_KEY`) abaisse seulement la longueur demandée. Masquer trop gêne l'agent, masquer trop peu
// laisse partir une clé : dans le doute, une valeur mêlée est masquée. Limites connues : KUA.md, « Secrets masqués ».

/** Rien de plus court n'est cherché : un morceau si petit se trouverait partout. */
const MINIMUM = 8
const SANS_NOM_PARLANT = 12
const LIGNE_DE_CLE = 16

// --- Les fichiers ---------------------------------------------------------------------------------------------------

const MODELE_A_REMPLIR = /\.(?:example|sample|template)$/
const FICHIERS = /^\.env|^credentials\.json$|^service-account.*\.json$|\.(?:pem|key)$|^\.npmrc$/

export function estFichierDeSecrets(nom: string) {
  const petit = nom.toLowerCase()
  return FICHIERS.test(petit) && !MODELE_A_REMPLIR.test(petit)
}

const FICHIERS_EN_PLUS = [
  /\.env(?:\.|$)|^\.dev\.vars/,
  /^id_(?:rsa|dsa|ecdsa|ed25519)(?!.*\.pub$)/,
  /\.(?:p8|p12|pfx|ppk|jks|keystore)$/,
  /\.(?:tfvars|tfstate)(?:\.|$)/,
  /^(?:\.git-)?credentials(?:\.(?:ya?ml|toml|ini))?$|^auth\.json$/,
  /^service[-_]?account.*\.json$|^client_secret.*\.json$|firebase-adminsdk.*\.json$/,
  /^[._]netrc$|^\.(?:pgpass|pypirc|htpasswd)$/,
  /^secrets?\.(?:ya?ml|json|toml)$|\.(?:secrets?|token)$/,
]
const DOSSIERS = new Set(["secrets", ".ssh", ".aws", ".kube", ".gnupg"])
/** La copie d'un fichier de secrets en est un : `cle.pem.old`, `id_rsa~`. */
const COPIE = /(?:\.(?:bak|backup|old|orig)|~)+$/
const IMPROPRE = /^[a-z][\w+.-]*:|[\0-\x1f\x7f]/

/**
 * Pour la complétion : rien de ce fichier ne doit partir. `relatif` : son chemin dans le projet, tel que l'éditeur l'envoie.
 * Plus large que la liste ci-dessus, où l'agent lit quels fichiers masquer. Un chemin vide, absolu, ou qui sort du projet
 * est refusé de même : on ne sait pas ce qu'il désigne.
 */
export function estCheminDeSecrets(relatif: string) {
  const chemin = relatif.normalize("NFKC").toLowerCase()
  if (IMPROPRE.test(chemin)) return true
  const ecrits = chemin.split(/[\\/]/)
  if (ecrits.includes("..")) return true
  // Windows ignore les points et les blancs en fin de nom.
  const noms = ecrits.filter((nom) => nom !== ".").map((nom) => nom.replace(/[. ]+$/, ""))
  if (noms.length === 0 || noms.includes("")) return true
  if (noms.some((un) => DOSSIERS.has(un))) return true
  const nom = (noms.at(-1) ?? "").replace(COPIE, "")
  if (MODELE_A_REMPLIR.test(nom)) return false
  return estFichierDeSecrets(nom) || FICHIERS_EN_PLUS.some((sorte) => sorte.test(nom))
}

const JOKERS = /^(\**)([^*?]*)(\**)$/
/** Sous un joker, un motif ne nomme un fichier de secrets que s'il en dit la sorte : `*.env` oui, `*.json` non. */
const SORTES = /^(?:\.env|\.pem|\.key|\.npmrc|credentials|service-account)/

/** Ce motif, d'une carte ou d'une règle écrite, nomme-t-il ce fichier ? `cat *` n'en nomme aucun. */
export function nomme(motif: string, fichier: string) {
  const nom = fichier.toLowerCase()
  return [motif, ...motif.split(/[\s;&|()<>`$={},"'\\]+/)].some((mot) => {
    const [, avant, coeur, apres] = JOKERS.exec(mot.toLowerCase().split("/").at(-1) ?? "") ?? []
    if (!coeur) return false
    if (!avant && !apres) return coeur === nom
    if (!SORTES.test(coeur)) return false
    if (avant && apres) return nom.includes(coeur)
    return avant ? nom.endsWith(coeur) : nom.startsWith(coeur)
  })
}

// --- Ce qui est secret ----------------------------------------------------------------------------------------------

const PARLANTS =
  /^(?:secrets?|tokens?|pass(?:word|wd|phrase|code)?s?|\w*passw(?:or)?d|pwd|pw|keys?|credentials?|auth|salt|jwt|(?:auth|access|refresh)token|api(?:key|secret|token)|(?:access|secret|private|master)key)$/
/** `AUTH_USER`, `TOKEN_MODEL` : le dernier mot dit que ce n'est pas le secret lui-même. */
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
const MOT = /^(?:[a-z]{1,15}|[A-Z]{1,15}|[A-Z][a-z]{1,14}|\d+)$/
/** `s3`, `db1`, `4o`, `v20`, `k8s`, `e2e`. */
const MOT_ET_CHIFFRES = /^(?:[a-z]\d{1,2}[a-z]|[a-z]{1,12}\d{1,4}|[A-Z]{1,8}\d{1,4}|v?\d{1,4}[a-z]{1,3})$/
const MOTS_CHIFFRES_MAX = 2

/** `eu-central-1`, `claude-sonnet-4-5-20250929` : des mots et des nombres. */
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

const ADRESSE = /^[a-z][\w+.:-]*:\/\//i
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
function deLAdresse(valeur: string) {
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

function deLaValeur(nom: string, brute: string): Trouvee[] {
  const valeur = brute.trim()
  if (valeur.length < MINIMUM) return []
  if (TETE.test(valeur)) return lignesDeCle(valeur).map((texte) => ({ nom, texte }))
  const json = /^[{[]/.test(valeur) ? duJson(valeur) : undefined
  if (json) return json
  if (valeur.includes("\n")) return valeur.split("\n").flatMap((ligne) => deLaValeur(nom, ligne))
  const textes = ADRESSE.test(valeur) ? deLAdresse(valeur) : aLAir(valeur, estParlant(nom)) ? [valeur] : []
  return textes.map((texte) => ({ nom, texte }))
}

/** Bornée : sans cela, un fichier fait de guillemets se relirait en entier à chacun d'eux. */
const PAIRE_JSON = /"((?:[^"\\]|\\.){1,100})"\s{0,20}:\s{0,20}"((?:[^"\\]|\\.){0,8000})"/g

/**
 * Sans récursion : un fichier peut imbriquer autant de listes qu'il veut. Abîmé, il se lit paire par paire ; sans aucune
 * paire, ce n'en est pas : `undefined`.
 */
function duJson(texte: string): Trouvee[] | undefined {
  const lu = ((): { readonly valeur: unknown } | undefined => {
    try {
      return { valeur: JSON.parse(texte) }
    } catch {
      return undefined
    }
  })()
  if (!lu) {
    const paires = [...texte.matchAll(PAIRE_JSON)]
    return paires.length ? paires.flatMap(([, nom = "", valeur = ""]) => feuille(nom, valeur)) : undefined
  }
  const trouvees: Trouvee[] = []
  const reste: [string, unknown][] = [["", lu.valeur]]
  for (let un = reste.pop(); un !== undefined; un = reste.pop()) {
    const [nom, valeur] = un
    if (typeof valeur === "string") trouvees.push(...feuille(nom, valeur))
    if (typeof valeur !== "object" || valeur === null) continue
    const dedans = Array.isArray(valeur) ? valeur.map((une): [string, unknown] => [nom, une]) : Object.entries(valeur)
    for (const suivant of dedans.reverse()) reste.push(suivant)
  }
  return trouvees
}

/** Une chaîne d'un fichier JSON ; un texte JSON dans une chaîne n'est pas relu, faute de quoi rien ne bornerait la lecture. */
const feuille = (nom: string, valeur: string) => (/^\s*[{[]/.test(valeur) ? [] : deLaValeur(nom, valeur))

const LIGNE_ENV = /^[ \t]*(?:#[ \t]*)?(?:export[ \t]+)?([^\s=]+?)(?:[ \t]*=|:[ \t])[ \t]*(.*)$/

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
function duEnv(texte: string): Trouvee[] {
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
        trouvees.push(...deLaValeur(nom, dedans))
        trouvees.push(...deLaValeur(nom, dedans.replace(/\\n/g, "\n").replace(/\\(["'`\\$])/g, "$1")))
        continue
      }
      sansFin.add(guillemet)
    }
    for (const une of [valeur, valeur.replace(/\s#.*$/, ""), valeur.replace(/#.*$/, "")])
      trouvees.push(...deLaValeur(nom, une))
  }
  return trouvees
}

/** Un fichier de clé sans en-tête : une clé par ligne. */
const duFichierDeCle = (nom: string, texte: string) =>
  TETE.test(texte)
    ? lignesDeCle(texte).map((ligne) => ({ nom, texte: ligne }))
    : texte.split("\n").flatMap((ligne) => (aLAir(ligne.trim(), true) ? [{ nom, texte: ligne.trim() }] : []))

/** Les valeurs secrètes de ce fichier, dans son ordre, chacune une fois. */
export function lire(fichier: string, texte: string): Trouvee[] {
  const nom = fichier.toLowerCase()
  const toutes = nom.endsWith(".json") ? (duJson(texte) ?? []) : /\.(?:pem|key)$/.test(nom) ? duFichierDeCle(fichier, texte) : duEnv(texte)
  const vues = new Set<string>()
  return toutes.filter(({ texte }) => texte.length >= MINIMUM && !vues.has(texte) && vues.add(texte))
}

// --- Masquer --------------------------------------------------------------------------------------------------------

export interface Valeur extends Trouvee {
  /** À leur vraie place. */
  readonly fichiers: Set<string>
}
interface Zone {
  readonly de: number
  readonly a: number
  readonly valeur: Valeur
  /** La valeur est là tout entière, et non coupée par un bord. */
  readonly entiere: boolean
}

/** Un nom vient d'un fichier : il ne s'affiche que court et sans rien qui fasse une phrase. */
const NOM_SUR = /^[\w.-]{1,60}$/
const marque = (nom: string) => `[valeur de ${NOM_SUR.test(nom) ? nom : "un secret"} masquée par Kua]`
const MARQUES = /\[valeur de [^\]\n]{1,60} masquée par Kua\]/g

/** Ce qui suit une coupure : la fin du texte, ou ce que nos outils écrivent là où ils coupent. */
const APRES_COUPURE = /\s*(?:$|\.{3}|…|<shell_metadata>)/y
/** Et ce qui la précède ; après « saved to: … », la suite d'une longue sortie reprend n'importe où. */
const AVANT_COUPURE = /(?:^|\.{3}|…|(?:saved to: [^\n]*|view specific sections\.|to save context\.))\s*$/
const REGARD_MAX = 1_000
/** Un mot ordinaire par lequel commence une valeur. */
const MOT_SEUL = /^\p{Ll}{1,11}$/u
/** Le début que partagent toutes les clés d'une sorte (`sb_publishable_`), ou l'en-tête d'un jeton : il ne dit rien de la valeur. */
const DEBUT_COMMUN = /^(?:[a-z]{2,11}[-_]){1,2}$|^eyJ(?:hbGci|0eXAi)[A-Za-z0-9_-]{0,40}$/
const ditPeu = (debut: string) => MOT_SEUL.test(debut) || DEBUT_COMMUN.test(debut)

/** Dans un diff, git rappelle après `@@ … @@` une ligne du fichier, et la coupe sans le dire. */
const RAPPEL_DE_GIT = /(?:^|\n)@@+ -[^\n]*$/
const RAPPEL_MAX = 300

function finCoupee(texte: string, fin: number) {
  APRES_COUPURE.lastIndex = fin
  if (APRES_COUPURE.test(texte)) return true
  return /[\r\n]/.test(texte.charAt(fin)) && RAPPEL_DE_GIT.test(texte.slice(Math.max(0, fin - RAPPEL_MAX), fin))
}
const debutCoupe = (texte: string, debut: number) => {
  // `^` ne vaut le début du texte que si le regard y va.
  const depuis = Math.max(0, debut - REGARD_MAX)
  return AVANT_COUPURE.test((depuis > 0 ? "|" : "") + texte.slice(depuis, debut))
}

function ranger(index: Map<string, Valeur[]>, cle: string, valeur: Valeur) {
  const liste = index.get(cle)
  if (liste) liste.push(valeur)
  else index.set(cle, [valeur])
}

/** Les valeurs connues, et le texte sans elles. Le coût suit la longueur du texte, pas le nombre de valeurs. */
export class Masque {
  private readonly valeurs = new Map<string, Valeur>()
  /** Par leurs premiers, puis par leurs derniers caractères. */
  private readonly debuts = new Map<string, Valeur[]>()
  private readonly fins = new Map<string, Valeur[]>()

  ajouter(fichier: string, trouvees: readonly Trouvee[]) {
    for (const { nom, texte } of trouvees)
      // Dans une sortie JSON, un guillemet ou une barre s'écrit en deux caractères.
      for (const forme of new Set([texte, JSON.stringify(texte).slice(1, -1)])) {
        const connue = this.valeurs.get(forme)
        if (connue) {
          connue.fichiers.add(fichier)
          continue
        }
        const valeur = { nom, texte: forme, fichiers: new Set([fichier]) }
        this.valeurs.set(forme, valeur)
        ranger(this.debuts, forme.slice(0, MINIMUM), valeur)
        ranger(this.fins, forme.slice(-MINIMUM), valeur)
      }
  }

  /** `passe` : les valeurs que l'utilisateur a accepté de laisser voir cette fois, ou données lui-même. */
  masquer(texte: string, passe: (valeur: Valeur) => boolean = () => false) {
    if (this.valeurs.size === 0) return texte
    const zones: Zone[] = []
    const noter = (de: number, a: number, valeur: Valeur) => {
      if (!passe(valeur)) zones.push({ de, a, valeur, entiere: a - de === valeur.texte.length })
    }
    for (let ici = 0; ici + MINIMUM <= texte.length; ici++) {
      const huit = texte.slice(ici, ici + MINIMUM)
      for (const valeur of this.debuts.get(huit) ?? []) {
        const long = valeur.texte.length
        let commun = MINIMUM
        while (commun < long && texte[ici + commun] === valeur.texte[commun]) commun++
        const fin = ici + commun
        if (commun === long || (finCoupee(texte, fin) && !ditPeu(texte.slice(ici, fin)))) noter(ici, fin, valeur)
      }
      for (const valeur of this.fins.get(huit) ?? []) {
        const long = valeur.texte.length
        const fin = ici + MINIMUM
        let commun = MINIMUM
        while (commun < long && fin > commun && texte[fin - commun - 1] === valeur.texte[long - commun - 1]) commun++
        // Entière, elle a été vue par son début.
        const debut = fin - commun
        if (commun < long && debutCoupe(texte, debut) && !MOT_SEUL.test(texte.slice(debut, fin))) noter(debut, fin, valeur)
      }
    }
    return remplacer(texte, zones)
  }
}

/** Une valeur entière est sûre, un morceau peut être le début d'une autre ; à égalité, la plus longue. */
const plusSure = (une: Zone, autre: Zone) =>
  une.entiere === autre.entiere ? une.valeur.texte.length > autre.valeur.texte.length : une.entiere

/** Des zones qui se chevauchent n'en font qu'une, au nom de la plus sûre : aucun reste ne dépasse. */
function remplacer(texte: string, zones: Zone[]) {
  if (zones.length === 0) return texte
  zones.sort((une, autre) => une.de - autre.de || autre.a - une.a)
  const unies: Zone[] = []
  for (const zone of zones) {
    const avant = unies.at(-1)
    if (!avant || zone.de >= avant.a) {
      unies.push(zone)
      continue
    }
    const { valeur, entiere } = plusSure(zone, avant) ? zone : avant
    unies[unies.length - 1] = { de: avant.de, a: Math.max(avant.a, zone.a), valeur, entiere }
  }
  const morceaux: string[] = []
  let ici = 0
  for (const { de, a, valeur } of unies) {
    morceaux.push(texte.slice(ici, de), marque(valeur.nom))
    ici = a
  }
  return morceaux.join("") + texte.slice(ici)
}

// --- Écrire ---------------------------------------------------------------------------------------------------------

const REFUS =
  "Kua hides the values of this project's secrets: what you wrote holds the placeholder that stands for one, not the value itself. Nothing was written. Leave the lines that hold a secret as they are, and change only the others."

const APPEL_REFUSE =
  "Kua hides the values of this project's secrets: this call holds the placeholder that stands for one, not the value itself. It was not run, because it could put the placeholder where the real value belongs. Leave the lines that hold a secret as they are, and change only the others."

const compter = (texte: string) => texte.match(MARQUES)?.length ?? 0

/** L'agent ne connaît pas la valeur : écrire la marque à sa place l'effacerait. Un fichier qui la contenait déjà s'édite. */
export function gardeDesMarques(avant: string, propose: string) {
  if (compter(propose) > compter(avant)) throw new Error(REFUS)
}

/** Les outils qui lancent, écrivent un carnet, ou appellent eux-mêmes un outil MCP. Les autres peuvent citer la marque. */
const LANCEURS = new Set(["bash", "background_process", "execute", "notebook_edit", "notebook_execute"])

/** Une commande, ou un outil MCP (sans nom ici) : Kua ne voit pas ce qu'ils écrivent, et refuse donc l'appel avant toute carte. */
export function gardeDeLAppel(args: unknown, outil?: string) {
  if (outil !== undefined && !LANCEURS.has(outil)) return
  if (compter(JSON.stringify(args) ?? "") > 0) throw new Error(APPEL_REFUSE)
}
