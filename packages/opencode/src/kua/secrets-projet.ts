// kua_change: module de Kua (« les secrets d'un projet, masqués ») : les fichiers de secrets d'un projet, relus quand ils
// changent, et les deux portes par où passe ce que l'agent reçoit : ce qu'un outil lui rend (`session/processor.ts`), et ce
// qu'un message lui apporte sans que l'utilisateur l'ait tapé, collé ou joint (`session/prompt.ts`). Une troisième sert la
// complétion pendant la frappe (`completion-route.ts`).
//
// Le but, exactement : la valeur ne part pas chez le fabricant du modèle. Elle est masquée quand le résultat s'enregistre, pas
// à l'envoi : une valeur apprise plus tard changerait l'histoire déjà envoyée. Quels fichiers : `secrets.ts` ; quelles valeurs :
// `secrets-formats.ts`.
//
// Le moteur n'est pas dans le bac : il n'ouvre ici que des fichiers ordinaires, rangés dans le projet au moment de
// l'ouverture, et n'en lit qu'une taille bornée. Aucune valeur ne va dans un journal, une erreur ou un avertissement.
import { constants } from "node:fs"
import { lstat, open, readdir, realpath, stat } from "node:fs/promises"
import os from "node:os"
import path from "node:path"
import { Effect } from "effect"
import { contient, dossierDuProjet, reel } from "@opencode-ai/core/kua/racine"
import type { GitContext } from "@/kilocode/commit-message/types"
import { GlobalBus } from "@/bus/global"
import { ConfigMarkdown } from "@/config/markdown"
import { InstanceState } from "@/effect/instance-state"
import type { AskOutcome, Permission } from "@/permission"
import { avertir } from "./projet-textes"
import { estFichierDeSecrets, lire, Masque, sansCopie, type Valeur, type Zone } from "./secrets"
import { fichiersAcceptes } from "./secrets-accord"

const FICHIERS_MAX = 50
/** Les sortes courantes. Dans un projet qui a plus de fichiers que la borne, les autres ne prennent la place d'aucune. */
const DABORD = /^\.env|^credentials\.json$|^service-account.*\.json$|\.(?:pem|key)$|^\.npmrc$/i
/** Souvent la traduction d'une page de connexion, une par langue : en dernier. */
const EN_DERNIER = "auth.json"

function rang(chemin: string) {
  const nom = path.basename(chemin)
  if (DABORD.test(nom)) return 0
  return sansCopie(nom) === EN_DERNIER ? 2 : 1
}

const TAILLE_MAX = 256 * 1024
/** Au-delà, l'agent attendrait le parcours : les dossiers et fichiers rencontrés, et des millisecondes. */
const PARCOURS_MAX = { entrees: 50_000, duree: 2_000 }
/** Pendant la frappe, un fichier de secrets neuf se découvre à ce rythme ; un fichier connu se relit à chaque demande. */
const PARCOURS_TOUS_LES_MS = 30_000
/** Dossiers listés ensemble ; les bornes se vérifient entre deux lots. */
const LOT = 64
const EXCLUS = new Set(["node_modules", ".git"])
const ABSENT = ["ENOENT", "ENOTDIR"]
/** Ce que le projet a de trop, dit sans nommer un fichier. */
const BORNES = Symbol()
type Souci = string | typeof BORNES

/** Sur Windows, ces deux options n'existent pas ; la vérification après l'ouverture reste. */
const OUVRIR = constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0) | (constants.O_NONBLOCK ?? 0)

/** Le système nous le refuse, comme aux autres programmes de l'utilisateur : la base d'un conteneur, souvent. */
const INTERDIT = ["EACCES", "EPERM"]

const codeDe = (cause: unknown) =>
  cause instanceof Error && "code" in cause && typeof cause.code === "string" ? cause.code : undefined
const absent = (cause: unknown) => ABSENT.includes(codeDe(cause) ?? "")
/** Le disque n'a pas répondu, cette fois ; un refus du système, ou le nôtre (sans code), se répéterait. */
const enPanne = (cause: unknown) => {
  const code = codeDe(cause)
  return code !== undefined && !ABSENT.includes(code) && !INTERDIT.includes(code)
}

