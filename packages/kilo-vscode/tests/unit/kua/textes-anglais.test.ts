// kua_change: essais de Kua. Trois endroits disaient encore de l'anglais : la frise, la raison d'un objectif de longue
// durée, la mise à jour d'une copie de travail. Coutures : `nomBarre`, `raisonObjectif`, `handleBaseUpdate`.
import { afterEach, beforeEach, describe, expect, it } from "bun:test"
import fs from "node:fs"
import path from "node:path"
import { dict as anglais } from "../../../../ui/src/i18n/en"
import { dict as francais } from "../../../../ui/src/i18n/fr"
import { traduireObjectif } from "../../../../kilo-ui/src/kua/objectif"
import { handleBaseUpdate } from "../../../src/agent-manager/base-update"
import { messageMiseAJour, titreMiseAJour } from "../../../src/kua/mise-a-jour"
import { nomBarre } from "../../../webview-ui/src/kua/frise"
import { raisonObjectif } from "../../../webview-ui/src/kua/objectif"
import { modeleKua } from "../../../webview-ui/src/kua/textes"
import type { Message, Part } from "../../../webview-ui/src/types/messages"

const paquets = path.resolve(import.meta.dir, "../../../..")
const source = (chemin: string) => fs.readFileSync(path.join(paquets, chemin), "utf8")

// Le `t` du panneau (context/language.tsx) : le texte de Kua d'abord, puis les paramètres.
const t = (langue: "fr" | "en") => (cle: string, params?: Record<string, string | number>) => {
  const modele = modeleKua(langue, cle, langue === "fr" ? francais : anglais, anglais) ?? cle
  return Object.entries(params ?? {}).reduce((texte, [nom, v]) => texte.replaceAll(`{{${nom}}}`, () => String(v)), modele)
}

// as : seuls le type et le nom d'outil d'une étape sont lus.
const etape = (type: string, tool?: string) => ({ id: "p", type, tool, state: { status: "completed" } }) as unknown as Part
const barre = (langue: "fr" | "en", type: string, tool?: string) => nomBarre(etape(type, tool), undefined, t(langue))

describe("kua textes anglais : frise", () => {
  it("nomme en français chaque genre d'étape", () => {
    const genres = ["text", "reasoning", "step-start", "step-finish", "file", "inconnu"]
    expect(genres.map((genre) => barre("fr", genre))).toEqual([
      "Texte",
      "Réflexion",
      "Début d'une étape",
      "Fin d'une étape",
      "Image",
      "Autre étape",
    ])
  })

  it("nomme un outil comme sa carte, et garde le nom d'un outil inconnu ou d'un MCP", () => {
    const outils = ["bash", "background_process", "read", "edit", "grep", "task", "chart", "cron_create"]
    expect(outils.map((outil) => barre("fr", "tool", outil))).toEqual([
      "Commande",
      "Commande",
      "Lire",
      "Modifier",
      "Rechercher",
      "Agent",
      "Graphique",
      "Programmer une tâche répétée",
    ])
    expect(barre("fr", "tool", "github_create_issue")).toBe("github_create_issue")
    expect(barre("fr", "tool", "constructor")).toBe("constructor")
  })

  it("parle anglais pour les autres langues et garde le modèle choisi automatiquement", () => {
    expect(barre("en", "step-finish")).toBe("Step finish")
    expect(barre("en", "tool", "bash")).toBe("Shell")
    // as : seuls le fournisseur, le modèle et le modèle de l'étape sont lus.
    const msg = { providerID: "kilo", modelID: "kilo-auto/free" } as unknown as Message
    const fin = { id: "p", type: "step-finish", model: { modelID: "m1" } } as unknown as Part
    expect(nomBarre(fin, msg, t("fr"))).toBe("Fin d'une étape · m1")
  })

  it("est la frise à l'écran, annonce comprise", () => {
    const frise = source("kilo-vscode/webview-ui/src/components/chat/TaskTimeline.tsx")
    expect(frise).toContain("nomBarre(item.part, item.msg")
    expect(frise).not.toContain('"No activity"')
    expect(frise).not.toContain("`Bar ${")
    expect(t("fr")("kua.frise.barre", { rang: 2, total: 5, nom: "Texte" })).toBe("Barre 2 sur 5 : Texte")
    expect(t("fr")("kua.frise.vide")).toBe("Aucune activité")
  })
})

