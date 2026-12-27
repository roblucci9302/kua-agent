// kua_change: module de Kua (M12a, « le bac à sable ») : où menait chaque dossier ouvert, la première fois.
//
// Un dossier ouvert est résolu une fois pour la vie du moteur : relu à chaque commande, il suffirait à l'une de le
// remplacer par un lien pour que la suivante écrive ailleurs. `run` (kilo-sandbox) refuse tout quand il mène ailleurs.
// La réponse est aussi gardée dans l'état du moteur et dans ses données, que le bac ne peut pas écrire : deux exemplaires,
// dont l'un répare l'autre. Après un redémarrage, elle vaut encore pour un projet, et pour tout autre dossier qu'une
// commande a pu détourner ; sinon, c'est l'utilisateur qui a rangé ce dossier ailleurs, et la nouvelle place est retenue.
// Les deux exemplaires abîmés ou contradictoires, un chemin s'ouvre s'il ne passe par aucun lien qu'une commande a pu poser.
// Tant qu'une fiche ne se lit dans aucun exemplaire, on ne sait plus tout ce qui a été ouvert : tout lien est mis en doute,
// sauf là où aucune commande n'écrit jamais (`horsDePortee`).
import { createHash, randomUUID } from "node:crypto"
import { linkSync, lstatSync, mkdirSync, readdirSync, readFileSync, readlinkSync, renameSync, rmSync, writeFileSync } from "node:fs"
import path from "node:path"
import { Effect, Schema } from "effect"
import { Global } from "@opencode-ai/core/global"
import { canonicalize, plier, type Racine, type Remede } from "@kilocode/sandbox"

const lire = Schema.decodeUnknownSync(Schema.Struct({ ecrit: Schema.String, reel: Schema.String }))

type Registre = "bac-racines" | "bac-dossiers"
const PROJETS: Registre = "bac-racines"
const DOSSIERS: Registre = "bac-dossiers"
/** Comme le système : au-delà, un chemin tourne en rond. */
const LIENS_MAX = 32
/** Le propriétaire des dossiers du système ; aucun si le moteur est lui-même cet utilisateur, ou si le disque n'en a pas. */
const SYSTEME = process.getuid?.() ? 0 : undefined
/** Écrire pour le groupe, ou pour tous. */
const ECRIT_PAR_D_AUTRES = 0o022

/** Ce que ce moteur a déjà lu ou écrit. */
const connues: Record<Registre, Map<string, string>> = { [PROJETS]: new Map(), [DOSSIERS]: new Map() }
/** Vrais dossiers atteints par un chemin refusé : ce chemin. Jamais vidé : une session du projet redonne le vrai dossier. */
const detournes = new Map<string, string>()

const code = (cause: unknown) => (cause instanceof Error && "code" in cause ? cause.code : undefined)

/** Le vrai chemin d'aujourd'hui. */
function mener(ecrit: string) {
  return Effect.runSync(canonicalize(ecrit).pipe(Effect.orElseSucceed(() => path.resolve(ecrit))))
}

/** Les deux exemplaires d'un registre, dans l'ordre où ils s'écrivent. */
const rangements = (registre: Registre) => [Global.Path.data, Global.Path.state].map((dossier) => path.join(dossier, registre))

const nomDeFiche = (ecrit: string) => `${createHash("sha256").update(ecrit).digest("hex")}.json`

/** Ce que dit une fiche : où menait le chemin, `absente`, ou `abimee` (illisible, mal formée). */
type Fiche = { readonly ecrit: string; readonly reel: string } | "absente" | "abimee"

function ouvrir(dossier: string, nom: string): Fiche {
  try {
    const lue = lire(JSON.parse(readFileSync(path.join(dossier, nom), "utf8")))
    return path.isAbsolute(lue.reel) && nomDeFiche(lue.ecrit) === nom ? lue : "abimee"
  } catch (cause) {
    return code(cause) === "ENOENT" ? "absente" : "abimee"
  }
}

/** Écrit la fiche à part, puis la met en place d'un seul geste. `prise` : un autre moteur l'a écrite entre-temps. */
function poser(dossier: string, ecrit: string, reel: string, remplacer: boolean): "ecrite" | "prise" | "impossible" {
  const essai = path.join(dossier, `.${randomUUID()}.tmp`)
  const fichier = path.join(dossier, nomDeFiche(ecrit))
  try {
    mkdirSync(dossier, { recursive: true, mode: 0o700 })
    writeFileSync(essai, JSON.stringify({ ecrit, reel }), { flag: "wx", mode: 0o600 })
  } catch {
    retirer(essai)
    return "impossible"
  }
  try {
    if (remplacer) renameSync(essai, fichier)
    else linkSync(essai, fichier)
    return "ecrite"
  } catch (cause) {
    return code(cause) === "EEXIST" ? "prise" : "impossible"
  } finally {
    retirer(essai)
  }
}

