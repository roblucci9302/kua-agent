// kua_change: module de Kua (« la complétion pendant la frappe ») : les clés écrites dans un fichier ordinaire, retirées de ce qui
// part au modèle. Pur : ni disque, ni moteur, ni réseau. Ce qui a l'air d'un secret : `secrets-formats.ts` ; la marque et les
// valeurs déjà lues dans les fichiers de secrets du projet : `secrets.ts`. Limites connues : KUA.md, « completion.ts ».
//
// Les places se cherchent dans tout le texte reçu, la fenêtre se choisit ensuite, et le remplacement vient en dernier : dans
// l'autre ordre, une coupe laisserait un morceau de clé que plus rien ne reconnaît. Du code n'est pas un fichier de secrets :
// une chaîne mêlée n'y est masquée que si son début, son nom ou sa place la trahit ; une empreinte ou un uuid passe.
import { DEBUT_MAX, FIN_MAX } from "./completion"
import { ADRESSE, aLAir, DEBUT_CONNU, deLAdresse, estDeMots, estOrdinaire, estParlant, motsDuNom } from "./secrets-formats"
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
/** Ceux de l'agent, et d'autres que la frappe seule reconnaît. */
const DEBUT = `(?:${DEBUT_CONNU}|GOCSPX-|gsk_|xai-|xapp-|sb_secret_|dop_v1_)`
const CLE_CONNUE = new RegExp(String.raw`${A_GAUCHE}${DEBUT}([\w./+=-]{12,})`, "g")
const COLLE_A_UN_DEBUT = new RegExp(String.raw`${A_GAUCHE}${DEBUT}[\w./+=-]*$`)
/** Le bout de ligne qui suffit à dire que le curseur touche un début. */
const REGARD = 200

/** `package_version`, `fadingCircle` : ce qui suit un début n'est fait que de mots. */
const queDesMots = (suite: string) => estDeMots(suite.replace(/([a-z])(?=[A-Z][a-z]{2})/g, "$1-"))

const desDebuts = (texte: string) =>
  [...texte.matchAll(CLE_CONNUE)].flatMap(({ 0: cle, 1: suite = "", index }) =>
    queDesMots(suite) ? [] : [place(texte, SANS_NOM, index, index + cle.length)],
  )

// --- Un nom parlant -------------------------------------------------------------------------------------------------
//
// Une règle de voisinage, la même dans tous les langages : un nom parlant rend suspect ce qui le suit sur sa ligne,
// même coupée. Entre guillemets, l'air d'un secret suffit ; sans guillemets, il en faut plus, car le code est plein de noms.