/** PowerShell écrit un `.env` en UTF-16. Tout autre fichier qui porte un octet nul n'est pas un texte. */
function decoder(octets: Buffer) {
  if (octets[0] === 0xff && octets[1] === 0xfe) return octets.toString("utf16le", 2)
  return octets.includes(0) ? undefined : octets.toString("utf8").replace(/^\uFEFF/, "")
}

/** Rend la main quand ce travail est fini, ou passé ce délai ; le travail, lui, continue. */
async function auPlus(travail: Promise<void>, duree: number) {
  let minuteur: ReturnType<typeof setTimeout> | undefined
  const delai = new Promise<void>((passer) => {
    minuteur = setTimeout(passer, duree)
  })
  await Promise.race([travail, delai]).finally(() => clearTimeout(minuteur))
}

type Avertissement = { readonly path: string } & ReturnType<typeof avertir>
const avis = new Map<string, Avertissement[]>()
/** Ce que l'utilisateur doit savoir de ce projet ; lu par `config/config.ts`. */
export const avisDesSecrets = (dossier: string): readonly Avertissement[] => avis.get(dossier) ?? []

/** Un projet ouvert. Toute valeur vue y reste masquée jusqu'à la fermeture de Kua, même si son fichier change de nom. */
export class SecretsDuProjet {
  /** Combien de fichiers ont été lus : un fichier inchangé ne l'est qu'une fois. */
  lectures = 0
  /** Combien de fois les dossiers ont été parcourus. */
  parcours = 0
  private readonly dossiers: readonly string[]
  private readonly masque = new Masque()
  /** Chaque fichier vu, et ce qui dit s'il a changé. */
  private readonly connus = new Map<string, string>()
  private readonly soucis = new Set<Souci>()
  private readonly dits = new Set<Souci>()
  private enCours: Promise<void> = Promise.resolve()
  private suivante: Promise<void> | undefined
  /** La lecture suivante parcourt-elle les dossiers ? */
  private suivanteComplete = false
  /** Le dernier parcours est allé au bout, et rien n'est tombé en panne depuis. */
  private fiable = false
  /** Une panne pendant la lecture en cours. */
  private panne = false
  private dernierParcours = Number.NEGATIVE_INFINITY
  private relecture: Promise<void> | undefined
  private readonly bornes: typeof PARCOURS_MAX

  constructor(
    private readonly dossier: string,
    bornes: Partial<typeof PARCOURS_MAX> = {},
  ) {
    this.dossiers = [...new Set(dossierDuProjet(dossier).dossiers)]
    this.bornes = { ...PARCOURS_MAX, ...bornes }
  }

  /**
   * Met les valeurs à jour ; ne lève jamais. Une lecture déjà commencée a pu manquer un changement : on attend la suivante.
   * Sans `complet`, seuls les fichiers déjà connus sont regardés : aucun dossier n'est parcouru.
   */
  regarder(complet = true): Promise<void> {
    this.suivanteComplete ||= complet
    this.suivante ??= this.enCours.then(() => {
      const parcourir = this.suivanteComplete
      this.suivante = undefined
      this.suivanteComplete = false
      this.enCours = this.relire(parcourir).catch(() => {
        this.fiable = false
        this.soucis.add(BORNES)
      })
      return this.enCours
    })
    return this.suivante
  }

  /** `passe` : les valeurs que l'utilisateur laisse voir cette fois. */
  masquer(texte: string, passe?: (valeur: Valeur) => boolean) {
    return this.masque.masquer(texte, passe)
  }

  /**
   * Pour la complétion : où ces valeurs se montrent dans un texte. Projet déjà lu : tout de suite, avec ce qui est connu à cet
   * instant, et une lecture part en fond pour la frappe suivante. Sinon la demande attend la lecture en cours, fichiers
   * compris, mais pas plus que la durée d'un parcours. `undefined` : elle a échoué ou n'est pas finie, et rien ne doit partir.
   * Ce que `aDire` dirait reste à dire : son avis est pour l'agent.
   */
  async pourLaFrappe(): Promise<((texte: string) => Zone[]) | undefined> {
    const complet = !this.fiable || performance.now() - this.dernierParcours >= PARCOURS_TOUS_LES_MS
    this.relecture ??= this.regarder(complet).finally(() => {
      this.relecture = undefined
    })
    if (!this.fiable) await auPlus(this.relecture, this.bornes.duree)
    // Relu après l'attente : c'est elle qui a pu le changer.
    return this.fiable ? (texte) => this.masque.zones(texte) : undefined
  }

