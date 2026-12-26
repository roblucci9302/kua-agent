// kua_change: module de Kua (M12b-3b, lot C) : dans quel bac tournent les vérificateurs de code d'un projet.
//
// Serveurs de langage et vérificateur TypeScript servent toutes les conversations d'un projet, et vivent plus longtemps
// qu'un outil : aucun bac d'outil ne les tient. Chaque projet ouvert a donc un poste, et le poste une garde : la règle du
// moment, et tout ce qui a été lancé sous elle. Quand la règle change, la garde est relevée : ses programmes s'arrêtent, rien
// de ce qu'elle avait commencé ne part plus, et le prochain fichier signalé les relance sous la nouvelle.
//
// Une commande qui a servi dans un bac a pu changer ce qu'exécutent les vérificateurs de tout projet où ce bac laisse écrire (un
// même dépôt s'ouvre par sa racine et par ses sous-dossiers) : aucun ne part plus dehors (`tenir`), jusqu'à la fin du moteur ou
// jusqu'à ce que l'utilisateur éteigne le réglage du bac (`lireLeReglage`).
//
// Un vérificateur lance ses programmes par `Process.spawn` (`util/process.ts`), sondes comprises, ou par `ts-check.ts` : les
// deux passent par `preparer`, qui lit la garde du lancement en cours. Hors d'un vérificateur, elle ne change rien.
// Qui choisit la règle : `verificateurs.ts`.
import { AsyncLocalStorage } from "node:async_hooks"
import type { ChildProcess } from "node:child_process"
import path from "node:path"
import { Effect } from "effect"
import { canonicalize, confine, type Profile } from "@kilocode/sandbox"
import * as Log from "@opencode-ai/core/util/log"
import { which } from "@opencode-ai/core/util/which"
import { GlobalBus } from "@/bus/global"
import { model as modelEnv } from "@/kilocode/process/env"
import type { Info } from "@/config/config"
import type { InstanceContext } from "@/project/instance-context"
import { seRecouvrent } from "./bac-racines"
import { enVigueur } from "./projet"
import { avertir } from "./projet-textes"

const log = Log.create({ service: "kua-verificateurs" })

/** Le temps d'un départ, sondes comprises ; ensuite, le serveur a encore 45 s pour répondre (`lsp/client.ts`). */
const DEPART_MS = 45_000
/** Ce que l'agent attend d'un serveur qui démarre. Il continue sans lui, et le retrouve quand il est prêt. */
const PATIENCE_MS = 5_000
/** Ce qu'un programme a pour s'arrêter de lui-même. */
const ARRET_MS = 1_500

/** `refus` : le bac ne se prépare pas ; rien ne part, surtout pas dehors. */
export type Regle =
  | { readonly sorte: "libre" }
  | { readonly sorte: "bac"; readonly bac: Profile }
  | { readonly sorte: "refus"; readonly raison: string }

export const LIBRE: Regle = { sorte: "libre" }

interface Programme {
  kill(signal?: NodeJS.Signals): unknown
  readonly exited: Promise<number>
}

/** Un vérificateur en train de partir : ce qu'il lance est tenu par la même garde, du premier au dernier programme. */
interface Lancement {
  readonly garde: Garde
  readonly nom: string
  readonly programmes: Set<Programme>
  clos: boolean
  /** Le code du premier programme qui a échoué. */
  echec?: number
  /** Il n'est pas installé : son échec ne doit rien au bac. */
  absent?: boolean
}

/** Ce que répond un système à qui il manque la commande, ou `env` à qui il manque l'interprète. */
const COMMANDE_ABSENTE = 127

const enCours = new AsyncLocalStorage<Lancement>()

export type Projet = Pick<InstanceContext, "directory" | "worktree">

interface Poste {
  readonly dossier: string
  /** Le projet et son dépôt : là où il range d'ordinaire ce que ses vérificateurs exécutent (un lien peut mener ailleurs). */
  readonly lieux: readonly string[]
  garde?: Garde
  /** Oublie les vérificateurs connus, tout de suite, puis les ferme. */
  readonly detacher: Set<() => Promise<unknown>>
  releve: Promise<unknown>
  readonly avis: Map<string, { path: string; message: string; detail: string }>
}

