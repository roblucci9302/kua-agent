// kua_change: module de Kua (M12b-3c, « l'agent voit les erreurs de code ») : les erreurs qu'une écriture vient d'ajouter.
//
// Après chaque écriture d'un fichier TypeScript ou JavaScript, l'agent reçoit, sans réglage, les fautes d'écriture du fichier et
// ses erreurs de types NOUVELLES. Les autres se taisent : un projet sans `node_modules`, ou écrit pour un autre TypeScript, en
// donne beaucoup de fausses. Il faut donc les erreurs du texte d'avant : les trois outils le connaissent et le passent à
// `lsp.diagnostics`, en une fois pour tout un patch.
//
// Seulement dans l'application sur Mac, le bac allumé, et dans le bac : ailleurs rien ne part et rien ne change. L'agent
// n'attend jamais plus que `budget` ; une réponse en retard est jetée. Le programme : `tsserver.ts`.
import { existsSync } from "node:fs"
import { readFile } from "node:fs/promises"
import path from "node:path"
import { Effect } from "effect"
import * as Log from "@opencode-ai/core/util/log"
import type { Info } from "@/config/config"
import { InstanceState } from "@/effect/instance-state"
import type { Diagnostic } from "@/lsp/client"
import * as LSPServer from "@/lsp/server"
import { containsPath, type InstanceContext } from "@/project/instance-context"
import { concerne, contexte } from "./bac-defaut"
import { lieuxDuServeur, Refus, Tsserver, type Faute, type Lieux } from "./tsserver"
import { gardeDuProjet } from "./verificateurs"
import { dansLeTemps, type Garde } from "./verificateurs-postes"

const log = Log.create({ service: "kua-erreurs-de-code" })

/** Mesuré dans le bac, sur un Mac Intel de GitHub, avec l'exécutable de l'éditeur et TypeScript 6.0.3. */
export const BORNES = {
  /** Ce que l'agent attend, patch de dix fichiers compris. Un petit projet demande au pire 4,0 s à froid, 49 ms ensuite. */
  budget: 5_000,
  /** Le temps d'une vérification, départ compris ; au-delà le programme est coupé. Le pire départ mesuré : 57 s. */
  travail: 60_000,
  /** Sans usage pendant ce temps, il s'arrête et rend sa mémoire : 193 à 685 Mo. */
  repos: 5 * 60_000,
  /** Autant de réponses en retard de suite : ce projet est trop gros pour lui. */
  retards: 3,
  /** Un programme qui a déjà servi puis s'arrête repart autant de fois, jamais plus. */
  relances: 1,
  /** Bibliothèques comprises. Servi en 0,2 s à 2 855 fichiers ; à 6 465, trop lent (1,2 à 33 s) et 2,9 Go. */
  fichiers: 4_000,
}
/** En caractères : au-delà, un fichier est produit par une machine. */
const FICHIER_MAX = 1_000_000
/** Par fichier. `Diagnostic.report` en montre vingt et compte les autres. */
const ERREURS_MAX = 50
const TEXTE_MAX = 400

const LANGAGE = new Set([".ts", ".tsx", ".mts", ".cts", ".js", ".jsx", ".mjs", ".cjs"])
/** Le nom sous lequel l'utilisateur en entend parler, comme celui de Kilo. */
const NOM = "typescript"
/** Ceux de Kilo qui ne jugent que le style : ils ne remplacent pas un vérificateur de types. */
const STYLE = new Set(["eslint", "oxlint", "biome"])

const MODULE_INTROUVABLE = 2307
/** « Installe les types de node » : TypeScript 6 ne les charge plus de lui-même. Un réglage du projet, pas une faute de code. */
const TYPES_DE_NODE = new Set([2580, 2591])
/** Ce que dit TypeScript d'un paquet qui n'est pas installé. */
const SANS_PAQUETS = new Set([MODULE_INTROUVABLE, 2875, 7016, 7026])

/** Un fichier que l'agent vient d'écrire. `avant` : son texte d'avant, vide s'il est neuf ou s'il a changé de place. */
export interface Ecrit {
  readonly file: string
  readonly avant: string
}

/** Un projet trop gros : inutile de réessayer. */
class TropGros extends Error {}

interface Session {
  serveur?: Promise<Tsserver>
  /** Il a déjà répondu. */
  servi: boolean
  /** Coupé jusqu'à ce que le projet soit rouvert, ou que la règle du bac change. */
  coupe: boolean
  arrets: number
  retards: number
  /** Une vérification dure encore, que l'agent n'attend plus. */
  tarde: boolean
  /** Une vérification à la fois. */
  file: Promise<unknown>
  repos?: ReturnType<typeof setTimeout>
  /** Les projets dont la taille a été vue. */
  readonly vus: Set<string>
}

