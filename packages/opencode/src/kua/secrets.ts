// kua_change: module de Kua (« les secrets d'un projet, masqués ») : quels fichiers portent des secrets, et comment un texte est
// débarrassé de leurs valeurs avant de partir chez le fabricant du modèle. Pur : ni disque, ni moteur. Ce qui est une valeur
// secrète dans un fichier : `secrets-formats.ts`. La lecture : `secrets-projet.ts`.
import { lireLeFormat, MINIMUM, type Trouvee } from "./secrets-formats"

// --- Les fichiers ---------------------------------------------------------------------------------------------------

const MODELE_A_REMPLIR = /\.(?:example|sample|template)$/
/** La copie d'un fichier de secrets en est un : `cle.pem.old`, `id_rsa~`. */
const COPIE = /(?:\.(?:bak|backup|old|orig)|~)+$/
export const sansCopie = (nom: string) => nom.toLowerCase().replace(COPIE, "")

const TEXTES = [
  /^\.env|\.env(?:\.|$)|^\.dev\.vars/,
  /^id_(?:rsa|dsa|ecdsa|ed25519)(?!.*\.pub$)|\.(?:pem|key|p8|ppk)$/,
  /\.(?:tfvars|tfstate)(?:\.|$)/,
  /^(?:\.git-)?credentials(?:\.(?:json|ya?ml|toml|ini))?$|^auth\.json$/,
  /^service[-_]?account.*\.json$|^client_secret.*\.json$|firebase-adminsdk.*\.json$/,
  /^[._]netrc$|^\.(?:npmrc|pgpass|pypirc|htpasswd)$/,
  /^secrets?\.(?:ya?ml|json|toml)$|\.(?:secrets?|token)$/,
]

/** Un texte dont l'agent apprend les valeurs, pour les masquer. Seul son nom est jugé. */
export function estFichierDeSecrets(nom: string) {
  const vrai = sansCopie(nom)
  return !MODELE_A_REMPLIR.test(vrai) && TEXTES.some((sorte) => sorte.test(vrai))
}

/** Illisibles comme du texte : l'agent n'y apprendrait rien, et un `debug.keystore` ne mérite aucun avertissement. */
const ILLISIBLES = /\.(?:p12|pfx|jks|keystore)$/
const DOSSIERS = new Set(["secrets", ".ssh", ".aws", ".kube", ".gnupg"])
const IMPROPRE = /^[a-z][\w+.-]*:|[\0-\x1f\x7f]/

/**
 * Pour la complétion : rien de ce fichier ne doit partir. `relatif` : son chemin dans le projet, tel que l'éditeur l'envoie.
 * Aux fichiers que l'agent masque s'ajoutent les illisibles et des dossiers entiers. Un chemin vide, absolu, ou qui sort du
 * projet est refusé de même : on ne sait pas ce qu'il désigne.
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
  const nom = noms.at(-1) ?? ""
  return estFichierDeSecrets(nom) || ILLISIBLES.test(sansCopie(nom))
}

const JOKERS = /^(\**)([^*?]*)(\**)$/
/** Sous un joker, un motif ne nomme un fichier de secrets que s'il en dit la sorte : `*.env` oui, `*.json` non. */
const SORTES = [
  /^\.(?:env|dev\.vars|pem|key|p8|ppk|tfvars|tfstate|secrets?|token)/,
  /^(?:[._]netrc|\.(?:npmrc|pgpass|pypirc|htpasswd|git-credentials)|id_(?:rsa|dsa|ecdsa|ed25519))/,
  /^(?:credentials|service[-_]?account|client_secret|firebase-adminsdk|auth\.json|secrets?(?:\.|$))/,
]

