// kua_change: fichier propre à Kua (M6b-2) : la limite du jour. Coutures : casErreur (la marque de notre serveur,
// l'en-tête `x-kua-erreur`, jamais un texte reçu), textesErreur (date du message, instant présent, langue, fuseau),
// puis la carte réelle (tests/fixtures/kua/pannes.tsx), jouée à UTC+1. Que cet en-tête arrive bien jusqu'à l'erreur du
// message est prouvé contre la vraie passerelle : packages/opencode/test/kua/limite.test.ts.
import { describe, expect, it } from "bun:test"
import { casErreur } from "../../../webview-ui/src/kua/erreur"
import { dateDuMessage, textesErreur } from "../../../webview-ui/src/kua/phrases-erreur"
import { jouerCarte } from "./decor-carte"

const api = (data: Record<string, unknown>) => ({ name: "APIError", data })
const marque = (code: string) => ({ "x-kua-erreur": code })
const soir = Date.parse("2026-12-23T22:15:00.000Z")

function limite(cree: number | undefined, maintenant: number, langue: string, fuseau: string) {
  return textesErreur("plafond", { bouton: false, cree, maintenant, langue, fuseau })
}
/** « reprend à » dans les trois fuseaux de la fiche : UTC, +1 et -5. */
const heures = (langue: string) =>
  ["UTC", "Etc/GMT-1", "Etc/GMT+5"].map((fuseau) => limite(soir, soir, langue, fuseau).phrase)

describe("kua limite du jour", () => {
  it("reconnaît la limite à la marque de notre serveur sur un 402", () => {
    const erreur = api({ message: "x", statusCode: 402, isRetryable: false, responseHeaders: marque("kua_plafond") })
    expect(casErreur(erreur)).toBe("plafond")
  })

  it("un faux refus n'y fait pas croire : sans notre en-tête, ou sous un autre statut", () => {
    const faux = [
      api({ message: "kua_plafond", statusCode: 402, isRetryable: false }),
      api({ message: "x", statusCode: 402, responseBody: JSON.stringify({ error: { code: "kua_plafond" } }) }),
      api({ message: "x", statusCode: 402, responseHeaders: marque("kua_passager") }),
      api({ message: "x", statusCode: 400, responseHeaders: marque("kua_plafond") }),
    ]
    expect(faux.map(casErreur)).toEqual(["autre", "autre", "autre", "autre"])
  })

  it("donne en français l'heure locale de la reprise : minuit UTC", () => {
    expect(heures("fr")).toEqual([
      "L'IA reprend à 00:00. Tu peux continuer à coder.",
      "L'IA reprend à 01:00. Tu peux continuer à coder.",
      "L'IA reprend à 19:00. Tu peux continuer à coder.",
    ])
    expect(limite(soir, soir, "fr", "UTC").titre).toBe("La limite d'IA du jour est atteinte")
  })

  it("donne en anglais, et pour une langue que Kua ne parle pas, l'heure au format anglais", () => {
    for (const langue of ["en", "de"]) {
      expect(heures(langue)).toEqual([
        "AI is back at 12:00 AM. You can keep coding.",
        "AI is back at 1:00 AM. You can keep coding.",
        "AI is back at 7:00 PM. You can keep coding.",
      ])
      expect(limite(soir, soir, langue, "UTC").titre).toBe("Today's AI limit is reached")
    }
  })

  it("un message d'avant minuit relu après parle au passé, et pas une milliseconde avant", () => {
    const cree = Date.parse("2026-12-23T23:59:00.000Z")
    const minuit = Date.parse("2026-12-24T00:00:00.000Z")
    expect(limite(cree, minuit - 1, "fr", "Etc/GMT+5").phrase).toBe(
      "L'IA reprend à 19:00. Tu peux continuer à coder.",
    )
    expect(limite(cree, minuit, "fr", "Etc/GMT+5")).toEqual({
      titre: "La limite d'IA du jour était atteinte",
      phrase: "L'IA a repris.",
    })
    expect(limite(cree, minuit, "en", "Etc/GMT+5")).toEqual({
      titre: "The daily AI limit was reached",
      phrase: "AI is back.",
    })
  })

  it("un message daté de minuit pile reprend le lendemain", () => {
    const minuit = Date.parse("2026-12-24T00:00:00.000Z")
    expect(limite(minuit, minuit + 1, "fr", "UTC").titre).toBe("La limite d'IA du jour est atteinte")
  })

  it("message introuvable : minuit, heure UTC", () => {
    expect(limite(undefined, soir, "fr", "Etc/GMT+5")).toEqual({
      titre: "La limite d'IA du jour est atteinte",
      phrase: "L'IA reprend à minuit, heure UTC.",
    })
    expect(limite(undefined, soir, "en", "Etc/GMT+5").phrase).toBe("AI is back at midnight, UTC.")
  })

  it("lit la date du message : les millisecondes, sinon la date écrite, sinon rien", () => {
    const createdAt = "2026-12-23T22:15:00.000Z"
    expect(dateDuMessage({ createdAt: "2020-01-01T00:00:00.000Z", time: { created: soir } })).toBe(soir)
    expect(dateDuMessage({ createdAt })).toBe(soir)
    expect(dateDuMessage({ createdAt: "jamais" })).toBeUndefined()
    expect(dateDuMessage(undefined)).toBeUndefined()
  })

  it("carte réelle : l'heure locale du message, le jour passé, un faux refus, jamais de bouton", async () => {
    await jouerCarte("pannes", ["limite"], { TZ: "Etc/GMT-1" })
  }, 30_000)
})