function retirer(essai: string) {
  try {
    rmSync(essai, { force: true })
  } catch {
    // un reste sans effet : seul un nom en `.json` se lit
  }
}

/** Remplace les deux exemplaires ; vrai si l'un au moins est écrit. */
const remplacer = (registre: Registre, ecrit: string, reel: string) =>
  rangements(registre)
    .map((dossier) => poser(dossier, ecrit, reel, true))
    .includes("ecrite")

/** Où menait un chemin ; `refus` : on ne le sait plus (`perdu`), ou on ne peut pas le noter (`disque`). */
interface Place {
  readonly reel: string
  readonly refus?: Extract<Remede, "perdu" | "disque">
}

/**
 * Où menait ce chemin d'après les deux exemplaires, l'absent ou l'abîmé réécrit d'après l'autre. Absent des deux, c'est sa
 * première ouverture : `vrai` est noté, jamais par-dessus la réponse d'un autre moteur, qui est alors relue (`encore`).
 */
function garder(registre: Registre, ecrit: string, vrai: string, maisons: readonly string[], encore = true): Place {
  const fiches = rangements(registre).map((dossier) => ({ dossier, lue: ouvrir(dossier, nomDeFiche(ecrit)) }))
  const places = [...new Set(fiches.flatMap(({ lue }) => (typeof lue === "string" ? [] : [lue.reel])))]
  const [connue] = places
  if (connue !== undefined && places.length === 1) {
    for (const { dossier, lue } of fiches) if (typeof lue === "string") poser(dossier, ecrit, connue, lue === "abimee")
    return { reel: connue }
  }
  if (fiches.some(({ lue }) => lue !== "absente")) return rejuger(registre, ecrit, places, maisons)
  const issues = fiches.map(({ dossier }) => poser(dossier, ecrit, vrai, false))
  if (encore && issues.includes("prise")) return garder(registre, ecrit, vrai, maisons, false)
  return issues.includes("ecrite") ? { reel: vrai } : { reel: ecrit, refus: "disque" }
}

/** Des exemplaires abîmés ou contradictoires ne disent plus rien : le chemin d'aujourd'hui est jugé, puis noté. */
function rejuger(registre: Registre, ecrit: string, places: readonly string[], maisons: readonly string[]): Place {
  const vrai = suivreSansDetour(maisons)(ecrit)
  if (vrai === undefined) return { reel: ecrit, refus: "perdu" }
  // Une place qui se lit encore dans un exemplaire n'a pas besoin d'être écrite.
  return remplacer(registre, ecrit, vrai) || places.includes(vrai) ? { reel: vrai } : { reel: ecrit, refus: "disque" }
}

/** Un dossier de projet, et l'endroit où il menait la première fois, redémarrages compris. */
export function figerProjet(chemin: string, maisons: readonly string[]): Racine {
  const ecrit = path.resolve(chemin)
  const connu = connues[PROJETS].get(ecrit)
  const { reel, refus } = connu === undefined ? garder(PROJETS, ecrit, mener(ecrit), maisons) : { reel: connu }
  // Un refus ne se retient pas : le remède marche dès la commande suivante.
  if (refus) return { ecrit, reel, remede: refus }
  connues[PROJETS].set(ecrit, reel)
  return { ecrit, reel, remede: "projet" }
}

/** Les vrais dossiers des projets que ce moteur a ouverts. */
export const projetsOuverts = () => [...new Set(connues[PROJETS].values())]

/** Un autre dossier ouvert (temporaire, caches, ajouté par l'utilisateur), et l'endroit où il menait pour ce moteur. */
export function figerDossier(chemin: string, maisons: readonly string[]): Racine {
  const ecrit = path.resolve(chemin)
  const vrai = mener(ecrit)
  const connu = connues[DOSSIERS].get(ecrit)
  const { reel, refus } = connu === undefined ? retenir(ecrit, vrai, maisons) : { reel: connu }
  if (refus) return { ecrit, reel, remede: refus }
  connues[DOSSIERS].set(ecrit, reel)
  return { ecrit, reel, remede: reel !== vrai && detournable(ecrit, maisons) ? "reglage" : "moteur" }
}

