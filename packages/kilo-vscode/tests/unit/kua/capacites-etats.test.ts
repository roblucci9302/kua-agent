// kua_change: essais de Kua (capacités face à Cursor, corrections) : l'état d'un résumé, la jauge après lui, les comptes
// à la française, les états des commandes en arrière-plan et les lignes du tableau des sous-agents.
import { describe, expect, it } from "bun:test"
import { rangeesArriere, valeurArriere } from "../../../webview-ui/src/kua/arriere"
import { attendDemande, etatResume } from "../../../webview-ui/src/kua/compactage"
import { compteKua } from "../../../webview-ui/src/kua/compte"
import { ligneTableau } from "../../../webview-ui/src/kua/tableau"
import { texteKua } from "../../../webview-ui/src/kua/textes"

const demande = { id: "u1", role: "user" }
const resume = (suite: object) => ({ id: "a1", role: "assistant", parentID: "u1", summary: true, mode: "compaction", ...suite })
const jetons = { input: 10, output: 2 }

describe("kua état d'un résumé", () => {
  it("en cours tant que le résumé s'écrit, et avant qu'il commence", () => {
    expect(etatResume([demande], "u1", true)).toBe("encours")
    expect(etatResume([demande], "u1", false)).toBe("encours")
    expect(etatResume([demande, resume({})], "u1", true)).toBe("encours")
  })
  it("fait quand le résumé est fini sans erreur", () => {
    expect(etatResume([demande, resume({ finish: "stop", time: { created: 1, completed: 2 } })], "u1", false)).toBe("faite")
  })
  it("en échec quand le modèle le refuse", () => {
    const refuse = resume({ error: { name: "APIError" }, time: { created: 1, completed: 2 } })
    expect(etatResume([demande, refuse], "u1", false)).toBe("echec")
  })
  it("en échec quand il est arrêté, avec ou sans trace", () => {
    expect(etatResume([demande, resume({ error: { name: "MessageAbortedError" }, finish: "stop" })], "u1", false)).toBe("echec")
    expect(etatResume([demande, resume({})], "u1", false)).toBe("echec")
    expect(etatResume([demande, { id: "u2", role: "user" }], "u1", false)).toBe("echec")
  })
})

describe("kua jauge après un résumé", () => {
  const fait = resume({ finish: "stop", tokens: jetons })
  it("attend la prochaine demande : la taille connue est celle d'avant le résumé", () => {
    expect(attendDemande([demande, fait])).toBe(true)
  })
  it("se remet à compter dès la réponse suivante, et ignore un résumé raté", () => {
    expect(attendDemande([demande, fait, { id: "a2", role: "assistant", tokens: jetons }])).toBe(false)
    expect(attendDemande([demande, resume({ error: { name: "APIError" }, tokens: jetons })])).toBe(false)
    expect(attendDemande([])).toBe(false)
  })
})

describe("kua textes à l'écran", () => {
  it("les comptes s'écrivent à la française", () => {
    expect(compteKua(74_900, "fr")).toBe("74,9\u00a0k")
    expect(compteKua(1_200_000, "fr")).toBe("1,2\u00a0M")
    expect(compteKua(950, "fr")).toBe("950")
    expect(compteKua(74_900, "en")).toBe("74.9K")
  })
  it("les états d'une commande en arrière-plan sont traduits, sa durée de vie n'est pas montrée", () => {
    for (const etat of ["starting", "running", "ready", "exited", "failed", "stopping", "stopped"]) {
      expect(valeurArriere("fr", "Status", etat)).not.toBe(etat)
      expect(valeurArriere("en", "Status", etat)).toBe(etat)
    }
    expect(valeurArriere("fr", "Status", "stopped")).toBe("arrêtée")
    expect(valeurArriere("fr", "Command", "running")).toBe("running")
    expect(rangeesArriere([["lifetime", "session"], ["PID", "12"]])).toEqual([["PID", "12"]])
  })
  it("le tableau des sous-agents se lit en français", () => {
    expect(ligneTableau("fr", "board_read", {})).toEqual({ titre: "Lire les messages des agents", sous: "" })
    expect(ligneTableau("fr", "board_post", { type: "ASK", to: "ALL" })).toEqual({ titre: "Écrire aux agents", sous: "question à tous" })
    expect(ligneTableau("fr", "board_post", { type: "INFO", to: "main" })?.sous).toBe("information à l'agent principal")
    expect(ligneTableau("fr", "bash", {})).toBeUndefined()
  })
  it("le titre d'une commande et l'échec d'un diagramme n'ont pas de mots du moteur", () => {
    expect(texteKua("fr", "ui.tool.shell")).toBe("Commande")
    expect(texteKua("fr", "ui.mermaid.renderError")).not.toMatch(/Mermaid|\{\{message\}\}/)
    expect(texteKua("en", "ui.mermaid.renderError")).not.toMatch(/Mermaid|\{\{message\}\}/)
    expect(texteKua("fr", "kua.compactage.encours")).toBe("Résumé de la conversation en cours")
    expect(texteKua("fr", "kua.compactage.faite")).toBe("Conversation compactée")
    expect(texteKua("fr", "kua.compactage.echec")).toBe("La conversation n'a pas pu être résumée")
  })
})
