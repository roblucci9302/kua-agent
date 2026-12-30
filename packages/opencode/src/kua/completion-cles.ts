// kua_change: module de Kua (« la complétion pendant la frappe ») : les clés écrites dans un fichier ordinaire, retirées de ce qui
// part au modèle. Pur : ni disque, ni moteur, ni réseau. Ce qui a l'air d'un secret : `secrets-formats.ts` ; la marque et les
// valeurs déjà lues dans les fichiers de secrets du projet : `secrets.ts`. Limites connues : KUA.md, « completion.ts ».
//
// Les places se cherchent dans tout le texte reçu, la fenêtre se choisit ensuite, et le remplacement vient en dernier : dans
// l'autre ordre, une coupe laisserait un morceau de clé que plus rien ne reconnaît. Du code n'est pas un fichier de secrets :
// une chaîne mêlée n'y est masquée que si son début, son nom ou sa place la trahit ; une empreinte ou un uuid passe.
import { DEBUT_MAX, FIN_MAX } from "./completion"
import { ADRESSE, aLAir, DEBUT_CONNU, deLAdresse, estDeMots, estParlant, motsDuNom } from "./secrets-formats"
import { marque, unir, type Zone } from "./secrets"

const place = (texte: string, nom: string, de: number, a: number): Zone => {
  const valeur = texte.slice(de, a)
  return { de, a, entiere: true, valeur: { nom, texte: valeur, vraie: valeur, fichiers: new Set() } }
}
/** Une clé trouvée sans nom ; la marque dit alors « un secret ». */
const SANS_NOM = ""

// --- Un début connu -------------------------------------------------------------------------------------------------

/** Rien qui fasse de ce début la suite d'un mot (`task-…`) ; un signe protégé (`\n`, `%20`) n'en est pas un. */
const A_GAUCHE = String.raw`(?:(?<![A-Za-z0-9])|(?<=\\[nrt]|%[\dA-Fa-f]{2}))`
const CLE_CONNUE = new RegExp(String.raw`${A_GAUCHE}${DEBUT_CONNU}([\w./+=-]{12,})`, "g")
const COLLE_A_UN_DEBUT = new RegExp(String.raw`${A_GAUCHE}${DEBUT_CONNU}[\w./+=-]*$`)
/** Le bout de ligne qui suffit à dire que le curseur touche un début. */
const REGARD = 200

/** `package_version`, `fadingCircle` : ce qui suit un début n'est fait que de mots. */
const queDesMots = (suite: string) => estDeMots(suite.replace(/([a-z])(?=[A-Z][a-z]{2})/g, "$1-"))

const desDebuts = (texte: string) =>
  [...texte.matchAll(CLE_CONNUE)].flatMap(({ 0: cle, 1: suite = "", index }) =>
    queDesMots(suite) ? [] : [place(texte, SANS_NOM, index, index + cle.length)],
  )

// --- Un nom parlant -------------------------------------------------------------------------------------------------

/** Un nom, ce qui le sépare de sa valeur dans les langages courants, et le guillemet qui ouvre celle-ci. */
const OUVERTURE = new RegExp(
  [
    String.raw`(?<![\w$-])([\w$-]{1,100})(?:\\{0,3}["'${"`"}])?\]?\??\s{0,10}`,
    String.raw`(?::\s{0,5}[A-Za-z][\w.<>|[\]? ]{0,40}=|:=|=>|\?\?=?|\|\|=?|[!=]==?|[:=])\s{0,40}`,
    String.raw`[A-Za-z@$]{0,2}(\\{0,3})(["'${"`"}])`,
  ].join(""),
  "g",
)
const VALEUR_MAX = 8_000
/** `Authorization` ne nomme pas une clé dans un fichier de secrets, mais bien dans du code. */
const PARLANTS_EN_CODE = new Set(["authorization", "bearer"])
/** Choisi par quelqu'un, un mot de passe peut n'être fait que de mots ; un jeton, fabriqué par un programme, jamais. */
const CHOISI = /pass|pwd|^pw$|^secrets?$/
const CLE_SEULE = /^keys?$/
const CLE_DE_SERVICE = /\b(?:api|access|private|master|encryption|signing|service|admin|license) keys?\b/