const neuve = (): Session => ({
  servi: false,
  coupe: false,
  arrets: 0,
  retards: 0,
  tarde: false,
  file: Promise.resolve(),
  vus: new Set(),
})

/** Le vérificateur d'un projet ouvert. */
export class Verificateur {
  private session = neuve()

  constructor(
    private readonly dossier: string,
    private readonly lieux: Lieux,
    private readonly bornes = BORNES,
  ) {}

  /** Les erreurs à rendre, fichier par fichier ; un fichier absent de la réponse n'a pas pu être vérifié à temps. */
  async verifier(garde: Garde, ecrits: readonly Ecrit[]): Promise<Map<string, Diagnostic[]>> {
    const session = this.session
    const rendus = new Map<string, Diagnostic[]>()
    if (session.coupe || session.tarde || ecrits.length === 0) return rendus
    let trop = false
    const travail = this.enfiler(garde, session, (serveur) => this.comparer(serveur, session, ecrits, rendus, () => trop))
    trop = await dansLeTemps(travail.then(() => false), this.bornes.budget, () => true)
    if (trop) this.noterRetard(garde, session, travail)
    else session.retards = 0
    // Une copie : ce qui arrive ensuite est en retard, donc jeté.
    return new Map(rendus)
  }

  /** L'agent vient de lire ce fichier : le programme charge son projet pendant qu'il réfléchit. */
  chauffer(garde: Garde, file: string) {
    const session = this.session
    if (session.coupe || session.serveur) return
    void this.enfiler(garde, session, async (serveur) => {
      const texte = await lire(file)
      if (texte === undefined) return
      try {
        await serveur.ouvrir([{ file, texte }], this.dossier)
        await this.mesurer(serveur, session, file)
        await serveur.types(file)
      } finally {
        await serveur.ouvrir([], this.dossier, [file])
      }
    })
  }

  /** Arrête le programme et oublie tout de lui ; le prochain fichier écrit en lance un neuf. */
  async fermer() {
    const { serveur, repos } = this.session
    this.session = neuve()
    clearTimeout(repos)
    await arreter(serveur)
  }

  /** Une vérification après l'autre, chacune dans le temps ; ne lève jamais. */
  private enfiler(garde: Garde, session: Session, agir: (serveur: Tsserver) => Promise<void>) {
    const jouer = async () => {
      if (session.coupe || session !== this.session) return
      clearTimeout(session.repos)
      session.serveur ??= Tsserver.lancer(garde, NOM, this.lieux, this.dossier)
      await agir(await session.serveur)
      session.servi = true
    }
    const travail = session.file
      .then(() =>
        dansLeTemps(jouer(), this.bornes.travail, () => {
          throw new Error("it did not answer in time")
        }),
      )
      .catch((cause) => this.noterArret(garde, session, cause))
      .finally(() => this.reposer(session))
    session.file = travail
    return travail
  }

  private async comparer(
    serveur: Tsserver,
    session: Session,
    ecrits: readonly Ecrit[],
    rendus: Map<string, Diagnostic[]>,
    trop: () => boolean,
  ) {
    // Relu sur le disque : le formateur a pu passer.
    const lus = await Promise.all(ecrits.map(async (ecrit) => ({ ...ecrit, texte: await lire(ecrit.file) })))
    const textes = lus.flatMap(({ texte, ...ecrit }) => (texte === undefined ? [] : [{ ...ecrit, texte }]))
    const [premier] = textes
    if (!premier) return
    const anciens = textes.filter(({ avant }) => avant !== "" && avant.length <= FICHIER_MAX)
    const avant = new Map<string, Vue>()
    try {
      if (anciens.length > 0) await serveur.ouvrir(anciens.map((un) => ({ file: un.file, texte: un.avant })), this.dossier)
      else await serveur.ouvrir(textes, this.dossier)
      await this.mesurer(serveur, session, (anciens[0] ?? premier).file)
      for (const { file, avant: texte } of anciens) {
        if (trop()) return
        avant.set(file, { texte, fautes: await serveur.types(file) })
      }
      if (anciens.length > 0) await serveur.ouvrir(textes, this.dossier)
      for (const { file, texte } of textes) {
        if (trop()) return
        const syntaxe = await serveur.syntaxe(file)
        const types = nouvelles(avant.get(file), { texte, fautes: await serveur.types(file) })
        rendus.set(file, rendre([...syntaxe, ...types.filter(utile(file))]))
      }
    } finally {
      // Resté ouvert, un fichier changé ensuite par une commande garderait son ancien texte.
      await serveur.ouvrir([], this.dossier, textes.map(({ file }) => file))
    }
  }