/** Ce motif, d'une carte ou d'une règle écrite, nomme-t-il ce fichier ? `cat *` n'en nomme aucun. */
export function nomme(motif: string, fichier: string) {
  const nom = fichier.toLowerCase()
  return [motif, ...motif.split(/[\s;&|()<>`$={},"'\\]+/)].some((mot) => {
    const [, avant, coeur, apres] = JOKERS.exec(mot.toLowerCase().split("/").at(-1) ?? "") ?? []
    if (!coeur) return false
    if (!avant && !apres) return coeur === nom
    if (!SORTES.some((sorte) => sorte.test(coeur))) return false
    if (avant && apres) return nom.includes(coeur)
    return avant ? nom.endsWith(coeur) : nom.startsWith(coeur)
  })
}

/** Les valeurs secrètes de ce fichier, dans son ordre, chacune une fois. D'une copie, le format est celui de l'original. */
export const lire = (fichier: string, texte: string): Trouvee[] => lireLeFormat(sansCopie(fichier), fichier, texte)

// --- Masquer --------------------------------------------------------------------------------------------------------

export interface Valeur extends Trouvee {
  /** Telle que lue dans son fichier ; `texte` est l'écriture cherchée. */
  readonly vraie: string
  /** À leur vraie place. */
  readonly fichiers: Set<string>
}
/** Ce qu'un texte montre d'une valeur, de `de` à `a` exclu. */
export interface Zone {
  readonly de: number
  readonly a: number
  readonly valeur: Valeur
  /** La valeur est là tout entière, et non coupée par un bord. */
  readonly entiere: boolean
}

/** Un nom vient d'un fichier : il ne s'affiche que court et sans rien qui fasse une phrase. */
const NOM_SUR = /^[\w.-]{1,60}$/
export const marque = (nom: string) => `[valeur de ${NOM_SUR.test(nom) ? nom : "un secret"} masquée par Kua]`
const MARQUES = /\[valeur de [^\]\n]{1,60} masquée par Kua\]/g

/**
 * Ce qui suit une coupure : la fin du texte, ou ce que nos outils écrivent là où ils coupent. Elle a pu tomber dans un signe
 * protégé (`\u0026`), dont il reste un bout.
 */
const APRES_COUPURE = /\\*(?:u[\da-fA-F]{0,3})?\s*(?:$|\.{3}|…|<shell_metadata>)/y
/** Et ce qui la précède ; après « saved to: … », la suite d'une longue sortie reprend n'importe où. */
const AVANT_COUPURE = /(?:^|\.{3}|…|(?:saved to: [^\n]*|view specific sections\.|to save context\.))\s*u?[\da-fA-F]{0,4}$/
const REGARD_MAX = 1_000
/** Un mot ordinaire par lequel commence une valeur. */
const MOT_SEUL = /^\p{Ll}{1,11}$/u
/** Le début que partagent toutes les clés d'une sorte (`sb_publishable_`), ou l'en-tête d'un jeton : il ne dit rien de la valeur. */
const DEBUT_COMMUN = /^(?:[a-z]{2,11}[-_]){1,2}$|^eyJ(?:hbGci|0eXAi)[A-Za-z0-9_-]{0,40}$/
const ditPeu = (debut: string) => MOT_SEUL.test(debut) || DEBUT_COMMUN.test(debut)

/** Dans un diff, git rappelle après `@@ … @@` une ligne du fichier, et la coupe sans le dire. */
const FIN_DE_RAPPEL = /\\*(?:u[\da-fA-F]{0,3})?[\r\n]/y
const RAPPEL_DE_GIT = /(?:^|\n)@@+ -[^\n]*$/
const RAPPEL_MAX = 300

function finCoupee(texte: string, fin: number) {
  APRES_COUPURE.lastIndex = fin
  if (APRES_COUPURE.test(texte)) return true
  FIN_DE_RAPPEL.lastIndex = fin
  return FIN_DE_RAPPEL.test(texte) && RAPPEL_DE_GIT.test(texte.slice(Math.max(0, fin - RAPPEL_MAX), fin))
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

/** Un signe protégé, une fois ou plusieurs : un JSON se range dans la chaîne d'un autre. */
const PROTEGE = /\\+(?:u([\da-fA-F]{4})|(["'/bfnrt]))?/g
const SIGNES: Readonly<Record<string, string>> = { b: "\b", f: "\f", n: "\n", r: "\r", t: "\t" }

/**
 * Ce texte tel qu'un programme le lirait, et la place d'où vient chacun de ses caractères. Go et .NET codent `&`, `<` et `>`, PHP
 * protège `/`, Python code les accents : une seule lecture les défait tous, sans garder une valeur sous chaque écriture. Une barre
 * seule disparaît : `\\\u0026` est une barre puis `&`, et rien ne dit où l'une finit.
 */
function deplier(texte: string) {
  const places = new Uint32Array(texte.length + 1)
  const morceaux: string[] = []
  let long = 0
  let ici = 0
  const copier = (fin: number) => {
    morceaux.push(texte.slice(ici, fin))
    for (; ici < fin; ici++) places[long++] = ici
  }
  for (const { 0: ecrit, 1: nombre, 2: signe, index } of texte.matchAll(PROTEGE)) {
    copier(index)
    const lu = nombre ? String.fromCharCode(Number.parseInt(nombre, 16)) : signe && (SIGNES[signe] ?? signe)
    if (lu) {
      places[long++] = index
      morceaux.push(lu)
    }
    ici = index + ecrit.length
  }
  copier(texte.length)
  places[long] = texte.length
  return { lu: morceaux.join(""), places }
}

/** Telle quelle, dans un JSON, et telle que `deplier` la rend. Sans guillemet ni barre, elles n'en font qu'une. */
const formesDe = (texte: string) => new Set([texte, JSON.stringify(texte).slice(1, -1), deplier(texte).lu])

/** Les valeurs connues, et le texte sans elles. Le coût suit la longueur du texte, pas le nombre de valeurs. */
export class Masque {
  private readonly valeurs = new Map<string, Valeur>()
  /** Par leurs premiers, puis par leurs derniers caractères. */
  private readonly debuts = new Map<string, Valeur[]>()
  private readonly fins = new Map<string, Valeur[]>()

  ajouter(fichier: string, trouvees: readonly Trouvee[]) {
    for (const { nom, texte } of trouvees)
      for (const forme of formesDe(texte)) {
        const connue = this.valeurs.get(forme)
        if (connue) {
          connue.fichiers.add(fichier)
          continue
        }
        const valeur = { nom, vraie: texte, texte: forme, fichiers: new Set([fichier]) }
        this.valeurs.set(forme, valeur)
        ranger(this.debuts, forme.slice(0, MINIMUM), valeur)
        ranger(this.fins, forme.slice(-MINIMUM), valeur)
      }
  }

  /** `passe` : les valeurs que l'utilisateur a accepté de laisser voir cette fois, ou données lui-même. */
  masquer(texte: string, passe: (valeur: Valeur) => boolean = () => false) {
    return remplacer(texte, this.zones(texte, passe))
  }

  /** Où ces valeurs se montrent dans ce texte, sans ordre ; elles peuvent se chevaucher. */
  zones(texte: string, passe: (valeur: Valeur) => boolean = () => false): Zone[] {
    if (this.valeurs.size === 0) return []
    const zones = this.chercher(texte, passe)
    if (texte.includes("\\")) {
      const { lu, places } = deplier(texte)
      for (const zone of this.chercher(lu, passe)) zones.push({ ...zone, de: places[zone.de] ?? 0, a: places[zone.a] ?? texte.length })
    }
    return zones
  }

  private chercher(texte: string, passe: (valeur: Valeur) => boolean) {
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
    return zones
  }
}

/** Une valeur entière est sûre, un morceau peut être le début d'une autre ; à égalité, la plus longue. */
const plusSure = (une: Zone, autre: Zone) =>
  une.entiere === autre.entiere ? une.valeur.texte.length > autre.valeur.texte.length : une.entiere

/** Des zones qui se chevauchent n'en font qu'une, au nom de la plus sûre : aucun reste ne dépasse. Dans l'ordre du texte. */
export function unir(zones: Zone[]): Zone[] {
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
  return unies
}

function remplacer(texte: string, zones: Zone[]) {
  if (zones.length === 0) return texte
  const morceaux: string[] = []
  let ici = 0
  for (const { de, a, valeur } of unir(zones)) {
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
