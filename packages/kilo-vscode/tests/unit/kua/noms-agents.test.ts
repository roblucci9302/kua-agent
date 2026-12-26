// kua_change: essais de Kua : le type d'un sous-agent sur sa carte, dit dans la langue de Kua.
import { describe, expect, it } from "bun:test"
import * as fs from "node:fs"
import * as path from "node:path"
import { titreAgent } from "../../../webview-ui/src/kua/agent"

const agents = [
  { name: "general", native: true },
  { name: "code", native: true },
  { name: "explore", native: true },
  { name: "relecteur", native: false },
]

describe("kua carte d'un sous-agent", () => {
  it("les agents fournis par Kua qui ont un nom le portent", () => {
    expect(titreAgent("fr", agents, "general")).toBe("Agent général")
    expect(titreAgent("en", agents, "general")).toBe("General agent")
    expect(titreAgent("fr", agents, "code")).toBe("Agent")
  })
  it("les autres agents gardent leur nom tel quel", () => {
    expect(titreAgent("fr", agents, "explore")).toBeUndefined()
    expect(titreAgent("fr", agents, "relecteur")).toBeUndefined()
    expect(titreAgent("fr", [{ name: "general", native: false }], "general")).toBeUndefined()
    expect(titreAgent("fr", [], "general")).toBeUndefined()
  })
  it("la carte du fil s'en sert", () => {
    const fichier = path.resolve(import.meta.dir, "../../../webview-ui/src/components/chat/TaskToolExpanded.tsx")
    expect(fs.readFileSync(fichier, "utf8")).toContain("titreAgent(")
  })
})
