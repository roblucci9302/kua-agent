// kua_change: module de Kua (M12b-3c, « l'agent voit les erreurs de code ») : parler au `tsserver` livré avec Kua.
//
// L'exécutable est celui de l'éditeur, pas le moteur : le moteur lirait le `bunfig.toml` du projet, qui fait exécuter du code.
// Le TypeScript est celui de Kua, jamais celui du projet. Aucun module (`plugins`) d'un `tsconfig` n'est chargé, rien n'est
// téléchargé. Le départ passe par la garde des vérificateurs (`verificateurs-postes.ts`), donc par le bac.
// Ce que répond ce programme vient du projet : c'est une donnée, bornée et vérifiée ici.
// Quand le demander, et ce qu'on en rend à l'agent : `erreurs-de-code.ts`.
import { existsSync } from "node:fs"
import path from "node:path"
import z from "zod"
import { spawn } from "@/lsp/launch"
import type { Garde } from "./verificateurs-postes"

/** Posées par l'extension au départ du moteur ; `kilocode/process/env.ts` les retire à tout programme qu'il lance. */
export const VARIABLES = { executable: "KUA_TSSERVER_EXECUTABLE", script: "KUA_TSSERVER_SCRIPT" } as const

export interface Lieux {
  /** L'exécutable de l'éditeur. */
  readonly executable: string
  /** Le `tsserver.js` livré avec Kua. */
  readonly script: string
}

/** Les deux chemins, entiers et présents ; sinon rien ne partira. */
export function lieuxDuServeur(env: NodeJS.ProcessEnv = process.env): Lieux | undefined {
  const [executable, script] = [env[VARIABLES.executable], env[VARIABLES.script]]
  if (!executable || !script) return undefined
  return [executable, script].every((un) => path.isAbsolute(un) && existsSync(un)) ? { executable, script } : undefined
}

/** Jamais `--allowLocalPluginLoads`, `--globalPlugins` ni `--pluginProbeLocations` : ils feraient exécuter le projet. */
export const ARGUMENTS = [
  "--disableAutomaticTypingAcquisition",
  "--useInferredProjectPerProjectRoot",
  "--suppressDiagnosticEvents",
  "--noGetErrOnBackgroundUpdate",
]
/** Un projet de 2 855 fichiers demande 685 Mo en tout ; un de 6 465, 2,9 Go : trop pour un Mac de 8 Go. */
const MEMOIRE_MO = 1_024
/** Vides plutôt qu'absentes : la garde rend à ce programme ce que le moteur a reçu. Un journal, ou du code à précharger. */
const SANS = { TSS_LOG: "", NODE_OPTIONS: "" }
/** La plus longue réponse attendue : la liste des fichiers d'un projet, moins de 1 Mo. */
const REPONSE_MAX = 16 * 1024 * 1024
const ENTETE = /^Content-Length: (\d{1,9})$/m
const FIN_DENTETE = "\r\n\r\n"

/** Pour un fichier sans `tsconfig` : les options essayées à la mesure, sans la rigueur que l'utilisateur n'a pas demandée. */
const OPTIONS_SANS_TSCONFIG = {
  module: "esnext",
  moduleResolution: "bundler",
  target: "es2022",
  jsx: "react-jsx",
  allowJs: true,
  strict: false,
  skipLibCheck: true,
  // Node lance un fichier `.ts` et y exige l'extension. Interdite ici, l'agent ajoutait un `tsconfig` pour faire taire l'erreur.
  allowImportingTsExtensions: true,
  noEmit: true,
}

const reponse = z.object({
  type: z.string(),
  request_seq: z.number().optional(),
  success: z.boolean().optional(),
  body: z.unknown().optional(),
})
const place = z.object({ line: z.number().int().positive(), offset: z.number().int().positive() })
const fautes = z.array(
  z.object({
    start: place.optional(),
    end: place.optional(),
    text: z.string(),
    code: z.number().default(0),
    category: z.string(),
  }),
)
const projet = z.object({ configFileName: z.string().default(""), fileNames: z.array(z.string()).default([]) })

export type Faute = z.infer<typeof fautes>[number]
export interface Texte {
  readonly file: string
  /** Absent : le programme lit lui-même le disque, dans le bac. */
  readonly texte?: string
}

/** Le programme a refusé une demande ; il sert encore. */
export class Refus extends Error {}

export class Tsserver {
  private readonly attentes = new Map<number, { rendre: (corps: unknown) => void; refuser: (cause: Error) => void }>()
  private recu: Buffer = Buffer.alloc(0)
  private numero = 0
  private readonly ouverts = new Set<string>()
  private fin?: Error

  private constructor(private readonly programme: ReturnType<typeof spawn>) {
    programme.stdout.on("data", (morceau: Buffer) => {
      try {
        this.lire(morceau)
      } catch (cause) {
        this.arreter(cause instanceof Error ? cause : new Error(String(cause)))
      }
    })
    programme.stderr.resume()
    programme.stdin.on("error", () => undefined) // il s'est arrêté : `exited` le dit
    // `exited` plutôt que ses événements : ils ont pu passer avant cette ligne.
    programme.exited.then(
      (code) => this.finir(new Error(`it stopped (${code})`)),
      (cause: Error) => this.finir(cause),
    )
  }

