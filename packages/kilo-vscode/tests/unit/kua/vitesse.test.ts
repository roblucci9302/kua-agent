// kua_change: essais de Kua (M4b-2, « vitesse et panne ») : la vitesse à laquelle un modèle consomme la limite.
// Elle va de la liste de notre serveur au menu des modèles, sans passer par le moteur. Coutures : `creerAcces`, le
// message `providersLoaded` de KiloProvider, puis les deux vrais menus (tests/fixtures/kua/vitesse.tsx).
import { afterEach, describe, expect, it } from "bun:test"
import { annonce, fauxMoteur, fauxPanneau, fauxServeur, fermerTout, liste, preparerAcces } from "./decor-acces"
import { preparerFixture } from "./fixture"

const jouer = preparerFixture("vitesse")

afterEach(fermerTout)

const MODELES = [annonce({ vitesse: 2.84 }), annonce({ modele: "zorglub-1", nom: "Zorglub 1", vitesse: 1 })]
const VITESSES = { "qwen/zorglub-9": 2.84, "qwen/zorglub-1": 1 }

describe("kua vitesse du modele", () => {
  it("la table vient de la dernière liste lue, et n'entre pas dans la configuration du moteur", async () => {
    const serveur = await fauxServeur(liste(...MODELES))
    const { acces, depart } = await preparerAcces({ serveur })
    expect(acces.etat?.()).toEqual({ vitesses: VITESSES })
    expect(depart.modeles.provider.kua.whitelist).toEqual(Object.keys(VITESSES))
    expect(JSON.stringify(depart.modeles)).not.toMatch(/vitesse|2\.84/i)
  })

  it("une liste lue après le démarrage donne sa table, et le moteur ne la reçoit pas", async () => {
    const serveur = await fauxServeur(503)
    const moteur = await fauxMoteur()
    const { acces } = await preparerAcces({ serveur, moteur })
    expect(acces.etat?.().vitesses).toEqual({})
    serveur.scene.repondre = liste(...MODELES)
    await acces.relire()
    expect(acces.etat().vitesses).toEqual(VITESSES)
    const donnee = moteur.demandes.find(({ chemin }) => chemin === "/kua/modeles")
    expect(donnee?.corps).toContain("zorglub-1")
    expect(donnee?.corps).not.toMatch(/vitesse|2\.84/i)
  })

  it("le message des fournisseurs porte la table à part, jamais dans les modèles", async () => {
    const { panneau, dernier } = await fauxPanneau({ etat: () => ({ vitesses: VITESSES }) })
    await panneau.fetchAndSendProviders()
    expect(dernier("providersLoaded")?.vitesses).toEqual(VITESSES)
    expect(JSON.stringify(dernier("providersLoaded")?.providers)).not.toMatch(/vitesse/i)
  })

  it("menu principal en français : « ×2,8 » et « ×1 », à droite du nom et hors du nom, avec leur phrase", async () => {
    await jouer("menu-fr")
  }, 30_000)

  it("menu principal en anglais : « ×2.8 » et « ×1 », avec leur phrase", async () => {
    await jouer("menu-en")
  }, 30_000)

  it("menu à plusieurs modèles : les mêmes vitesses, hors du nom", async () => {
    await jouer("plusieurs")
  }, 30_000)

  it("sans vitesse connue, ou pour un autre fournisseur, le menu ne montre rien de plus", async () => {
    await jouer("absente")
  }, 30_000)

  it("l'ordre du menu ne dépend pas des vitesses", async () => {
    await jouer("ordre")
  }, 30_000)
})