  private async mesurer(serveur: Tsserver, session: Session, file: string) {
    const { configFileName } = await serveur.projet(file, false)
    if (session.vus.has(configFileName)) return
    const { fileNames } = await serveur.projet(file, true)
    if (fileNames.length > this.bornes.fichiers) throw new TropGros(`this project has ${fileNames.length} files`)
    session.vus.add(configFileName)
  }

  private noterRetard(garde: Garde, session: Session, travail: Promise<unknown>) {
    session.tarde = true
    void travail.then(() => {
      session.tarde = false
    })
    // Le premier chargement est long de lui-même : `travail` le borne.
    if (session.servi && ++session.retards >= this.bornes.retards) this.couper(garde, session, "it is too slow for this project")
  }

  private noterArret(garde: Garde, session: Session, cause: unknown) {
    if (cause instanceof Refus) return log.warn("a file could not be checked", { raison: cause.message })
    if (session !== this.session) return
    const { serveur } = session
    session.serveur = undefined
    void arreter(serveur)
    if (garde.relevee) return // la règle du bac a changé pendant le départ : ce n'est pas une panne
    if (cause instanceof TropGros || !session.servi || ++session.arrets > this.bornes.relances) this.couper(garde, session, cause)
  }

  private couper(garde: Garde, session: Session, cause: unknown) {
    session.coupe = true
    void arreter(session.serveur)
    if (session === this.session) garde.dire(NOM, cause, true)
  }

  private reposer(session: Session) {
    clearTimeout(session.repos)
    if (session !== this.session || session.coupe) return
    session.repos = setTimeout(() => {
      const { serveur } = session
      session.serveur = undefined
      void arreter(serveur)
    }, this.bornes.repos)
    session.repos.unref?.()
  }
}

const arreter = (serveur: Promise<Tsserver> | undefined) =>
  serveur?.then(
    (un) => un.arreter(),
    () => undefined,
  )

async function lire(file: string) {
  const texte = await readFile(file, "utf8").catch(() => undefined)
  return texte === undefined || texte.length > FICHIER_MAX ? undefined : texte.replace(/^\uFEFF/, "")
}

interface Vue {
  readonly texte: string
  readonly fautes: readonly Faute[]
}

/**
 * Les erreurs de `apres` qui n'étaient pas dans `avant`. Une écriture déplace les lignes : une erreur ancienne se reconnaît
 * d'abord au même message sur la même ligne de texte, puis au même message.
 */
export function nouvelles(avant: Vue | undefined, apres: Vue): Faute[] {
  if (!avant) return [...apres.fautes]
  const cle = ({ code, text }: Faute) => `${code} ${text}`
  const lignes = ({ texte }: Vue) => {
    const toutes = texte.split("\n")
    return ({ start }: Faute) => (start ? (toutes[start.line - 1]?.trim() ?? "") : "")
  }
  const [dAvant, dApres] = [lignes(avant), lignes(apres)]
  const anciennes = new Map<string, string[]>()
  for (const faute of avant.fautes) anciennes.set(cle(faute), [...(anciennes.get(cle(faute)) ?? []), dAvant(faute)])
  const reste = apres.fautes.filter((faute) => {
    const connues = anciennes.get(cle(faute))
    const place = connues?.indexOf(dApres(faute)) ?? -1
    if (place >= 0) connues?.splice(place, 1)
    return place < 0
  })
  return reste.filter((faute) => anciennes.get(cle(faute))?.pop() === undefined)
}

