// kua_change: fichier propre à Kua (« une phrase donne une commande posée dans le terminal ») : la saisie, la demande au moteur
// (contrat dans packages/opencode/src/kua/commande-terminal-route.ts), puis la pose. Textes : `kua.terminal.*` de textes-hote.ts.
//
// La règle : Kua ne lance rien. La commande part par `sendText(commande, false)`, le seul chemin d'ici vers un terminal, et
// seulement vers un terminal dont on sait qu'il attend une commande : dans un programme qui tourne, une lettre agit sans Entrée.
// - On le sait d'un terminal que Kua vient d'ouvrir, ou dont on a vu finir une commande, et où rien n'a commencé depuis.
//   Un terminal ouvert par quelqu'un d'autre et jamais vu travailler ne suffit pas : l'éditeur annonce de la même façon un
//   terminal neuf et un terminal retrouvé après un rechargement, où un programme peut tourner.
// - Une pose use cette certitude : la ligne n'est plus vide. Elle revient à la fin de la commande suivante.
// - Le terminal se montre sans prendre le clavier : Entrée, tapée ailleurs au même moment, n'y arrive pas.
import { homedir } from "node:os"
import * as path from "node:path"
import * as vscode from "vscode"
import { z } from "zod"
import type { KiloConnectionService } from "../services/cli-backend"
import { t } from "../services/i18n"
import { commandeSure } from "./commande-sure"

type Editeur = Pick<typeof vscode, "window" | "env" | "workspace" | "commands">
type Connexion = Pick<KiloConnectionService, "getClientAsync" | "getServerConfig">

/** La même borne que le moteur. */
const PHRASE_MAX = 2_000
/** Un peu plus que le moteur, qui rend sa réponse en 30 s au plus. */
const REPONSE_MAX_MS = 35_000
/** Un shell qui démarre lentement ; au-delà, l'éditeur ne sait sans doute pas le lire. */
const TERMINAL_MAX_MS = 15_000
const PLAFOND_ATTEINT = 402
const SYSTEMES: Partial<Record<NodeJS.Platform, string>> = { darwin: "macOS", win32: "Windows", linux: "Linux" }
const NOM_DE_SHELL = /^[\w+-]{1,64}$/

const rendu = z.object({ commande: z.string() })
const refus = z.object({ erreur: z.string(), statut: z.number().nullish() })

/** Ce que l'utilisateur doit lire ; `rien` : la commande est sous ses yeux, ou il a annulé. */
type Issue = { cas: "rien" } | { cas: "dire"; texte: string } | { cas: "copier"; commande: string }
const dire = (texte: string): Issue => ({ cas: "dire", texte })

/** Les terminaux dont on sait qu'ils attendent une commande. */
class Terminaux {
  private readonly prets = new WeakSet<vscode.Terminal>()
  private readonly enCours = new WeakMap<vscode.Terminal, vscode.TerminalShellExecution>()

  debut({ terminal, execution }: vscode.TerminalShellExecutionStartEvent) {
    this.prets.delete(terminal)
    this.enCours.set(terminal, execution)
  }

  fin({ terminal, execution }: vscode.TerminalShellExecutionEndEvent) {
    const derniere = this.enCours.get(terminal)
    // La fin d'une commande peut arriver après le début de la suivante : celle-ci tourne toujours.
    if (derniere && derniere !== execution) return
    this.enCours.delete(terminal)
    this.prets.add(terminal)
  }

  /** Un terminal que Kua a ouvert et que son shell vient de rendre lisible. */
  neuf(terminal: vscode.Terminal) {
    if (!this.enCours.has(terminal)) this.prets.add(terminal)
  }

  libre(terminal: vscode.Terminal) {
    return (
      this.prets.has(terminal) &&
      terminal.shellIntegration !== undefined &&
      terminal.exitStatus === undefined &&
      // Tenu par une autre extension : elle seule décide de ce qu'elle fait des lettres reçues.
      !("pty" in terminal.creationOptions)
    )
  }

