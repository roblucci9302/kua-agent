// kua_change: décor des essais « kua script de preparation » (M12b-2 bis). Un vrai projet dans un dossier temporaire, un
// lanceur factice qui note ce qu'on lui demande de lancer, et une question qui reste ouverte tant que l'essai n'y répond pas.
import * as fs from "node:fs/promises"
import * as os from "node:os"
import * as path from "node:path"
import type { Session } from "@kilocode/sdk/v2/client"
import { continueInWorktree, type ContinueContext } from "../../../src/agent-manager/continue-in-worktree"
import { ProjectContext } from "../../../src/agent-manager/project/context"
import {
  createLifecycleWorktree,
  promoteLifecycleSession,
  runLifecycleSetup,
  type LifecycleHost,
} from "../../../src/agent-manager/provider-lifecycle"
import { createMultiVersion, type MultiVersionHost } from "../../../src/agent-manager/provider-multi-version"
import type { SetupTaskConfig } from "../../../src/agent-manager/SetupScriptRunner"
import { SetupScriptService } from "../../../src/agent-manager/SetupScriptService"
import { startFromTool, type ToolDeps } from "../../../src/agent-manager/tool-start"
import { WorktreeImporter } from "../../../src/agent-manager/worktree-importer"
import { WorktreeStateManager } from "../../../src/agent-manager/WorktreeStateManager"
import { translate } from "../../../src/services/i18n"

export const SCRIPT = "#!/bin/sh\necho prepare\n"

type Message = { type: string; status?: string; message?: string; worktreeId?: string }
type Question = { message: string; detail: string; lancer: string; sans: string }
type Posee = Question & { repondre: (oui: boolean) => void; echouer: (raison: Error) => void }
type Entree = Parameters<typeof runLifecycleSetup>[0]

/** Un poste sous Windows, vu d'ici : seul le choix du script en dépend. */
class ServiceWindows extends SetupScriptService {
  override resolveScript() {
    return super.resolveScript("win32")
  }
}

const aFermer: (() => Promise<unknown>)[] = []
export async function fermer() {
  for (const fin of aFermer.splice(0).reverse()) await fin()
}

export async function dossier(prefixe = "kua-script-") {
  const dir = await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(), prefixe)))
  aFermer.push(() => fs.rm(dir, { recursive: true, force: true }))
  return dir
}

/** Attend une condition, ou la fin du chemin joué : un chemin qui finit sans poser la question fait échouer l'essai. */
export async function attendre(condition: () => boolean, chemin?: Promise<unknown>) {
  const fini = { oui: false }
  const noter = () => {
    fini.oui = true
  }
  chemin?.then(noter, noter)
  for (let tour = 0; tour < 1000 && !fini.oui; tour++) {
    if (condition()) return
    await Bun.sleep(5)
  }
}

