// kua_change: fichier propre à Kua. La conversation à côté (`/side`), côté page et côté extension, avec un faux composeur
// et un faux moteur. La marque et ses droits sont jugés par le moteur (packages/opencode/test/kua/annexe.test.ts).
import { describe, expect, it } from "bun:test"
import { readFileSync } from "node:fs"
import path from "node:path"
import type { Session } from "@kilocode/sdk/v2/client"
import {
  annexeDe,
  ouvrirACote,
  ouvrirPrincipale,
  renvoyer,
  routerAnnexe,
  visee,
  type Hote,
  type Saisies,
  type Vue,
} from "../../../src/kua/annexe"
import { tenue } from "../../../src/kua/annexe-agents"
import { sessionToWebview } from "../../../src/kilo-provider-utils"
import {
  aCote,
  ajoutDit,
  echecRecu,
  principaleAffichee,
  questionACote,
  sansOngletVide,
  signeACote,
  texteDeLaReponse,
  versLaPrincipale,
  type Composeur,
  type Piece,
} from "../../../webview-ui/src/kua/annexe"
import { casErreur, gesteRefuse } from "../../../webview-ui/src/kua/erreur"
import { textesErreur } from "../../../webview-ui/src/kua/phrases-erreur"
import { createSessionRecovery } from "../../../webview-ui/src/context/session-recovery"
import { routeChatInput } from "../../../webview-ui/src/utils/chat-input-route"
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
    cle: () => "copie-a",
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

function vue(annexe = false, ouverte = true) {
  const faits: unknown[] = []
  const valeur: Vue = {
    kuaAnnexeAffichee: () => annexe,
    canReceiveReviewComments: () => ouverte,
    waitForReady: async () => void faits.push("prete"),
    registerSession: (session) => faits.push(["connue", session.id]),
    openSession: async (id, directory) => void faits.push(["ouverte", id, directory]),
    postMessage: (message) => faits.push(message),
  }
  return { valeur, faits }
}

type Pannes = Partial<Record<"creation" | "envoi" | "ferme" | "lecture" | "moteur" | "renvoi", boolean>>

