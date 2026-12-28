// kua_change: module de Kua (« les secrets d'un projet, masqués ») : les fichiers de secrets d'un projet, relus quand ils
// changent, et la porte par où passe tout ce qu'un outil rend à l'agent (`session/processor.ts`).
//
// Le but, exactement : la valeur ne part pas chez le fabricant du modèle. Elle est masquée quand le résultat s'enregistre, pas
// à l'envoi : une valeur apprise plus tard changerait l'histoire déjà envoyée. Ce qui est un secret : `secrets.ts`.
//
// Le moteur n'est pas dans le bac : il n'ouvre ici que des fichiers ordinaires, rangés dans le projet au moment de
// l'ouverture, et n'en lit qu'une taille bornée. Aucune valeur ne va dans un journal, une erreur ou un avertissement.
import { constants } from "node:fs"
import { lstat, open, readdir, realpath, stat } from "node:fs/promises"
import os from "node:os"
import path from "node:path"
import { Effect } from "effect"
import { contient, dossierDuProjet, reel } from "@opencode-ai/core/kua/racine"
import { GlobalBus } from "@/bus/global"
import { InstanceState } from "@/effect/instance-state"
import type { AskOutcome } from "@/permission"
import { avertir } from "./projet-textes"
import { estFichierDeSecrets, lire, Masque, nomme } from "./secrets"

const PROFONDEUR = 4
const FICHIERS_MAX = 50
const TAILLE_MAX = 256 * 1024
/** Au-delà, chaque fin d'outil attendrait le parcours. */
const DOSSIERS_MAX = 5_000
const EXCLUS = new Set(["node_modules", ".git"])
const ABSENT = ["ENOENT", "ENOTDIR"]
/** Ce que le projet a de trop, dit sans nommer un fichier. */
const BORNES = Symbol()
type Souci = string | typeof BORNES

/** Sur Windows, ces deux options n'existent pas ; la vérification après l'ouverture reste. */
const OUVRIR = constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0) | (constants.O_NONBLOCK ?? 0)

const absent = (cause: unknown) =>
  cause instanceof Error && "code" in cause && typeof cause.code === "string" && ABSENT.includes(cause.code)

/** PowerShell écrit un `.env` en UTF-16. Tout autre fichier qui porte un octet nul n'est pas un texte. */
function decoder(octets: Buffer) {
  if (octets[0] === 0xff && octets[1] === 0xfe) return octets.toString("utf16le", 2)
  return octets.includes(0) ? undefined : octets.toString("utf8").replace(/^\uFEFF/, "")
}

type Avertissement = { readonly path: string } & ReturnType<typeof avertir>
const avis = new Map<string, Avertissement[]>()
/** Ce que l'utilisateur doit savoir de ce projet ; lu par `config/config.ts`. */
export const avisDesSecrets = (dossier: string): readonly Avertissement[] => avis.get(dossier) ?? []

/** Un projet ouvert. Toute valeur vue y reste masquée jusqu'à sa fermeture, même si son fichier change de nom. */
export class SecretsDuProjet {
  /** Combien de fichiers ont été lus : un fichier inchangé ne l'est qu'une fois. */
  lectures = 0
  private readonly dossiers: readonly string[]
  private readonly masque = new Masque()
  /** Chaque fichier vu, et ce qui dit s'il a changé. */
  private readonly connus = new Map<string, string>()
  private readonly soucis = new Set<Souci>()
  private readonly dits = new Set<Souci>()
  private enCours: Promise<void> = Promise.resolve()
  private suivante: Promise<void> | undefined

  constructor(private readonly dossier: string) {
    this.dossiers = [...new Set(dossierDuProjet(dossier).dossiers)]
  }

  /** Met les valeurs à jour ; ne lève jamais. Une lecture déjà commencée a pu manquer un changement : on attend la suivante. */
  regarder(): Promise<void> {
    this.suivante ??= this.enCours.then(() => {
      this.suivante = undefined
      this.enCours = this.relire().catch(() => void this.soucis.add(BORNES))
      return this.enCours
    })
    return this.suivante
  }

