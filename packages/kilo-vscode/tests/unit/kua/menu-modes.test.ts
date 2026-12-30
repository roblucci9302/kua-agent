// kua_change: fichier propre à Kua. Le menu des modes ouvert au démarrage ne se referme pas quand les raccourcis arrivent.
import { describe, it } from "bun:test"
import { jouerCarte } from "./decor-carte"

describe("kua menu des modes", () => {
  it("un raccourci qui arrive en retard ne referme pas le menu déjà ouvert", async () => {
    await jouerCarte("menu-modes", [])
  })

  it("les modes fournis se décrivent en français, celui du projet garde sa phrase", async () => {
    await jouerCarte("menu-modes", ["textes"])
  })
})
