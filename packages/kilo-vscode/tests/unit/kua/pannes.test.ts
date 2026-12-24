// kua_change: fichier propre à Kua (M6b-2) : « très demandé », « ne répond pas » et « accès refusé ». Coutures :
// casErreur, textesErreur (avec et sans bouton, en français et en anglais), puis la carte réelle
// (tests/fixtures/kua/pannes.tsx), où Réessayer demande la reprise.
import { describe, expect, it } from "bun:test"
import { casErreur } from "../../../webview-ui/src/kua/erreur"
import { textesErreur } from "../../../webview-ui/src/kua/phrases-erreur"
import { jouerCarte } from "./decor-carte"

const api = (data: Record<string, unknown>) => ({ name: "APIError", data })
const CAS = ["sature", "panne", "cle"] as const
const phrases = (langue: string, bouton: boolean) =>
  CAS.map((cas) => textesErreur(cas, { bouton, cree: undefined, maintenant: 0, langue }).phrase)

describe("kua pannes", () => {
  it("tout 429 dit que le modèle est très demandé, réessayable ou non", () => {
    for (const isRetryable of [true, false])
      expect(casErreur(api({ message: "Too Many Requests", statusCode: 429, isRetryable }))).toBe("sature")
  })

  it("sépare l'accès refusé, la panne et le reste", () => {
    const lus = [401, 403, 500, 503, 424, 400].map((statusCode) =>
      casErreur(api({ message: "x", statusCode, isRetryable: false })),
    )
    expect(lus).toEqual(["cle", "cle", "panne", "panne", "autre", "autre"])
    expect(casErreur({ name: "ProviderAuthError", data: { providerID: "kua", message: "x" } })).toBe("cle")
  })

  it("avec un bouton, la phrase dit de réessayer", () => {
    expect(phrases("fr", true)).toEqual([
      "Kua a réessayé plusieurs fois. Ta demande est gardée : réessaie dans un moment.",
      "Kua a réessayé plusieurs fois, sans succès. Ta demande est gardée : réessaie dans un moment.",
      "Le service a refusé ta demande. Réessaie dans un instant.",
    ])
    expect(phrases("en", true)).toEqual([
      "Kua tried several times. Your request is kept: try again in a moment.",
      "Kua tried several times without success. Your request is kept: try again in a moment.",
      "The service refused your request. Try again in a moment.",
    ])
  })

  it("sans bouton, aucune phrase ne dit de réessayer", () => {
    expect(phrases("fr", false)).toEqual([
      "Trop de demandes arrivent en même temps. Choisis un autre modèle ou renvoie ta demande plus tard.",
      "Kua n'a pas eu de réponse du modèle. Choisis un autre modèle ou renvoie ta demande.",
      "Le service a refusé ta demande. Choisis un autre modèle ou renvoie-la.",
    ])
    expect(phrases("en", false)).toEqual([
      "Too many requests are coming in at once. Pick another model or send your request again later.",
      "Kua got no answer from the model. Pick another model or send your request again.",
      "The service refused your request. Pick another model or send it again.",
    ])
  })

  it("carte réelle : Réessayer reprend la demande quand c'est permis, et seulement alors", async () => {
    await jouerCarte("pannes", ["pannes"])
  }, 30_000)
})