/** Faux : TypeScript parle d'un paquet ou d'un réglage, pas du code que l'agent vient d'écrire. */
function utile(file: string) {
  const installes = paquetsAuDessus(path.dirname(file))
  return ({ code, text }: Faute) => {
    if (TYPES_DE_NODE.has(code)) return false
    if (installes || !SANS_PAQUETS.has(code)) return true
    // Un fichier du projet lui-même, nommé depuis celui-ci : là, c'est bien une faute.
    return code === MODULE_INTROUVABLE && /['"]\.{1,2}(\/|['"])/.test(text)
  }
}

function paquetsAuDessus(dossier: string): boolean {
  if (existsSync(path.join(dossier, "node_modules"))) return true
  const parent = path.dirname(dossier)
  return parent !== dossier && paquetsAuDessus(parent)
}

/**
 * Le message cite le projet, et peut donc contenir n'importe quoi : il tient sur une ligne courte, sans caractère invisible, et
 * sans chevron, pour ne fermer ni n'ouvrir aucune balise. `Promise<string>` se lit `Promise‹string›`.
 */
export function enLigne(message: string) {
  const net = message
    .slice(0, TEXTE_MAX * 4)
    .replace(/[\p{C}\p{Z}\s]+/gu, " ")
    .replaceAll("<", "‹")
    .replace(/(?<!=)>/g, "›")
    .trim()
  const lettres = [...net]
  return lettres.length > TEXTE_MAX ? `${lettres.slice(0, TEXTE_MAX).join("")}…` : net
}

const rendre = (fautes: readonly Faute[]): Diagnostic[] =>
  fautes.slice(0, ERREURS_MAX).map(({ start = { line: 1, offset: 1 }, end = start, text, code }) => ({
    range: {
      start: { line: start.line - 1, character: start.offset - 1 },
      end: { line: end.line - 1, character: end.offset - 1 },
    },
    severity: 1,
    source: NOM,
    code,
    message: enLigne(text),
  }))

// --- Le raccord avec `lsp/lsp.ts` ----------------------------------------------------------------------------------------

/** Rien si l'application n'a pas dit où est `tsserver`. */
export function ouvrirVerificateur({ directory }: Pick<InstanceContext, "directory">) {
  const lieux = lieuxDuServeur()
  return lieux && new Verificateur(directory, lieux)
}

export interface Etat {
  readonly verificateur: Verificateur | undefined
  readonly reglages: Info
  /** Les serveurs de langage que l'utilisateur a allumés. */
  readonly serveurs: readonly LSPServer.Info[]
  /** Kilo lance un vrai serveur TypeScript au lieu de `ts-check`. */
  readonly complet: boolean
}

/** Le choix de l'utilisateur l'emporte : tout éteint, TypeScript éteint, ou un serveur à lui pour ce fichier. */
async function estANous(file: string, projet: InstanceContext, { serveurs, complet }: Etat) {
  const extension = path.extname(file)
  if (!LANGAGE.has(extension) || !containsPath(file, projet)) return false
  // Les adresses et les paquets de Deno ne sont que des erreurs pour TypeScript.
  if (await LSPServer.Deno.root(file, projet)) return false
  for (const { id, extensions, root } of serveurs) {
    if (!extensions.includes(extension) || STYLE.has(id)) continue
    // `ts-check` ne répond presque jamais à temps : il ne remplace pas ce vérificateur.
    if (id === LSPServer.Typescript.id && !complet) continue
    if (await root(file, projet)) return false
  }
  return true
}

const preparer = Effect.fnUntraced(function* (etat: Etat, fichiers: readonly string[]) {
  const { verificateur, reglages } = etat
  if (!verificateur || !concerne(contexte()) || reglages.sandbox?.enabled === false || reglages.lsp === false) return undefined
  if (typeof reglages.lsp === "object" && reglages.lsp[LSPServer.Typescript.id]?.disabled) return undefined
  const projet = yield* InstanceState.context
  const siens = yield* Effect.promise(() => Promise.all(fichiers.map((file) => estANous(file, projet, etat))))
  const files = new Set(fichiers.filter((_, rang) => siens[rang]))
  if (files.size === 0) return undefined
  const garde = yield* gardeDuProjet(reglages)
  // Hors du bac, jamais ; et sous une règle qui vient de changer, plus rien ne part.
  return garde.regle.sorte === "libre" || garde.relevee ? undefined : { verificateur, garde, files }
})

/** L'agent lit ce fichier : le programme se prépare, sans que rien ne l'attende. */
export const chaufferLeCode = Effect.fn("KuaErreursDeCode.chauffer")(function* (etat: Etat, file: string) {
  const pret = yield* preparer(etat, [file])
  pret?.verificateur.chauffer(pret.garde, file)
})

/** Les erreurs nouvelles des fichiers que l'agent vient d'écrire, à lui rendre une fois. */
export const erreursDuCode = Effect.fn("KuaErreursDeCode.erreurs")(function* (etat: Etat, ecrits: readonly Ecrit[]) {
  if (ecrits.length === 0) return new Map<string, Diagnostic[]>()
  const pret = yield* preparer(etat, ecrits.map(({ file }) => file))
  if (!pret) return new Map<string, Diagnostic[]>()
  return yield* Effect.promise(() => pret.verificateur.verifier(pret.garde, ecrits.filter(({ file }) => pret.files.has(file))))
})

/** La signature de `kilocode/ts-check.ts`. */
const DE_KILO = "ts"

/** Ce que le contrôle de Kilo (`ts-check`) dit d'un fichier déjà vérifié ici serait une répétition, ou une vieille réponse. */
export const fondre = (autres: readonly Diagnostic[] = [], neuves: readonly Diagnostic[]) => [
  ...autres.filter(({ source }) => source !== DE_KILO),
  ...neuves,
]