describe("kua textes anglais : objectif", () => {
  const moteur = "Reported by the working model, not independently verified: "

  it("dit en français que l'IA l'annonce sans que ce soit vérifié, raison intacte", () => {
    expect(raisonObjectif(`${moteur}tests pass, $& {{raison}}`, t("fr"))).toBe(
      "Annoncé par l'IA, pas encore vérifié : tests pass, $& {{raison}}",
    )
    expect(raisonObjectif(`${moteur}done`, t("en"))).toBe("Reported by the AI, not yet verified: done")
  })

  it("dit en français pourquoi l'objectif s'est arrêté, avec les phrases exactes du moteur", () => {
    const moteurSource = source("opencode/src/kilocode/session/goal/runner.ts")
    const arrets = {
      "Work failed. Review the conversation before resuming.": "Le travail a échoué.",
      "Execution failed. Review the conversation before resuming.": "Une panne a interrompu le travail.",
      "No successful action or explicit completion report. Review the conversation before resuming.": "L'IA n'a rien réussi",
      "A request was rejected or execution was blocked. Resolve the blocker before resuming.": "Une demande a été refusée",
    }
    for (const [anglaise, debut] of Object.entries(arrets)) {
      expect(moteurSource).toContain(`"${anglaise}"`)
      expect(raisonObjectif(anglaise, t("fr"))).toStartWith(debut)
    }
    expect(raisonObjectif("constructor", t("fr"))).toBe("constructor")
  })

  it("laisse les autres raisons et l'absence de raison", () => {
    expect(raisonObjectif("Autre raison", t("fr"))).toBe("Autre raison")
    expect(raisonObjectif(undefined, t("fr"))).toBeUndefined()
  })

  it("annonce son départ dans la langue de l'utilisateur, avec la phrase exacte du moteur", () => {
    const depart = source("opencode/src/kilocode/session/goal/runner.ts").match(/"(Goal active\. [^"]+)"/)?.[1] ?? ""
    expect(traduireObjectif(depart, t("fr"))).toStartWith("Objectif lancé. L'IA continue seule")
    expect(traduireObjectif(depart, t("en"))).toStartWith("Goal started. The AI keeps working")
    expect(traduireObjectif(`${depart} Et la suite.`, t("fr"))).toBe(`${depart} Et la suite.`)
    expect(traduireObjectif(depart, (cle) => cle)).toBe(depart)
    expect(source("kilo-ui/src/components/message-part.tsx")).toContain(": traduireObjectif(brut(), i18n.t))")
  })

  it("suit la phrase du moteur et sert les deux affichages", () => {
    expect(source("opencode/src/kilocode/session/goal/runner.ts")).toContain(`\`${moteur}\${report.reason}\``)
    const volet = source("kilo-vscode/webview-ui/src/components/chat/goal/useGoalDock.tsx")
    expect(volet.match(/>\{raison\(\)\}</g)?.length).toBe(2)
  })
})

// eslint: le faux module `vscode` des essais (tests/setup/vscode-mock.ts).
const vscode = require("vscode") as { env: { language: string }; workspace: { getConfiguration: unknown } }
const avant = { langue: vscode.env.language, lire: vscode.workspace.getConfiguration }

type Decor = {
  visee?: string
  conversations?: string[][]
  occupees?: string[]
  perimee?: boolean
  copie?: string
}

