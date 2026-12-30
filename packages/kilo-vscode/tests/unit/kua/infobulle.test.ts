// kua_change: fichier propre à Kua. Un menu ouvert au démarrage ne se referme pas quand les raccourcis arrivent.
import { describe, it } from "bun:test"
import { jouerCarte } from "./decor-carte"

describe("kua infobulle", () => {
  it("un raccourci qui arrive en retard ne reconstruit pas ce que l'infobulle entoure", async () => {
    await jouerCarte("infobulle", [])
  })
})
