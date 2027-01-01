// kua_change: fichier propre à Kua. La conversation à côté (`/side`), côté page et côté extension, avec un faux composeur
// et un faux moteur. La marque et ses droits sont jugés par le moteur (packages/opencode/test/kua/annexe.test.ts).
import { describe, expect, it } from "bun:test"
import { readFileSync } from "node:fs"
import path from "node:path"
import { annexeDe, ouvrirACote, routerAnnexe, sansAnnexe, type Hote, type Vue } from "../../../src/kua/annexe"
import { sessionToWebview } from "../../../src/kilo-provider-utils"
import {
  aCote,
  echecRecu,
  principaleAffichee,
  questionACote,
  sansOngletVide,
  type Composeur,
  type Piece,
} from "../../../webview-ui/src/kua/annexe"
import { commandesKua } from "../../../webview-ui/src/kua/commandes"
import { texteKua } from "../../../webview-ui/src/kua/textes"

const racine = path.resolve(import.meta.dir, "../../..")
const source = (fichier: string) => readFileSync(path.join(racine, fichier), "utf8")

const image: Piece = { mime: "image/png", url: "data:image/png;base64,AA==", filename: "vue.png" }
const terminal: Piece = { mime: "text/plain", url: "data:text/plain,ok", filename: "terminal.txt" }

function composeur(change: Partial<Composeur> = {}) {
  const faits = { vides: 0, envois: [] as unknown[], rendus: [] as unknown[], dits: [] as string[] }
  const valeur: Composeur = {
    conversation: () => "ses_principale",
    pret: () => true,
    modele: () => ({ providerID: "p", modelID: "m" }),
    pieces: () => [image],
    joindre: async () => [],
    vider: () => void faits.vides++,
    rendre: (conversation, texte, pieces) => faits.rendus.push({ conversation, texte, pieces }),
    envoyer: (message) => faits.envois.push(message),
    dire: (cle) => faits.dits.push(cle),
    ...change,
  }
  return { valeur, faits }
}

type Conversation = {
  id: string
  directory: string
  permission?: { permission: string; pattern: string; action: string }[]
  metadata?: Record<string, unknown>
  model?: { id: string; providerID: string }
}

const principale: Conversation = { id: "ses_principale", directory: "/projet/copie", model: { id: "m0", providerID: "p0" } }
const soeur: Conversation = {
  id: "ses_annexe",
  directory: "/projet/copie",
  permission: [{ permission: "kua_annexe", pattern: "ses_principale", action: "deny" }],
}

function vue(annexe = false) {
  const faits: unknown[] = []
  const valeur: Vue = {
    kuaAnnexeAffichee: () => annexe,
    waitForReady: async () => void faits.push("prete"),
    registerSession: (session) => faits.push(["connue", session.id]),
    openSession: async (id, directory) => void faits.push(["ouverte", id, directory]),
    postMessage: (message) => faits.push(message),
  }
  return { valeur, faits }
}

function hote(pannes: { creation?: boolean; envoi?: boolean } = {}) {
  const faits = { crees: [] as Record<string, unknown>[], envois: [] as Record<string, unknown>[], dits: [] as unknown[] }
  const annexe = vue()
  const client = {
    config: { get: async () => ({ data: { sandbox: { enabled: true } } }) },
    session: {
      get: async ({ sessionID }: { sessionID: string }) => ({
        data: [principale, soeur].find((session) => session.id === sessionID),
      }),
      create: async (demande: Record<string, unknown>) => {
        if (pannes.creation) throw new Error("moteur injoignable")
        faits.crees.push(demande)
        return { data: { id: "ses_neuve", directory: demande.directory, metadata: demande.metadata } }
      },
      promptAsync: async (demande: Record<string, unknown>) => {
        if (pannes.envoi) throw new Error("envoi refusé")
        faits.envois.push(demande)
        return {}
      },
    },
  }
  const valeur: Hote = {
    client: () => client as unknown as ReturnType<Hote["client"]>, // as: faux moteur, seules ces quatre routes servent
    preference: undefined,
    dossier: () => "/projet/copie",
    ouvrir: async () => annexe.valeur,
    repondre: (message) => faits.dits.push(message),
  }
  return { valeur, faits, annexe }
}