async function mettreAJour(decor: Decor) {
  vscode.env.language = "fr"
  const dits: string[] = []
  const wt = { id: "w", path: "/copie", parentBranch: "main" }
  const listes = [...(decor.conversations ?? [[]])]
  const state = {
    getWorktree: (id: string) => (id === wt.id ? wt : undefined),
    getSessions: () => (listes.length > 1 ? listes.shift()! : listes[0]!).map((id) => ({ id, worktreeId: wt.id })),
    getSession: (id: string) => ({ id, worktreeId: "autre" }),
  }
  const ok = async () => ({ data: {} })
  const client = {
    session: {
      status: async () => ({ data: Object.fromEntries((decor.occupees ?? []).map((id) => [id, { type: "busy" }])) }),
    },
    config: { get: ok },
    app: { agents: ok },
    mcp: { status: ok },
    kilocode: { snapshot: { prepare: ok } },
  }
  const ctx = { id: "p", root: "/r", generation: 1, peekState: () => state, isCurrent: () => !decor.perimee }
  const host = { client: () => client, metadata: ok, notify: (dit: string) => dits.push(dit), log: () => undefined }
  const msg = { type: "agentManager.updateFromBase", worktreeId: decor.copie ?? wt.id, sessionId: decor.visee }
  // as : faux projet et faux hôte réduits à ce que ces refus lisent.
  await handleBaseUpdate(...([msg, ctx, host] as unknown as Parameters<typeof handleBaseUpdate>))
  return dits
}

describe("kua textes anglais : copie de travail", () => {
  // La langue vient du réglage de Kua, sinon de l'éditeur : pas de réglage, quoi qu'ait laissé un essai précédent.
  beforeEach(() => {
    vscode.workspace.getConfiguration = () => ({ get: (_nom: string, defaut?: unknown) => defaut })
  })
  afterEach(() => {
    vscode.env.language = avant.langue
    vscode.workspace.getConfiguration = avant.lire
  })

  it("dit en français qu'aucune copie n'est disponible", async () => {
    expect(await mettreAJour({ copie: "absente" })).toEqual([
      "Choisis une copie de travail disponible, gérée ici, pour la mettre à jour depuis la base.",
    ])
  })

  it("dit en français qu'une conversation a changé de copie ou qu'une autre travaille", async () => {
    expect(await mettreAJour({ visee: "a" })).toEqual(["La conversation visée a changé de copie de travail."])
    expect(await mettreAJour({ conversations: [["a", "b"]], occupees: ["a", "b"] })).toEqual([
      "Une autre conversation travaille dans cette copie. Attends qu'elle ait fini.",
    ])
  })

  it("dit en français que la copie a disparu ou qu'une conversation s'est ajoutée", async () => {
    expect(await mettreAJour({ perimee: true })).toEqual(["Cette copie de travail n'est plus disponible."])
    expect(await mettreAJour({ conversations: [[], ["x"]] })).toEqual([
      "Une conversation vient d'être ajoutée. Relance « Mettre à jour depuis la base ».",
    ])
  })

  it("traduit l'accord attendu et présente les autres pannes, détail lisible", () => {
    vscode.env.language = "fr"
    const accord = new Error('The managed session s ("n") has a pending permission request; resolve it')
    expect(messageMiseAJour(accord)).toBe("Cette conversation attend ton accord. Réponds-lui, puis recommence.")
    expect(messageMiseAJour({ message: "disk full" })).toBe("La mise à jour n'a pas pu se faire : disk full")
    vscode.env.language = "en"
    expect(messageMiseAJour(accord)).toContain("pending permission")
  })

  it("titre la consigne dans la langue, la consigne restant en anglais", () => {
    vscode.env.language = "fr"
    expect(titreMiseAJour("main")).toBe("Mise à jour depuis main")
    const code = source("kilo-vscode/src/agent-manager/base-update.ts")
    expect(code).toContain("injectedMetadata(titreMiseAJour(worktree.parentBranch))")
    expect(code).toContain("Update the current branch in worktree")
  })
})