  /** Le seul endroit de Kua qui écrit une commande dans un terminal : tout est rejugé ici, sans attente avant l'envoi. */
  poser(terminal: vscode.Terminal, commande: string): boolean {
    if (!commandeSure(commande) || !this.libre(terminal)) return false
    this.prets.delete(terminal)
    terminal.show(true)
    terminal.sendText(commande, false)
    return true
  }
}

/** Vrai dès que le shell se laisse lire ; faux si le terminal se ferme, si l'on annule, ou s'il se tait trop longtemps. */
function attendreLecture(fenetre: Editeur["window"], terminal: vscode.Terminal, signal: AbortSignal, delaiMs: number) {
  if (terminal.shellIntegration) return Promise.resolve(true)
  if (signal.aborted) return Promise.resolve(false)
  return new Promise<boolean>((rendre) => {
    const finir = (lisible: boolean) => {
      clearTimeout(minuterie)
      signal.removeEventListener("abort", abandonner)
      ecoutes.forEach((ecoute) => ecoute.dispose())
      rendre(lisible)
    }
    const abandonner = () => finir(false)
    const minuterie = setTimeout(abandonner, delaiMs)
    signal.addEventListener("abort", abandonner, { once: true })
    const ecoutes = [
      fenetre.onDidChangeTerminalShellIntegration((change) => {
        if (change.terminal === terminal) finir(true)
      }),
      fenetre.onDidCloseTerminal((ferme) => {
        if (ferme === terminal) finir(false)
      }),
    ]
  })
}

/** `bash`, `zsh`, `pwsh`… : un nom que le moteur accepte, sinon un shell ordinaire. */
function nomDuShell(editeur: Editeur, terminal: vscode.Terminal | undefined) {
  const nom = terminal?.state.shell ?? path.basename(editeur.env.shell.replaceAll("\\", "/")).replace(/\.exe$/i, "")
  return NOM_DE_SHELL.test(nom) ? nom : "sh"
}

/** Ce que dit un refus du moteur. */
function phraseDuRefus(corps: unknown): string {
  const lu = refus.safeParse(corps).data
  if (lu?.erreur === "commande") return t("kua.terminal.refus")
  if (lu?.erreur === "secrets") return t("kua.terminal.secrets")
  if (lu?.erreur === "acces") return t("kua.terminal.connexion")
  if (lu?.erreur === "fournisseur" && lu.statut === PLAFOND_ATTEINT) return t("kua.terminal.plafond")
  return t("kua.terminal.panne")
}

class Geste {
  private readonly terminaux = new Terminaux()
  private enCours?: AbortController

  constructor(
    private readonly connexion: Connexion,
    private readonly editeur: Editeur,
    private readonly delaiTerminalMs: number,
  ) {}

  ecouter(): vscode.Disposable[] {
    const { window } = this.editeur
    return [
      window.onDidStartTerminalShellExecution((debut) => this.terminaux.debut(debut)),
      window.onDidEndTerminalShellExecution((fin) => this.terminaux.fin(fin)),
      { dispose: () => this.enCours?.abort() },
    ]
  }

  async jouer(): Promise<void> {
    const { window, env } = this.editeur
    // Lu avant la saisie : c'est là que l'utilisateur était.
    const actif = window.activeTerminal
    const saisie = await window.showInputBox({
      prompt: t("kua.terminal.invite"),
      placeHolder: t("kua.terminal.exemple"),
      validateInput: (texte) => (texte.length > PHRASE_MAX ? t("kua.terminal.longue") : undefined),
    })
    const phrase = saisie?.trim()
    if (!phrase) return
    // Une demande plus récente remplace la précédente : jamais deux commandes qui arrivent ensemble.
    this.enCours?.abort()
    const abandon = new AbortController()
    this.enCours = abandon
    const issue = await window.withProgress(
      { location: vscode.ProgressLocation.Notification, title: t("kua.terminal.attente"), cancellable: true },
      async (_progres, jeton) => {
        jeton.onCancellationRequested(() => abandon.abort())
        return this.chercher(phrase, actif, abandon.signal)
      },
    )
    if (abandon.signal.aborted || issue.cas === "rien") return
    if (issue.cas === "dire") return void window.showWarningMessage(issue.texte)
    // Dans une case, pas dans une notification, que l'éditeur coupe : ce qui se copie est exactement ce qui se lit.
    const relue = await window.showInputBox({ prompt: t("kua.terminal.illisible"), value: issue.commande, ignoreFocusOut: true })
    if (relue) await env.clipboard.writeText(relue)
  }

