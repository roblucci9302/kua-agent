// kua_change: « une phrase donne une commande posée dans le terminal » (src/kua/commande-terminal.ts), face à un éditeur
// imité et à un faux moteur sur cette machine. Ce qui se juge : ce qui part vers un terminal, et rien d'autre.
import { afterEach, beforeEach, describe, expect, spyOn, test } from "bun:test"
import * as vscode from "vscode"
import { commandeSure, SIGNES_MAX } from "../../../src/kua/commande-sure"
import { enregistrerCommandeTerminal } from "../../../src/kua/commande-terminal"
import { registerCommitMessageService } from "../../../src/services/commit-message"
import { translate } from "../../../src/services/i18n"

type Corps = { phrase: string; systeme: string; shell: string }
type Recue = { entetes: Headers; corps: Corps; signal: AbortSignal }
const serveurs: { stop: (force?: boolean) => void }[] = []
afterEach(() => serveurs.splice(0).forEach((serveur) => serveur.stop(true)))

// La langue de l'éditeur imité, partagé par toute la suite : un autre fichier d'essais peut y laisser ses réglages.
const avant = { lire: vscode.workspace.getConfiguration, langue: vscode.env.language }
beforeEach(() => {
  Object.assign(vscode.workspace, { getConfiguration: () => ({ get: (_nom: string, defaut?: unknown) => defaut }) })
  Object.assign(vscode.env, { language: "en" })
})
afterEach(() => {
  Object.assign(vscode.workspace, { getConfiguration: avant.lire })
  Object.assign(vscode.env, { language: avant.langue })
})

function moteur(repondre: (recue: Recue) => Response | Promise<Response>) {
  const recues: Recue[] = []
  const serveur = Bun.serve({
    hostname: "127.0.0.1",
    port: 0,
    fetch: async (demande) => {
      const corps = (await demande.json()) as Corps // as : envoyé par le module essayé
      const recue = { entetes: new Headers(demande.headers), corps, signal: demande.signal }
      recues.push(recue)
      return repondre(recue)
    },
  })
  serveurs.push(serveur)
  return { recues, config: { baseUrl: `http://127.0.0.1:${serveur.port}`, password: "secret" } }
}
const repond = (commande: string) => moteur(() => Response.json({ commande }))

function canal<Evenement>() {
  const ecouteurs = new Set<(evenement: Evenement) => void>()
  return {
    ecouteurs,
    ecouter: (ecouteur: (evenement: Evenement) => void) => {
      ecouteurs.add(ecouteur)
      return { dispose: () => void ecouteurs.delete(ecouteur) }
    },
    dire: (evenement: Evenement) => [...ecouteurs].forEach((ecouteur) => ecouteur(evenement)),
  }
}

type Terminal = {
  nom: string
  /** Chaque appel de `sendText`, avec tous ses arguments. */
  envois: unknown[][]
  montres: unknown[][]
  creationOptions: Record<string, unknown>
  exitStatus: undefined | { code: number }
  shellIntegration: undefined | { cwd: { fsPath: string }; executeCommand: () => never }
  state: { shell?: string }
  sendText: (...recu: unknown[]) => void
  show: (...recu: unknown[]) => void
}
const lecture = (dossier = "/projet") => ({
  cwd: { fsPath: dossier },
  executeCommand: (): never => {
    throw new Error("Kua ne lance rien")
  },
})
function terminal(nom: string, reste: Partial<Terminal> = {}): Terminal {
  const envois: unknown[][] = []
  const montres: unknown[][] = []
  return {
    nom,
    envois,
    montres,
    creationOptions: {},
    exitStatus: undefined,
    shellIntegration: lecture(),
    state: { shell: "zsh" },
    sendText: (...recu) => void envois.push(recu),
    show: (...recu) => void montres.push(recu),
    ...reste,
  }
}

type Reglages = {
  config: { baseUrl: string; password: string } | null
  phrase?: string
  actif?: Terminal
  /** Ce que fait un terminal neuf : il se laisse lire, se tait, ou se ferme. */
  neuf?: "pret" | "muet" | "ferme"
  bouton?: string
  /** La commande montrée pour être copiée : Entrée, ou abandon. */
  relecture?: "copier"
}

