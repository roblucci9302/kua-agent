// kua_change: module de Kua (M12c-a, « sans clic, bac fermé ») : ce que le clic de l'utilisateur ouvre à une commande.
//
// Une commande que personne n'a acceptée d'un clic tourne dans le bac fermé (`fermerLaMaison`) : le dossier personnel ne
// s'y lit pas, sauf le projet, son dépôt et les outils, et elle n'a que les variables ordinaires. Un clic sur n'importe
// quelle carte de cet appel vaut pour la commande entière, cette fois seulement : elle tourne alors dans le bac d'avant.
// Son réseau est filtré : la machine et une liste d'adresses (M12c-2). Le clic sur une carte qui nomme des sites n'ouvre
// qu'eux : la commande reste dans le bac fermé.
// Une règle, un « toujours » enregistré, un préréglage ou une réponse automatique ne sont pas un clic.
// Limites connues : KUA.md, « M12c ».
import { existsSync } from "node:fs"
import path from "node:path"
import { Effect } from "effect"
import { Global } from "@opencode-ai/core/global"
import { reel } from "@opencode-ai/core/kua/racine"
import { current, currentProxy, reseauFiltre, run, type Profile, type SealedProfile } from "@kilocode/sandbox"
import { InstanceState } from "@/effect/instance-state"
import type { AskOutcome } from "@/permission"
import { ADRESSES, aideAdresses, aideSansRelais, sansClic, sansRelais } from "./adresses"
import { contient, fermerLaMaison, LieuxCourants, strictementSous, type Lieux } from "./bac"
import { suivreSansDetour } from "./bac-racines"
import { sitesPoses } from "./bac-sortie"
import { attester, motifsDe, toujours, type Ligne } from "./sans-carte"

const DOSSIER_EXTERIEUR = "external_directory"

/** Ce que l'utilisateur a accepté pour un appel d'outil. Neuf à chaque appel, et écrit par le seul service des permissions. */
export class Accords {
  /** Il a cliqué sur une carte de cet appel. */
  clic = false
  /** Une commande ordinaire est partie sans carte parce que le bac fermé l'entoure (M12c-c) : ce n'est pas un clic. */
  sansCarte = false
  /** Dossiers hors du projet que la commande nomme et que ses propres règles permettent. */
  readonly dossiers: string[] = []
  /** Les sites nommés par la carte où il a cliqué (M12c-2) : ce clic-là n'ouvre rien d'autre. */
  readonly sites: string[] = []

  noter(
    demande: {
      readonly permission: string
      readonly patterns: readonly string[]
      readonly metadata?: Readonly<Record<string, unknown>>
    },
    issue: AskOutcome,
  ) {
    const sites = sitesPoses(demande.metadata)
    if (issue.clic && sites) this.sites.push(...sites)
    else if (issue.clic) this.clic = true
    if (issue.sansCarte) this.sansCarte = true
    if (demande.permission !== DOSSIER_EXTERIEUR) return
    for (const [rang, motif] of demande.patterns.entries())
      // « Tout permettre » n'est pas une règle sur les dossiers : elle n'en ouvre aucun.
      if (issue.regles?.[rang]?.permission === DOSSIER_EXTERIEUR) this.dossiers.push(path.dirname(motif))
  }
}

/** Les accords de cet appel ; sans eux, personne n'a rien accepté. */
export function accordsDe(extra: Record<string, unknown> | undefined): Accords {
  const accords = extra?.["accords"]
  return accords instanceof Accords ? accords : new Accords()
}

/**
 * La question que pose une ligne : un motif pour chacune de ses commandes, et ce que ce bac atteste d'elles (M12c-c). Après
 * un clic, elle ne partirait plus dans le bac fermé : rien n'est attesté. Sans bac de Kua, la question ne change pas. Dans
 * tous les cas, la ligne entière la suit : une règle écrite se compare à elle.
 */
export const questionDeLaCommande = Effect.fn("KuaBac.questionDeLaCommande")(function* <
  T extends { readonly always: readonly string[]; readonly patterns: readonly string[] },
>(extra: Record<string, unknown> | undefined, ligne: Ligne, posee: T) {
  const demande = { ...posee, ligne: ligne.texte }
  if (!(yield* current)?.filesystem.kua) return demande
  const patterns = [...new Set([...demande.patterns, ...motifsDe(ligne)])]
  const question = { ...demande, patterns, always: toujours(ligne, demande.always) }
  return accordsDe(extra).clic ? question : attester(question, ligne)
})

interface Appel {
  readonly accords: Accords
  readonly commande: string
  readonly dossier: string
}

/** Où sont rangées les compétences de l'utilisateur, dans son dossier personnel. */
const COMPETENCES = [".claude/skills", ".agents/skills", ".kilo/skill", ".kilo/skills", ".kilocode/skills"]
/** Une place sous ces dossiers, telle qu'une commande l'écrit ; jamais une entrée cachée, ni `..`. */
const PLACE = /^\w[\w.@+-]*(?:\/\w[\w.@+-]*)*/

const plier = (chemin: string) => chemin.normalize("NFC").toLowerCase()