  /** `undefined` ou une erreur : il n'est pas parti, et surtout pas hors du bac. */
  static async lancer(garde: Garde, nom: string, { executable, script }: Lieux, dossier: string): Promise<Tsserver> {
    const programme = await garde.demarrer(nom, async () =>
      spawn(executable, [`--max-old-space-size=${MEMOIRE_MO}`, script, ...ARGUMENTS], {
        cwd: dossier,
        env: { ...process.env, ...SANS, ELECTRON_RUN_AS_NODE: "1" },
      }),
    )
    if (!programme) throw new Error("it did not start")
    const serveur = new Tsserver(programme)
    serveur.envoyer("configure", { hostInfo: "kua" })
    serveur.envoyer("compilerOptionsForInferredProjects", { options: OPTIONS_SANS_TSCONFIG })
    return serveur
  }

  /** Un fichier déjà ouvert garderait son texte : `toutFermer` d'abord, pour le relire sur le disque. */
  ouvrir(textes: readonly Texte[], dossier: string) {
    for (const { file } of textes) this.ouverts.add(file)
    const openFiles = textes.map(({ file, texte }) => ({ file, fileContent: texte, projectRootPath: dossier }))
    return this.demander("updateOpen", { openFiles, changedFiles: [], closedFiles: [] })
  }

  /**
   * Referme tout ; le prochain usage de ces fichiers les relit sur le disque. TypeScript ne relit pas de lui-même un texte qui
   * en venait déjà (`ownFileText`, `server/scriptInfo.ts`, 5.8 et 6.0) : la retouche vide lui dit que ce n'est plus le sien.
   */
  async toutFermer() {
    const files = [...this.ouverts]
    this.ouverts.clear()
    if (files.length === 0) return
    const debut = { line: 1, offset: 1 }
    const changedFiles = files.map((fileName) => ({ fileName, textChanges: [{ start: debut, end: debut, newText: "" }] }))
    await this.demander("updateOpen", { openFiles: [], changedFiles, closedFiles: files })
  }

  syntaxe(file: string): Promise<Faute[]> {
    return this.fautes("syntacticDiagnosticsSync", file)
  }

  types(file: string): Promise<Faute[]> {
    return this.fautes("semanticDiagnosticsSync", file)
  }

  /** Le projet qui contient ce fichier ; `liste` : avec les noms de tous ses fichiers, bibliothèques comprises. */
  async projet(file: string, liste: boolean) {
    return projet.parse(await this.demander("projectInfo", { file, needFileNameList: liste }))
  }

  /** Tout de suite : il n'a rien à enregistrer, et occupé il n'entendrait pas une demande. */
  arreter(cause = new Error("it was stopped")) {
    this.finir(cause)
    this.programme.kill("SIGKILL")
    return this.programme.exited.catch(() => undefined)
  }

  private async fautes(commande: string, file: string) {
    return fautes.parse(await this.demander(commande, { file })).filter(({ category }) => category === "error")
  }

  private demander(commande: string, args: object) {
    const { promise, resolve, reject } = Promise.withResolvers<unknown>()
    if (this.fin) reject(this.fin)
    else this.attentes.set(this.envoyer(commande, args), { rendre: resolve, refuser: reject })
    return promise
  }

  private envoyer(commande: string, args: object) {
    const seq = ++this.numero
    this.programme.stdin.write(JSON.stringify({ seq, type: "request", command: commande, arguments: args }) + "\n")
    return seq
  }

  private lire(morceau: Buffer) {
    if (this.fin) return
    this.recu = Buffer.concat([this.recu, morceau])
    if (this.recu.length > REPONSE_MAX) throw new Error("its answer is too long")
    while (true) {
      const entete = this.recu.indexOf(FIN_DENTETE)
      if (entete < 0) return
      const annonce = ENTETE.exec(this.recu.subarray(0, entete).toString("latin1"))?.[1]
      if (annonce === undefined) throw new Error("its answer cannot be read")
      const debut = entete + FIN_DENTETE.length
      const fin = debut + Number(annonce)
      if (fin - debut > REPONSE_MAX) throw new Error("its answer is too long")
      if (this.recu.length < fin) return
      const message = reponse.parse(JSON.parse(this.recu.subarray(debut, fin).toString("utf8")))
      this.recu = this.recu.subarray(fin)
      if (message.type !== "response" || message.request_seq === undefined) continue
      const attente = this.attentes.get(message.request_seq)
      this.attentes.delete(message.request_seq)
      if (message.success) attente?.rendre(message.body)
      else attente?.refuser(new Refus("it refused a request"))
    }
  }

  private finir(cause: Error) {
    this.fin ??= cause
    for (const { refuser } of this.attentes.values()) refuser(this.fin)
    this.attentes.clear()
  }
}
