// kua_change: essais de Kua. « Créer une demande de fusion » depuis une copie de travail, et ses textes. Coutures :
// `consigneDemande`, `handleBaseUpdate` (avec DEMANDE_FUSION), `peutCreerDemande`, `modeleKua`.
import { afterEach, beforeEach, describe, expect, it } from "bun:test"
import { execFileSync } from "node:child_process"
import fs from "node:fs"
import { tmpdir } from "node:os"
import path from "node:path"
import { createKiloClient } from "@kilocode/sdk/v2/client"
import { handleBaseUpdate } from "../../../src/agent-manager/base-update"
import { ProjectContext } from "../../../src/agent-manager/project/context"
import { STATE_GATED } from "../../../src/agent-manager/project/state-gate"
import { consigneDemande, DEMANDE_FUSION, titreDemandeFusion } from "../../../src/kua/demande-fusion"
import { dict as appEn } from "../../../webview-ui/src/i18n/en"
import { dict as gestionnaireEn } from "../../../webview-ui/agent-manager/i18n/en"
import { dict as gestionnaireFr } from "../../../webview-ui/agent-manager/i18n/fr"
import { peutCreerDemande } from "../../../webview-ui/src/kua/demande-fusion"
import { modeleKua } from "../../../webview-ui/src/kua/textes"

const racine = path.resolve(import.meta.dir, "../../..")
const source = (chemin: string) => fs.readFileSync(path.join(racine, chemin), "utf8")
const git = (cwd: string, ...args: string[]) => execFileSync("git", args, { cwd, windowsHide: true })

// eslint: le faux module `vscode` des essais (tests/setup/vscode-mock.ts).
const vscode = require("vscode") as { env: { language: string }; workspace: { getConfiguration: unknown } }
const avant = { langue: vscode.env.language, lire: vscode.workspace.getConfiguration }

const copie = { id: "w", branch: "feature", path: "/copie", parentBranch: "release", createdAt: "" }

describe("kua demande de fusion : la consigne", () => {
  it("vise la base et le serveur enregistrés, sans laisser un nom s'échapper", () => {
    const texte = consigneDemande({ ...copie, parentBranch: 'a"\nmerge', remote: "amont" })
    expect(texte).toContain(JSON.stringify('a"\nmerge'))
    expect(texte).not.toContain('a"\nmerge')
    expect(texte).toContain('recorded remote "amont"')
    expect(consigneDemande(copie)).toContain("Do not guess")
  })

  it("ouverte depuis une branche existante, elle ne vise pas sa propre branche", () => {
    const texte = consigneDemande({ ...copie, parentBranch: copie.branch, remote: "origin" })
    expect(texte).not.toContain(`--base set to exactly ${JSON.stringify(copie.branch)}`)
    expect(texte).toContain("default branch of the repository that receives the pull request")
    expect(titreDemandeFusion({ ...copie, parentBranch: copie.branch })).not.toContain(copie.branch)
  })

  it("depuis la copie d'un projet tiers, pousse chez soi et propose au projet d'origine", () => {
    const texte = consigneDemande({ ...copie, remote: "origin" })
    for (const regle of ["fork", "--repo", "--head", "<fork owner>:<branch>", "ask me which repository"]) expect(texte).toContain(regle)
  })

  it("ne force jamais, ne crée rien en double, ne touche à aucun jeton, ne fusionne pas", () => {
    const texte = consigneDemande(copie)
    for (const regle of [
      "Never force-push",
      "do not create another",
      "Never ask for, read, or print a token",
      "Never commit a secret",
      "ask me before including",
      "pull request template",
      "--body-file",
      "--base",
      "Do not merge",
      "Keep normal tool permissions",
    ])
      expect(texte).toContain(regle)
  })
})