const postes = new Map<string, Poste>()
/** Tout dossier où un bac a laissé écrire depuis le départ de ce moteur, ou depuis que l'utilisateur a éteint le réglage. */
const ecrits = new Set<string>()
/** Ce que laissent écrire les bacs qui servent en ce moment. */
const ouverts = new Set<readonly string[]>()
let lectures = 0
/** La dernière lecture des réglages de l'utilisateur ; `allume` : le bac y était en vigueur. */
let connu = { rang: 0, allume: false }

const vrai = (dossier: string) =>
  Effect.runSync(canonicalize(dossier).pipe(Effect.orElseSucceed(() => path.resolve(dossier))))

const atteint = (lieux: readonly string[], dossiers: Iterable<string>) =>
  [...dossiers].some((dossier) => lieux.some((lieu) => seRecouvrent(dossier, lieu)))

function posteDe({ directory: dossier, worktree }: Projet): Poste {
  const connu = postes.get(dossier)
  if (connu) return connu
  // Hors d'un dépôt, le moteur donne la racine du disque.
  const lieux = [dossier, ...(path.parse(worktree).root === worktree ? [] : [worktree])].map(vrai)
  const neuf: Poste = { dossier, lieux, detacher: new Set(), releve: Promise.resolve(), avis: new Map() }
  postes.set(dossier, neuf)
  return neuf
}

const erreur = (cause: unknown) => (cause instanceof Error ? cause.message : String(cause))

function dansLeTemps<T>(attendu: Promise<T>, delai: number, trop: () => T | Promise<T>): Promise<T> {
  const { promise, resolve, reject } = Promise.withResolvers<T>()
  const minuterie = setTimeout(() => {
    try {
      resolve(trop())
    } catch (cause) {
      reject(cause)
    }
  }, delai)
  attendu.then(resolve, reject).finally(() => clearTimeout(minuterie))
  return promise
}

export class Garde {
  /** La règle a changé : plus rien ne part sous cette garde. */
  relevee = false
  private readonly programmes = new Set<Programme>()
  private readonly attentes = new WeakMap<Promise<unknown>, Promise<unknown>>()

  constructor(
    private readonly poste: Poste,
    readonly regle: Regle,
  ) {}

  /** Lance un vérificateur : tout programme qu'il démarre suit la règle. Bac éteint : comme avant. */
  lancer<T>(nom: string, agir: () => Promise<T>): Promise<T> {
    return this.partir({ garde: this, nom, programmes: new Set(), clos: false }, agir)
  }

  /** Lance un serveur ; s'il n'y en a pas parce qu'une sonde a échoué dans le bac, l'utilisateur l'apprend. */
  async demarrer<T>(nom: string, agir: () => Promise<T | undefined>): Promise<T | undefined> {
    const lancement: Lancement = { garde: this, nom, programmes: new Set(), clos: false }
    const serveur = await this.partir(lancement, agir)
    if (serveur === undefined && lancement.echec !== undefined && !lancement.absent)
      this.dire(nom, `a probe stopped (${lancement.echec})`)
    return serveur
  }

  private partir<T>(lancement: Lancement, agir: () => Promise<T>): Promise<T> {
    const depart = enCours.run(lancement, agir)
    if (this.regle.sorte === "libre") return depart
    return dansLeTemps(depart, DEPART_MS, () => {
      lancement.clos = true
      for (const programme of lancement.programmes) programme.kill("SIGKILL")
      throw new Error("it did not start in time")
    })
  }

  /** Crée un vérificateur qui lancera ses programmes plus tard, par `lanceur`. */
  creer<T>(nom: string, agir: () => T): T {
    return enCours.run({ garde: this, nom, programmes: new Set(), clos: false }, agir)
  }

  /** Le serveur est prêt, ou il s'est arrêté : inutile alors d'attendre sa réponse. */
  pret<T>(processus: ChildProcess, reponse: Promise<T>): Promise<T> {
    if (this.regle.sorte === "libre") return reponse
    const arrete = new Promise<never>((_, refuser) => {
      const dire = () => refuser(new Error(`it stopped (${processus.exitCode ?? processus.signalCode ?? "not started"})`))
      processus.once("exit", dire)
      processus.once("error", dire)
      if (processus.exitCode !== null || processus.signalCode !== null) dire()
    })
    return Promise.race([reponse, arrete])
  }

