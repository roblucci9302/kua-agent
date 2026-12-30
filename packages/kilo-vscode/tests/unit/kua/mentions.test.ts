// kua_change: fichier propre à Kua. La liste ouverte par « @ » parle la langue choisie, et se cherche avec ses mots.
import { describe, expect, test } from "bun:test"
import { buildMentionResults, isMentionEntry } from "../../../webview-ui/src/hooks/file-mention-utils"
import { texteMention } from "../../../webview-ui/src/kua/mentions"

const entrees = buildMentionResults("", []).filter(isMentionEntry)

describe("kua mentions", () => {
  test("chaque entrée de la liste a un nom et un détail en français, et garde l'anglais ailleurs", () => {
    expect(entrees.length).toBeGreaterThan(3)
    for (const { type } of entrees) {
      if (type === "worktrees") continue // Traduite par ailleurs (`prompt.worktrees.*`).
      const [fr, en] = [texteMention(type, "fr"), texteMention(type, "en")]
      expect([type, fr?.detail === en?.detail, !!fr?.nom, !!en?.nom]).toEqual([type, false, true, true])
    }
    expect(texteMention("git-changes", "fr")?.nom).toBe("Changements git")
  })

  test("un mot français trouve l'entrée, un mot sans rapport ne la fait pas paraître", () => {
    const trouve = (mot: string) => buildMentionResults(mot, []).map((item) => item.type)
    expect(trouve("changements")[0]).toBe("git-changes")
    expect(trouve("conversations")[0]).toBe("past-chats")
    expect(trouve("modèle")[0]).toBe("model")
    expect(trouve("parcourir")[0]).toBe("file-picker")
    expect(trouve("girafe")).toEqual(["file-picker"])
  })
})