/**
 * Ce que le nom dit de la valeur. `douteux` : une clé qui peut être de cache ou de tri, la valeur doit le confirmer. `key` seul
 * ne dit rien : c'est l'attribut `key` de React.
 */
type Nom = "choisi" | "fabriqué" | "douteux"

function ceQueDitLeNom(nom: string): Nom | undefined {
  const mots = motsDuNom(nom)
  if (mots.some((mot) => PARLANTS_EN_CODE.has(mot))) return "fabriqué"
  if (!estParlant(nom) || mots.every((mot) => CLE_SEULE.test(mot))) return undefined
  const parlants = mots.filter((mot) => estParlant(mot) && !CLE_SEULE.test(mot))
  if (parlants.some((mot) => CHOISI.test(mot))) return "choisi"
  return parlants.length > 0 || CLE_DE_SERVICE.test(mots.join(" ")) ? "fabriqué" : "douteux"
}

const MOTS_D_UN_LIBELLE = 3
/** `K1-SESSION-OPEN`, `panel-generation-1` : un libellé, pas un jeton. */
const estUnLibelle = (valeur: string) =>
  estDeMots(valeur) && valeur.split(/[-_.:/]+/).filter(Boolean).length >= MOTS_D_UN_LIBELLE

/** Où finit la valeur ouverte ici : son guillemet, la fin de la ligne s'il manque encore, ou la borne. */
function finDeValeur(texte: string, debut: number, barres: number, guillemet: string) {
  const borne = Math.min(texte.length, debut + VALEUR_MAX)
  let suite = 0
  for (let ici = debut; ici < borne; ici++) {
    const signe = texte[ici]
    if (signe === "\n" && guillemet !== "`") return ici
    // Un guillemet moins protégé que l'ouvrant ferme la chaîne qui contient tout.
    if (signe === guillemet && (barres === 0 ? suite % 2 === 0 : suite <= barres)) return ici - (barres === 0 ? 0 : suite)
    suite = signe === "\\" ? suite + 1 : 0
  }
  return borne
}

/** Ce qu'un programme remplit lui-même n'est pas écrit là. */
const sansGabarits = (valeur: string) => valeur.replace(/\$\{[^{}]{0,200}\}/g, "")

/** Une phrase n'est pas un secret ; un de ses mots peut l'être (`Bearer …`). Une adresse a sa propre règle. */
function secretsDeLaValeur(valeur: string, dit: Nom): { readonly rang: number; readonly long: number }[] {
  if (ADRESSE.test(valeur)) return []
  const phrase = /\s/.test(valeur)
  return [...valeur.matchAll(/\S+/g)].flatMap(({ 0: mot, index }) => {
    const ecrit = sansGabarits(mot)
    if (!aLAir(ecrit, dit !== "douteux" && !phrase) || (dit !== "choisi" && estUnLibelle(ecrit))) return []
    return [{ rang: index, long: mot.length }]
  })
}

const desNoms = (texte: string) =>
  [...texte.matchAll(OUVERTURE)].flatMap(({ 0: tete, 1: nom = "", 2: barres = "", 3: guillemet = "", index }) => {
    const dit = ceQueDitLeNom(nom)
    if (!dit) return []
    const debut = index + tete.length
    const valeur = texte.slice(debut, finDeValeur(texte, debut, barres.length, guillemet))
    return secretsDeLaValeur(valeur, dit).map(({ rang, long }) =>
      place(texte, nom, debut + rang, debut + rang + long),
    )
  })

// --- Le mot de passe d'une adresse ----------------------------------------------------------------------------------