function retenir(ecrit: string, vrai: string, maisons: readonly string[]): Place {
  const avant = garder(DOSSIERS, ecrit, vrai, maisons)
  if (avant.refus || avant.reel === vrai || detournable(ecrit, maisons)) return avant
  return remplacer(DOSSIERS, ecrit, vrai) ? { reel: vrai } : { reel: ecrit, refus: "disque" }
}

/**
 * Vrai si une commande enfermée a pu remplacer une étape de ce chemin. Une session tient ses dossiers ouverts, mais pas
 * le lien qui mène à l'un d'eux, ni un dossier que l'utilisateur n'a ajouté qu'ensuite. Un doute répond oui.
 */
function detournable(ecrit: string, maisons: readonly string[]): boolean {
  try {
    return [...etapes(ecrit)].some(remplacable(maisons))
  } catch {
    return true
  }
}

/**
 * Dit si une commande enfermée a pu créer ou remplacer cette entrée : elle est dans un dossier que Kua a ouvert un jour. Si
 * l'on ne sait plus tout ce qu'il a ouvert, tout lien compte ; un vrai dossier, lui, ne mène qu'à lui-même.
 */
function remplacable(maisons: readonly string[]) {
  const listes = [PROJETS, DOSSIERS].map(dejaOuverts)
  const inconnues = listes.includes(undefined)
  const zones = listes.flatMap((liste) => liste ?? [])
  const chezLui = maisons.map(mener)
  return (etape: string) => {
    if (horsDePortee(chezLui, etape)) return false
    if (inconnues && lien(etape) !== undefined) return true
    return zones.some((zone) => (segments(zone, etape)?.length ?? 0) > 0 && !cachee(chezLui, zone, etape))
  }
}

/**
 * Là où aucune commande n'écrit jamais, quoi que Kua ait ouvert : un dossier du système, et les entrées cachées posées
 * directement dans le dossier personnel (`~/.cache` rangé ailleurs). Plus bas, l'utilisateur a pu ouvrir `~/.cache` lui-même.
 * Un dossier personnel peut en contenir un autre : l'entrée est cachée dans celui où elle est posée, pas dans l'autre.
 */
function horsDePortee(chezLui: readonly string[], etape: string): boolean {
  const dossier = path.dirname(etape)
  const chezElle = chezLui.filter((maison) => plier(maison) === plier(dossier))
  if (cachee(chezElle, path.parse(etape).root, etape)) return true
  return duSysteme(dossier)
}

/**
 * Ce dossier et tous ceux qui le contiennent sont au système, qui seul y écrit. Le propriétaire compte, pas les seuls droits :
 * une commande change ceux de ses dossiers. Et toute la chaîne : un dossier du système rangé chez l'utilisateur se déplace.
 */
function duSysteme(dossier: string): boolean {
  const { uid, mode } = lstatSync(dossier)
  if (uid !== SYSTEME || (mode & ECRIT_PAR_D_AUTRES) !== 0) return false
  const parent = path.dirname(dossier)
  return parent === dossier || duSysteme(parent)
}

/**
 * Le vrai chemin de ce qu'on veut ouvrir en lecture, ou `undefined` si un lien suivi pour l'atteindre a pu être posé par une
 * commande : elle choisirait ce que la suivante lit. Un vrai dossier, même rangé dans un projet, n'est que lui-même.
 * L'arrivée vient de la même lecture que les liens jugés : rien ne se remplace entre les deux.
 */
export function suivreSansDetour(maisons: readonly string[]): (chemin: string) => string | undefined {
  const douteux = remplacable(maisons)
  return (chemin) => {
    try {
      const parcours = etapes(path.resolve(chemin), (lien) => {
        if (douteux(lien)) throw new Error("une commande a pu poser ce lien")
      })
      let pas = parcours.next()
      while (!pas.done) pas = parcours.next()
      const vrai = mener(pas.value)
      return plier(vrai) === plier(pas.value) ? vrai : undefined
    } catch {
      return undefined
    }
  }
}

/**
 * Tout ce que Kua a un jour ouvert à des commandes : ce que dit l'un ou l'autre exemplaire, et ce que ce moteur sait.
 * `undefined` si une fiche ne se lit dans aucun exemplaire, ou si l'un d'eux ne se liste pas (l'autre peut être incomplet) : il
 * en manque peut-être, sans qu'on sache quoi.
 */