describe("kua demande de fusion : l'envoi", () => {
  let dossier: string
  let ctx: ProjectContext
  let wt: ReturnType<ReturnType<ProjectContext["stateManager"]>["addWorktree"]>
  const serveurs: Array<{ stop(force: boolean): void }> = []

  beforeEach(() => {
    vscode.env.language = "fr"
    vscode.workspace.getConfiguration = () => ({ get: (_nom: string, defaut?: unknown) => defaut })
    dossier = fs.realpathSync(fs.mkdtempSync(path.join(tmpdir(), "kua-fusion-")))
    git(dossier, "init", "-q", "-b", "release")
    fs.mkdirSync(path.join(dossier, ".kilo"))
    ctx = new ProjectContext("owner", dossier, true, { log: () => undefined })
    wt = ctx.stateManager().addWorktree({ branch: "feature", path: dossier, parentBranch: "release" })
  })

  afterEach(async () => {
    for (const serveur of serveurs.splice(0)) serveur.stop(true)
    await ctx.stateManager().flush()
    fs.rmSync(dossier, { recursive: true, force: true })
    vscode.env.language = avant.langue
    vscode.workspace.getConfiguration = avant.lire
  })

  function decor(panne?: string) {
    const envois: Array<{ path: string; body: unknown }> = []
    const dits: string[] = []
    const serveur = Bun.serve({
      port: 0,
      async fetch(request) {
        const url = new URL(request.url)
        if (url.pathname === panne) return Response.json({ message: "disque plein" }, { status: 500 })
        if (url.pathname === "/session/status" || url.pathname === "/mcp") return Response.json({})
        if (url.pathname === "/permission" || url.pathname === "/question") return Response.json([])
        if (url.pathname.endsWith("/prompt_async")) {
          envois.push({ path: url.pathname, body: await request.json() })
          return new Response(null, { status: 204 })
        }
        return Response.json({ id: "ses_neuve", title: "t", directory: dossier, time: { created: 1, updated: 1 } })
      },
    })
    serveurs.push(serveur)
    const client = createKiloClient({ baseUrl: serveur.url.href })
    const host: Parameters<typeof handleBaseUpdate>[2] = {
      client: () => client,
      metadata: async () => ({}),
      notify: (dit) => dits.push(dit),
      register: () => undefined,
      push: () => undefined,
      log: () => undefined,
      sessions: {
        register: () => undefined,
        setSessionDirectory: () => undefined,
        registerSessionRoute: () => undefined,
        clearDirectory: () => undefined,
        directories: () => undefined,
        abort: async () => undefined,
        forget: () => undefined,
      },
    }
    const envoyer = (extra: Record<string, unknown> = {}) =>
      handleBaseUpdate(
        { projectId: ctx.id, worktreeId: wt.id, ...extra },
        ctx,
        host,
        false,
        DEMANDE_FUSION,
      )
    return { envois, dits, envoyer }
  }

  it("confie la consigne à la conversation choisie, avec son modèle et un titre en français", async () => {
    const api = decor()
    ctx.stateManager().addSession("ses_autre", wt.id)
    ctx.stateManager().addSession("ses_visee", wt.id)
    const model = { providerID: "essai", modelID: "m" }
    await api.envoyer({ sessionId: "ses_visee", model, agent: "code" })
    expect(api.dits).toEqual([])
    expect(api.envois.map((envoi) => envoi.path)).toEqual(["/session/ses_visee/prompt_async"])
    const corps = JSON.stringify(api.envois[0]!.body)
    expect(api.envois[0]!.body).toMatchObject({ model, agent: "code" })
    expect(corps).toContain("Create a pull request for the current branch")
    expect(corps).toContain("Demande de fusion vers release")
  })

  it("ouvre une conversation si la copie n'en a pas", async () => {
    const api = decor()
    await api.envoyer()
    expect(api.envois.map((envoi) => envoi.path)).toEqual(["/session/ses_neuve/prompt_async"])
    expect(ctx.stateManager().getSession("ses_neuve")?.worktreeId).toBe(wt.id)
  })

  it("dit les refus en français, en parlant de la demande et non de la mise à jour", async () => {
    const absente = decor()
    await absente.envoyer({ worktreeId: "absente" })
    expect(absente.dits).toEqual([
      "Choisis une copie de travail disponible, gérée ici, pour créer sa demande de fusion.",
    ])
    const panne = decor("/session/status")
    await panne.envoyer()
    expect(panne.dits[0]).toStartWith("La demande de fusion n'a pas pu être lancée : ")
    expect(panne.envois).toEqual([])
  })

  it("attend le chargement du projet et passe par le même chemin que la mise à jour", () => {
    expect(STATE_GATED.has("agentManager.createPR")).toBe(true)
    expect(source("src/agent-manager/AgentManagerProvider.ts")).toContain(
      'm.type === "agentManager.createPR") return handleBaseUpdate(m, ctx, this.lifecycleHost, false, DEMANDE_FUSION)',
    )
  })
})