/**
 * Le dossier de la compétence nommée, le premier qui porte `SKILL.md` ; rien d'autre ne s'ouvre. Ce dossier de rangement a pu
 * venir d'un paquet téléchargé, liens compris : ni « Documents », ni un fichier d'accès, n'est une compétence.
 */
function competence(racine: string, place: string): string[] {
  const noms = place.split("/")
  const trouve = noms
    .map((_, rang) => path.join(racine, ...noms.slice(0, rang + 1)))
    .find((dossier) => existsSync(path.join(dossier, "SKILL.md")))
  return trouve ? [trouve] : []
}

/** Ce que la commande nomme et qui se lit sans clic : la suite d'une longue sortie, le dossier d'une compétence. */
function nommees({ commande, dossier }: Appel, { maisons }: Lieux): string[] {
  const { data, config } = Global.Path
  const sorties = path.join(data, "tool-output")
  const racines = [
    sorties,
    path.join(config, "skill"),
    path.join(config, "skills"),
    ...maisons.flatMap((maison) => COMPETENCES.map((nom) => path.join(maison, nom))),
  ]
  const texte = `${commande}\n${dossier}/`
    .replace(/["'\\]/g, "")
    .replace(/(^|[\s=:(;|&<>,])(?:~|\$HOME|\$\{HOME\})\//g, (_, avant: string) => `${avant}${maisons[0]}/`)
  return racines.flatMap((racine) =>
    texte
      .split(`${racine}/`)
      .slice(1)
      .flatMap((suite) => PLACE.exec(suite)?.[0] ?? [])
      .flatMap((place) => (racine === sorties ? [path.join(racine, place)] : competence(racine, place))),
  )
}

/** Les réglages et les données de Kua : une règle sur un dossier ne les ouvre pas. */
function reserves(maisons: readonly string[]): string[] {
  const { data, cache, config, state, log, repos, bin } = Global.Path
  return [
    ...[data, cache, config, state, log, repos, bin],
    ...(process.env.KILO_CONFIG_DIR ? [process.env.KILO_CONFIG_DIR] : []),
    ...maisons.flatMap((maison) =>
      [".kua", ".kilo", ".kilocode", "Library/Application Support/Kua"].map((nom) => path.join(maison, nom)),
    ),
  ].map(reel)
}

/** Ce que cette commande lit du dossier personnel sans clic, en plus du projet et des outils. Chemins tels qu'écrits. */
function ouverts(appel: Appel, lieux: Lieux): string[] {
  const maisons = lieux.maisons.map((ecrit) => ({ ecrit, vrai: reel(ecrit) }))
  const vraies = maisons.map(({ vrai }) => vrai)
  const fermes = reserves(lieux.maisons)
  const suivre = suivreSansDetour(lieux.maisons)
  const permis = appel.accords.dossiers.filter((dossier) => {
    const vrai = reel(dossier)
    if (contient(vrai, vraies)) return false
    if (fermes.some((ferme) => ferme === vrai || strictementSous(ferme, vrai) || strictementSous(vrai, ferme))) return false
    // Un lien, qu'une commande de l'agent a pu poser, mènerait la règle ailleurs que là où l'utilisateur l'a écrite.
    return maisons.some(
      ({ ecrit, vrai: maison }) =>
        plier(vrai) === plier(dossier) || plier(vrai) === plier(path.join(maison, path.relative(ecrit, dossier))),
    )
  })
  // Un lien qu'une commande a pu poser ne se suit pas.
  const nommes = nommees(appel, lieux).filter((place) => {
    const vrai = existsSync(place) ? suivre(place) : undefined
    return vrai !== undefined && !contient(vrai, vraies)
  })
  return [...permis, ...nommes]
}

/**
 * Le réseau d'un bac fermé (M12c-2) : la machine, notre liste, et les sites accordés à cette commande. Coupé ou limité par
 * l'utilisateur, il reste comme il l'a choisi. Les serveurs d'outils d'un projet et les lignes « ! » ne passent pas par ici.
 */
function filtrerLeReseau(bac: SealedProfile, sites: readonly string[]): SealedProfile {
  const { kua } = bac.filesystem
  if (!kua || bac.network.mode !== "allow") return bac
  return {
    ...bac,
    filesystem: { ...bac.filesystem, kua: { ...kua, reseauFiltre: true } },
    network: { mode: "proxy", allowedHosts: [...ADRESSES, ...sites] },
    // Sans elle, le `fetch` de Node ignore le relais, donc l'accord. Pas ailleurs : Node 22 écrit alors un avertissement.
    ...(sites.length > 0
      ? { environment: { ...bac.environment, set: { ...bac.environment.set, NODE_USE_ENV_PROXY: "1" } } }
      : {}),
  }
}

const fermer = Effect.fn("KuaBac.fermer")(function* (bac: Profile, appel: Appel) {
  const lieux = yield* LieuxCourants
  const { directory } = yield* InstanceState.context
  return yield* Effect.try({
    try: (): SealedProfile => {
      const { denyRead } = bac.filesystem
      if (!denyRead) throw new Error("the sandbox does not say which files are closed")
      const ferme = fermerLaMaison({ ...bac, filesystem: { ...bac.filesystem, denyRead } }, directory, ouverts(appel, lieux))
      return filtrerLeReseau(ferme, appel.accords.sites)
    },
    catch: (cause) => cause,
  })
})

/** Sur une seule ligne : la carte y retrouve la raison (`kilo-ui/src/kua/refus.ts`). */
export const pasPrepare = (cause: unknown) =>
  new Error(
    `This command was not run: Kua could not prepare its protection. Go on with other work and tell the user. Reason: ${cause instanceof Error ? cause.message : String(cause)}`,
  )

/**
 * Lance `effet` dans le bac que cet appel mérite : fermé sans clic, tel quel après un clic, ou s'il n'y a pas de bac de Kua.
 * `effet` apprend s'il est fermé. Un bac fermé qui ne se prépare pas : rien ne part, jamais de repli ouvert. Une commande
 * partie sans carte, ou pour des sites nommés, ne part qu'avec lui : jamais sans bac sur la foi d'un accord étroit.
 */
export function selonLeClic<A, E, R>(appel: Appel, effet: (ferme: boolean) => Effect.Effect<A, E, R>) {
  return Effect.gen(function* () {
    const bac = yield* current
    const { clic, sansCarte, sites } = appel.accords
    if (!bac?.filesystem.kua && (sansCarte || sites.length > 0) && !clic)
      return yield* Effect.fail(pasPrepare("no sandbox holds this command any more"))
    if (!bac?.filesystem.kua || clic) return yield* effet(false)
    const ferme = yield* fermer(bac, appel).pipe(Effect.mapError(pasPrepare))
    // Seule la préparation du bac peut échouer ici : ce qui arrive à la commande passe tel quel.
    return yield* run(ferme, Effect.orDie(effet(true))).pipe(Effect.mapError(pasPrepare))
  })
}

/** Ce que rend une commande qui a buté sur un fichier, un accès ou un programme que la fermeture a pu lui retirer. */
const FERMETURE = /not permitted|\bEPERM\b|\bEACCES\b|\bE40[134]\b|\bENEEDAUTH\b|command not found/i
const RESEAU = /\b(?:ENOTFOUND|ECONNREFUSED|ETIMEDOUT|EAI_AGAIN|ECONNRESET)\b|could not resolve/i

const aideDesFichiers = (accordes: readonly string[]) =>
  `${sansClic(accordes)}, so it could not read the user's home folder (outside the project) nor the user's own environment variables. If that is why it failed, run this one command again with \`personal_files\` and your reason: the user sees it and decides. If not, ignore this note.`
const AIDE_MAISON =
  "The open project is the user's home folder: without a click, commands cannot read its files. Suggest that the user opens the folder of the project itself, or run this one command again with `personal_files` and your reason: the user sees it and decides."

/**
 * En tête de ce que rend un programme en arrière-plan (M12c-b1). La carte la reconnaît à ses premiers mots et la dit dans la
 * langue de l'utilisateur (`kilo-vscode/webview-ui/src/kua/arriere.ts`).
 */
export const AIDE_DE_FOND =
  "Without a click from the user, a background process cannot read the user's home folder (outside the project) nor the user's own environment variables. If that is why this one fails, use `start` or `restart` again with `personal_files` and your reason: the user sees it and decides. If not, ignore this note."

/** Un serveur parle longtemps : une seule ligne suffit, et une panne du réseau sur une autre ne la cache pas. */
export const aButeSurLaFermeture = (journal: string) =>
  journal.split("\n").some((ligne) => FERMETURE.test(ligne) && !RESEAU.test(ligne) && !sansRelais(ligne))

/**
 * Ce que rend une commande fermée, avec, si la fermeture a pu la faire échouer, comment demander. Une adresse refusée se dit
 * d'abord, et même quand la commande réussit : le relais l'a vue, ce n'est pas une supposition. `accordes` : les sites que
 * l'utilisateur vient de lui ouvrir.
 */
export const avecAide = Effect.fn("KuaBac.avecAide")(function* <
  T extends { readonly output: string; readonly metadata: { readonly exit: number | null } },
>(rendu: T, accordes: readonly string[] = []) {
  const avec = (aide: string) => ({ ...rendu, output: `${rendu.output}\n\n${aide}` })
  const bac = yield* current
  const filtre = bac !== undefined && reseauFiltre(bac)
  const refusees = filtre ? ((yield* currentProxy)?.refused?.() ?? []) : []
  if (refusees.length > 0) return avec(aideAdresses(refusees, accordes))
  if (rendu.metadata.exit === 0) return rendu
  if (filtre && sansRelais(rendu.output)) {
    const aide = aideSansRelais(accordes)
    return aide ? avec(aide) : rendu
  }
  if (!FERMETURE.test(rendu.output) || RESEAU.test(rendu.output)) return rendu
  const { directory } = yield* InstanceState.context
  const maisons = (yield* LieuxCourants).maisons.map(reel)
  return avec(contient(reel(directory), maisons) ? AIDE_MAISON : aideDesFichiers(accordes))
})
