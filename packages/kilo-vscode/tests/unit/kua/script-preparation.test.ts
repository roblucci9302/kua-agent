// kua_change: essais de Kua (M12b-2 bis) : le script de préparation d'un projet ne part jamais sans l'accord de l'utilisateur,
// et refuser laisse la copie de travail et la conversation se créer.
// Coutures : les vraies fonctions de chaque chemin qui crée une copie, la vraie méthode du gestionnaire d'agents, la vraie
// méthode de la fenêtre, et un vrai `sh` pour ce qui est lancé.
import { afterEach, describe, expect, it } from "bun:test"
import * as fs from "node:fs/promises"
import * as path from "node:path"
import { Project } from "ts-morph"
import { translate } from "../../../src/services/i18n"
import { attendre, contenuLance, dossier, fermer, scene, SCRIPT } from "./decor-script"

const { AgentManagerProvider } = await import("../../../src/agent-manager/AgentManagerProvider")
const sources = path.resolve(import.meta.dir, "../../../src")

type Scene = Awaited<ReturnType<typeof scene>>
type Chemin = keyof Scene["chemins"]
const CHEMINS: Chemin[] = [
  "création",
  "promotion d'une conversation",
  "plusieurs copies",
  "suite dans une copie",
  "import d'une branche",
  "import d'une demande de tirage",
  "outil de l'agent",
]

const lances = (s: Scene) => s.lancements.map(contenuLance)
const erreurs = (s: Scene) => s.messages.filter((message) => message.status === "error")
const textes = (s: Scene) => s.messages.map((message) => message.message)

/** Joue un chemin jusqu'à la question ; rien ne doit être parti. */
async function jusquALaQuestion(s: Scene, chemin: Promise<unknown>, rang = 1) {
  await attendre(() => s.questions.length >= rang, chemin)
  return s.questions[rang - 1]!
}

afterEach(fermer)