describe("kua demande de fusion : le menu", () => {
  const demander = () => undefined
  // as : seul l'état de la demande est lu.
  const demande = (state: string) => ({ state }) as unknown as NonNullable<Parameters<typeof peutCreerDemande>[0]["pr"]>

  it("propose de créer la demande à une copie qui n'en a pas", () => {
    expect(peutCreerDemande({ onCreatePR: demander })).toBe(true)
  })

  it("la propose à nouveau quand la demande est fusionnée ou fermée : le travail peut continuer", () => {
    for (const etat of ["merged", "closed"]) expect(peutCreerDemande({ onCreatePR: demander, pr: demande(etat) }), etat).toBe(true)
  })

  it("ne la propose ni à une copie qui en a une ouverte, ni à une copie disparue", () => {
    for (const etat of ["open", "draft"]) expect(peutCreerDemande({ onCreatePR: demander, pr: demande(etat) }), etat).toBe(false)
    expect(peutCreerDemande({ onCreatePR: demander, stale: true })).toBe(false)
    expect(peutCreerDemande({})).toBe(false)
  })

  it("est dans le menu de la copie, relié à l'envoi", () => {
    const ligne = source("webview-ui/agent-manager/WorktreeItem.tsx")
    expect(ligne).toContain("<Show when={peutCreerDemande(props)}>")
    expect(ligne).toContain('t("kua.fusion.creer")')
    const barre = source("webview-ui/agent-manager/ProjectSidebarBody.tsx")
    expect(barre).toContain('useBaseUpdate(undefined, "agentManager.createPR")')
    expect(barre).toContain("onCreatePR={")
  })
})

// Comme context/language.tsx : la base anglaise, puis le dictionnaire de la langue.
const anglais: Record<string, string> = { ...appEn, ...gestionnaireEn }
const francais: Record<string, string> = { ...appEn, ...gestionnaireFr }
const fr = (cle: string) => modeleKua("fr", cle, francais, anglais)
const en = (cle: string) => modeleKua("en", cle, anglais, anglais)
// Identiques dans les deux langues : un paramètre seul, un séparateur, un mot français.
const PAREILS = new Set([
  "agentManager.pr.merge.button",
  "agentManager.pr.checks.separator",
  "agentManager.pr.conversation.title",
])
const DE_FUSION = Object.keys(gestionnaireEn).filter(
  (cle) =>
    cle.startsWith("agentManager.pr.") ||
    /pull request|\bPRs?\b/i.test((gestionnaireEn as Record<string, string>)[cle]!),
)
const KUA = [
  "creer",
  "numero",
  "etat.open",
  "etat.draft",
  "etat.merged",
  "etat.closed",
  "revue",
  "revue.approved",
  "revue.changes_requested",
  "revue.commented",
  "revue.pending",
  "revue.attendue",
  "verifications",
  "verifications.reussies",
  "branche",
  "situation",
  "relecteurs",
  "navigateur",
  "fermer",
  "copier",
].map((nom) => `kua.fusion.${nom}`)

describe("kua demande de fusion : les textes", () => {
  it("ne laisse aucun texte de demande de fusion en anglais, ni « pull request », ni « PR », ni « Kilo »", () => {
    expect(DE_FUSION.length).toBeGreaterThan(150)
    const fautifs = DE_FUSION.filter((cle) => {
      const texte = fr(cle)!
      // Pas `\b` : il verrait « PR » dans « prête » ou « prévisualiser ».
      if (/pull request|(?<!\p{L})PRs?(?!\p{L})|Kilo/iu.test(texte)) return true
      return !PAREILS.has(cle) && texte === en(cle)
    })
    expect(fautifs).toEqual([])
  })

  it("dit « demande de fusion » et « vérifications »", () => {
    expect(fr("agentManager.pr.summary.title")).toBe("Résumé de la demande de fusion")
    expect(fr("agentManager.pr.summary.checksPassing")).toBe("Toutes les vérifications sont réussies")
    expect(fr("agentManager.pr.summary.approved")).toBe("Approuvée")
    expect(fr("kua.un.agentManager.pr.timeline.commits")).toContain("1 commit")
    expect(fr("kua.fusion.creer")).toBe("Créer une demande de fusion")
    expect(en("kua.fusion.creer")).toBe("Create pull request")
  })

  it("donne les textes écrits en dur dans les deux langues", () => {
    for (const cle of KUA) {
      expect(fr(cle), cle).toBeString()
      expect(en(cle), cle).toBeString()
    }
  })

  it("n'écrit plus d'anglais en dur dans les écrans de la demande", () => {
    const ecrans = {
      "WorktreeItem.tsx": [">Review<", ">Checks<", "} passed", '"Draft"', '"Approved"', '"Changes Requested"'],
      "pr/PROverview.tsx": [">Branch<", ">Status<", '"Draft"', '"Merged"'],
      "pr/PRReviewers.tsx": ['"Approved"', '"Awaiting"', 'title="Reviewers"'],
      "pr/PRConversation.tsx": ['"Approved"', '"Commented"'],
      "pr/PRPanel.tsx": ['"Open in browser"', '"Close PR panel"'],
      "pr/CopyButton.tsx": ['"Copy"'],
    }
    for (const [fichier, textes] of Object.entries(ecrans)) {
      const code = source(`webview-ui/agent-manager/${fichier}`)
      for (const texte of textes) expect(code, `${fichier} ${texte}`).not.toContain(texte)
    }
  })
})
