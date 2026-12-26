// kua_change: essais de Kua : les titres du résumé d'une conversation, traduits à l'affichage seulement.
import { describe, expect, it } from "bun:test"
import * as fs from "node:fs"
import * as path from "node:path"
import { partieAffichee, traduireResume } from "../../../webview-ui/src/kua/resume"

const TITRES = [
  "## Objective",
  "## Important Details",
  "## Work State",
  "### Completed",
  "### Active",
  "### Blocked",
  "## Next Move",
  "## Relevant Files",
]
const FRANCAIS = [
  "## Objectif",
  "## Détails importants",
  "## État du travail",
  "### Terminé",
  "### En cours",
  "### Bloqué",
  "## Prochaine étape",
  "## Fichiers utiles",
]
const partie = { id: "prt_1", type: "text", text: "## Objective\n- Active" }

describe("kua titres du résumé", () => {
  it("les huit titres passent en français, et restent en anglais sinon", () => {
    expect(traduireResume(TITRES.join("\n- un point\n"), "fr")).toBe(FRANCAIS.join("\n- un point\n"))
    expect(traduireResume(TITRES.join("\n"), "en")).toBe(TITRES.join("\n"))
  })
  it("seuls les titres changent, ni le texte ni les blocs de code", () => {
    const texte = "- Active work: Next Move\n```md\n## Active\n```\n## Objective de la suite"
    expect(traduireResume(texte, "fr")).toBe(texte)
  })
  it("seul le message de résumé est traduit, sans toucher au message gardé", () => {
    const vue = partieAffichee({ role: "assistant", summary: true }, partie, () => "fr")
    expect(vue.text).toBe("## Objectif\n- Active")
    expect(vue.id).toBe("prt_1")
    expect(partie.text).toBe("## Objective\n- Active")
    expect(partieAffichee({ role: "assistant", mode: "compaction" }, partie, () => "fr").text).toBe("## Objectif\n- Active")
    expect(partieAffichee({ role: "assistant", mode: "code" }, partie, () => "fr")).toBe(partie)
    expect(partieAffichee({ role: "user", summary: { diffs: [] } }, partie, () => "fr")).toBe(partie)
  })
  it("le fil s'en sert", () => {
    const fichier = path.resolve(import.meta.dir, "../../../webview-ui/src/components/chat/AssistantMessage.tsx")
    expect(fs.readFileSync(fichier, "utf8")).toContain("partieAffichee(")
  })
})
