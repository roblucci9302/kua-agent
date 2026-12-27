// kua_change: essais de Kua : la règle qui a permis une action, dite en une phrase simple.
import { describe, expect, it } from "bun:test"
import * as fs from "node:fs"
import * as path from "node:path"
import { resolveToolApproval } from "../../../../kilo-ui/src/components/tool-approval"
import { cleRegle } from "../../../webview-ui/src/kua/regle"
import { texteKua } from "../../../webview-ui/src/kua/textes"

const dire = (langue: string, permission: string, pattern: string) =>
  texteKua(langue, cleRegle({ permission, pattern }))?.replace("{{permission}}", permission).replace("{{pattern}}", pattern)

const CONNUES = ["edit", "bash", "read", "glob", "grep", "list", "webfetch", "websearch", "task", "external_directory"]

describe("kua règle d'un accord", () => {
  it("motif « * » : une phrase simple par action connue", () => {
    expect(dire("fr", "edit", "*")).toBe("(règle : toute modification de fichier)")
    expect(dire("en", "edit", "*")).toBe("(rule: any file edit)")
    expect(dire("fr", "bash", "*")).toBe("(règle : toute commande)")
    expect(dire("fr", "read", "*")).toBe("(règle : toute lecture de fichier)")
    for (const action of CONNUES) {
      for (const langue of ["fr", "en"]) {
        expect(dire(langue, action, "*")).toBeString()
        expect(dire(langue, action, "*")).not.toContain("*")
      }
    }
  })
  it("un autre motif reste visible, tel quel", () => {
    expect(dire("fr", "bash", "git *")).toBe("(règle : commandes « git * »)")
    for (const action of CONNUES) {
      expect(dire("fr", action, "src/*")).toContain("« src/* »")
      expect(dire("en", action, "src/*")).toContain("“src/*”")
    }
  })
  it("une action inconnue ou toutes les actions restent exactes", () => {
    expect(dire("fr", "mcp_x", "*")).toBe("(règle « mcp_x », sans restriction)")
    expect(dire("fr", "mcp_x", "a")).toBe("(règle « mcp_x » limitée à « a »)")
    expect(dire("fr", "*", "src/*")).toBe("(règle : toute action sur « src/* »)")
    expect(dire("fr", "constructor", "*")).toBe("(règle « constructor », sans restriction)")
  })
  it("une commande partie sans carte dans la protection : la vraie raison, et aucune règle", () => {
    for (const [langue, source] of [
      ["fr", "parce que la protection de Kua l'entoure"],
      ["en", "because Kua's protection surrounds it"],
    ] as const) {
      const vue = resolveToolApproval({ approval: { source: "protection" } }, (cle) => texteKua(langue, cle) ?? cle)
      expect([vue?.source, vue?.rule]).toEqual([source, undefined])
    }
  })
  it("le panneau s'en sert", () => {
    const fichier = path.resolve(import.meta.dir, "../../../webview-ui/src/context/language.tsx")
    expect(fs.readFileSync(fichier, "utf8")).toContain("cleRegle(")
  })
})