  /** Ce qui n'a pas pu être vérifié et n'a pas encore été dit : une phrase pour l'agent, et un avis pour l'utilisateur. */
  aDire(): string | undefined {
    const neufs = [...this.soucis].filter((un) => !this.dits.has(un))
    if (neufs.length === 0) return undefined
    for (const un of neufs) this.dits.add(un)
    const fichiers = neufs.filter((un) => typeof un === "string")
    const dit = avertir({ sorte: "secrets", fichiers, bornes: neufs.includes(BORNES) })
    avis.set(this.dossier, [...avisDesSecrets(this.dossier), { path: this.dossier, ...dit }])
    // L'extension relit alors les avertissements, comme pour un vérificateur de code (`verificateurs-postes.ts`).
    GlobalBus.emit("event", { directory: this.dossier, payload: { type: "lsp.updated", properties: {} } })
    return dit.message
  }

  private async relire(complet: boolean) {
    this.panne = false
    if (complet) this.dernierParcours = performance.now()
    for (const chemin of complet ? await this.parcourir() : []) if (!this.connus.has(chemin)) this.connus.set(chemin, "")
    for (const chemin of this.connus.keys()) await this.relireUn(chemin)
    this.fiable = !this.panne && (complet || this.fiable)
  }

  /**
   * Les fichiers de secrets, par rang, puis du plus proche au plus profond. Un dossier atteint par un lien n'est pas parcouru.
   * Un disque qui ne répond pas n'arrête pas l'agent : passé le délai, ce qui est déjà trouvé sert, et le reste est dit.
   */
  private async parcourir() {
    this.parcours++
    const fin = performance.now() + this.bornes.duree
    const maison = reel(os.homedir())
    const trouves: string[] = []
    const vus = new Set(this.dossiers)
    const file = [...this.dossiers]
    let entrees = 0
    let complet = false
    let aTemps = true
    const marcher = async () => {
      for (let rang = 0; rang < file.length; ) {
        // Trop de fichiers le resteront : ce qui est trouvé sert. Un disque lent peut répondre la fois suivante.
        if (entrees > this.bornes.entrees) return
        if (performance.now() >= fin) return void (aTemps = false)
        const lot = file.slice(rang, rang + LOT)
        rang += lot.length
        const listes = await Promise.all(lot.map((chemin) => this.lister(chemin)))
        for (const [ici, dossier] of lot.entries())
          for (const entree of listes[ici] ?? []) {
            entrees++
            const chemin = path.join(dossier, entree.name)
            if (!entree.isDirectory()) {
              if (estFichierDeSecrets(entree.name)) trouves.push(chemin)
              continue
            }
            if (EXCLUS.has(entree.name) || vus.has(chemin)) continue
            vus.add(chemin)
            // Ouvert sur le dossier personnel, Kua ferait demander par macOS l'accès à chacun de ses dossiers.
            if (contient(dossier, maison)) this.soucis.add(BORNES)
            else file.push(chemin)
          }
      }
      complet = true
    }
    let minuteur: ReturnType<typeof setTimeout> | undefined
    const delai = new Promise<void>((passer) => {
      minuteur = setTimeout(() => {
        aTemps = false
        passer()
      }, this.bornes.duree)
    })
    await Promise.race([marcher(), delai]).finally(() => clearTimeout(minuteur))
    if (!aTemps && !complet) this.panne = true
    if (!complet || trouves.length > FICHIERS_MAX) this.soucis.add(BORNES)
    return trouves.sort((un, autre) => rang(un) - rang(autre)).slice(0, FICHIERS_MAX)
  }

  /** Un dossier peut se traverser sans se lister : une commande y lirait un fichier dont elle connaît le nom. */
  private async lister(dossier: string) {
    try {
      return await readdir(dossier, { withFileTypes: true })
    } catch (cause) {
      // Sans la racine du projet, rien n'a été parcouru.
      if (enPanne(cause) || this.dossiers.includes(dossier)) this.panne = true
      if (!absent(cause)) this.soucis.add(this.nommer(dossier))
      return []
    }
  }