function dejaOuverts(registre: Registre): string[] | undefined {
  const listes = rangements(registre).map((dossier) => ({ dossier, noms: fichesDe(dossier) }))
  if (listes.some(({ noms }) => noms === "abimee")) return undefined
  const zones = new Set(connues[registre].values())
  for (const nom of new Set(listes.flatMap(({ noms }) => (typeof noms === "string" ? [] : noms)))) {
    const lues = listes.flatMap(({ dossier }) => {
      const lue = ouvrir(dossier, nom)
      return typeof lue === "string" ? [] : [lue.reel]
    })
    if (lues.length === 0) return undefined
    lues.forEach((zone) => zones.add(zone))
  }
  return [...zones]
}

function fichesDe(dossier: string): string[] | "absente" | "abimee" {
  try {
    return readdirSync(dossier).filter((nom) => nom.endsWith(".json"))
  } catch (cause) {
    return code(cause) === "ENOENT" ? "absente" : "abimee"
  }
}

/** Les entrées cachées et `Library` du dossier personnel restent fermées, même quand il est le projet. */
function cachee(maisons: readonly string[], zone: string, etape: string) {
  return maisons.some((maison) => {
    const premier = segments(maison, etape)?.[0]
    return segments(zone, maison) !== undefined && premier !== undefined && /^(\.|library$)/.test(premier)
  })
}

/**
 * Chaque entrée que le système traverse pour suivre ce chemin, liens compris ; rend l'arrivée. Lève là où il s'arrêterait.
 * `auLien` apprend chaque lien, avant qu'il soit suivi.
 */
export function* etapes(chemin: string, auLien?: (entree: string) => void): Generator<string, string> {
  const { root } = path.parse(chemin)
  const decouper = (texte: string) => texte.split(path.sep).filter((nom) => nom !== "" && nom !== ".")
  const reste = decouper(chemin.slice(root.length))
  let ici = root
  let liens = 0
  for (let nom = reste.shift(); nom !== undefined; nom = reste.shift()) {
    if (nom === "..") {
      ici = path.dirname(ici)
      continue
    }
    const entree = path.join(ici, nom)
    yield entree
    const cible = lien(entree)
    if (cible === undefined) {
      ici = entree
      continue
    }
    if (++liens > LIENS_MAX) throw new Error("trop de liens")
    auLien?.(entree)
    if (path.isAbsolute(cible)) ici = root
    reste.unshift(...decouper(cible))
  }
  return ici
}

/** Où mène ce lien ; `undefined` si ce n'en est pas un, ou s'il n'y a rien. */
function lien(entree: string): string | undefined {
  try {
    return readlinkSync(entree)
  } catch (cause) {
    if (code(cause) === "EINVAL" || code(cause) === "ENOENT") return undefined
    throw cause
  }
}

/** Les noms de `cible` sous `dossier`, comparés comme le disque d'un Mac ; `undefined` si elle est en dehors. */
function segments(dossier: string, cible: string): string[] | undefined {
  const relatif = path.relative(plier(dossier), plier(cible))
  if (relatif === "") return []
  if (relatif === ".." || relatif.startsWith(`..${path.sep}`) || path.isAbsolute(relatif)) return undefined
  return relatif.split(path.sep)
}

/**
 * Un projet s'ouvre par le chemin que donne l'application, et le moteur ne garde ensuite que le vrai. C'est donc ici, à
 * l'ouverture, qu'un lien posé à la place du dossier se voit. Le moteur s'ouvre quand même : seules ses commandes et ses
 * écritures sont refusées (`detours`).
 */
export function noterOuverture(chemin: string, maisons: readonly string[]) {
  const { ecrit, reel, remede } = figerProjet(chemin, maisons)
  const vrai = mener(ecrit)
  if (vrai !== reel || remede !== "projet") detournes.set(vrai, ecrit)
}

/** Les projets atteints par un chemin refusé, dits comme des dossiers qui ne mènent plus au même endroit. */
export function detours(projets: ReadonlyArray<Racine>, maisons: readonly string[]): Racine[] {
  return projets.flatMap((projet) => {
    const ecrit = detournes.get(mener(projet.ecrit))
    if (ecrit === undefined) return []
    // Relu à chaque fois : un disque qui se vide lève son refus.
    const { reel, remede } = figerProjet(ecrit, maisons)
    return [{ ...projet, reel, remede, nom: ecrit }]
  })
}