  /** `motifs` : ce que l'utilisateur a accepté pour cet appel ; les valeurs des fichiers qu'ils nomment passent. */
  masquer(texte: string, motifs: readonly string[]) {
    return this.masque.masquer(texte, (fichier) => motifs.some((motif) => nomme(motif, fichier)))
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

  fermer() {
    avis.delete(this.dossier)
  }

  private async relire() {
    for (const chemin of await this.parcourir()) if (!this.connus.has(chemin)) this.connus.set(chemin, "")
    for (const chemin of this.connus.keys()) await this.relireUn(chemin)
  }

  /** Les fichiers de secrets, du plus proche au plus profond. Un dossier atteint par un lien n'est pas parcouru. */
  private async parcourir() {
    const maison = reel(os.homedir())
    const trouves: string[] = []
    const vus = new Set<string>()
    let etage: string[] = [...this.dossiers]
    for (let profondeur = 0; etage.length > 0; profondeur++) {
      const place = DOSSIERS_MAX - vus.size
      if (etage.length > place) this.soucis.add(BORNES)
      const ici = etage.slice(0, place)
      for (const dossier of ici) vus.add(dossier)
      // Illisible pour le moteur, un dossier l'est aussi pour l'agent.
      const entrees = await Promise.all(ici.map((dossier) => readdir(dossier, { withFileTypes: true }).catch(() => [])))
      etage = []
      for (const [rang, dossier] of ici.entries())
        for (const entree of entrees[rang] ?? []) {
          const chemin = path.join(dossier, entree.name)
          if (!entree.isDirectory()) {
            if (estFichierDeSecrets(entree.name)) trouves.push(chemin)
            continue
          }
          if (profondeur === PROFONDEUR || EXCLUS.has(entree.name) || vus.has(chemin)) continue
          // Ouvert sur le dossier personnel, Kua ferait demander par macOS l'accès à chacun de ses dossiers.
          if (contient(dossier, maison)) this.soucis.add(BORNES)
          else etage.push(chemin)
        }
    }
    if (trouves.length > FICHIERS_MAX) this.soucis.add(BORNES)
    return trouves.slice(0, FICHIERS_MAX)
  }

  private async relireUn(chemin: string) {
    try {
      const vu = await stat(chemin)
      const empreinte = [vu.dev, vu.ino, vu.size, vu.mtimeMs, vu.ctimeMs].join()
      if (this.connus.get(chemin) === empreinte) return
      // Un lien vers un dossier : ni lui ni ce qu'il contient ne sont un fichier du projet.
      const texte = vu.isDirectory() ? undefined : await this.ouvrir(chemin)
      this.connus.set(chemin, empreinte)
      const fichier = path.basename(chemin)
      if (texte !== undefined) this.masque.ajouter(fichier, lire(fichier, texte))
    } catch (cause) {
      // Parti depuis : ses valeurs restent masquées. Sinon il sera relu, et n'est dit qu'une fois.
      if (!absent(cause)) this.soucis.add(this.nommer(chemin))
    }
  }

  private nommer(chemin: string) {
    const racine = this.dossiers.find((dossier) => contient(dossier, chemin)) ?? this.dossier
    return path.relative(racine, chemin)
  }

  /** Le début du fichier ; `undefined` s'il n'est pas un texte. Lève s'il ne se lit pas, ou n'est pas à lire. */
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
      if (texte !== undefined && lus > TAILLE_MAX) this.soucis.add(this.nommer(chemin))
      return texte
    } finally {
      await fichier.close()
    }
  }
}

// --- La porte -------------------------------------------------------------------------------------------------------

/** Ce que l'utilisateur a accepté : par message de l'agent, puis par appel d'outil. */
const accords = new Map<string, Map<string, string[]>>()
const LECTURES = new Set(["read", "bash"])

/**
 * Note les motifs qu'un clic, ou une règle écrite, a permis pour cet appel. S'ils nomment un fichier de secrets, ses valeurs
 * passent, cette fois seulement. `Accords.clic` ne suffit pas : il vaut pour n'importe quelle carte de l'appel.
 */
export function noterLAccord(
  appel: { readonly messageID: string; readonly callID: string },
  demande: { readonly permission: string; readonly patterns: readonly string[] },
  issue: AskOutcome,
) {
  if (!LECTURES.has(demande.permission)) return
  const regles = [...(issue.regles ?? []), ...(issue.rule ? [issue.rule] : [])].filter(({ action }) => action === "allow")
  const motifs = issue.clic ? demande.patterns : regles.map(({ pattern }) => pattern)
  if (motifs.length === 0) return
  const duMessage = accords.get(appel.messageID) ?? new Map<string, string[]>()
  accords.set(appel.messageID, duMessage)
  duMessage.set(appel.callID, [...(duMessage.get(appel.callID) ?? []), ...motifs])
}

/** Ces outils ne rendent rien qui vienne du disque du projet : leur fin n'a pas à l'attendre. */
const SANS_DISQUE = new Set(["webfetch", "websearch", "codesearch", "todowrite", "todoread", "question", "suggest"])

interface Metadonnees {
  title?: string
  metadata?: Record<string, unknown>
}

/** La porte d'un message de l'agent : tout ce que ses outils rendent y passe avant de s'enregistrer. */
export const ouvrirLaPorte = Effect.gen(function* () {
  const etat = yield* InstanceState.make((ctx) =>
    Effect.acquireRelease(
      Effect.sync(() => new SecretsDuProjet(ctx.directory)),
      (projet) => Effect.sync(() => projet.fermer()),
    ),
  )
  return Effect.fn("KuaSecrets.ouvrirLaPorte")(function* (messageID: string) {
    const projet = yield* InstanceState.get(etat)
    const regarder = Effect.promise(() => projet.regarder())
    // Avant tout outil : le premier peut renommer le fichier.
    yield* regarder
    const masquer = (callID: string, texte: string) => projet.masquer(texte, accords.get(messageID)?.get(callID) ?? [])
    /** Seul `output` est relu par le modèle, quand une commande est interrompue. */
    const metadonnees = <T extends Record<string, unknown>>(callID: string, recues: T): T =>
      typeof recues.output === "string" ? { ...recues, output: masquer(callID, recues.output) } : recues
    return {
      /** Pendant l'appel, à chaque morceau affiché : avec les valeurs déjà connues, sans toucher au disque. */
      pendant: <T extends Metadonnees>(callID: string, recu: T): T =>
        recu.metadata ? { ...recu, metadata: metadonnees(callID, recu.metadata) } : recu,
      /** L'appel est fini : son texte, ou son erreur. */
      finir: Effect.fnUntraced(function* (outil: string, callID: string, texte: string) {
        if (!SANS_DISQUE.has(outil)) yield* regarder
        const dit = projet.aDire()
        return masquer(callID, texte) + (dit ? `\n\n[${dit}]` : "")
      }),
      /** L'appel est interrompu : ce qu'il avait affiché, avec les valeurs apparues depuis. */
      interrompre: <T extends Record<string, unknown>>(callID: string, recues: T) =>
        Effect.map(regarder, () => metadonnees(callID, recues)),
      /** Le message est fini : ses accords ne valent plus. */
      fermer: () => void accords.delete(messageID),
    }
  })
})