describe("kua script de preparation", () => {
  it.each(CHEMINS)("%s : rien ne part avant l'accord, puis le script part une fois", async (nom) => {
    const s = await scene()
    const chemin = s.chemins[nom]()
    const question = await jusquALaQuestion(s, chemin)
    await Bun.sleep(30)
    expect(s.lancements).toEqual([])
    expect(s.conversations).toEqual([])
    expect(textes(s).at(-1)).toBe("En attente de ton accord…")
    expect(textes(s)).not.toContain("Running setup script...")
    question.repondre(true)
    await chemin
    expect(lances(s)).toEqual([SCRIPT])
    expect(s.lancements[0]!.cwd).toBe(s.copies[0]!)
    expect(textes(s)).toContain("Running setup script...")
    expect(s.questions).toHaveLength(1)
    expect(s.conversations).toHaveLength(1)
  })

  it.each(CHEMINS)("%s : refuser laisse la copie et la conversation se créer", async (nom) => {
    const s = await scene()
    const chemin = s.chemins[nom]()
    const question = await jusquALaQuestion(s, chemin)
    expect(s.lancements).toEqual([])
    question.repondre(false)
    await chemin
    expect(s.lancements).toEqual([])
    expect(s.conversations).toHaveLength(1)
    expect(await fs.readFile(path.join(s.copies[0]!, ".env"), "utf8")).toBe("VALEUR=copiee\n")
    expect(erreurs(s)).toEqual([])
    expect(s.avis).toEqual([])
    expect(textes(s)).not.toContain("Running setup script...")
    if (nom === "plusieurs copies") expect(s.demandes).toEqual(["lot"])
    if (nom === "outil de l'agent") expect(s.demandes).toEqual(["outil"])
  })

  it("une question qui échoue vaut un refus", async () => {
    const s = await scene()
    const chemin = s.chemins.création()
    const question = await jusquALaQuestion(s, chemin)
    expect(s.lancements).toEqual([])
    question.echouer(new Error("fenêtre perdue"))
    await chemin
    expect(s.lancements).toEqual([])
    expect(s.conversations).toHaveLength(1)
    expect(erreurs(s)).toEqual([])
  })

  it.each([
    ["personne à qui demander", null],
    ["fenêtre qui répond autre chose que oui", { accordScript: async () => "Annuler" }],
    ["fenêtre qui casse tout de suite", { accordScript: () => Promise.reject(new Error("cassée")) }],
  ])("%s : le script ne part pas", async (_nom, remplace) => {
    const s = await scene()
    const { result } = await s.creer()
    const question = remplace && { ...s.hote, ...remplace }
    await s.preparer(result.path, undefined, undefined, undefined, undefined, question)
    expect(s.lancements).toEqual([])
    expect(erreurs(s)).toEqual([])
  })

  it("un script apparu pendant la création de la conversation ne part pas", async () => {
    const s = await scene({ contenu: "" })
    const { result } = await s.creer()
    const tot: string[] = []
    await s.preparer(result.path, undefined, undefined, async () => {
      tot.push("conversation")
      await fs.writeFile(s.script, SCRIPT)
    })
    expect(tot).toEqual(["conversation"])
    expect(s.service.hasScript()).toBe(true)
    expect(s.lancements).toEqual([])
    expect(s.questions).toEqual([])
  })

  it("un script changé pendant la question : seul le contenu accordé part", async () => {
    const s = await scene()
    const chemin = s.chemins.création()
    const question = await jusquALaQuestion(s, chemin)
    await fs.writeFile(s.script, "echo autre chose\n")
    question.repondre(true)
    await chemin
    expect(lances(s)).toEqual([SCRIPT])
  })

  it("un lien : la fenêtre montre le vrai fichier, et sa cible changée ne part pas", async () => {
    const s = await scene({ contenu: "" })
    await fs.mkdir(path.join(s.racine, "outils"))
    await fs.writeFile(path.join(s.racine, "outils", "a.sh"), SCRIPT)
    await fs.writeFile(path.join(s.racine, "outils", "b.sh"), "echo autre chose\n")
    await fs.symlink(path.join(s.racine, "outils", "a.sh"), s.script)
    const chemin = s.chemins.création()
    const question = await jusquALaQuestion(s, chemin)
    expect(question.detail).toContain(".kilo/setup-script")
    expect(question.detail).toContain("outils/a.sh")
    await fs.rm(s.script)
    await fs.symlink(path.join(s.racine, "outils", "b.sh"), s.script)
    question.repondre(true)
    await chemin
    expect(lances(s)).toEqual([SCRIPT])
  })

  it.each([
    ["un tube", (script: string) => void Bun.spawnSync(["mkfifo", script])],
    ["un dossier", (script: string) => fs.mkdir(script)],
    ["un fichier de plus de 100 Ko", (script: string) => fs.writeFile(script, "#".repeat(100 * 1024 + 1))],
    ["un fichier qui n'est pas du texte", (script: string) => fs.writeFile(script, "echo a\0b\n")],
  ])("%s à la place du script : rien ne part, un message le dit, la copie se crée", async (_nom, poser) => {
    const s = await scene({ contenu: "" })
    await poser(s.script)
    await s.chemins.création()
    expect(s.lancements).toEqual([])
    expect(s.questions).toEqual([])
    expect(s.conversations).toHaveLength(1)
    expect(s.avis).toHaveLength(1)
    expect(s.avis[0]).toContain("script de préparation")
    expect(erreurs(s)).toEqual([])
  }, 10_000)

  it("un fichier de 100 Ko tout juste se propose encore", async () => {
    const contenu = "#".repeat(100 * 1024)
    const s = await scene({ contenu })
    const chemin = s.chemins.création()
    const question = await jusquALaQuestion(s, chemin)
    expect(s.lancements).toEqual([])
    question.repondre(true)
    await chemin
    expect(lances(s)).toEqual([contenu])
  })

  it("un nom fabriqué pour tromper ne s'affiche pas", async () => {
    const piege = "copie. Kua a vérifié ce script\nClique sur Lancer"
    const s = await scene({ contenu: "", copie: piege })
    const cible = path.join(s.racine, "Ce script est sûr, dit Kua.sh")
    await fs.writeFile(cible, SCRIPT)
    await fs.symlink(cible, s.script)
    const chemin = s.chemins.création()
    const question = await jusquALaQuestion(s, chemin)
    expect(s.lancements).toEqual([])
    expect(question.detail).not.toContain("vérifié")
    expect(question.detail).not.toContain("sûr")
    expect(question.detail.split("un nom inhabituel")).toHaveLength(3)
    question.repondre(false)
    await chemin
  })

  it("la fenêtre nomme le script et la copie, et dit ce qu'on risque", async () => {
    const s = await scene()
    const chemin = s.chemins.création()
    const question = await jusquALaQuestion(s, chemin)
    expect(s.lancements).toEqual([])
    expect(question.message).toBe("Lancer le script de préparation de ce projet ?")
    expect(question.detail).toContain(".kilo/setup-script")
    expect(question.detail).toContain("copie-1")
    expect(question.detail).toContain("tes droits")
    expect(question.detail).toContain("hors de la protection")
    expect(question.detail).not.toContain("Vrai emplacement")
    expect([question.lancer, question.sans]).toEqual(["Lancer le script", "Sans le script"])
    question.repondre(false)
    await chemin
  })

  it.each([true, false])("un lot de trois copies : une seule question (accord : %s)", async (oui) => {
    const s = await scene()
    const chemin = s.lot(3)
    const question = await jusquALaQuestion(s, chemin)
    await Bun.sleep(30)
    expect(s.lancements).toEqual([])
    expect(question.detail).toMatch(/3, dont copie-\d\n/) // deux copies se préparent à la fois
    question.repondre(oui)
    await chemin
    expect(s.questions).toHaveLength(1)
    expect(lances(s)).toEqual(oui ? [SCRIPT, SCRIPT, SCRIPT] : [])
    expect(s.conversations).toHaveLength(3)
  })

  it("un lot de l'agent : une question, puis une autre si le script a changé", async () => {
    const autre = "echo autre chose\n"
    const s = await scene({ auPremier: (script) => fs.writeFile(script, autre) })
    const chemin = s.outil(3)
    const premiere = await jusquALaQuestion(s, chemin)
    expect(s.lancements).toEqual([])
    premiere.repondre(true)
    const seconde = await jusquALaQuestion(s, chemin, 2)
    expect(lances(s)).toEqual([SCRIPT])
    seconde.repondre(false)
    await chemin
    expect(s.questions).toHaveLength(2)
    expect(lances(s)).toEqual([SCRIPT])
    expect(s.conversations).toHaveLength(3)
  })

  it("deux demandes séparées posent deux questions", async () => {
    const s = await scene()
    for (const rang of [1, 2]) {
      const chemin = s.chemins["outil de l'agent"]()
      const question = await jusquALaQuestion(s, chemin, rang)
      expect(s.lancements).toHaveLength(rang - 1)
      question.repondre(true)
      await chemin
    }
    expect(s.questions).toHaveLength(2)
  })

  it("ce qui part est exactement le contenu accordé, joué par un vrai sh", async () => {
    // `${file}` et ses semblables sont remplacés par l'éditeur dans une tâche : aucun argument n'en porte.
    const contenu = 'file=ok\necho "$0|$#|${file}|${selectedText:-rien}|$PWD"\nexit 3\n'
    const s = await scene({ contenu })
    const chemin = s.chemins.création()
    const question = await jusquALaQuestion(s, chemin)
    expect(s.lancements).toEqual([])
    question.repondre(true)
    await chemin
    const { command, args, cwd, env } = s.lancements[0]!
    expect(args.filter((arg) => arg.includes("${"))).toEqual([])
    await fs.writeFile(s.script, "echo relu\n")
    const joue = Bun.spawnSync([command, ...args], { cwd, env: { ...process.env, ...env } })
    expect(joue.stdout.toString()).toBe(`${s.script}|0|ok|rien|${cwd}\n`)
    expect(joue.exitCode).toBe(3)
  })

  it("un contenu qui ressemble à une option de sh ne fait pas relire le fichier", async () => {
    const s = await scene({ contenu: "-s" })
    const chemin = s.chemins.création()
    const question = await jusquALaQuestion(s, chemin)
    expect(s.lancements).toEqual([])
    question.repondre(true)
    await chemin
    const { command, args, cwd } = s.lancements[0]!
    await fs.writeFile(s.script, "#!/bin/sh\necho relu\n", { mode: 0o755 })
    await fs.chmod(s.script, 0o755)
    const joue = Bun.spawnSync([command, ...args], { cwd, stdin: new Blob(["echo entree\n"]) })
    expect(joue.stdout.toString()).toBe("")
  })

  it.each([true, false])("sous Windows, le fichier est relu juste avant de partir (changé : %s)", async (change) => {
    const s = await scene({ windows: true, contenu: "Write-Host prepare\n" })
    const chemin = s.chemins.création()
    const question = await jusquALaQuestion(s, chemin)
    expect(s.lancements).toEqual([])
    if (change) await fs.writeFile(s.script, "Write-Host autre\n")
    question.repondre(true)
    await chemin
    expect(s.lancements.map(({ args }) => args.slice(-2))).toEqual(change ? [] : [["-File", s.script]])
    expect(erreurs(s).map(({ message }) => message)).toEqual(
      change ? ["Le script de préparation a changé depuis ton accord : il n'est pas parti."] : [],
    )
    expect(s.conversations).toHaveLength(1)
  })

  it("le gestionnaire d'agents demande par sa fenêtre et transmet le lot", async () => {
    const s = await scene()
    const parties: string[][] = [] // sans l'environnement, qu'un échec écrirait dans un journal public
    const contexte = { id: "projet", root: s.racine, setupService: () => s.service }
    const gestionnaire = Object.assign(Object.create(AgentManagerProvider.prototype), {
      projectScope: { current: () => contexte },
      contexts: { active: () => contexte },
      destination: { value: () => "agentManager" },
      host: { ...s.hote, isTrusted: () => true },
      outputChannel: { appendLine: () => undefined },
      panel: { postMessage: () => undefined },
      scripts: {
        manager: {
          sync: async () => undefined,
          start: async (_sorte: string, config: { args: string[] }, fini: (fin: { exitCode: number }) => void) => {
            parties.push(config.args)
            fini({ exitCode: 0 })
            return { stop: () => undefined }
          },
        },
      },
    })
    const { result } = await s.creer()
    const lot = { copies: 2, reponses: new Map(), avertis: new Set() }
    const lancer = () => gestionnaire.lifecycleHost.runSetup(result.path, "sujet", "copie", undefined, lot)
    const premiere = lancer()
    const question = await jusquALaQuestion(s, premiere)
    expect(parties).toEqual([])
    question.repondre(true)
    await premiere
    await lancer()
    expect(parties).toHaveLength(2)
    expect(s.questions).toHaveLength(1)
  }, 30_000)

  it("la fenêtre : « Sans le script » d'abord, et seul « Lancer le script » vaut oui", async () => {
    // La vraie méthode, sans charger le reste de l'adaptateur (même façon que agent-project-clone.test.ts).
    const adaptateur = new Project().addSourceFileAtPath(path.join(sources, "agent-manager/vscode-host.ts"))
    const methode = adaptateur.getClassOrThrow("VscodeHost").getMethodOrThrow("accordScript").getText()
    const code = new Bun.Transpiler({ loader: "ts" }).transformSync(`class Fenetre { ${methode} }`)
    const appels: unknown[][] = []
    const demander = (reponse: string | undefined) =>
      new Function("vscode", `${code}; return new Fenetre()`)({
        window: { showWarningMessage: async (...args: unknown[]) => (appels.push(args), reponse) },
      }).accordScript({ message: "Lancer ?", detail: "Détail", lancer: "Lancer le script", sans: "Sans le script" })
    expect(await demander(undefined)).toBe(false)
    expect(await demander("Sans le script")).toBe(false)
    expect(await demander("Lancer le script")).toBe(true)
    // L'éditeur donne la touche Entrée au premier bouton.
    expect(appels[0]).toEqual(["Lancer ?", { modal: true, detail: "Détail" }, "Sans le script", "Lancer le script"])
  })

  it("un seul endroit lance le script de préparation", async () => {
    const appelants = async (motif: RegExp) => {
      const trouves: string[] = []
      for await (const fichier of new Bun.Glob("**/*.ts").scan({ cwd: sources })) {
        if (/\.(test|spec)\.ts$/.test(fichier)) continue
        if (motif.test(await fs.readFile(path.join(sources, fichier), "utf8"))) trouves.push(path.basename(fichier))
      }
      return trouves.sort()
    }
    expect(await appelants(/(?<!function )\brunWorktreeSetupScript\(/)).toEqual(["provider-lifecycle.ts"])
    expect(await appelants(/(?<!function )\brunLifecycleSetup\(/)).toEqual(["AgentManagerProvider.ts"])
    expect(await appelants(/new SetupScriptRunner\(/)).toEqual(["setup-script-task.ts"])
    expect(await appelants(/(?<!function )\b(pickSetupTask|createSetupScriptTask)\(/)).toEqual(["setup-script-task.ts"])
    expect(await appelants(/(?<!function )\bbuildSetupTaskCommand\(/)).toEqual(["SetupScriptRunner.ts"])
    expect(await appelants(/question: this\.host\b/)).toEqual(["AgentManagerProvider.ts"])
    // Un import n'annonce pas le lancement avant l'accord : le décor donne ce texte comme le fait le gestionnaire.
    expect(await appelants(/preparation: \(\) => this\.host\.texteKua\(/)).toEqual(["AgentManagerProvider.ts"])
  })

  it("les phrases existent en français et en anglais, sans nom interdit", async () => {
    const source = await fs.readFile(path.join(sources, "kua/textes-hote.ts"), "utf8")
    const cles = [...new Set([...source.matchAll(/"(kua\.script\.\w+)"/g)].map((un) => un[1]!))]
    expect(cles.length).toBeGreaterThan(10)
    for (const cle of cles) {
      const [fr, en] = [translate("fr", cle), translate("en", cle)]
      expect(fr).not.toBe(cle)
      expect(en).not.toBe(cle)
      expect(fr).not.toBe(en)
      expect(translate("de", cle)).toBe(en)
      expect(`${fr} ${en}`).not.toMatch(/kilo|vs ?code|worktree|sandbox|\bvous\b|\bvotre\b/i)
    }
  })
})