const UNE_ADRESSE = /[a-z][\w+.-]{0,30}:\/\/[^\s"'`<>\\]{1,2000}/gi

const desAdresses = (texte: string) =>
  [...texte.matchAll(UNE_ADRESSE)].flatMap(({ 0: adresse, index }) =>
    deLAdresse(adresse)
      .filter((passe) => aLAir(sansGabarits(passe), true))
      .flatMap((passe) => {
        const zones: Zone[] = []
        for (let ici = adresse.indexOf(passe); ici !== -1; ici = adresse.indexOf(passe, ici + passe.length))
          zones.push(place(texte, SANS_NOM, index + ici, index + ici + passe.length))
        return zones
      }),
  )

// --- Un bloc de clé privée ------------------------------------------------------------------------------------------

const TIRETS = "-----"
const BORNE_DE_BLOC = /-----(BEGIN|END) ([A-Z0-9 ]{1,60})-----/g
const PRIVE = /PRIVATE KEY/
const FIN_DE_LIGNE = /\r?\n|\\+[rn]/g
/** Ce qu'un langage met autour d'une ligne de clé : guillemets, virgules, signes de commentaire. */
const AUTOUR = /[\s"'`,;|>*#()\\]+/
const RACCORD = /^[+/]{1,3}$/
const BASE64 = /^=?[A-Za-z0-9+/]+={0,2}$/
/** `Proc-Type: 4,…`, `Version: …` : un champ, avant la clé. */
const CHAMP = /^[\s"'`]*[A-Z][\w-]{1,30}: /
const LONGUE = 16

interface Ligne {
  readonly sorte: "vide" | "longue" | "courte" | "autre"
  /** Ce qu'elle porte de la clé, sans ce qui l'entoure. */
  readonly de: number
  readonly a: number
}

function lireLigne(texte: string, debut: number, fin: number): Ligne {
  const brute = texte.slice(debut, fin)
  const mots = CHAMP.test(brute) ? [] : brute.split(AUTOUR).filter((mot) => mot && !RACCORD.test(mot))
  const [premier = "", dernier = ""] = [mots[0], mots.at(-1)]
  const ici = { de: debut + brute.indexOf(premier), a: debut + brute.lastIndexOf(dernier) + dernier.length }
  if (mots.length === 0) return { sorte: "vide", ...ici }
  if (!mots.every((mot) => BASE64.test(mot))) return { sorte: "autre", ...ici }
  // Une vraie ligne de clé mêle toujours des chiffres ou des signes ; un long nom de fonction, non.
  const courts = mots.filter((mot) => mot.length < LONGUE || !/[\d+/]/.test(mot)).length
  if (courts === 0 || (courts === 1 && mots.length > 1)) return { sorte: "longue", ...ici }
  return { sorte: mots.length === 1 ? "courte" : "autre", ...ici }
}

/** Les lignes entre deux places, une à une : la lecture s'arrête dès que la clé s'arrête. */
function* lignesDe(texte: string, debut: number, fin: number) {
  let ici = debut
  for (const { 0: saut, index } of texte.slice(debut, fin).matchAll(FIN_DE_LIGNE)) {
    yield lireLigne(texte, ici, debut + index)
    ici = debut + index + saut.length
  }
  yield lireLigne(texte, ici, fin)
}

/** Jusqu'où va la clé qui commence ici ; `entiere` : rien d'autre qu'elle jusqu'à `borne`. */
function suivreLaCle(texte: string, debut: number, borne: number) {
  let fin = debut
  let courte: Ligne | undefined
  for (const ligne of lignesDe(texte, debut, borne)) {
    if (ligne.sorte === "vide") continue
    // Une clé finit par sa ligne courte : après elle, c'est du code.
    if (ligne.sorte === "autre" || courte) return { fin, entiere: false }
    if (ligne.sorte === "courte") courte = ligne
    if (ligne.sorte === "longue" || (fin > debut && /[\d+/=]/.test(texte.slice(ligne.de, ligne.a)))) fin = ligne.a
  }
  return { fin: courte?.a ?? fin, entiere: true }
}

/** Plus long qu'aucune clé : au-delà, un fichier fait pour cela se relirait à chaque fin de bloc. */
const CLE_MAX = 50_000

/** D'où part la clé qui finit ici, quand son en-tête manque : au plus haut, du bord. */
function remonterLaCle(texte: string, plancher: number, fin: number) {
  const depart = Math.max(plancher, fin - CLE_MAX)
  const lignes = [...lignesDe(texte, depart, fin)]
  let debut = fin
  for (const [rang, { sorte, de }] of [...lignes.entries()].reverse()) {
    if (sorte === "vide") continue
    // Courte, elle est la dernière de la clé, ou la première du texte, coupée par le bord.
    if (sorte === "autre" || (sorte === "courte" && debut < fin && (rang > 0 || depart > 0))) break
    debut = de
  }
  return debut
}

function desBlocs(texte: string) {
  const zones: Zone[] = []
  const bornes = [...texte.matchAll(BORNE_DE_BLOC)].map(({ 0: ecrite, 1: sens, 2: sorte = "", index }) => ({
    ouvre: sens === "BEGIN",
    prive: PRIVE.test(sorte),
    de: index,
    a: index + ecrite.length,
  }))
  for (const [rang, { ouvre, prive, de, a }] of bornes.entries()) {
    if (!prive || a <= (zones.at(-1)?.a ?? 0)) continue
    if (!ouvre) {
      const debut = remonterLaCle(texte, bornes[rang - 1]?.a ?? 0, de)
      if (debut < de) zones.push(place(texte, SANS_NOM, debut, a))
      continue
    }
    const tirets = texte.indexOf(TIRETS, a)
    const borne = tirets === -1 ? texte.length : tirets
    const { fin, entiere } = suivreLaCle(texte, a, borne)
    // Un en-tête seul, ou deux constantes qui nomment les bornes, ne montrent aucune clé.
    if (fin === a) continue
    const suivante = bornes[rang + 1]
    const fermee = entiere && suivante?.ouvre === false && suivante.de === borne
    zones.push(place(texte, SANS_NOM, de, fermee ? suivante.a : fin))
  }
  return zones
}

// --- Ce qui part ----------------------------------------------------------------------------------------------------

/** Les clés que leur forme, leur nom ou leur place trahit, sans rien savoir du projet. */
export const zonesParLaForme = (texte: string): Zone[] =>
  unir([...desDebuts(texte), ...desNoms(texte), ...desAdresses(texte), ...desBlocs(texte)])

/** Ce morceau du texte, chaque zone remplacée par sa marque ; une zone à cheval sur un bord l'est en entier. */
function masquerEntre(texte: string, zones: readonly Zone[], debut: number, fin: number) {
  const morceaux: string[] = []
  let ici = debut
  for (const { de, a, valeur } of zones) {
    if (a <= debut || de >= fin) continue
    morceaux.push(texte.slice(ici, Math.max(ici, de)), marque(valeur.nom))
    ici = a
  }
  return morceaux.join("") + texte.slice(ici, Math.max(ici, fin))
}

/**
 * Ce qui entoure le curseur, sans les clés ; `undefined` : le curseur est dans une clé, juste après elle, ou collé au début
 * d'une clé qui s'écrit, et rien ne doit partir. `connues` : où se montrent les valeurs des fichiers de secrets du projet.
 */
export function sansLesCles(
  { debut, fin }: { readonly debut: string; readonly fin: string },
  connues: (texte: string) => Zone[],
): { debut: string; fin: string } | undefined {
  const texte = debut + fin
  const curseur = debut.length
  const bout = debut.slice(-REGARD)
  if (COLLE_A_UN_DEBUT.test(bout)) return undefined
  // Une valeur connue dont l'écriture commence : le texte s'arrête au curseur comme à une coupure.
  if (connues(bout).some(({ a }) => a === bout.length)) return undefined
  const zones = unir([...zonesParLaForme(texte), ...connues(texte)])
  if (zones.some(({ de, a }) => de < curseur && curseur <= a)) return undefined
  return {
    debut: masquerEntre(texte, zones, Math.max(0, curseur - DEBUT_MAX), curseur),
    fin: masquerEntre(texte, zones, curseur, Math.min(texte.length, curseur + FIN_MAX)),
  }
}

/** Le modèle recopie la marque, entière ou coupée : ce ne serait pas du code. */
export const montreLaMarque = (reponse: string) => reponse.includes("[valeur de ") || reponse.includes("masquée par Kua")