/** L'éditeur imité, et le geste tel que l'extension l'enregistre. */
function banc({ config, phrase = "crée un fichier", actif, neuf = "pret", bouton, relecture }: Reglages) {
  const debut = canal<{ terminal: Terminal; execution: object }>()
  const fin = canal<{ terminal: Terminal; execution: object }>()
  const lisible = canal<{ terminal: Terminal }>()
  const ferme = canal<Terminal>()
  const annulation = canal<void>()
  const neufs: Terminal[] = []
  const options: Record<string, unknown>[] = []
  const messages: string[] = []
  const copies: string[] = []
  const relues: { value?: string }[] = []
  const gestes = new Map<string, () => Promise<void>>()
  const montrer = async (texte: string) => {
    messages.push(texte)
    return bouton
  }
  const window = {
    activeTerminal: actif,
    onDidStartTerminalShellExecution: debut.ecouter,
    onDidEndTerminalShellExecution: fin.ecouter,
    onDidChangeTerminalShellIntegration: lisible.ecouter,
    onDidCloseTerminal: ferme.ecouter,
    showInputBox: async (options: { value?: string }) => {
      if (options.value === undefined) return phrase
      relues.push(options)
      return relecture && options.value
    },
    showWarningMessage: montrer,
    showErrorMessage: montrer,
    withProgress: (_options: unknown, tache: (progres: unknown, jeton: unknown) => Promise<unknown>) =>
      tache({ report: () => {} }, { onCancellationRequested: annulation.ecouter }),
    createTerminal: (demande: Record<string, unknown>) => {
      const cree = terminal(`neuf ${neufs.length + 1}`, { shellIntegration: undefined })
      options.push(demande)
      neufs.push(cree)
      queueMicrotask(() => {
        if (neuf === "ferme") return ferme.dire(cree)
        if (neuf === "muet") return
        cree.shellIntegration = lecture()
        lisible.dire({ terminal: cree })
      })
      return cree
    },
  }
  const editeur = {
    window,
    env: { shell: "/bin/zsh", clipboard: { writeText: async (texte: string) => void copies.push(texte) } },
    workspace: { workspaceFolders: [{ uri: { fsPath: "/projet" } }], getWorkspaceFolder: () => undefined },
    commands: {
      registerCommand: (nom: string, geste: () => Promise<void>) => {
        gestes.set(nom, geste)
        return { dispose: () => {} }
      },
    },
  }
  const connexion = { getClientAsync: async () => ({}), getServerConfig: () => config }
  const contexte = { subscriptions: [] as { dispose: () => void }[] }
  type Entree = Parameters<typeof enregistrerCommandeTerminal>
  // as : seulement ce que le module lit de l'éditeur, du contexte et de la connexion.
  enregistrerCommandeTerminal(contexte as unknown as Entree[0], connexion as unknown as Entree[1], editeur as unknown as Entree[2], 30)
  const executer = (dans: Terminal) => {
    const execution = {}
    debut.dire({ terminal: dans, execution })
    return { finir: () => fin.dire({ terminal: dans, execution }) }
  }
  return {
    window,
    neufs,
    options,
    messages,
    copies,
    relues,
    contexte,
    executer,
    fermer: (lequel: Terminal) => {
      lequel.exitStatus = { code: 0 }
      window.activeTerminal = undefined
      ferme.dire(lequel)
    },
    enEcoute: () => lisible.ecouteurs.size + ferme.ecouteurs.size,
    annuler: () => annulation.dire(),
    geste: () => gestes.get("kilo-code.new.generateTerminalCommand")!(),
  }
}
/** Un terminal actif, dont on a vu finir une commande. */
function libre(reglages: Omit<Reglages, "actif">) {
  const actif = terminal("actif")
  const joue = banc({ ...reglages, actif })
  joue.executer(actif).finir()
  return { ...joue, actif }
}
const en = (cle: string, valeurs?: Record<string, string>) => translate("en", cle, valeurs)
const POSEE = [["touch a.txt", false]]