  private async relireUn(chemin: string) {
    try {
      const vu = await stat(chemin)
      const empreinte = [vu.dev, vu.ino, vu.size, vu.mtimeMs, vu.ctimeMs].join()
      if (this.connus.get(chemin) === empreinte) return
      // Un lien vers un dossier : ni lui ni ce qu'il contient ne sont un fichier du projet.
      const lu = vu.isDirectory() ? undefined : await this.ouvrir(chemin)
      this.connus.set(chemin, empreinte)
      if (lu?.texte !== undefined) this.masque.ajouter(lu.vrai, lire(path.basename(chemin), lu.texte))
    } catch (cause) {
      if (enPanne(cause)) this.panne = true
      // Parti depuis : ses valeurs restent masquées. Sinon il sera relu, et n'est dit qu'une fois.
      if (!absent(cause)) this.soucis.add(this.nommer(chemin))
    }
  }

  private nommer(chemin: string) {
    const racine = this.dossiers.find((dossier) => contient(dossier, chemin)) ?? this.dossier
    return path.relative(racine, chemin) || "."
  }

  /** Sa vraie place et le début du fichier ; `texte` manque s'il n'est pas un texte. Lève s'il ne se lit pas, ou n'est pas à lire. */
  private async ouvrir(chemin: string) {
    const vrai = await realpath(chemin)
    if (!this.dossiers.some((dossier) => contient(dossier, vrai))) throw new Error("outside the project")
    // Avant d'ouvrir : ouvrir un périphérique peut agir sur lui.
    if (!(await lstat(vrai)).isFile()) throw new Error("not an ordinary file")
    const fichier = await open(vrai, OUVRIR)
    try {
      const vu = await fichier.stat()
      // Remplacé entre-temps, lui ou un dossier au-dessus : ce qui est ouvert n'est plus ce qui a été vérifié.
      const place = await lstat(vrai)
      const meme = place.ino === vu.ino && place.dev === vu.dev && (await realpath(vrai)) === vrai
      if (!vu.isFile() || !meme) throw new Error("not an ordinary file")
      this.lectures++
      const octets = Buffer.alloc(TAILLE_MAX + 1)
      let lus = 0
      while (lus < octets.length) {
        const { bytesRead } = await fichier.read(octets, lus, octets.length - lus, lus)
        if (bytesRead === 0) break
        lus += bytesRead
      }
      const texte = decoder(octets.subarray(0, Math.min(lus, TAILLE_MAX)))
      // Trop gros : son début sert quand même. Une présentation Keynote (`.key`) n'est pas un texte, et ne se dit pas.
      const manque = texte === undefined ? !sansCopie(chemin).endsWith(".key") : lus > TAILLE_MAX
      if (manque) this.soucis.add(this.nommer(chemin))
      return { vrai, texte }
    } finally {
      await fichier.close()
    }
  }
}

/** Un seul par dossier, gardé tant que Kua tourne : ce qu'une porte a appris, l'autre le sait, et recharger le projet n'oublie rien. */
const ouverts = new Map<string, SecretsDuProjet>()

function projetOuvert(dossier: string) {
  const ouvert = ouverts.get(dossier) ?? new SecretsDuProjet(dossier)
  ouverts.set(dossier, ouvert)
  return ouvert
}

/** La porte de la complétion : voir `pourLaFrappe`. */
export const porteDeLaFrappe = (dossier: string) => projetOuvert(dossier).pourLaFrappe()

// --- L'accord -------------------------------------------------------------------------------------------------------

/** Les messages de l'agent en cours : d'où leurs outils partent, et les fichiers que l'utilisateur a acceptés, par appel. */
const messages = new Map<
  string,
  { readonly directory: string; readonly worktree: string; readonly acceptes: Map<string, Set<string>> }
>()
const LECTURES = new Set(["read", "bash"])

/**
 * Note les fichiers de secrets qu'un clic, ou une règle écrite, laisse voir à cet appel : leurs valeurs passent, cette fois
 * seulement. `Accords.clic` ne suffit pas : il vaut pour n'importe quelle carte de l'appel. `regles` : toutes celles qui ont
 * permis une partie de la demande, même si une autre partie est passée autrement. La carte d'un site nommé (M12c-2) ne dit
 * rien des secrets : elle n'en montre aucun.
 */