function hote(pannes: Pannes = {}) {
  const faits = {
    crees: [] as Record<string, unknown>[],
    envois: [] as Record<string, unknown>[],
    dits: [] as unknown[],
    renvois: [] as unknown[],
  }
  const annexe = vue(false, !pannes.ferme)
  const client = {
    config: { get: async () => ({ data: { sandbox: { enabled: true } } }) },
    session: {
      get: async ({ sessionID }: { sessionID: string }) => {
        if (pannes.lecture) return { data: undefined, response: { status: 500 } }
        const trouvee = [principale, soeur].find((session) => session.id === sessionID)
        return { data: trouvee && { title: "Le total", ...trouvee }, response: { status: trouvee ? 200 : 404 } }
      },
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
    client: () => (pannes.moteur ? null : (client as unknown as ReturnType<Hote["client"]>)), // as: faux moteur
    preference: undefined,
    dossier: () => "/projet/copie",
    ouvrir: async () => annexe.valeur,
    renvoyer: async (id, fait) => {
      if (pannes.renvoi) throw new Error("vue perdue")
      faits.renvois.push([id, fait])
    },
    voir: async () => {},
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
        cle: "copie-a",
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

  it("la clé du brouillon de départ se prend à l'envoi et revient avec l'échec", async () => {
    const pris = composeur()
    await aCote("/side alors ?", pris.valeur)
    expect(pris.faits.envois).toMatchObject([{ cle: "copie-a" }])

    const { valeur, faits } = hote({ creation: true })
    await routerAnnexe({ ...demande, cle: "copie-a" }, valeur)
    expect(faits.dits).toMatchObject([{ type: "kuaAnnexeEchec", cle: "copie-a" }])

    const rendus: unknown[] = []
    echecRecu(
      { type: "kuaAnnexeEchec", sessionID: "ses_x", raison: "creation", text: "q", files: [], cle: "copie-a" },
      { rendre: (...args) => rendus.push(args), dire: () => {} },
    )
    expect(rendus).toEqual([["ses_x", "q", [], "copie-a"]])
  })

  it("panneau de l'annexe fermé avant l'échec d'envoi : la question revient à la conversation de départ", async () => {
    const { valeur, faits, annexe } = hote({ envoi: true, ferme: true })
    await routerAnnexe({ ...demande, cle: "copie-a" }, valeur)
    expect(annexe.faits).toEqual([])
    expect(faits.dits).toEqual([
      {
        type: "kuaAnnexeEchec",
        sessionID: "ses_principale",
        raison: "envoi",
        text: demande.draft,
        files: [],
        cle: "copie-a",
      },
    ])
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

/** Les saisies que l'extension connaît : un panneau, la barre latérale et la fenêtre « Agents ». */
function saisies(
  montre: { panneau?: string; laterale?: string; agents?: string; possede?: string; jamaisOuverte?: boolean } = {},
) {
  const faits: unknown[] = []
  const recoit = (nom: string, id: string | undefined, ouverte = true) => ({
    getCurrentSessionId: () => id,
    canReceiveReviewComments: () => ouverte,
    waitForReady: async () => {},
    postMessage: (message: unknown) => void faits.push([nom, message]),
  })
  const valeur: Saisies = {
    panneaux: [[{ reveal: () => void faits.push("panneau devant") }, recoit("panneau", montre.panneau)]],
    laterale: recoit("laterale", montre.laterale, !montre.jamaisOuverte),
    montrerLaterale: async () => void faits.push("laterale devant"),
    agents: {
      kuaSaisie: (id) =>
        id === montre.agents || id === montre.possede
          ? { montre: id === montre.agents, boite: "agent-manager:wt" }
          : undefined,
      openPanel: () => void faits.push("agents devant"),
      postMessage: (message) => void faits.push(["agents", message]),
    },
  }
  return { valeur, faits }
}

const ajout = { type: "appendChatBoxMessage" as const, text: "La réponse" } // as: le type littéral de la page
const ecrit = { ...ajout, sessionID: "ses_p" }

describe("kua annexe, à l'écran : renvoyer", () => {
  const sessions = [{ id: "ses_a", annexeDe: "ses_p" }, { id: "ses_p" }]

  it("la vue qui montre la principale reçoit le texte dans sa saisie et passe devant", async () => {
    const panneau = saisies({ panneau: "ses_p" })
    await renvoyer("ses_p", ajout, panneau.valeur)
    expect(panneau.faits).toEqual(["panneau devant", ["panneau", ecrit]])

    const laterale = saisies({ laterale: "ses_p" })
    await renvoyer("ses_p", ajout, laterale.valeur)
    expect(laterale.faits).toEqual(["laterale devant", ["laterale", ecrit]])

    const agents = saisies({ agents: "ses_p" })
    await renvoyer("ses_p", ajout, agents.valeur)
    expect(agents.faits).toEqual(["agents devant", ["agents", { ...ecrit, boite: "agent-manager:wt" }]])
  })

  it("principale non affichée : son brouillon dans la barre latérale, aucune vue ne change", async () => {
    const { valeur, faits } = saisies({ panneau: "ses_a", laterale: "ses_autre" })
    await renvoyer("ses_p", ajout, valeur)
    expect(faits).toEqual([["laterale", ecrit]])

    const jamais = saisies({ jamaisOuverte: true })
    await renvoyer("ses_p", ajout, jamais.valeur)
    expect(jamais.faits).toEqual(["laterale devant", ["laterale", ecrit]])
  })

  it("une vue sur l'historique ou les réglages revient à la conversation et reçoit le texte", () => {
    for (const ou of ["history", "settings"]) {
      const faits: string[] = []
      routeChatInput(
        ajout,
        ou,
        () => faits.push("montre"),
        () => faits.push("renvoie"),
      )
      expect(faits).toEqual(["montre", "renvoie"])
    }
  })

  it("tout ajout reçu par une vue qui montre une annexe part vers sa principale, sans rien envoyer à l'agent", () => {
    const vers = (message: Parameters<typeof versLaPrincipale>[0]) => versLaPrincipale(message, sessions, "ses_a")
    const renvoi = (fait: object) => ({
      type: "kuaAnnexeRenvoyer",
      sessionID: "ses_p",
      ajout: { ...fait, sessionID: "ses_p" },
    })
    const contexte = { id: "c", filePath: "a.ts", startLine: 1, endLine: 2, text: "x" }
    expect(vers(ajout)).toEqual(renvoi(ajout))
    expect(vers({ type: "appendChatContext", context: contexte })).toEqual(
      renvoi({ type: "appendChatContext", context: contexte }),
    )
    expect(vers({ type: "appendReviewComments", comments: [], autoSend: true })).toEqual(
      renvoi({ type: "appendReviewComments", comments: [], autoSend: false }),
    )
    // « Corriger cette commande » du terminal : ajouté à la saisie, jamais envoyé.
    expect(vers({ type: "triggerTask", text: "La réponse" })).toEqual(renvoi(ajout))
    expect(vers({ type: "setChatBoxMessage", text: "rendu" })).toBeUndefined()
  })

  it("un ajout visant une conversation ordinaire reste là où il arrive", () => {
    expect(versLaPrincipale(ajout, sessions, "ses_p")).toBeUndefined()
    expect(versLaPrincipale(ajout, sessions, undefined)).toBeUndefined()
    // La barre latérale qui montre une annexe reçoit le brouillon de la principale : il ne repart pas.
    expect(versLaPrincipale(ecrit, sessions, "ses_a")).toBeUndefined()
  })

  it("l'extension écrit dans la principale puis le dit avec son titre", async () => {
    const { valeur, faits } = hote()
    await routerAnnexe({ type: "kuaAnnexeRenvoyer", sessionID: "ses_principale", ajout }, valeur)
    expect(faits.renvois).toEqual([["ses_principale", ajout]])
    expect(faits.dits).toEqual([{ type: "kuaAnnexeAjoute", titre: "Le total" }])
    expect(faits.crees).toEqual([])
    expect(faits.envois).toEqual([])
  })

  it("principale effacée : rien n'est écrit ailleurs, l'ajout revient à la vue", async () => {
    const { valeur, faits } = hote()
    await routerAnnexe({ type: "kuaAnnexeRenvoyer", sessionID: "ses_partie", ajout }, valeur)
    expect(faits.renvois).toEqual([])
    expect(faits.dits).toEqual([{ type: "kuaAnnexeAjoute", ajout, absente: true }])
  })

  it("panne, moteur absent ou ajout raté : ce n'est pas dit comme une absence, et l'ajout revient", async () => {
    for (const panne of [{ lecture: true }, { moteur: true }, { renvoi: true }]) {
      const { valeur, faits } = hote(panne)
      await routerAnnexe({ type: "kuaAnnexeRenvoyer", sessionID: "ses_principale", ajout }, valeur)
      expect(faits.dits).toEqual([{ type: "kuaAnnexeAjoute", ajout }])
    }
    expect(ajoutDit("fr", undefined, true)).toContain("n'est plus là")
    for (const langue of ["fr", "en"]) expect(ajoutDit(langue, undefined)).not.toMatch(/n'est plus là|is gone/)
    expect(ajoutDit("fr", undefined)).toContain("reste ici")
  })

  it("c'est dit avec le titre, en français et en anglais", () => {
    expect(ajoutDit("fr", "Le total")).toBe("Ajouté à la saisie de « Le total »")
    expect(ajoutDit("en", "Total")).toBe("Added to the box of “Total”")
  })

  it("la fenêtre « Agents » la possède sans la montrer : son brouillon sous la clé de sa copie, rien ne change", async () => {
    const possede = saisies({ possede: "ses_p" })
    await renvoyer("ses_p", ajout, possede.valeur)
    expect(possede.faits).toEqual([["agents", { ...ecrit, boite: "agent-manager:wt" }]])

    const dite = { id: "ses_p", directory: "/projet/copie" } as unknown as Session // as: seul l'identifiant sert
    const ouverte = saisies({ possede: "ses_p" })
    const neuve = vue()
    await ouvrirPrincipale(dite, dite.directory, ouverte.valeur, () => neuve.valeur)
    expect(ouverte.faits).toEqual([])
    expect(neuve.faits.at(-1)).toEqual({ type: "kuaAnnexeSeule" })
  })

  it("la fenêtre « Agents » dit ce qu'elle tient : sa copie, et si elle la montre ; rien d'une autre", () => {
    const etat = {
      getSession: (id: string) =>
        id === "ses_copie" ? { worktreeId: "wt" } : id === "ses_local" ? { worktreeId: null } : undefined,
      getWorktree: () => ({ id: "wt", path: "/projet/copie" }),
      getWorktrees: () => [],
    }
    const projet = { id: "projet", root: "/projet", peekState: () => etat }
    // as: seules ces deux recherches sont lues
    const projets = { byDirectory: () => projet, byLiveSession: () => undefined } as unknown as Parameters<typeof tenue>[0]
    const dossiers = new Map([
      ["ses_copie", "/projet/copie"],
      ["ses_local", "/projet"],
      ["ses_laterale", "/projet"],
    ])
    const dit = (id: string, affichee?: string) => tenue(projets, dossiers, id, affichee)
    expect(dit("ses_copie", "ses_copie")).toEqual({ montre: true, boite: "agent-manager:wt" })
    expect(dit("ses_copie", "ses_local")).toEqual({ montre: false, boite: "agent-manager:wt" })
    expect(dit("ses_local")).toEqual({ montre: false, boite: "agent-manager:local" })
    expect(dit("ses_laterale", "ses_laterale")).toBeUndefined()
    expect(dit("ses_inconnue")).toBeUndefined()
  })

  it("« Citer » dans une annexe reste dans sa saisie", () => {
    expect(versLaPrincipale({ ...ajout, ici: true }, sessions, "ses_a")).toBeUndefined()
    expect(source("webview-ui/src/kua/citer.ts")).toContain("ici: true")
  })

  it("un échec ou un ajout revenu pendant l'historique ou les réglages est relayé à la conversation", () => {
    const messages = [
      { type: "kuaAnnexeEchec" },
      { type: "kuaAnnexeAjoute", ajout },
      { type: "kuaAnnexeAjoute", titre: "Le total" },
    ]
    for (const message of messages) {
      const faits: string[] = []
      routeChatInput(
        message,
        "history",
        () => faits.push("montre"),
        () => faits.push("renvoie"),
      )
      expect(faits).toEqual(["montre", "renvoie"])
    }
  })

  it("« Envoyer à l'agent » porte la réponse finie, jamais une réponse en cours", () => {
    const parts = [
      { type: "text", id: "un", text: "Je regarde." },
      { type: "text", id: "deux", text: "Dans total.ts." },
    ]
    expect(texteDeLaReponse(parts, "deux")).toBe("Dans total.ts.")
    expect(texteDeLaReponse(parts, undefined)).toBeUndefined()
    expect(texteDeLaReponse(parts, "ailleurs")).toBeUndefined()
    const bouton = source("webview-ui/src/kua/annexe-envoyer.tsx")
    expect(bouton).toContain("data-kua-annexe-envoyer")
    expect(source("webview-ui/src/components/chat/TranscriptRow.tsx")).toContain("<EnvoyerALAgent")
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

  it("la conversation visée par un geste de l'éditeur est la principale de celle qui est affichée", () => {
    expect(visee({ id: "ses_a", metadata: { "kua.annexeDe": "ses_p" } })).toBe("ses_p")
    expect(visee({ id: "ses_p" })).toBe("ses_p")
    expect(visee(null)).toBeUndefined()
  })

  it("branchements : navigateur et mémoire visent la principale, quelle que soit la vue prise", () => {
    const extension = source("src/extension.ts")
    expect(extension).toContain("const sessionId = activeTabProvider()?.kuaVisee() ?? provider.kuaVisee()")
    expect(extension.match(/await target\.(show|toggle)Memory\(target\.kuaVisee\(\)\)/g)).toHaveLength(2)
    expect(extension).not.toContain("sansAnnexe")
  })

  it("les questions suivantes gardent le mode « Demander », le modèle et l'effort de la principale", () => {
    const info = sessionToWebview({
      id: "ses_a",
      title: "t",
      time: { created: 0, updated: 0 },
      metadata: { "kua.annexeDe": "ses_p" },
      agent: "ask",
      model: { providerID: "p", id: "m", variant: "high" },
    })
    const pris = { modes: {} as Record<string, string>, modeles: [] as unknown[], efforts: [] as string[] }
    createSessionRecovery({
      store: { agentSelections: {}, sessionOverrides: {}, variantSelections: {} },
      select: (id, agent) => void (pris.modes[id] = agent),
      pick: (id, agent, model) => pris.modeles.push([id, agent, model]),
      variant: (_, effort) => pris.efforts.push(effort),
      agent: () => "ask",
      names: () => new Set(["ask", "code"]),
    }).info(info, new Set(["ask", "code"]))
    expect(pris.modes).toEqual({ ses_a: "ask" })
    expect(pris.modeles).toEqual([["ses_a", "ask", { providerID: "p", modelID: "m" }]])
    expect(pris.efforts).toEqual(["high"])
    // Le mode choisi dans le composeur vide ne passe pas devant.
    expect(source("webview-ui/src/context/session.tsx")).toMatch(/!store\.agentSelections\[session\.id\] && !session\.annexeDe/)
    expect(source("webview-ui/agent-manager/AgentManagerApp.tsx")).toContain("annexeAffichee(session.sessions(), id)")
    expect(source("webview-ui/src/components/chat/PromptInput.tsx")).toContain("session.currentVariant(principale())")
  })

  it("l'historique nomme la principale, ou dit « une autre conversation » quand elle n'est pas là", () => {
    const sessions = [{ id: "ses_p", title: "Le total" }]
    const nommer = (session: { title: string }) => session.title
    expect(signeACote("fr", sessions, "ses_p", nommer)).toEqual({ texte: "à côté de : Le total", principale: "ses_p" })
    expect(signeACote("en", sessions, "ses_p", nommer).texte).toBe("beside: Le total")
    expect(signeACote("fr", sessions, "ses_partie", nommer)).toEqual({ texte: "à côté d'une autre conversation" })
  })

  it("ouvrir la conversation principale : la vue qui la montre passe devant, sinon un panneau neuf", async () => {
    const dite = { id: "ses_p", directory: "/projet/copie" } as unknown as Session // as: seul l'identifiant sert
    const montree = saisies({ panneau: "ses_p" })
    const neuve = vue()
    await ouvrirPrincipale(dite, dite.directory, montree.valeur, () => neuve.valeur)
    expect(montree.faits).toEqual(["panneau devant"])
    expect(neuve.faits).toEqual([])

    const nulle = saisies()
    await ouvrirPrincipale(dite, dite.directory, nulle.valeur, () => neuve.valeur)
    expect(neuve.faits).toEqual([
      "prete",
      ["connue", "ses_p"],
      ["ouverte", "ses_p", "/projet/copie"],
      { type: "kuaAnnexeSeule" },
    ])
  })

  it("les trois refus du moteur sont reconnus, et dits en français avec la conversation principale", () => {
    const moteur = source("../opencode/src/kua/annexe.ts")
    const debut = /messageDeRefus = \(geste: Geste\) => `(.*)\$\{REFUS\[geste\]\}`/.exec(moteur)?.[1]
    const bloc = moteur.slice(moteur.indexOf("const REFUS = {"), moteur.indexOf("export type Geste"))
    const refus = [...bloc.matchAll(/(\w+): "([^"]+)",/g)]
    expect(refus.map((un) => un[1])).toEqual(["commande", "ressource", "sousTache"])
    const phrases = refus.map(([, geste, fin]) => {
      const erreur = { name: "UnknownError", data: { message: `${debut}${fin}` } }
      expect(casErreur(erreur)).toBe("annexe")
      expect(gesteRefuse(erreur.data.message)).toBe(geste)
      const contexte = { bouton: false, cree: 0, maintenant: 0, geste: gesteRefuse(erreur.data.message) }
      expect(textesErreur("annexe", { ...contexte, langue: "en" }).phrase).toContain("main conversation")
      return textesErreur("annexe", { ...contexte, langue: "fr" }).phrase
    })
    for (const phrase of phrases) expect(phrase).toContain("conversation principale")
    expect(new Set(phrases).size).toBe(3)
    expect(casErreur({ name: "UnknownError", data: { message: "A side conversation, ailleurs" } })).toBe("autre")
    // Pas de « Réessayer », qui referait le même refus.
    expect(source("webview-ui/src/kua/carte-erreur.tsx")).toContain('cas() !== "annexe"')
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