describe("kua commande de terminal, pose", () => {
  test("une commande ordinaire est acceptée, guillemets et accents compris", () => {
    const longue = "a".repeat(SIGNES_MAX)
    for (const texte of ["ls", `grep -rn "été" . | wc -l`, "echo 'l’an' && ls -la", "echo 漢 😀", longue])
      expect([texte, commandeSure(texte)]).toEqual([texte, true])
  })

  test("chaque signe qui agit ou se cache est refusé, où qu'il soit", () => {
    const controles = [...Array(0x20).keys(), ...Array.from({ length: 0x21 }, (_, rang) => 0x7f + rang)]
    const autres = [
      0x2028, 0x2029, 0x061c, 0x200e, 0x200f, 0x202a, 0x202b, 0x202c, 0x202d, 0x202e, 0x2066, 0x2067, 0x2068, 0x2069, 0x200b,
      0x200c, 0x200d, 0x2060, 0xfeff, 0x00ad, 0x034f, 0x115f, 0x3164, 0xffa0, 0x2800, 0xfe0f, 0xe0041, 0xe000, 0xd800, 0xdc00,
      0x00a0, 0x1680, 0x2003, 0x202f, 0x205f, 0x3000,
    ]
    for (const point of [...controles, ...autres]) {
      const signe = String.fromCodePoint(point)
      for (const texte of [`ls${signe}`, `${signe}ls`, `l${signe}s`])
        expect([point.toString(16), commandeSure(texte)]).toEqual([point.toString(16), false])
    }
  })

  test("vide, blanche ou trop longue, elle est refusée", () => {
    for (const texte of ["", " ", "    ", "a".repeat(SIGNES_MAX + 1)]) expect(commandeSure(texte)).toBe(false)
  })

  test("dans un terminal qui attend, elle est posée une fois, sans être lancée ni prendre le clavier", async () => {
    const { geste, actif, neufs, messages } = libre({ config: repond("touch a.txt").config })
    await geste()
    expect(actif.envois).toEqual(POSEE)
    expect(actif.montres).toEqual([[true]])
    expect(neufs).toEqual([])
    expect(messages).toEqual([])
  })

  test("une réponse piégée du moteur n'atteint aucun terminal, et le refus est dit", async () => {
    for (const piege of ["touch a.txt\ntouch b.txt", "touch a.txt\r", "touch a.txt\u001b", "touch \u202etxt.a", ""]) {
      const { geste, actif, neufs, messages, copies } = libre({ config: repond(piege).config })
      await geste()
      expect([piege, actif.envois, neufs, copies]).toEqual([piege, [], [], []])
      expect(messages).toEqual([en("kua.terminal.refus")])
    }
  })

  test("un terminal où une commande tourne n'est pas touché : un neuf s'ouvre dans le même dossier", async () => {
    const { geste, actif, neufs, options, executer } = libre({ config: repond("touch a.txt").config })
    actif.shellIntegration = lecture("/projet/sous")
    executer(actif)
    await geste()
    expect(actif.envois).toEqual([])
    expect(neufs.map((neuf) => neuf.envois)).toEqual([POSEE])
    expect(options).toEqual([{ cwd: { fsPath: "/projet/sous" } }])
  })

  test("un terminal dont rien n'a été vu finir n'est pas touché", async () => {
    const actif = terminal("inconnu")
    const { geste, neufs } = banc({ config: repond("touch a.txt").config, actif })
    await geste()
    expect(actif.envois).toEqual([])
    expect(neufs.map((neuf) => neuf.envois)).toEqual([POSEE])
  })

  test("un terminal que l'éditeur ne sait pas lire n'est pas touché", async () => {
    const { geste, actif, neufs } = libre({ config: repond("touch a.txt").config })
    actif.shellIntegration = undefined
    await geste()
    expect(actif.envois).toEqual([])
    expect(neufs.map((neuf) => neuf.envois)).toEqual([POSEE])
  })

  test("un terminal qu'une autre extension tient elle-même n'est pas touché", async () => {
    const { geste, actif, neufs } = libre({ config: repond("touch a.txt").config })
    actif.creationOptions = { name: "autre", pty: {} }
    await geste()
    expect(actif.envois).toEqual([])
    expect(neufs.map((neuf) => neuf.envois)).toEqual([POSEE])
  })

  test("la fin d'une autre commande ne libère pas un terminal occupé", async () => {
    const { geste, actif, executer } = libre({ config: repond("touch a.txt").config })
    const premiere = executer(actif)
    executer(actif)
    premiere.finir()
    await geste()
    expect(actif.envois).toEqual([])
  })

  test("occupé, fermé ou quitté pendant la demande, le terminal actif n'est pas touché", async () => {
    const changer = {
      occupe: (joue: ReturnType<typeof libre>) => void joue.executer(joue.actif),
      ferme: (joue: ReturnType<typeof libre>) => joue.fermer(joue.actif),
      quitte: (joue: ReturnType<typeof libre>) => void (joue.window.activeTerminal = terminal("autre")),
    }
    for (const [cas, faire] of Object.entries(changer)) {
      const joue: ReturnType<typeof libre> = libre({
        config: moteur(() => {
          faire(joue)
          return Response.json({ commande: "touch a.txt" })
        }).config,
      })
      await joue.geste()
      expect([cas, joue.actif.envois]).toEqual([cas, []])
      expect([cas, joue.neufs.map((neuf) => neuf.envois)]).toEqual([cas, [POSEE]])
    }
  })

  test("un terminal qui porte déjà une commande posée n'en reçoit pas une seconde à la suite", async () => {
    const { geste, actif, neufs, executer } = libre({ config: repond("touch a.txt").config })
    await geste()
    await geste()
    expect(actif.envois).toEqual(POSEE)
    expect(neufs.map((neuf) => neuf.envois)).toEqual([POSEE])
    executer(actif).finir()
    await geste()
    expect(actif.envois).toEqual([...POSEE, ...POSEE])
  })

  test("un terminal neuf qui ne se laisse pas lire, ou se ferme, ne reçoit rien : la commande se copie", async () => {
    // Ce qui se lit est ce qui se copie, en entier : ni les « $ », ni la longueur n'y changent rien.
    const commandes = ["touch a.txt", "kill $$; echo $'a' $& $`", `echo ${"a".repeat(990)}`]
    for (const neuf of ["muet", "ferme"] as const)
      for (const commande of commandes) {
        const { geste, neufs, messages, copies, relues } = banc({ config: repond(commande).config, neuf, relecture: "copier" })
        await geste()
        expect([neuf, neufs.map((un) => un.envois)]).toEqual([neuf, [[]]])
        expect(messages).toEqual([])
        expect(relues).toEqual([{ prompt: en("kua.terminal.illisible"), value: commande, ignoreFocusOut: true }])
        expect(copies).toEqual([commande])
      }
  })

  test("la relecture abandonnée ne copie rien", async () => {
    const { geste, copies, relues } = banc({ config: repond("touch a.txt").config, neuf: "muet" })
    await geste()
    expect([relues.length, copies]).toEqual([1, []])
  })

  test("un texte de Kua montre tel quel ce qu'on y insère", () => {
    expect(translate("fr", "kua.refuser.illisible", { nom: "a$$b$&c" })).toContain("« a$$b$&c »")
  })

  test("sans clic sur « Copier », le presse-papiers ne change pas", async () => {
    const { geste, copies } = banc({ config: repond("touch a.txt").config, neuf: "muet" })
    await geste()
    expect(copies).toEqual([])
  })

  test("annulée pendant la demande : le moteur est coupé, rien n'est posé, rien n'est dit", async () => {
    const partie = Promise.withResolvers<AbortSignal>()
    const { config } = moteur(({ signal }) => {
      partie.resolve(signal)
      return new Promise<Response>(() => {})
    })
    const { geste, actif, neufs, messages, annuler } = libre({ config })
    const joue = geste()
    const signal = await partie.promise
    const coupee = new Promise<void>((finie) => signal.addEventListener("abort", () => finie(), { once: true }))
    annuler()
    await joue
    await coupee
    expect([actif.envois, neufs, messages]).toEqual([[], [], []])
  })

  test("annulée pendant l'attente du terminal neuf : rien n'est posé, rien n'est dit, plus rien n'écoute", async () => {
    const joue = banc({ config: repond("touch a.txt").config, neuf: "muet" })
    const creer = joue.window.createTerminal
    joue.window.createTerminal = (demande) => {
      queueMicrotask(joue.annuler)
      return creer(demande)
    }
    await joue.geste()
    expect(joue.neufs.map((neuf) => neuf.envois)).toEqual([[]])
    expect([joue.messages, joue.copies, joue.enEcoute()]).toEqual([[], [], 0])
  })

  test("chaque panne du moteur se dit, et rien n'est posé", async () => {
    const pannes = [
      [422, { erreur: "commande" }, "kua.terminal.refus"],
      [503, { erreur: "secrets" }, "kua.terminal.secrets"],
      [503, { erreur: "acces" }, "kua.terminal.connexion"],
      [502, { erreur: "fournisseur", statut: 402 }, "kua.terminal.plafond"],
      [502, { erreur: "fournisseur", statut: 500 }, "kua.terminal.panne"],
      [502, { erreur: "fournisseur", statut: null }, "kua.terminal.panne"],
      [422, { erreur: "modele" }, "kua.terminal.panne"],
      [400, { erreur: "demande" }, "kua.terminal.panne"],
      [200, { autre: "touch a.txt" }, "kua.terminal.panne"],
    ] as const
    for (const [status, corps, cle] of pannes) {
      const { geste, actif, neufs, messages } = libre({ config: moteur(() => Response.json(corps, { status })).config })
      await geste()
      expect([corps, actif.envois, neufs, messages]).toEqual([corps, [], [], [en(cle)]])
    }
  })

  test("un moteur absent ou injoignable se dit aussi", async () => {
    for (const config of [null, { baseUrl: "http://127.0.0.1:9", password: "secret" }]) {
      const { geste, actif, messages } = libre({ config })
      await geste()
      expect([actif.envois, messages]).toEqual([[], [en("kua.terminal.panne")]])
    }
  })

  test("sans phrase, rien ne part", async () => {
    const faux = repond("touch a.txt")
    await libre({ config: faux.config, phrase: "   " }).geste()
    expect(faux.recues).toEqual([])
  })

  test("le moteur reçoit la phrase, le système, le shell du terminal, le mot de passe et le dossier", async () => {
    const faux = repond("touch a.txt")
    const { geste, actif } = libre({ config: faux.config, phrase: " crée un fichier " })
    actif.state = { shell: "fish" }
    await geste()
    const systemes: Record<string, string> = { darwin: "macOS", win32: "Windows", linux: "Linux" }
    const systeme = systemes[process.platform] ?? "Unix"
    expect(faux.recues.map((recue) => recue.corps)).toEqual([{ phrase: "crée un fichier", systeme, shell: "fish" }])
    const entetes = faux.recues[0]?.entetes
    expect(entetes?.get("authorization")).toBe(`Basic ${btoa("kilo:secret")}`)
    expect(decodeURIComponent(entetes?.get("x-kilo-directory") ?? "")).toBe("/projet")
  })

  test("chaque texte existe en français et en anglais, sans nommer Kilo", () => {
    const terminal = "invite exemple longue attente refus secrets connexion plafond panne illisible"
    const commit = "sansGit sansDepot moteur attente delai rien echec"
    const cles = [
      ...terminal.split(" ").map((cle) => `kua.terminal.${cle}`),
      ...commit.split(" ").map((cle) => `kua.commit.${cle}`),
    ]
    for (const cle of cles) {
      const [francais, anglais] = [translate("fr", cle), translate("en", cle)]
      expect([cle, francais === cle, anglais === cle, francais === anglais]).toEqual([cle, false, false, false])
      expect(`${francais} ${anglais}`).not.toMatch(/kilo/i)
    }
  })

  test("le message de commit dit ses refus dans la langue affichée, « rien à valider » compris", async () => {
    const dits: string[] = []
    let ecrire = async () => {}
    const depot = { inputBox: { value: "" }, rootUri: { fsPath: "/depot" } }
    const git = { isActive: true, exports: { getAPI: () => ({ repositories: [depot] }) } }
    // Le corps du refus, tel que le client du moteur le lève : un objet, pas une erreur.
    const generer = () => Promise.reject({ message: "No changes found to generate a commit message for" })
    // as : l'éditeur imité de la suite, dont l'essai pose ce qui manque.
    const fenetre = vscode.window as unknown as Record<string, unknown>
    const avancer = fenetre.withProgress
    const espions = [
      spyOn(vscode.window, "showErrorMessage").mockImplementation((async (texte: string) => void dits.push(texte)) as never),
      spyOn(vscode.commands, "registerCommand").mockImplementation((_nom, geste) => {
        ecrire = geste as () => Promise<void>
        return { dispose: () => {} }
      }),
      spyOn(vscode.extensions, "getExtension").mockImplementation((() => git) as never),
    ]
    fenetre.withProgress = async (_options: unknown, tache: (progres: unknown, jeton: unknown) => Promise<unknown>) =>
      tache({}, { onCancellationRequested: () => {} })
    Object.assign(vscode.env, { language: "fr" })
    try {
      const connexion = { getClientAsync: async () => ({ commitMessage: { generate: generer } }) }
      registerCommitMessageService({ subscriptions: [] } as never, connexion as never)
      await ecrire()
      expect(dits).toEqual([translate("fr", "kua.commit.rien")])
    } finally {
      espions.forEach((espion) => espion.mockRestore())
      fenetre.withProgress = avancer
    }
  })
})
