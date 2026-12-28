// kua_change: fichier propre à Kua (M12c-2, partie c). La carte d'une page d'un site inconnu : la carte réelle (fixture
// tests/fixtures/kua/carte-page-web.tsx), et ses textes.
import { describe, expect, it } from "bun:test"
import { texteKua } from "../../../webview-ui/src/kua/textes"
import { jouerCarte } from "./decor-carte"

describe("kua pages web : ecran", () => {
  it("la carte nomme le site, montre l'adresse entière, s'accepte et se refuse, en français et en anglais", async () => {
    await jouerCarte("carte-page-web", [])
  })

  it("ses textes existent dans les deux langues et disent ce que vaut l'accord", () => {
    for (const cle of ["titre", "suite", "entiere", "accepter"]) {
      expect(texteKua("fr", `kua.page.${cle}`)).toBeString()
      expect(texteKua("en", `kua.page.${cle}`)).toBeString()
    }
    expect(texteKua("fr", "kua.page.suite")).toContain("jusqu'à la fin de cette conversation")
    expect(texteKua("en", "kua.page.suite")).toContain("until the end of this conversation")
  })
})