/** Ce que portent tous les noms parlants : sans l'un d'eux, une ligne ne se lit pas plus loin. */
const PEUT_PARLER = /pass|pwd?|secret|token|key|credential|auth|salt|jwt|bearer|curl/i
/** `Authorization` ne nomme pas une clé dans un fichier de secrets, mais bien dans du code. */
const PARLANTS_EN_CODE = new Set(["authorization", "bearer"])
/** Choisi par quelqu'un, un mot de passe peut n'être fait que de mots ; un jeton, fabriqué par un programme, jamais. */
const CHOISI = /pass|pwd|^pw$|^secrets?$/
/** Il reçoit nom et mot de passe sans les nommer. */
const COMMANDE = "curl"
const CLE_SEULE = /^keys?$/
const SERVICES = "api|access|private|master|encryption|signing|service|admin|license"
const CLE_DE_SERVICE = new RegExp(String.raw`\b(?:${SERVICES}) keys?\b`)
/** `${NOM:-…}`, `${mon.nom:…}`, `${NOM-…}` : le nom, et ce qui le sépare de sa valeur par défaut. */
const NOM_DE_GABARIT = String.raw`(?:[\w.-]{1,80}(?=:)|[\w.]{1,80}(?=[-=]))`
const PAR_DEFAUT = new RegExp(String.raw`(\$\{${NOM_DE_GABARIT}(?::[-=]?|[-=])["']?)([^\s{}"'${"`"}]{1,500})["']?\}`, "g")
/** `API key` en est un aussi ; suivi de `.busy` ou `.v1`, un mot n'est pas le dernier de ce qu'il nomme. */
const UN_NOM = new RegExp(
  String.raw`(?<=\$\{)${NOM_DE_GABARIT}|(?<![\w$-])[\w$-]{1,100}(?:(?<=\b(?:${SERVICES}))\skeys?)?(?![\w$-]|\.\w)`,
  "gi",
)

/**
 * Ce que le nom dit de la valeur. `douteux` : une clé qui peut être de cache ou de tri, la valeur doit le confirmer. `key` seul
 * ne dit rien : c'est l'attribut `key` de React.
 */
type Dit = "choisi" | "fabriqué" | "douteux"

function ceQueDitLeNom(nom: string): Dit | undefined {
  if (nom === COMMANDE) return "choisi"
  const mots = motsDuNom(nom)
  if (mots.some((mot) => PARLANTS_EN_CODE.has(mot))) return "fabriqué"
  if (!estParlant(nom) || mots.every((mot) => CLE_SEULE.test(mot))) return undefined
  const parlants = mots.filter((mot) => estParlant(mot) && !CLE_SEULE.test(mot))
  if (parlants.some((mot) => CHOISI.test(mot))) return "choisi"
  return parlants.length > 0 || CLE_DE_SERVICE.test(mots.join(" ")) ? "fabriqué" : "douteux"
}

interface Nom {
  readonly nom: string
  readonly dit: Dit
  readonly a: number
}

const nomsDeLaLigne = (ligne: string): Nom[] =>
  PEUT_PARLER.test(ligne)
    ? [...ligne.matchAll(UN_NOM)].flatMap(({ 0: nom, index }) => {
        const dit = ceQueDitLeNom(nom)
        return dit ? [{ nom, dit, a: index + nom.length }] : []
      })
    : []

const MOTS_D_UN_LIBELLE = 3
/** `K1-SESSION-OPEN`, `panel-generation-1` : un libellé, pas un jeton. */
const estUnLibelle = (valeur: string) =>
  estDeMots(valeur) && valeur.split(/[-_.:/]+/).filter(Boolean).length >= MOTS_D_UN_LIBELLE

/** Ce qu'un programme remplit lui-même n'est pas écrit là. */
const GABARIT = /\$\{[^{}]{0,200}\}/g
/** Sa valeur par défaut, elle, est écrite là. */
const sansGabarits = (valeur: string) => valeur.replace(PAR_DEFAUT, "$2").replace(GABARIT, "")
const VOILE = "\uFFFC"
/** Voilé sans changer de longueur : un blanc dans `${a ?? b}` ne coupe pas la valeur qui l'entoure. */
const voiler = (texte: string) => texte.replace(GABARIT, (gabarit) => VOILE.repeat(gabarit.length))
const sansVoile = (texte: string) => texte.replaceAll(VOILE, "")

const COULEUR = /^#[\da-f]{3,8}$/i

// Entre guillemets.

const VALEUR_MAX = 8_000
/** Un guillemet qui ouvre ; l'apostrophe d'un mot (`don't`) n'ouvre rien. */
const GUILLEMET = /(\\{0,3})(["`]|(?<!\w{3})')/g
/** `password = ` puis un accent grave : le seul texte entre guillemets qui continue sur les lignes suivantes. */
const AVANT_UN_TEXTE = /[=:(]\s{0,3}$/
const OPERATEUR = String.raw`(?:[:=>]|\?\?|\|\|)`
/** Entre un nom et sa valeur : un blanc, `(`, une virgule, un type, un opérateur ; jamais un appel, qui rendrait autre chose. */
const DONNE_A = new RegExp(
  [
    String.raw`^[\\"'${"`"}\])]{0,8}\s{0,100}(?:(?:[(,>]\s{0,100})?["']`,
    String.raw`,\s{0,100}\W?(?:value|default)\W{1,5}["']`,
    String.raw`[^(),;.}]{0,60}${OPERATEUR}\s{0,100}(?:[[({]\s{0,100})?[A-Za-z@$]{0,2}\\{0,3}["'${"`"}])$`,
  ].join("|"),
)
/** Une chaîne dans une chaîne dans une chaîne : au-delà, plus personne n'écrit une clé. */
const PROFONDEUR = 3

/** Où finit la valeur ouverte ici : son guillemet, la fin de la ligne s'il manque encore, ou la borne. */
function finDeValeur(texte: string, debut: number, poursuit: boolean, barres: number, guillemet: string) {
  const borne = Math.min(texte.length, debut + VALEUR_MAX)
  let suite = 0
  for (let ici = debut; ici < borne; ici++) {
    const signe = texte[ici]
    if (signe === "\n" && !poursuit) return ici
    // Un guillemet moins protégé que l'ouvrant ferme la chaîne qui contient tout.
    if (signe === guillemet && (barres === 0 ? suite % 2 === 0 : suite <= barres)) return ici - (barres === 0 ? 0 : suite)
    suite = signe === "\\" ? suite + 1 : 0
  }
  return borne
}

interface Morceau {
  readonly de: number
  readonly a: number
}

/** Les chaînes de cette ligne et celles qu'elles contiennent, dans l'ordre ; leurs places se comptent depuis `origine`. */
function chaines(texte: string, de: number, a: number, origine = de, profondeur = PROFONDEUR): Morceau[] {
  const trouvees: Morceau[] = []
  let ici = de
  for (const { 0: ecrit, 1: barres = "", 2: guillemet = "", index } of texte.slice(de, a).matchAll(GUILLEMET)) {
    if (de + index < ici) continue
    const debut = de + index + ecrit.length
    const poursuit = guillemet === "`" && AVANT_UN_TEXTE.test(texte.slice(Math.max(de, debut - 5), debut - ecrit.length))
    const fin = Math.min(finDeValeur(texte, debut, poursuit, barres.length, guillemet), poursuit ? Infinity : a)
    trouvees.push({ de: debut - origine, a: fin - origine })
    if (profondeur > 1) trouvees.push(...chaines(texte, debut, Math.min(fin, a), origine, profondeur - 1))
    ici = fin + ecrit.length
  }
  return trouvees
}

/** Une phrase n'est pas un secret ; un de ses mots peut l'être (`Bearer …`). Une adresse a sa propre règle. */
function dansUneChaine(valeur: string, dit: Dit): Morceau[] {
  if (ADRESSE.test(valeur)) return []
  const phrase = /\s/.test(valeur)
  return [...voiler(valeur).matchAll(/\S+/g)].flatMap(({ 0: mot, index }) => {
    const ecrit = sansVoile(mot)
    if (COULEUR.test(ecrit) || !aLAir(ecrit, dit !== "douteux" && !phrase) || (dit !== "choisi" && estUnLibelle(ecrit))) return []
    return [{ de: index, a: index + mot.length }]
  })
}

// Sans guillemets.

/** D'un blanc à l'autre ; `;Database=…`, `&page=…` commencent une autre valeur. */
const SUITE = /(?:(?![;&,][\w .-]{1,30}=)[^\s"'`<>])+/g
/** `password: `, `password=`, `"password" => ` : rien d'autre entre le nom et sa valeur. */
const COLLEE = /^[\\"'`\])]{0,4}[\s:=>]{0,100}(?:(?:[>|][-+\d]{0,2}|\\)\s{1,100})?$/
/** `admin:…`, `NOM=…` : ce qui précède la valeur, collé à elle. */
const AVANT_LA_VALEUR = /^[A-Za-z_][\w.-]{0,40}[:=]+(?=[^=])/
const AUTOUR_D_UNE_VALEUR = /^[([{,]{1,20}|[\])},;:.]{1,20}$/g
/** Du code, une expression régulière, un signe protégé. */
const DU_CODE = /^\^|[(){}[\]|\\]/
const NOMBRE = /^[-+]?(?:0x[\da-f_]+|[\d_.,]+(?:e[-+]?\d+)?(?:n|ms|s|px|%)?)$/i
const UN_MOT_ET_UN_NOMBRE = /^[A-Za-z][a-z]+\d+$/
/** `DB_PASSWORD` : une variable de configuration, dont la valeur est du texte et non du code. */
const VARIABLE = /^[A-Z][A-Z\d_]*$/

/** `i18n`, `l10n`, `a11y` : des mots. */
const ABREGES = /[il]1[08]n|a11y/gi
const IMPRONONCABLE = /[bcdfghjklmnpqrstvwxz]{5}/i
/** `sha256Hash`, `base64_decode2` : des mots collés ; une clé tirée au hasard n'a que des bouts d'une ou deux lettres. */
function estUnIdentifiant(valeur: string) {
  if (!/^[A-Za-z_$][\w$]*$/.test(valeur)) return false
  const ecrit = valeur.replace(ABREGES, "")
  const mots = ecrit.match(/[A-Z]?[a-z]+|[A-Z]+/g) ?? []
  const nombres = ecrit.match(/\d+/g)?.length ?? 0
  if (nombres > (/[A-Z_]/.test(ecrit) ? 2 : 1) || mots.some((mot) => IMPRONONCABLE.test(mot))) return false
  return mots.join("").length >= 3 * mots.length
}
/** `token.v1.value` : la propriété d'un objet. */
const estDuCode = (valeur: string) => {
  const tete = /^[!.\-*&]*([\w$]+)\??\.(?=[A-Za-z_$])/.exec(valeur)?.[1]
  return tete !== undefined && (!/\d/.test(tete) || estUnIdentifiant(tete))
}

/** Où est la valeur : `DB_PASSWORD=…`, `password: …`, ou plus loin sur la ligne. */
type Place = "variable" | "collée" | "plus loin"

function airSansGuillemets(ecrite: string, dit: Dit, ou: Place) {
  const valeur = sansVoile(ecrite)
  if (!aLAir(valeur, true) || estOrdinaire(valeur) || estDuCode(valeur)) return false
  if ([NOMBRE, COULEUR, DU_CODE].some((forme) => forme.test(valeur))) return false
  const choisie = dit === "choisi" && ou !== "plus loin"
  if (choisie && (ou === "variable" || UN_MOT_ET_UN_NOMBRE.test(valeur))) return true
  if (estUnIdentifiant(valeur) || estDeMots(valeur.toLowerCase())) return false
  return choisie || aLAir(valeur, false)
}

/** Le secret que porte cette suite de signes, sans le nom ni la ponctuation qui l'entourent. */
function valeurNue(ligne: string, { de, a }: Morceau, nom: Nom, coupee: boolean) {
  const dedans = nom.a > de
  const debut = dedans ? nom.a : de
  const suite = ligne.slice(debut, a)
  if (suite.includes("://")) return undefined
  const seule = COLLEE.test(ligne.slice(nom.a, Math.min(debut, nom.a + 200)))
  if (coupee && !seule) return undefined
  const tete = (dedans ? /^[:=]+/ : seule ? /^=+/ : AVANT_LA_VALEUR).exec(suite)?.[0].length ?? 0
  const reste = suite.slice(tete)
  const nue = reste.replace(AUTOUR_D_UNE_VALEUR, "")
  const ici = debut + tete + reste.indexOf(nue)
  const ou = seule || dedans ? (VARIABLE.test(nom.nom) ? "variable" : "collée") : tete > 0 ? "collée" : "plus loin"
  return airSansGuillemets(nue, nom.dit, ou) ? { de: ici, a: ici + nue.length } : undefined
}

// Les deux.

/** Chaque morceau et le dernier nom parlant qui le précède ; les deux listes sont dans l'ordre du texte. */
function* avecLeurNom(morceaux: readonly Morceau[], noms: readonly Nom[]) {
  let rang = 0
  for (const morceau of morceaux) {
    while ((noms[rang]?.a ?? Infinity) <= morceau.de) rang++
    const avant = noms[rang - 1]
    if (avant) yield { morceau, nom: avant }
  }
}

/** Le premier nom que porte chaque suite elle-même (`NOM=…`). */
function* avecLeNomDedans(ligne: string, suites: readonly Morceau[], noms: readonly Nom[]) {
  let rang = 0
  for (const morceau of suites) {
    while ((noms[rang]?.a ?? Infinity) <= morceau.de) rang++
    const nom = noms[rang]
    if (nom && nom.a < morceau.a && /[:=]/.test(ligne[nom.a] ?? "")) yield { morceau, nom }
  }
}

const citees = (texte: string, debut: number, ligne: string, noms: readonly Nom[]) =>
  [...avecLeurNom(chaines(texte, debut, debut + ligne.length), noms)].flatMap(({ morceau: { de, a }, nom }) =>
    DONNE_A.test(ligne.slice(nom.a, Math.min(de, nom.a + 300)))
      ? dansUneChaine(texte.slice(debut + de, debut + a), nom.dit).map((un) =>
          place(texte, nom.nom, debut + de + un.de, debut + de + un.a),
        )
      : [],
  )

const nues = (texte: string, debut: number, ligne: string, noms: readonly Nom[]) => {
  const voilee = voiler(ligne)
  const suites = [...voilee.matchAll(SUITE)].map(({ 0: suite, index }) => ({ de: index, a: index + suite.length }))
  // Une ligne coupée ne poursuit que la valeur attendue ; après `\`, c'est la même ligne.
  const coupures = [...voilee.matchAll(/(?<!\\\r?)\n/g)].map(({ index }) => index)
  return [...avecLeurNom(suites, noms), ...avecLeNomDedans(voilee, suites, noms)].flatMap(({ morceau, nom }) => {
    const coupee = coupures.some((coupure) => nom.a <= coupure && coupure < morceau.de)
    const nue = valeurNue(voilee, morceau, nom, coupee)
    return nue ? [place(texte, nom.nom, debut + nue.de, debut + nue.a)] : []
  })
}

const parDefaut = (texte: string, debut: number, ligne: string, noms: readonly Nom[]) => {
  const valeurs = [...ligne.matchAll(PAR_DEFAUT)].map(({ 1: tete = "", 2: valeur = "", index }) => {
    const de = index + tete.length
    return { de, a: de + valeur.length }
  })
  return [...avecLeurNom(valeurs, noms)].flatMap(({ morceau: { de, a }, nom }) => {
    const valeur = ligne.slice(de, a)
    if (valeur.includes("://") || !airSansGuillemets(valeur, nom.dit, "variable")) return []
    return [place(texte, nom.nom, debut + de, debut + a)]
  })
}

/** Ce qui finit une ligne sans finir ce qu'elle dit, et ce qui en commence une pour la continuer. */
const ATTEND = /(?:[=:(,[\\]|\|\||\?\?|=>|:\s{0,5}[>|][-+\d]{0,2})$/
const CONTINUE = /^\s*(?:[=:]|\|\||\?\?)/
const LIGNES_SUIVIES = 6

/** Où finit ce que dit cette ligne : un formateur coupe une affectation, un appel ou une valeur repliée sur plusieurs. */
function finDeLigneLogique(lignes: readonly string[], rang: number) {
  let attend = false
  for (let ici = rang; ici < rang + LIGNES_SUIVIES; ici++) {
    const suivante = lignes[ici + 1]
    if (suivante === undefined) return ici
    const bout = lignes[ici]?.trimEnd() ?? ""
    attend = bout === "" ? attend : ATTEND.test(bout)
    if (!attend && !CONTINUE.test(suivante)) return ici
  }
  return rang + LIGNES_SUIVIES
}

/** `value: …`, `default = …` : la valeur de ce que nomme le haut du bloc. */
const VALEUR_DU_BLOC = /^\W{0,100}(?:value|default)(?=\W)/
const FERME = /^\s*[}\])]/
const BLOC_MAX = 40
const NOMS_OUVERTS = 8

interface Ouvert {
  readonly nom: Nom
  readonly rang: number
  readonly retrait: number
  /** `name`, `variable` : le même mot, au même retrait, commence un autre bloc. */
  readonly mot: string
}

const retraitDe = (ligne: string) => /^\s*/.exec(ligne)?.[0].length ?? 0
const premierMot = (ligne: string) => /^\W{0,100}(\w{1,100})/.exec(ligne)?.[1] ?? ""

/** Les blocs encore ouverts après cette ligne. */
function encoreOuverts(ouverts: readonly Ouvert[], ligne: string, rang: number) {
  if (ouverts.length === 0 || ligne.trim() === "") return ouverts
  const [retrait, mot, ferme] = [retraitDe(ligne), premierMot(ligne), FERME.test(ligne)]
  return ouverts.filter((un) => rang - un.rang <= BLOC_MAX && (retrait > un.retrait || (!ferme && mot !== un.mot)))
}

function desNoms(texte: string) {
  const zones: Zone[][] = []
  const lignes = texte.split("\n")
  let ouverts: readonly Ouvert[] = []
  let debut = 0
  for (const [rang, ligne] of lignes.entries()) {
    const ici = nomsDeLaLigne(ligne)
    ouverts = encoreOuverts(ouverts, ligne, rang)
    const bloc = ouverts.findLast(({ nom }) => nom.dit === "choisi") ?? ouverts.at(-1)
    const neutre = bloc && VALEUR_DU_BLOC.exec(ligne)?.[0].length
    const herites = bloc && neutre ? [{ ...bloc.nom, a: neutre }] : []
    if (herites.length + ici.length > 0) {
      const logique = lignes.slice(rang, finDeLigneLogique(lignes, rang) + 1).join("\n")
      const noms = [...herites, ...(logique === ligne ? ici : nomsDeLaLigne(logique))]
      for (const lire of [citees, nues, parDefaut]) zones.push(lire(texte, debut, logique, noms))
    }
    const nom = ici.at(-1)
    if (nom) {
      const retrait = retraitDe(ligne)
      const dehors = ouverts.filter((un) => un.retrait < retrait).slice(1 - NOMS_OUVERTS)
      ouverts = [...dehors, { nom, rang, retrait, mot: premierMot(ligne) }]
    }
    debut += ligne.length + 1
  }
  return zones.flat()
}

// --- Le mot de passe d'une adresse ----------------------------------------------------------------------------------

const UNE_ADRESSE = /[a-z][\w+.-]{0,30}:\/\/[^\s"'`<>\\]{1,2000}/gi
/** `postgres://moi:…`, sans la suite : l'arobase n'est pas encore là. */
const SANS_AROBASE = /^[a-z][\w+.-]*:\/\/[^\s:/?#@[\]]*:([^\s/?#@]+)$/i
/** `3000`, `$PORT`, `{port}`, et la ponctuation de la phrase qui cite l'adresse. */
const SEULEMENT_UN_PORT = /^(?:\d*|\$(?:[A-Z][A-Z\d_]*|\w*[Pp]ort)|\{[\w.]*\})\W{0,3}$/
const COLLE_A_UN_MOT_DE_PASSE = /[a-z][\w+.-]{0,30}:\/\/[^\s:/?#@[\]"'`<>]{0,100}:([^\s/?#@"'`<>]+)$/i

/** Ce qui s'écrit après `moi:` dans une adresse ; un port ou une variable n'est pas un mot de passe. */
const passeEnCours = (adresse: string, forme: RegExp) => {
  const passe = forme.exec(adresse)?.[1] ?? ""
  return SEULEMENT_UN_PORT.test(sansGabarits(passe)) ? undefined : passe
}

function* placesDe(cherche: string, texte: string) {
  for (let ici = texte.indexOf(cherche); ici !== -1; ici = texte.indexOf(cherche, ici + cherche.length)) yield ici
}

const desAdresses = (texte: string) =>
  [...texte.matchAll(UNE_ADRESSE)].flatMap(({ 0: adresse, index }) => {
    const enCours = passeEnCours(adresse, SANS_AROBASE)
    // Le même mot de passe, écrit cent fois, ne se cherche qu'une.
    const passes = new Set([...deLAdresse(adresse), ...(enCours ? [enCours] : [])])
    return [...passes]
      .filter((passe) => aLAir(sansGabarits(passe), true))
      .flatMap((passe) =>
        [...placesDe(passe, adresse)].map((ici) => place(texte, SANS_NOM, index + ici, index + ici + passe.length)),
      )
  })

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
  if (COLLE_A_UN_DEBUT.test(bout) || passeEnCours(bout, COLLE_A_UN_MOT_DE_PASSE)) return undefined
  // Une valeur connue dont l'écriture commence : le texte s'arrête au curseur comme à une coupure.
  if (connues(bout).some(({ a }) => a === bout.length)) return undefined
  const zones = unir([...zonesParLaForme(texte), ...connues(texte)])
  if (zones.some(({ de, a }) => de < curseur && curseur <= a)) return undefined
  return {
    debut: masquerEntre(texte, zones, Math.max(0, curseur - DEBUT_MAX), curseur),
    fin: masquerEntre(texte, zones, curseur, Math.min(texte.length, curseur + FIN_MAX)),
  }
}

/** Un texte que l'utilisateur a fini d'écrire (`commande-terminal-route.ts`) : toutes ses clés masquées, sans curseur à ménager. */
export const texteSansLesCles = (texte: string, connues: (texte: string) => Zone[]): string =>
  masquerEntre(texte, unir([...zonesParLaForme(texte), ...connues(texte)]), 0, texte.length)

/** Le modèle recopie la marque, entière ou coupée : ce ne serait pas du code. */
export const montreLaMarque = (reponse: string) => reponse.includes("[valeur de ") || reponse.includes("masquée par Kua")
