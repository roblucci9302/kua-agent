// kua_change: fichier propre à Kua. « Envoyer maintenant » sur un message en attente : le bouton (vraie vue d'un message,
// sous happy-dom), puis ce que l'extension demande au moteur (contrat dans packages/opencode/src/kua/envoyer-maintenant.ts).
import { afterEach, beforeEach, describe, expect, it, spyOn, type Mock } from "bun:test"
import { routerEnvoi, type Hote } from "../../../src/kua/envoyer-maintenant"
import { texteHoteKua } from "../../../src/kua/textes-hote"
import { premierEnAttente } from "../../../webview-ui/src/kua/envoyer-maintenant"
import { jouerCarte } from "./decor-carte"

const demande = { type: "kuaEnvoyerMaintenant", sessionID: "ses_1", messageID: "msg_2" }
// Rendu après chaque essai : toute la suite partage ce réseau.
let reseau: Mock<typeof fetch>
beforeEach(() => {
  reseau = spyOn(globalThis, "fetch")
})
afterEach(() => reseau.mockRestore())

function hote() {
  const dits: unknown[] = []
  const valeur: Hote = {
    serveur: () => ({ baseUrl: "http://127.0.0.1:1", password: "mot" }),
    dossier: (sessionID) => `/projet/${sessionID}`,
    dire: () => texteHoteKua("fr", "kua.envoyer.injoignable") ?? "",
    repondre: (message) => dits.push(message),
  }
  return { valeur, dits }
}

describe("kua envoyer maintenant", () => {
  it("le bouton paraît sur le premier message en attente seulement", async () => {
    await jouerCarte("envoyer-maintenant", [])
  })

  it("pas de bouton pendant un résumé demandé à la main : il ne se coupe pas, et le message part juste après", () => {
    const file = [{ turn: "msg_2" }, { turn: "msg_3" }]
    expect(premierEnAttente(file, [{ type: "compaction", auto: false }])).toBeUndefined()
    expect(premierEnAttente(file, [{ type: "compaction", auto: true }])).toBe("msg_2")
    expect(premierEnAttente(file, [{ type: "text" }])).toBe("msg_2")
  })

  it("le clic envoie la demande du message cliqué", async () => {
    await jouerCarte("envoyer-maintenant", ["clic"])
  })

  it("le moteur reçoit la demande à sa route, avec le dossier de la conversation, et un « non » ne dit rien", async () => {
    reseau.mockResolvedValue(Response.json({ envoye: false }))
    const { valeur, dits } = hote()
    expect(await routerEnvoi(demande, valeur)).toBe(true)
    const [adresse, options] = reseau.mock.calls[0]!
    expect(String(adresse)).toBe("http://127.0.0.1:1/kua/envoyer-maintenant")
    expect(JSON.parse(String(options?.body))).toEqual({ sessionID: "ses_1", messageID: "msg_2" })
    expect(new Headers(options?.headers).get("x-kilo-directory")).toBe(encodeURIComponent("/projet/ses_1"))
    expect(dits).toEqual([])
  })

  it("serveur injoignable : l'erreur est dite en français", async () => {
    reseau.mockRejectedValue(new Error("ECONNREFUSED"))
    const { valeur, dits } = hote()
    await routerEnvoi(demande, valeur)
    expect(dits).toEqual([
      {
        type: "error",
        sessionID: "ses_1",
        message: "Le moteur de Kua ne répond pas : ton message reste en attente.",
      },
    ])
  })

  it("un autre message de la vue n'est pas pris", () => {
    expect(routerEnvoi({ type: "deleteMessage", sessionID: "ses_1", messageID: "msg_2" }, hote().valeur)).toBe(false)
    expect(reseau).not.toHaveBeenCalled()
  })
})