  /** Ce que l'agent attend de ce départ ; la même attente pour tous ceux qui le demandent. */
  attendre<T>(depart: Promise<T | undefined>): Promise<T | undefined> {
    if (this.regle.sorte === "libre") return depart
    const connue = this.attentes.get(depart)
    if (connue) return connue as Promise<T | undefined> // as : rangée ci-dessous sous cette même clé
    const attente = dansLeTemps(depart, PATIENCE_MS, () => undefined)
    this.attentes.set(depart, attente)
    return attente
  }

  /** Ce vérificateur n'a pas démarré dans le bac : l'utilisateur l'apprend, une fois. */
  dire(nom: string, cause: unknown) {
    if (this.regle.sorte === "libre" || this.relevee) return
    log.warn("code checker did not start in the sandbox", { nom, raison: erreur(cause) })
    const { avis, dossier } = this.poste
    if (avis.has(nom)) return
    // Un nom ne s'affiche que sans espace (`projet-textes.ts`) ; un de ceux de Kilo en porte une.
    avis.set(nom, { path: dossier, ...avertir({ sorte: "verificateur", nom: nom.replaceAll(" ", "-") }) })
    GlobalBus.emit("event", { directory: dossier, payload: { type: "lsp.updated", properties: {} } })
  }

  /** Le programme, prêt à partir sous la règle. Lève plutôt que de laisser partir dehors. */
  preparer(lancement: Lancement, demande: Demande): Demande {
    if (this.relevee || lancement.clos) throw new Error("this code checker was stopped")
    if (this.regle.sorte === "libre") return demande
    try {
      if (this.regle.sorte === "refus") throw new Error(this.regle.raison)
      const { commande, args, cwd, env, shell } = demande
      const confinee = Effect.runSync(
        Effect.scoped(confine(this.regle.bac, { command: commande, args, cwd, shell, environment: modelEnv(env) })),
      )
      return { commande: confinee.command, args: [...confinee.args], cwd, env: { ...confinee.environment }, shell: false }
    } catch (cause) {
      this.dire(lancement.nom, cause)
      throw cause
    }
  }

  suivre(lancement: Lancement, programme: Programme) {
    const oublier = () => {
      this.programmes.delete(programme)
      lancement.programmes.delete(programme)
    }
    this.programmes.add(programme)
    lancement.programmes.add(programme)
    programme.exited.then((code) => {
      oublier()
      if (code !== 0 && code !== COMMANDE_ABSENTE) lancement.echec ??= code
    }, oublier)
  }

  /** Arrête tout ce qui tourne sous cette garde. `detacher` est appelé avant la première attente. */
  async relever() {
    this.relevee = true
    const fermetures = [...this.poste.detacher].map((detacher) => detacher())
    const programmes = [...this.programmes]
    for (const programme of programmes) programme.kill("SIGTERM")
    const arrets = Promise.allSettled([...fermetures, ...programmes.map(({ exited }) => exited)])
    await dansLeTemps<unknown>(arrets, ARRET_MS, () => undefined)
    for (const programme of this.programmes) programme.kill("SIGKILL")
  }
}

/** Un programme sur le point de partir. */
export interface Demande {
  readonly commande: string
  readonly args: string[]
  readonly cwd?: string | undefined
  readonly env?: NodeJS.ProcessEnv | undefined
  readonly shell?: boolean | string | undefined
}

/** À appeler juste avant de lancer un programme : le même, dans le bac si un vérificateur le lance. */
export function preparer(demande: Demande): Demande {
  const lancement = enCours.getStore()
  return lancement ? lancement.garde.preparer(lancement, demande) : demande
}

/** À appeler juste après : la garde saura l'arrêter. */
export function suivre<P extends Programme>(programme: P): P {
  const lancement = enCours.getStore()
  lancement?.garde.suivre(lancement, programme)
  return programme
}

/** Le vérificateur en cours s'est arrêté avec ce code sans rien rendre : l'utilisateur l'apprend, s'il est installé. */
export function signalerArret(code: number) {
  const lancement = enCours.getStore()
  if (code !== COMMANDE_ABSENTE) lancement?.garde.dire(lancement.nom, `it stopped (${code})`)
}