export function noterLAccord(
  appel: { readonly messageID: string; readonly callID: string },
  demande: {
    readonly permission: string
    readonly patterns: readonly string[]
    readonly metadata?: Readonly<Record<string, unknown>>
  },
  issue: AskOutcome,
  regles: readonly Permission.Rule[],
  args: Readonly<Record<string, unknown>>,
) {
  const message = messages.get(appel.messageID)
  if (!message || !LECTURES.has(demande.permission) || demande.metadata?.["sitesDemandes"] !== undefined) return
  const { directory, worktree, acceptes } = message
  const dossier = typeof args.workdir === "string" ? args.workdir : ""
  const fichiers = fichiersAcceptes({
    permission: demande.permission,
    motifs: demande.patterns,
    commande: typeof args.command === "string" ? args.command : undefined,
    // L'outil `read` nomme ses fichiers depuis la racine du dépôt.
    depart: demande.permission === "read" ? worktree : path.resolve(directory, dossier),
    clic: issue.clic === true,
    regles,
  })
  acceptes.set(appel.callID, new Set([...(acceptes.get(appel.callID) ?? []), ...fichiers]))
}

// --- La porte des outils --------------------------------------------------------------------------------------------

/** Ces outils n'écrivent rien et ne lancent rien : après eux, les fichiers déjà connus suffisent. */
const SANS_EFFET = new Set([
  "read",
  "grep",
  "glob",
  "webfetch",
  "websearch",
  "codesearch",
  "todowrite",
  "todoread",
  "question",
  "suggest",
])

interface Metadonnees {
  title?: string
  metadata?: Record<string, unknown>
}

/** La porte d'un message de l'agent : tout ce que ses outils rendent y passe avant de s'enregistrer. */
export const ouvrirLaPorte = Effect.fn("KuaSecrets.ouvrirLaPorte")(function* (messageID: string) {
  const { directory, worktree } = yield* InstanceState.context
  const projet = projetOuvert(directory)
  const regarder = (complet: boolean) => Effect.promise(() => projet.regarder(complet))
  // Avant tout outil : le premier peut renommer le fichier.
  yield* regarder(true)
  messages.set(messageID, { directory, worktree, acceptes: new Map() })
  const masquer = (callID: string, texte: string) => {
    const acceptes = messages.get(messageID)?.acceptes.get(callID)
    return projet.masquer(texte, ({ fichiers }) => [...fichiers].some((fichier) => acceptes?.has(fichier)))
  }
  /** Seul `output` est relu par le modèle, quand une commande est interrompue. */
  const metadonnees = <T extends Record<string, unknown>>(callID: string, recues: T): T =>
    typeof recues.output === "string" ? { ...recues, output: masquer(callID, recues.output) } : recues
  return {
    /** Pendant l'appel, à chaque morceau affiché : avec les valeurs déjà connues, sans toucher au disque. */
    pendant: <T extends Metadonnees>(callID: string, recu: T): T =>
      recu.metadata ? { ...recu, metadata: metadonnees(callID, recu.metadata) } : recu,
    /** L'appel est fini : son texte, ou son erreur. */
    finir: Effect.fnUntraced(function* (outil: string, callID: string, texte: string) {
      yield* regarder(!SANS_EFFET.has(outil))
      const dit = projet.aDire()
      return masquer(callID, texte) + (dit ? `\n\n[${dit}]` : "")
    }),
    /** L'appel est interrompu : ce qu'il avait affiché, avec les valeurs apparues depuis. */
    interrompre: <T extends Record<string, unknown>>(callID: string, recues: T) =>
      Effect.map(regarder(true), () => metadonnees(callID, recues)),
    /** Le message est fini : ses accords ne valent plus. */
    fermer: () => void messages.delete(messageID),
  }
})

/**
 * Pour un outil qui coupe lui-même un long texte : à masquer avant, car la porte ne reconnaît plus un secret dont la coupe n'a
 * laissé que le début.
 */
export const masquerAvantDeCouper = Effect.fn("KuaSecrets.masquerAvantDeCouper")(function* (texte: string) {
  const projet = projetOuvert((yield* InstanceState.context).directory)
  yield* Effect.promise(() => projet.regarder())
  return projet.masquer(texte)
})

// --- La porte des messages ------------------------------------------------------------------------------------------

interface Partie {
  readonly type: string
  readonly url?: string | undefined
  readonly filename?: string | undefined
}
/** Ce que l'utilisateur a lui-même tapé, collé ou joint : tout le message, ou certaines parties. Sans provenance : rien. */
export type Provenance = "utilisateur" | ((part: Partie) => boolean)

