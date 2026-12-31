// kua_change: fichier propre à Kua. Le service en ligne de l'amont est coupé : le Gestionnaire d'agents ne propose pas d'y
// envoyer une copie de travail, et le côté application n'écoute pas cette demande.
import { describe, expect, it } from "bun:test"
import * as fs from "fs"
import * as path from "path"

const paquet = path.resolve(import.meta.dir, "../../..")
/** Le code sans ses commentaires, où le retrait est expliqué. */
const code = (chemin: string) => fs.readFileSync(path.join(paquet, chemin), "utf8").replace(/\/\/.*$/gm, "")

describe("kua sans le nuage de l'amont", () => {
  it("le menu d'une copie de travail ne propose pas de continuer en ligne", () => {
    expect(code("webview-ui/agent-manager/WorktreeItem.tsx")).toContain("<Show when={props.onContinueInCloud}>")
    expect(code("webview-ui/agent-manager/ProjectSidebarBody.tsx")).not.toContain("ontinueInCloud")
  })

  it("l'application n'écoute plus cette demande", () => {
    expect(code("src/agent-manager/AgentManagerProvider.ts")).not.toContain('"agentManager.continueInCloud"')
  })
})