/** Vrai, dans un bac seulement, si la commande que l'utilisateur a réglée pour ce serveur est introuvable depuis `dossier`. */
export function introuvable(commande: string, dossier: string, env: NodeJS.ProcessEnv) {
  const lancement = enCours.getStore()
  if (!lancement || lancement.garde.regle.sorte === "libre") return false
  return which(commande.includes(path.sep) ? path.resolve(dossier, commande) : commande, env) === null
}

/** Le serveur en cours de départ n'est pas installé : l'échec de sa sonde n'est pas une panne. */
export function noterAbsent(): undefined {
  const lancement = enCours.getStore()
  if (lancement) lancement.absent = true
}

/** Pour un vérificateur en cours de création : comment lancer, plus tard, sous la garde qui l'a créé. */
export function lanceur() {
  const creation = enCours.getStore()
  return <T>(agir: () => Promise<T>) => (creation ? creation.garde.lancer(creation.nom, agir) : agir())
}

function relever(poste: Poste) {
  const ancienne = poste.garde
  poste.garde = undefined
  poste.avis.clear()
  if (ancienne) poste.releve = Promise.all([poste.releve, ancienne.relever()])
  return poste.releve
}

/** La garde de ce projet sous cette règle. `undefined` : la règle est libre, mais un bac a laissé écrire dans ce projet. */
export async function garder(projet: Projet, regle: Regle): Promise<Garde | undefined> {
  const poste = posteDe(projet)
  if (regle.sorte === "libre" && atteint(poste.lieux, ecrits)) return undefined
  if (poste.garde && !memeRegle(poste.garde.regle, regle)) void relever(poste)
  const garde = (poste.garde ??= new Garde(poste, regle))
  await poste.releve
  return garde
}

/** Un bac se compare en entier : un dossier ajouté, un autre projet ouvert ou un lien de l'éditeur en font un autre. */
const memeRegle = (une: Regle, autre: Regle) => JSON.stringify(une) === JSON.stringify(autre)

/**
 * Un outil va servir dans un bac qui laisse écrire dans ces dossiers : ce qu'il y prépare ne doit réveiller aucun vérificateur
 * parti dehors, dans aucun projet ouvert de ce moteur. `arretes` : quand ceux-ci le sont ; `lacher` : quand l'outil a fini.
 */
export function tenir(inscriptibles: readonly string[]) {
  for (const dossier of inscriptibles) ecrits.add(dossier)
  const touches = [...postes.values()].filter(({ lieux }) => atteint(lieux, inscriptibles))
  const arretes = Promise.all(touches.map((poste) => (poste.garde?.regle.sorte === "libre" ? relever(poste) : poste.releve)))
  const bac = [...inscriptibles]
  ouverts.add(bac)
  return { arretes, lacher: () => ouverts.delete(bac) }
}

/**
 * Le moteur commence à lire les réglages de l'utilisateur, sans ceux d'aucun projet ; rend de quoi dire ce qu'il y a lu. Le bac
 * passe d'allumé à éteint : ce qui était retenu s'oublie, sauf ce que tiennent les bacs encore ouverts. Une lecture dépassée
 * par une plus récente ne dit rien, ni un fichier vide, surpris pendant qu'on l'écrit.
 */
export function lireLeReglage() {
  const rang = ++lectures
  return (reglages: Info) => {
    if (rang < connu.rang || (connu.rang > 0 && Object.keys(reglages).length === 0)) return
    const allume = enVigueur(reglages)
    if (connu.allume && !allume) {
      ecrits.clear()
      for (const dossier of [...ouverts].flat()) ecrits.add(dossier)
    }
    connu = { rang, allume }
  }
}

/** Le service des serveurs de langage ouvre ce projet ; rend de quoi le quitter. */
export function ouvrir(projet: Projet, detacher: () => Promise<unknown>) {
  const poste = posteDe(projet)
  poste.detacher.add(detacher)
  return async () => {
    if (poste.detacher.size === 1) {
      const arret = relever(poste)
      postes.delete(poste.dossier)
      await arret
    }
    poste.detacher.delete(detacher)
  }
}

/** Ce qu'il faut dire à l'utilisateur de ce projet. */
export const avisDe = (dossier: string) => [...(postes.get(dossier)?.avis.values() ?? [])]