/**
 * D'une commande « / », viennent de l'utilisateur les fichiers joints et ceux que nomment ses arguments. Le texte est déjà
 * passé par `commande`, plus bas.
 */
export function deLaCommande(tape: string, joints: readonly Partie[], lues: readonly Partie[]): Provenance {
  const noms = new Set(ConfigMarkdown.files(tape).map(([, nom]) => nom))
  const siens = new Set([...joints, ...lues.filter(({ filename }) => filename && noms.has(filename))].map(({ url }) => url))
  return ({ type, url }) => type !== "file" || siens.has(url)
}

/** Ce qu'un message apporte à l'agent : sans provenance de l'utilisateur, c'est masqué comme le résultat d'un outil. */
export const porteDesMessages = (() => {
  const regarder = Effect.gen(function* () {
    const projet = projetOuvert((yield* InstanceState.context).directory)
    yield* Effect.promise(() => projet.regarder())
    return projet
  })
  return {
    /** `lire` rend ce que devient une partie du message ; un fichier joint y est déjà lu. */
    parties:
      <P extends Partie, M extends object, E, R>(
        provenance: Provenance | undefined,
        lire: (part: P) => Effect.Effect<M[], E, R>,
      ) =>
      (part: P): Effect.Effect<M[], E, R> => {
        if (provenance === "utilisateur" || provenance?.(part)) return lire(part)
        return Effect.gen(function* () {
          const recues = yield* lire(part)
          const projet = yield* regarder
          return recues.map((une): M =>
            "text" in une && typeof une.text === "string" ? { ...une, text: projet.masquer(une.text) } : une,
          )
        })
      },
    /** Le texte d'une commande « / », ses lignes jouées : seule passe une valeur que l'utilisateur a tapée avec elle. */
    commande: (texte: string, tape: string) =>
      Effect.map(regarder, (projet) => projet.masquer(texte, ({ vraie, texte: ecrite }) => tape.includes(vraie) || tape.includes(ecrite))),
  }
})()

/** Masque les textes d'une valeur à toute profondeur. */
const enProfondeur = (masquer: (texte: string) => string) => {
  const parcourir = (valeur: unknown): unknown => {
    if (typeof valeur === "string") return masquer(valeur)
    if (Array.isArray(valeur)) return valeur.map(parcourir)
    if (typeof valeur !== "object" || valeur === null) return valeur
    return Object.fromEntries(Object.entries(valeur).map(([cle, une]) => [cle, parcourir(une)]))
  }
  return <P extends object>(partie: P) => parcourir(partie) as P // as : mêmes clés, seuls des textes changent
}

/**
 * Une conversation importée d'un autre outil : l'utilisateur n'a rien tapé ici, tout son texte est masqué. Rend de quoi
 * masquer une partie de message, à toute profondeur.
 */
export const porteDeLImport = (dossier: string) =>
  Effect.promise(async () => {
    const projet = projetOuvert(dossier)
    await projet.regarder()
    return enProfondeur((texte) => projet.masquer(texte))
  })

/** Les dossiers ouverts dans Kua, conversation ou non. */
const charges = new Set<string>()
export const dossierCharge = (dossier: string) => void charges.add(dossier)

/**
 * Les changements envoyés pour rédiger un message de commit. Le dépôt peut n'être qu'une partie du dossier ouvert, qui a les
 * siens : ses secrets sont lus aussi, et tout ce que Kua connaît déjà est masqué. D'un fichier de secrets, seul le nom part :
 * ses lignes retirées portent d'anciennes valeurs, que Kua ne connaît pas.
 */
export async function porteDuCommit(depot: string, changements: GitContext) {
  const autour = [...charges].filter((dossier) => contient(reel(dossier), reel(depot)))
  await Promise.all([depot, ...autour].map((dossier) => projetOuvert(dossier).regarder()))
  const masquer = (texte: string) => [...ouverts.values()].reduce((reste, projet) => projet.masquer(reste), texte)
  // Git met entre guillemets un chemin qui porte des accents.
  const secret = (chemin: string) => estFichierDeSecrets(path.basename(chemin.replace(/"$/, "")))
  const files = changements.files.map((un) => (secret(un.path) ? { ...un, diff: "[content not shown: secrets file]" } : un))
  return enProfondeur(masquer)({ ...changements, files })
}
