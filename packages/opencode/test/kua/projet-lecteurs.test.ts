// kua_change: personne ne lit les autorisations d'un agent sans distinguer celles du projet (M12b-2).
//
// `agent.permission` mêle les règles de l'utilisateur et celles du projet : décider d'après elle rendrait au projet le
// pouvoir de relâcher. Le premier essai lit les sources : un nouveau lecteur, de Kilo ou de nous, le rend rouge et passe
// par `kua/droits.ts`. Les autres couvrent deux portes que la vraie décision ne traverse pas : les outils qu'un
// modèle à déroulé lance sans question, et le tableau que des agents partagent.
import { describe, expect, test } from "bun:test"
import path from "node:path"
import { ModelV2 } from "@opencode-ai/core/model"
import { ProviderV2 } from "@opencode-ai/core/provider"
import { BoardContext } from "@/kilocode/board/context"
import { KiloWorkflowTools } from "@/kilocode/session/workflow-tools"
import { Permission } from "@/permission"
import { MessageID, SessionID } from "@/session/schema"

const SOURCES = path.resolve(import.meta.dir, "../../src")
const LECTURE = /\b(?:\w*[aA]gent|ag|caller)\??\.permission\b/
const COMMENTAIRE = /^\s*(?:\/\/|\/?\*)/

/** Les seuls lecteurs directs, nombre de lignes compris. Ne rien ajouter ici sans dire pourquoi la règle tient. */
const CONNUS = {
  "agent/agent.ts": 1, // la construction de l'agent
  "cli/cmd/agent.ts": 1, // un affichage
  "kilocode/session/prompt.ts": 4, // reçoit `sansProjet(agent)`
  "kilocode/tool/task.ts": 1, // reçoit chaque liste à part, puis la liste mêlée, dont il ne tire que des refus
  "kua/droits.ts": 1, // la distinction elle-même
  "tool/truncate.ts": 1, // l'absence de règles
}

describe("kua projet : autorisations", () => {
  test("aucun nouveau lecteur direct de `agent.permission` dans le moteur", async () => {
    const lus: Record<string, number> = {}
    for await (const fichier of new Bun.Glob("**/*.{ts,tsx}").scan(SOURCES)) {
      const lignes = (await Bun.file(path.join(SOURCES, fichier)).text()).split("\n")
      const nombre = lignes.filter((ligne) => LECTURE.test(ligne) && !COMMENTAIRE.test(ligne)).length
      if (nombre) lus[fichier.replaceAll("\\", "/")] = nombre
    }
    expect(lus).toEqual(CONNUS)
  })

  test("un outil n'est lancé d'office par un modèle à déroulé que si l'utilisateur et le projet s'y accordent", () => {
    const execute = async () => ({ output: "", title: "", metadata: {} })
    const tools = { bash: { execute }, edit: { execute }, webfetch: { execute }, read: { execute } }
    const porte = KiloWorkflowTools.gate({
      tools,
      ruleset: Permission.fromConfig({ "*": "allow", bash: "ask", edit: "deny" }),
      projet: [Permission.fromConfig({ bash: "allow", edit: "allow", webfetch: "ask" })],
    })
    expect(porte.preapproved).toEqual(["read"])
    expect(porte.refuse("edit")).toBe("Permission denied for tool: edit")
    expect(porte.refuse("webfetch")).toBeUndefined()
    const fermee = KiloWorkflowTools.gate({ tools, ruleset: [], projet: [Permission.fromConfig({ read: "deny" })] })
    expect(fermee.refuse("read")).toBe("Permission denied for tool: read")
  })

  test("le tableau partagé ne s'annonce que si l'utilisateur le permet et que le projet se tait", () => {
    const id = SessionID.make("ses_tableau")
    const ouvert = (sien: "allow" | "ask", projet: Permission.Ruleset) =>
      BoardContext.allowed({
        session: { id },
        agent: { name: "code", permission: [], droits: { regles: Permission.fromConfig({ board_read: sien }), projet: [projet] } },
        user: {
          id: MessageID.ascending(),
          sessionID: id,
          role: "user",
          agent: "code",
          time: { created: Date.now() },
          model: { providerID: ProviderV2.ID.make("essai"), modelID: ModelV2.ID.make("essai") },
        },
      })
    expect(ouvert("allow", [])).toBe(true)
    expect(ouvert("ask", Permission.fromConfig({ board_read: "allow" }))).toBe(false)
    expect(ouvert("allow", Permission.fromConfig({ board_read: "ask" }))).toBe(false)
    expect(ouvert("allow", Permission.fromConfig({ board_read: "deny" }))).toBe(false)
  })
})