const demande = {
  type: "kuaAnnexe",
  sessionID: "ses_principale",
  text: "Où est défini le total ?",
  draft: "/side Où est défini le total ?",
  files: [] as Piece[],
  providerID: "p",
  modelID: "m",
}

describe("kua annexe, à l'écran : partir", () => {
  it("/side et /btw sont reconnus, et eux seuls", () => {
    expect(questionACote("/side Où est le total ?")).toBe("Où est le total ?")
    expect(questionACote("/btw\nligne")).toBe("ligne")
    expect(questionACote("/side")).toBe("")
    expect(questionACote("/sidebar ouvre")).toBeUndefined()
    expect(questionACote("regarde /side")).toBeUndefined()
  })

  it("la page envoie la question et ses pièces à côté, et vide la saisie", async () => {
    const { valeur, faits } = composeur({ joindre: async () => [terminal] })
    await aCote("/side Où est le total ?", valeur)
    expect(faits.vides).toBe(1)
    expect(faits.envois).toEqual([
      {
        type: "kuaAnnexe",
        sessionID: "ses_principale",
        text: "Où est le total ?",
        draft: "/side Où est le total ?",
        files: [image, terminal],
        providerID: "p",
        modelID: "m",
      },
    ])
  })

  it("avant toute conversation, c'est dit et le texte reste", () => {
    const { valeur, faits } = composeur({ conversation: () => undefined })
    expect(aCote("/side alors ?", valeur)).toBeDefined()
    expect(faits).toEqual({ vides: 0, envois: [], rendus: [], dits: ["kua.annexe.sansConversation"] })
  })

  it("une pièce qui ne se joint pas : rien ne part, le texte est rendu", async () => {
    const { valeur, faits } = composeur({ joindre: async () => undefined })
    await aCote("/side vois @terminal", valeur)
    expect(faits.envois).toEqual([])
    expect(faits.rendus).toEqual([{ conversation: "ses_principale", texte: "/side vois @terminal", pieces: [image] }])
  })

  it("pas prêt (moteur coupé, aucun modèle) : la saisie n'est pas touchée", async () => {
    const { valeur, faits } = composeur({ pret: () => false })
    await aCote("/side alors ?", valeur)
    expect(faits.vides).toBe(0)
    expect(faits.envois).toEqual([])
  })

  it("la conversation créée porte la marque, le lien, la protection et le dossier, sans parent ; la principale ne reçoit rien", async () => {
    const { valeur, faits, annexe } = hote()
    await routerAnnexe(demande, valeur)
    expect(faits.crees).toEqual([
      {
        directory: "/projet/copie",
        platform: undefined,
        permission: [{ permission: "kua_annexe", pattern: "ses_principale", action: "deny" }],
        metadata: { "kua.annexeDe": "ses_principale", "kilocode.sandbox": { enabled: true, version: 0 } },
        agent: "ask",
        model: { providerID: "p", id: "m" },
      },
    ])
    expect(faits.envois.map((envoi) => envoi.sessionID)).toEqual(["ses_neuve"])
    expect(faits.envois[0]).toMatchObject({
      directory: "/projet/copie",
      agent: "ask",
      parts: [{ type: "text", text: "Où est défini le total ?" }],
    })
    expect(annexe.faits).toEqual([])
    expect(faits.dits).toEqual([])
  })

  it("depuis une annexe, la nouvelle est liée à la même principale", async () => {
    const { valeur, faits } = hote()
    await routerAnnexe({ ...demande, sessionID: "ses_annexe" }, valeur)
    expect(faits.crees[0]).toMatchObject({
      permission: [{ permission: "kua_annexe", pattern: "ses_principale", action: "deny" }],
      metadata: { "kua.annexeDe": "ses_principale" },
    })
  })

  it("une ressource d'un serveur MCP est refusée sans rien créer", async () => {
    const ressource = { mime: "text/plain", url: "mcp://x", source: { type: "resource" } }
    const { valeur, faits } = hote()
    await routerAnnexe({ ...demande, files: [ressource] }, valeur)
    expect(faits.crees).toEqual([])
    expect(faits.dits).toMatchObject([{ type: "kuaAnnexeEchec", raison: "ressource", text: demande.draft }])
  })

  it("création ratée : dite dans la conversation de départ, avec ce qui avait été tapé", async () => {
    const { valeur, faits } = hote({ creation: true })
    await routerAnnexe({ ...demande, files: [image] }, valeur)
    expect(faits.dits).toEqual([
      { type: "kuaAnnexeEchec", sessionID: "ses_principale", raison: "creation", text: demande.draft, files: [image] },
    ])
  })

  it("envoi raté : la question revient dans la saisie de l'annexe, et c'est dit", async () => {
    const { valeur, faits, annexe } = hote({ envoi: true })
    await routerAnnexe(demande, valeur)
    expect(annexe.faits).toEqual([
      { type: "kuaAnnexeEchec", sessionID: "ses_neuve", raison: "envoi", text: demande.text, files: [] },
    ])
    expect(faits.dits).toEqual([])
  })

  it("/side seul ouvre une annexe vide", async () => {
    const { valeur, faits } = hote()
    await routerAnnexe({ ...demande, text: "", draft: "/side" }, valeur)
    expect(faits.crees).toHaveLength(1)
    expect(faits.envois).toEqual([])
  })

  it("le panneau d'une annexe sert à la suivante ; sinon un panneau neuf, sans onglet vide", async () => {
    const session = { id: "ses_neuve" } as unknown as Parameters<Vue["registerSession"]>[0] // as: seul l'identifiant sert
    const ordinaire = vue()
    const annexe = vue(true)
    const neuve = vue()
    const montres: string[] = []
    const panneau = (nom: string) => ({ reveal: () => void montres.push(nom) })

    await ouvrirACote(
      [
        [panneau("ordinaire"), ordinaire.valeur],
        [panneau("annexe"), annexe.valeur],
      ],
      () => neuve.valeur,
      session,
      "/projet",
    )
    expect(montres).toEqual(["annexe"])
    expect(annexe.faits).toEqual(["prete", ["connue", "ses_neuve"], ["ouverte", "ses_neuve", "/projet"]])
    expect(ordinaire.faits).toEqual([])

    await ouvrirACote([[panneau("ordinaire"), ordinaire.valeur]], () => neuve.valeur, session, "/projet")
    expect(neuve.faits.at(-1)).toEqual({ type: "kuaAnnexeSeule" })
    expect(ordinaire.faits).toEqual([])
  })

  it("un échec reçu par la page rend le texte à sa conversation et le dit, en français et en anglais", () => {
    const { valeur, faits } = composeur()
    for (const raison of ["ressource", "creation", "envoi"] as const) {
      echecRecu({ type: "kuaAnnexeEchec", sessionID: "ses_x", raison, text: "ma question", files: [] }, valeur)
    }
    expect(faits.rendus).toHaveLength(3)
    expect(faits.rendus[0]).toEqual({ conversation: "ses_x", texte: "ma question", pieces: [] })
    const cles = [...faits.dits, "kua.annexe.sansConversation", "kua.annexe.copie"]
    for (const cle of cles) {
      for (const langue of ["fr", "en"]) {
        expect(texteKua(langue, cle)).toBeTruthy()
        expect(texteKua(langue, cle)).not.toMatch(/session|worktree|kilo|vs ?code/i)
      }
    }
  })

  it("dans un panneau neuf, seul l'onglet vide s'en va", () => {
    const attente = (id: string) => id.startsWith("pending:")
    expect(sansOngletVide({ ids: ["pending:1", "ses_a"], active: "ses_a" }, attente)).toEqual({
      ids: ["ses_a"],
      active: "ses_a",
    })
    expect(sansOngletVide({ ids: ["pending:1"], active: "pending:1" }, attente)).toBeUndefined()
  })

  it("branchements : /side passe avant l'objectif, allume le bouton, et la boîte de copie le retient", () => {
    const saisie = source("webview-ui/src/components/chat/PromptInput.tsx")
    const envoi = saisie.slice(saisie.indexOf("const handleSend = async"))
    expect(envoi.indexOf("aCote(draft")).toBeGreaterThan(0)
    expect(envoi.indexOf("aCote(draft")).toBeLessThan(envoi.indexOf("goal.prepare("))
    expect(saisie).toMatch(/const canSend = \(\) =>\s*annexe\.questionACote\(/)
    const boite = source("webview-ui/agent-manager/NewWorktreeDialog.tsx")
    expect(boite.indexOf("questionACote(")).toBeGreaterThan(0)
  })
})

describe("kua annexe, à l'écran : se reconnaître", () => {
  const conversation = (metadata?: Record<string, unknown>) =>
    sessionToWebview({ id: "ses_a", title: "t", time: { created: 0, updated: 0 }, metadata })

  it("le lien vers la principale arrive à la page ; mal formé, il est ignoré", () => {
    expect(conversation({ "kua.annexeDe": "ses_principale" }).annexeDe).toBe("ses_principale")
    for (const faux of [undefined, 12, "", "autre", { id: "ses_x" }]) {
      expect(annexeDe({ "kua.annexeDe": faux })).toBeUndefined()
      expect(conversation({ "kua.annexeDe": faux })).not.toHaveProperty("annexeDe")
    }
  })

  it("depuis une annexe, le modèle demandé est celui de sa principale", () => {
    const sessions = [{ id: "ses_a", annexeDe: "ses_p" }, { id: "ses_p" }]
    expect(principaleAffichee(sessions, "ses_a")).toBe("ses_p")
    expect(principaleAffichee(sessions, "ses_p")).toBe("ses_p")
  })

  it("une vue qui montre une annexe n'est pas une cible ; les autres le restent", () => {
    expect(sansAnnexe(vue(true).valeur)).toBeUndefined()
    const ordinaire = vue().valeur
    expect(sansAnnexe(ordinaire)).toBe(ordinaire)
    const agents = { postMessage: () => {} }
    expect(sansAnnexe(agents)).toBe(agents)
    expect(sansAnnexe(undefined)).toBeUndefined()
  })

  it("branchements : ajouter au contexte, navigateur et mémoire évitent l'annexe", () => {
    const extension = source("src/extension.ts")
    expect(extension).toContain("const sessionId = sansAnnexe(activeTabProvider())?.getCurrentSessionId()")
    expect(extension.match(/const target = sansAnnexe\(activeTabProvider\(\)\) \?\? provider/g)).toHaveLength(2)
    expect(extension).toMatch(/registerCodeActions\([^\n]*sansAnnexe\(activeTabProvider\(\)\)[^\n]*sansAnnexe\(chat\)\)/)
  })

  it("« + » et l'historique gardent leur cible : la vue de l'agent n'est pas touchée depuis l'annexe", () => {
    const extension = source("src/extension.ts")
    for (const bouton of ["plusButtonClicked", "historyButtonClicked"]) {
      const debut = extension.indexOf(`registerCommand("kilo-code.new.${bouton}"`)
      expect(extension.slice(debut, debut + 200)).toContain("const tab = activeTabProvider()")
    }
  })

  it("le menu « / » décrit /side et /btw en français", () => {
    const menu = commandesKua(
      [
        { name: "side", description: "Ask a question on the side", hints: [] },
        { name: "btw", description: "Ask a question on the side", hints: [] },
      ],
      "fr",
    )
    expect(menu.map((commande) => commande.description)).toEqual([
      "Poser une question à côté, sans interrompre l'agent",
      "Poser une question à côté, sans interrompre l'agent",
    ])
  })
})