export async function scene(
  opts: { contenu?: string; windows?: boolean; copie?: string; auPremier?: (script: string) => Promise<void> } = {},
) {
  const racine = await dossier()
  const script = path.join(racine, ".kilo", opts.windows ? "setup-script.ps1" : "setup-script")
  await fs.mkdir(path.dirname(script), { recursive: true })
  if (opts.contenu !== "") await fs.writeFile(script, opts.contenu ?? SCRIPT)
  await fs.writeFile(path.join(racine, ".env"), "VALEUR=copiee\n")

  const lancements: SetupTaskConfig[] = []
  const questions: Posee[] = []
  const messages: Message[] = []
  const avis: string[] = []
  const conversations: string[] = []
  const demandes: string[] = []
  const copies: string[] = []
  const service = opts.windows ? new ServiceWindows(racine) : new SetupScriptService(racine)
  const hote = {
    accordScript: (question: Question) => {
      const reponse = Promise.withResolvers<boolean>()
      questions.push({ ...question, repondre: reponse.resolve, echouer: reponse.reject })
      return reponse.promise
    },
    texteKua: (cle: string, valeurs?: Record<string, string | number>) => translate("fr", cle, valeurs),
    notify: (_sorte: string, texte: string) => void avis.push(texte),
  }
  const etat = new WorktreeStateManager(racine, () => undefined)
  aFermer.push(() => etat.flush())

  /** Ce que fait `runSetupScriptForWorktree` du gestionnaire d'agents ; son vrai branchement a son propre essai. */
  const preparer = (
    dir: string,
    branch?: string,
    worktreeId?: string,
    early?: () => Promise<void>,
    lot?: unknown,
    question: unknown = hote,
  ) =>
    runLifecycleSetup(
      {
        service,
        destination: "vscode",
        worktreeId,
        branch,
        trusted: () => true,
        manager: undefined,
        vscode: async (config: SetupTaskConfig) => {
          lancements.push(config)
          if (lancements.length === 1) await opts.auPremier?.(script)
          return 0
        },
        log: () => undefined,
        post: (message: Message) => messages.push(message),
        question,
        lot,
      } as unknown as Entree, // as : les gestionnaires de terminal ne servent pas ici
      { worktreePath: dir, repoPath: racine },
      () => undefined,
      early,
    )

  const creer = async () => {
    const nom = opts.copie ?? `copie-${copies.length + 1}`
    const dir = path.join(racine, ".kilo", "worktrees", nom)
    await fs.mkdir(dir, { recursive: true })
    copies.push(dir)
    const resultat = { path: dir, branch: `branche-${copies.length}`, parentBranch: "main" }
    return { worktree: etat.addWorktree(resultat), result: resultat }
  }
  const converser = async () => {
    const id = `conversation-${conversations.length + 1}`
    conversations.push(id)
    return { id } as Session // as : seul l'identifiant est lu
  }
  const client = {
    session: {
      abort: async () => ({}),
      fork: async () => ({ data: await converser() }),
      promptAsync: async () => void demandes.push("outil"),
    },
  }
  const poster = (message: Message) => {
    messages.push(message)
    if (message.type === "agentManager.sendInitialMessage") demandes.push("lot")
  }
  const contexte = new ProjectContext("projet", racine, true, {
    log: () => undefined,
    state: () => etat,
    worktrees: () => ({ removeWorktree: async () => undefined }) as never, // as : rien d'autre n'est appelé
  })
  contexte.stateManager()
  await contexte.ensureReady(async () => ({ ok: true, refsFixed: 0 }))
  const gestion = {
    createOnDisk: creer,
    hasScript: () => service.hasScript(),
    runSetup: preparer,
    createSession: converser,
    notifyReady: () => undefined,
    sessions: { register: () => undefined },
    push: () => undefined,
    register: () => undefined,
    capture: () => undefined,
    autoName: () => ({ enabled: false }),
    client: () => client,
    metadata: async () => ({}),
    post: poster,
    log: () => undefined,
    promptName: () => undefined,
    error: (texte: string) => void avis.push(texte),
  } as unknown as LifecycleHost & MultiVersionHost // as : ce que lisent ces chemins, et rien d'autre

  const outil = (nombre: number) =>
    startFromTool(
      {
        getClient: () => client,
        getRoot: () => racine,
        getState: () => etat,
        getPanel: () => undefined,
        openPanel: () => undefined,
        waitReady: async () => undefined,
        createWorktree: creer,
        cleanupWorktree: async () => undefined,
        hasScript: () => service.hasScript(),
        setup: preparer,
        createSessionInWorktree: converser,
        sessionMetadata: async () => ({}),
        registerWorktreeSession: () => undefined,
        notifyReady: () => undefined,
        push: () => undefined,
        post: poster,
        capture: () => undefined,
        log: () => undefined,
        error: (texte: string) => void avis.push(texte),
      } as unknown as ToolDeps, // as : le client et le panneau n'ont que ce que ce chemin appelle
      {
        requestID: "demande",
        mode: "worktree",
        versions: nombre > 1,
        tasks: Array.from({ length: nombre }, () => ({ prompt: "Corrige" })),
      },
    )

  const lot = (nombre: number) =>
    createMultiVersion(contexte, gestion, { type: "agentManager.createMultiVersion", versions: nombre, text: "Corrige" })

  const importer = async (sorte: "branche" | "demande de tirage") => {
    const depot = { createWorktree: async () => (await creer()).result, createFromPR: async () => (await creer()).result }
    const importeur = new WorktreeImporter({
      manager: () => ({ ...depot, removeWorktree: async () => undefined }) as never, // as : idem
      state: () => etat,
      post: poster as never, // as : tous les messages, notés tels quels
      push: () => undefined,
      setup: preparer,
      preparation: () => hote.texteKua("kua.script.preparation"),
      session: converser,
      register: () => undefined,
      ready: () => undefined,
      log: () => undefined,
    })
    if (sorte === "branche") return importeur.branch("sujet")
    return importeur.pr("https://exemple.test/pull/1")
  }

  const continuer = async () => {
    const git = (...args: string[]) =>
      Bun.spawnSync(["git", "-c", "user.name=essai", "-c", "user.email=essai@exemple.test", ...args], { cwd: racine })
    git("init", "--initial-branch=main")
    git("add", ".env")
    if (git("commit", "-m", "depart").exitCode !== 0) throw new Error("décor : le dépôt d'essai n'a pas pu être créé")
    // La copie a le même départ : l'état du projet s'y rejoue ensuite.
    const cloner = async () => {
      const cree = await creer()
      await fs.rm(cree.result.path, { recursive: true, force: true })
      git("worktree", "add", "--detach", cree.result.path)
      return cree
    }
    const erreurs: string[] = []
    await continueInWorktree(
      {
        root: racine,
        getClient: () => client,
        createWorktreeOnDisk: cloner,
        runSetupScript: preparer,
        cleanupWorktree: async () => undefined,
        notifyError: (erreur: string) => void erreurs.push(erreur),
        getStateManager: () => etat,
        registerWorktreeSession: () => undefined,
        registerSession: () => undefined,
        notifyReady: () => undefined,
        capture: () => undefined,
        log: () => undefined,
      } as unknown as ContinueContext, // as : le client n'a que ce que ce chemin appelle
      "origine",
      (_etape, _detail, erreur) => void (erreur && erreurs.push(erreur)),
    )
    if (erreurs.length > 0) throw new Error(erreurs.join(" ; "))
  }

  const chemins = {
    création: async () => void (await createLifecycleWorktree(contexte, gestion, {})),
    "promotion d'une conversation": async () => {
      await promoteLifecycleSession(contexte, gestion, "promue")
      // Ce chemin ne crée pas de conversation : il range celle qui existe dans la copie.
      if (etat.getSession("promue")?.worktreeId) conversations.push("promue")
    },
    "plusieurs copies": async () => void (await lot(1)),
    "suite dans une copie": continuer,
    "import d'une branche": () => importer("branche"),
    "import d'une demande de tirage": () => importer("demande de tirage"),
    "outil de l'agent": () => outil(1),
  }
  return {
    racine,
    script,
    service,
    hote,
    lancements,
    questions,
    messages,
    avis,
    conversations,
    demandes,
    copies,
    preparer,
    creer,
    chemins,
    lot,
    outil,
  }
}

/** Ce que `sh` recevrait : les morceaux recollés comme le fait la commande lancée. */
export function contenuLance(config: SetupTaskConfig) {
  if (config.args[0] !== "-c") return undefined
  return config.args.slice(3).join("")
}
