// kua_change: essais de Kua. L'info-bulle du débit sous une réponse (AssistantMessage.tsx) : dans la langue du panneau,
// l'unité une seule fois. La valeur insérée la porte déjà (formatTG).
import { describe, expect, it } from "bun:test"
import { modeleKua } from "../../../webview-ui/src/kua/textes"
import { resolveTemplate } from "../../../webview-ui/src/context/language-utils"
import { formatTG } from "../../../webview-ui/src/context/session-utils"
import { dict as en } from "../../../webview-ui/src/i18n/en"
import { dict as fr } from "../../../webview-ui/src/i18n/fr"

const lue = (langue: "fr" | "en", cle: string) =>
  resolveTemplate(modeleKua(langue, cle, langue === "fr" ? fr : en, en) ?? "", { speed: formatTG(45, "en-US") })

describe("kua info-bulle du debit", () => {
  it("dit la vitesse en français, l'unité une seule fois", () => {
    expect(lue("fr", "chat.throughput.tooltip")).toBe("Vitesse moyenne sur ce tour : 45 t/s.")
  })

  it("dit la vitesse en anglais, l'unité une seule fois", () => {
    expect(lue("en", "chat.throughput.tooltip")).toBe("Average speed for this turn: 45 t/s.")
  })

  it("dit que la vitesse manque, en français", () => {
    expect(lue("fr", "chat.throughput.tooltip.missing")).toBe("Vitesse inconnue pour ce tour.")
  })

  it("dit que la vitesse manque, en anglais", () => {
    expect(lue("en", "chat.throughput.tooltip.missing")).toBe("Speed unknown for this turn.")
  })
})
