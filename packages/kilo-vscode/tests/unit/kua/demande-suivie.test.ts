// kua_change: une demande de fusion dont la branche porte un autre nom que la copie de travail (branche renommée, poussée sous un
// autre nom) se trouve par son commit tant qu'elle est ouverte ; fusionnée, plus par rien d'autre que son adresse. Sans cette
// relecture, l'écran disait « ouverte » pour toujours et offrait encore de fusionner (vu à l'écran le 31/12/2026).
import { afterEach, describe, expect, it } from "bun:test"
import { PRStatusBridge } from "../../../src/agent-manager/pr-status-bridge"
import type { AgentManagerOutMessage, PRStatus } from "../../../src/agent-manager/types"
import type { Worktree } from "../../../src/agent-manager/WorktreeStateManager"

const TETE = "a".repeat(40)
const URL = "https://github.com/exemple/projet/pull/7"
const rendre = (valeur: unknown) => ({ stdout: JSON.stringify(valeur), stderr: "" })

type Interne = {
  fetchOne: (id: string) => Promise<void>
  prCache: Map<string, unknown>
  gh: (args: string[]) => Promise<{ stdout: string; stderr: string }>
  shell: (commande: string, args: string[]) => Promise<{ stdout: string; stderr: string }>
}

const ponts: PRStatusBridge[] = []
afterEach(() => ponts.splice(0).forEach((pont) => pont.poller.stop()))

function monter() {
  const copie = { id: "copie", branch: "nouveau-nom", path: process.cwd() } as Worktree // as : seuls champs lus par le suivi
  const recus: (PRStatus | null)[] = []
  const demandees: string[] = []
  const github = { etat: "OPEN", parAdresse: true, parBranche: false, teteIci: true }
  const pont = PRStatusBridge.create({
    getWorktrees: () => [copie],
    getWorkspaceRoot: () => process.cwd(),
    postToWebview: (message: AgentManagerOutMessage) => {
      if (message.type === "agentManager.prStatus") recus.push(message.pr)
    },
    updateWorktreePR: () => undefined,
    hasPersistedPR: () => false,
    openExternal: () => undefined,
    log: () => undefined,
  })
  ponts.push(pont)
  const interne = pont.poller as unknown as Interne // as : le suivi garde ses commandes privées
  interne.shell = async (_commande, args) => {
    if (args[0] === "merge-base" && !github.teteIci) throw new Error("commit inconnu")
    return { stdout: args[0] === "rev-parse" ? TETE : "", stderr: "" }
  }
  interne.gh = async ([groupe, action, cible]) => {
    const demande = { number: 7, title: "Essai", url: URL, state: github.etat, headRefName: "ancien-nom", headRefOid: TETE, reviews: [], reviewRequests: [], statusCheckRollup: [] }
    if (groupe === "repo") return rendre({ owner: { login: "exemple" }, name: "projet" })
    if (groupe !== "pr") throw new Error("sans réponse")
    if (action === "list") return rendre(github.etat === "OPEN" ? [demande] : [])
    if (cible) demandees.push(cible)
    if ((cible === URL && github.parAdresse) || github.parBranche) return rendre(demande)
    throw new Error("no pull requests found for branch")
  }
  const suivre = async () => {
    interne.prCache.clear()
    await interne.fetchOne(copie.id)
  }
  return { copie, recus, demandees, github, suivre }
}

describe("kua demande suivie", () => {
  it("fusionnée sous un autre nom de branche, elle passe à « fusionnée »", async () => {
    const { recus, github, suivre } = monter()
    await suivre()
    expect(recus.map((pr) => pr?.state)).toEqual(["open"])
    github.etat = "MERGED"
    await suivre()
    expect(recus.map((pr) => pr?.state)).toEqual(["open", "merged"])
  })

  it.each([false, true])("fusionnée avec un commit que ce Mac n'a pas, elle passe à « fusionnée » (trouvée par sa branche : %s)", async (parBranche) => {
    const { recus, github, suivre } = monter()
    await suivre()
    // Branche mise à jour chez GitHub, ou commit poussé d'un autre ordinateur, juste avant la fusion.
    Object.assign(github, { etat: "MERGED", teteIci: false, parBranche })
    await suivre()
    expect(recus.map((pr) => pr?.state)).toEqual(["open", "merged"])
  })

  it("une demande jamais vue ici, et qui n'est pas de cette branche, ne paraît pas", async () => {
    const { recus, github, suivre } = monter()
    Object.assign(github, { etat: "MERGED", teteIci: false, parBranche: true })
    await suivre()
    expect(recus).toEqual([null])
  })

  it("introuvable même par son adresse, elle garde le dernier état connu", async () => {
    const { recus, github, suivre } = monter()
    await suivre()
    Object.assign(github, { etat: "MERGED", parAdresse: false })
    await suivre()
    expect(recus.map((pr) => pr?.state)).toEqual(["open"])
  })

  it("la copie passée sur une autre branche ne la reprend pas", async () => {
    const { copie, recus, demandees, github, suivre } = monter()
    await suivre()
    github.etat = "MERGED"
    copie.branch = "autre-travail"
    await suivre()
    expect(recus.at(-1)).toBeNull()
    expect(demandees).not.toContain(URL)
  })
})
