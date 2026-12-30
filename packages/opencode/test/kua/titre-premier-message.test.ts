// kua_change: fichier propre à Kua (« l'historique »). Une vraie première demande nomme la conversation ; un simple mot attend.
import { beforeEach, describe, expect, test } from "bun:test"
import type { MessageV2 } from "@/session/message-v2"
import { KiloSessionTitle } from "@/kilocode/session/title"

const sessionID = "ses_titre"
// Seuls les champs lus par la règle : une conversation entière n'apprendrait rien de plus.
const demande = (text: string) =>
  [{ info: { id: "msg_1", role: "user" }, parts: [{ type: "text", text }] }] as unknown as MessageV2.WithParts[]
const nomme = (texte: string) => KiloSessionTitle.shouldGenerate({ sessionID, history: demande(texte) })

beforeEach(() => KiloSessionTitle.clearAll())

describe("kua titre premier message", () => {
  test("une courte demande nomme la conversation", () => {
    expect(nomme("Trie les factures par date")).toBe(true)
  })

  test("un salut ou un mot attend la suite", () => {
    for (const mot of ["bonjour", "ok merci", `salut${" ".repeat(40)}`]) expect(nomme(mot)).toBe(false)
  })
})