  private async chercher(phrase: string, actif: vscode.Terminal | undefined, signal: AbortSignal): Promise<Issue> {
    const vise = actif && this.terminaux.libre(actif) ? actif : undefined
    const demandee = await this.demander(phrase, nomDuShell(this.editeur, vise), actif, signal).catch((erreur: unknown) => {
      if (!signal.aborted) console.warn("[Kua] commande de terminal :", String(erreur))
      return dire(t("kua.terminal.panne"))
    })
    if (typeof demandee !== "string") return demandee
    if (!commandeSure(demandee)) return dire(t("kua.terminal.refus"))
    if (signal.aborted) return { cas: "rien" }
    if (vise && this.editeur.window.activeTerminal === vise && this.terminaux.poser(vise, demandee)) return { cas: "rien" }
    return this.poserDansUnNeuf(demandee, actif, signal)
  }

  private async poserDansUnNeuf(commande: string, actif: vscode.Terminal | undefined, signal: AbortSignal): Promise<Issue> {
    const { window, workspace } = this.editeur
    const terminal = window.createTerminal({ cwd: actif?.shellIntegration?.cwd ?? workspace.workspaceFolders?.[0]?.uri })
    terminal.show(true)
    const lisible = await attendreLecture(window, terminal, signal, this.delaiTerminalMs)
    if (signal.aborted) return { cas: "rien" }
    if (lisible) this.terminaux.neuf(terminal)
    return this.terminaux.poser(terminal, commande) ? { cas: "rien" } : { cas: "copier", commande }
  }

  /** La commande, telle que le moteur la rend, ou ce qu'il faut dire. Lève si le moteur ne répond pas. */
  private async demander(phrase: string, shell: string, actif: vscode.Terminal | undefined, signal: AbortSignal): Promise<string | Issue> {
    const { workspace } = this.editeur
    const cwd = actif?.shellIntegration?.cwd
    const dossier = ((cwd && workspace.getWorkspaceFolder(cwd)) ?? workspace.workspaceFolders?.[0])?.uri.fsPath ?? homedir()
    // Lance le moteur s'il ne l'est pas encore.
    await this.connexion.getClientAsync(dossier)
    const serveur = this.connexion.getServerConfig()
    if (!serveur) throw new Error("moteur absent")
    const reponse = await fetch(`${serveur.baseUrl}/kua/commande-terminal`, {
      method: "POST",
      headers: {
        authorization: `Basic ${Buffer.from(`kilo:${serveur.password}`).toString("base64")}`,
        "content-type": "application/json",
        "x-kilo-directory": encodeURIComponent(dossier),
      },
      body: JSON.stringify({ phrase, systeme: SYSTEMES[process.platform] ?? "Unix", shell }),
      redirect: "error",
      signal: AbortSignal.any([signal, AbortSignal.timeout(REPONSE_MAX_MS)]),
    })
    const corps: unknown = await reponse.json().catch(() => undefined)
    return reponse.ok ? rendu.parse(corps).commande : dire(phraseDuRefus(corps))
  }
}

/** Le raccourci et la commande de la palette. À enregistrer tôt : ce qui a commencé avant n'est pas connu. */
export function enregistrerCommandeTerminal(
  contexte: vscode.ExtensionContext,
  connexion: Connexion,
  editeur: Editeur = vscode,
  delaiTerminalMs = TERMINAL_MAX_MS,
): void {
  const geste = new Geste(connexion, editeur, delaiTerminalMs)
  contexte.subscriptions.push(
    ...geste.ecouter(),
    editeur.commands.registerCommand("kilo-code.new.generateTerminalCommand", () => geste.jouer()),
  )
}
