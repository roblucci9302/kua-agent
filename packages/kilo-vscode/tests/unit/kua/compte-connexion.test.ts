// kua_change: essais de Kua (M6a, « se connecter à Kua ») : une adresse, un lien reçu par e-mail, et Kua est connecté.
// Coutures : les messages du panneau (un vrai KiloProvider), l'adresse `kua://` remise par l'éditeur, le coffre de secrets,
// et ce que reçoit le moteur ; contre la vraie passerelle et ses comptes (kua/passerelle/). Les refus : compte-refus.test.ts.
import { afterEach, describe, expect, it, setSystemTime, spyOn } from "bun:test"
import * as vscode from "vscode"
import { demande } from "../../../../../kua/passerelle/essais/outils"
import { defiDe } from "../../../../../kua/passerelle/essais/compte-outils"
import { annonce, fermer, fermerTout, liste } from "./decor-acces"
import { coffreDuMac, poserAcces } from "./decor-coffre"
import {
  INVITEE,
  MINUTE_MS,
  MOT_DE_PASSE,
  connecter,
  demander,
  ecouterConsole,
  fenetre,
  jusqua,
  repit,
  secretsDans,
  serveurDeKua,
} from "./decor-compte"

afterEach(() => {
  setSystemTime()
  fermerTout()
})

const JETON = `kua_${"a".repeat(43)}`
const AUTRE_JETON = `kua_${"b".repeat(43)}`

describe("kua compte connexion", () => {
  it("du champ à la réponse : le lien demandé, ouvert, et le moteur reçoit un jeton qui fait répondre un modèle", async () => {
    const serveur = await serveurDeKua()
    const kua = await fenetre(coffreDuMac(), serveur.adresse)
    await kua.vue.attendre("adresse")
    expect(kua.chemins()).toEqual([])

    await demander(serveur, kua)
    expect(kua.vue.etat().adresse).toBe(INVITEE)
    const [envoi] = serveur.vers("/compte/lien")
    expect(Object.keys(JSON.parse(envoi!.corps)).sort()).toEqual(["adresse", "defi"])
    expect(JSON.parse(envoi!.corps).adresse).toBe(INVITEE)

    await kua.recevoir(await serveur.cliquer())
    await kua.vue.attendre("connecte")
    expect(kua.mises.devant).toBe(1)
    const [echange] = serveur.vers("/compte/jeton")
    const { tentative, verificateur, code, ...reste } = JSON.parse(echange!.corps)
    expect(reste).toEqual({})
    expect(defiDe(verificateur)).toBe(JSON.parse(envoi!.corps).defi)
    expect([tentative, verificateur, code].join(" ")).toMatch(/^[\w-]{43} [\w-]{43} [\w-]{43}$/)

    await jusqua(() => kua.chemins().length === 2, "le jeton puis la liste au moteur")
    expect(kua.chemins()).toEqual(["/kua/jeton", "/kua/modeles"])
    const reponse = await serveur.passerelle(demande("openai", { jeton: kua.remises()[0]! }))
    expect(reponse.status).toBe(200)
    await reponse.text()
  })

  it("la langue part avec l'état, moteur arrêté : le réglage de Kua d'abord, sinon celle de l'éditeur", async () => {
    const serveur = await serveurDeKua()
    const kua = await fenetre(coffreDuMac(), serveur.adresse, { arretee: true })
    await kua.vue.attendre("adresse")
    expect(kua.vue.langue()).toBe(vscode.env.language)

    const lire = (cle: string, defaut?: unknown) => (cle === "language" ? "fr" : defaut)
    // as : le double de l'éditeur n'a que ce que lit l'extension
    const reglages = spyOn(vscode.workspace, "getConfiguration").mockReturnValue({ get: lire } as never)
    fermer(() => reglages.mockRestore())
    const autre = await kua.ouvrirPanneau()
    expect(autre.langue()).toBe("fr")
  })

  it("« lien » ne paraît qu'après la réponse du serveur ; en attendant, l'étape reste, occupée", async () => {
    const serveur = await serveurDeKua()
    const { vue } = await fenetre(coffreDuMac(), serveur.adresse)
    await vue.attendre("adresse")
    const { promise, resolve } = Promise.withResolvers<void>()
    serveur.scene.retenue = promise
    await vue.dire("envoyer", INVITEE)
    await jusqua(() => serveur.vers("/compte/lien").length === 1, "la demande au serveur")
    expect(vue.etat()).toMatchObject({ etape: "adresse", adresse: INVITEE, occupe: true })
    await vue.dire("envoyer", INVITEE)
    resolve()
    await vue.attendre("lien")
    await repit()
    expect(serveur.vers("/compte/lien")).toHaveLength(1)
  })

  it("le jeton n'est rangé que dans le coffre, avec l'adresse de son serveur ; rien de secret au panneau ni à la console", async () => {
    const lignes = ecouterConsole()
    const serveur = await serveurDeKua()
    const coffre = coffreDuMac()
    const kua = await fenetre(coffre, serveur.adresse)
    await demander(serveur, kua)
    const attente = coffre.contenu()
    const lien = await serveur.cliquer()
    await kua.recevoir(lien)
    await kua.vue.attendre("connecte")
    await jusqua(() => kua.chemins().length === 2, "le jeton puis la liste au moteur")

    const jeton = kua.remises()[0]!
    const code = new URL(lien).searchParams.get("code")!
    expect(coffre.contenu()).toContain(jeton)
    expect(coffre.contenu()).toContain(serveur.adresse)
    expect(secretsDans(coffre.contenu())).toEqual([jeton]) // ni l'attente, ni le code
    expect(secretsDans(attente)).toHaveLength(2) // la tentative et le vérificateur
    expect(attente).not.toContain(code)
    expect(secretsDans(JSON.stringify(kua.vue.messages))).toEqual([])
    expect(secretsDans(lignes.join("\n"))).toEqual([])
    const depart = await kua.demarrer()
    expect(secretsDans(JSON.stringify(depart.modeles))).toEqual([])
  })

  it("deux fenêtres : le lien demandé dans l'une arrive dans l'autre, et les deux sont connectées, moteurs compris", async () => {
    const serveur = await serveurDeKua()
    const coffre = coffreDuMac()
    const [une, autre] = [await fenetre(coffre, serveur.adresse), await fenetre(coffre, serveur.adresse)]
    await demander(serveur, une)
    await autre.recevoir(await serveur.cliquer())
    await une.vue.attendre("connecte")
    await autre.vue.attendre("connecte")
    for (const kua of [une, autre]) await jusqua(() => kua.chemins().length === 2, "le jeton puis la liste au moteur")
    expect(une.remises()).toEqual(autre.remises())
    expect(serveur.vers("/compte/jeton")).toHaveLength(1)
  })

  it("moteur déjà pourvu : un nouveau jeton lui est remis, sans lui redonner la liste", async () => {
    const serveur = await serveurDeKua()
    const coffre = coffreDuMac()
    const kua = await fenetre(coffre, serveur.adresse)
    await connecter(serveur, kua)
    await jusqua(() => kua.chemins().length === 2, "le jeton puis la liste au moteur")
    await coffre.secrets.store(coffre.cles().find((cle) => /acces/.test(cle))!, "illisible")
    await repit()
    expect(kua.vue.etat().etape).toBe("connecte")
    await kua.demarrer()
    expect(kua.remises()[1]).toBe(kua.remises()[0]) // un coffre abîmé ne retire pas son jeton à une fenêtre qui sert
    await poserAcces(coffre, serveur.adresse, AUTRE_JETON)
    await jusqua(() => kua.remises().length === 3, "le nouveau jeton au moteur")
    await repit()
    expect(kua.remises()[2]).toBe(AUTRE_JETON)
    expect(kua.chemins()).toEqual(["/kua/jeton", "/kua/modeles", "/kua/jeton", "/kua/jeton"])
  })

  it("Kua relancé : connecté d'emblée, sans passer par l'écran, et le jeton est remis au nouveau moteur", async () => {
    const serveur = await serveurDeKua()
    const coffre = coffreDuMac()
    const avant = await fenetre(coffre, serveur.adresse)
    await connecter(serveur, avant)
    const kua = await fenetre(coffre, serveur.adresse)
    await kua.vue.attendre("connecte")
    expect(kua.vue.etats().map(({ etape }) => etape).filter((etape) => etape !== "inconnue")).toEqual(["connecte"])
    expect(kua.chemins()).toEqual(["/kua/jeton"])
    expect(kua.acces.pleine()).toBe(true)
    expect(kua.remises()[0]).toMatch(/^kua_/)
  })

  it("Kua relancé pendant l'attente : l'écran revient à « lien », et le lien ouvre encore", async () => {
    const serveur = await serveurDeKua()
    const coffre = coffreDuMac()
    await demander(serveur, await fenetre(coffre, serveur.adresse))
    const kua = await fenetre(coffre, serveur.adresse)
    await kua.vue.attendre("lien")
    expect(kua.vue.etat().adresse).toBe(INVITEE)
    await kua.recevoir(await serveur.cliquer())
    await kua.vue.attendre("connecte")
  })

  it("jeton arrivé pendant que le moteur démarre : le moteur le reçoit, puis la liste", async () => {
    const serveur = await serveurDeKua()
    const kua = await fenetre(coffreDuMac(), serveur.adresse, { arretee: true })
    const depart = await kua.acces.preparer()
    expect(kua.acces.etat().kuaPanne).toBe("connexion")
    await connecter(serveur, kua)
    expect(kua.chemins()).toEqual([])
    await depart.remettre(kua.moteur.port, MOT_DE_PASSE)
    expect(kua.chemins()[0]).toBe("/kua/jeton")
    await jusqua(() => kua.chemins().length === 2, "le jeton puis la liste au moteur")
    expect(kua.chemins()).toEqual(["/kua/jeton", "/kua/modeles"])
    expect(kua.acces.pleine()).toBe(true)
  })

  it("jeton arrivé pendant une relecture faite avec l'ancien : la liste est relue avec le nouveau", async () => {
    const [{ promise, resolve }, porteurs] = [Promise.withResolvers<void>(), [] as (string | null)[]]
    const serveur = Bun.serve({
      hostname: "127.0.0.1",
      port: 0,
      async fetch({ headers }) {
        const porteur = headers.get("authorization")
        porteurs.push(porteur)
        if (porteurs.length === 2) await promise
        return porteur === `Bearer ${AUTRE_JETON}` ? new Response(liste(annonce())) : new Response(null, { status: 401 })
      },
    })
    fermer(() => void serveur.stop(true))
    const adresse = `http://127.0.0.1:${serveur.port}`
    const coffre = coffreDuMac()
    await poserAcces(coffre, adresse, JETON)
    const kua = await fenetre(coffre, adresse)
    void kua.acces.relire()
    await jusqua(() => porteurs.length === 2, "une relecture en cours")
    await poserAcces(coffre, adresse, AUTRE_JETON)
    await repit()
    resolve()
    await jusqua(() => kua.acces.pleine(), "la liste au moteur")
    expect(porteurs.at(-1)).toBe(`Bearer ${AUTRE_JETON}`)
    expect(kua.remises()).toEqual([JETON, AUTRE_JETON])
  })

  it("Changer d'adresse : retour au champ prérempli ; le premier lien ouvre encore", async () => {
    const serveur = await serveurDeKua()
    const kua = await fenetre(coffreDuMac(), serveur.adresse)
    await demander(serveur, kua)
    await kua.vue.dire("changer")
    await kua.vue.attendre("adresse")
    expect(kua.vue.etat().adresse).toBe(INVITEE)
    await kua.recevoir(await serveur.cliquer())
    await kua.vue.attendre("connecte")
  })

  it("Renvoyer, même cliqué deux fois : un seul nouveau lien part à la même adresse, et il ouvre", async () => {
    const serveur = await serveurDeKua()
    const kua = await fenetre(coffreDuMac(), serveur.adresse)
    await demander(serveur, kua)
    const premier = serveur.envois.length
    await Promise.all([kua.vue.dire("renvoyer"), kua.vue.dire("renvoyer")])
    await jusqua(() => serveur.vers("/compte/lien").length === 2, "une seconde demande")
    await kua.vue.attendre("lien")
    await repit()
    expect(serveur.vers("/compte/lien")).toHaveLength(2)
    await serveur.finir()
    expect(serveur.envois).toHaveLength(premier + 1)
    await kua.recevoir(await serveur.cliquer())
    await kua.vue.attendre("connecte")
  })

  it("réseau coupé pendant l'échange : Réessayer reprend le même code, qui n'est gardé qu'en mémoire", async () => {
    const serveur = await serveurDeKua()
    const coffre = coffreDuMac()
    const kua = await fenetre(coffre, serveur.adresse)
    await demander(serveur, kua)
    const lien = await serveur.cliquer()
    await serveur.couper()
    await kua.recevoir(lien)
    await kua.vue.attendre("lien", ({ erreur, reessayer }) => erreur === "serveur" && reessayer === true)
    expect(coffre.contenu()).not.toContain(new URL(lien).searchParams.get("code")!)
    expect(secretsDans(JSON.stringify(kua.vue.messages))).toEqual([])
    serveur.rouvrir()
    await kua.vue.dire("reessayer")
    await kua.vue.attendre("connecte")
    await jusqua(() => kua.chemins().length === 2, "le jeton puis la liste au moteur")
  })

  it("le panneau apprend la suite : plus de « connexion » dès que la liste a été lue, même refusée par le moteur", async () => {
    const serveur = await serveurDeKua()
    const kua = await fenetre(coffreDuMac(), serveur.adresse)
    await kua.vue.panneau.fetchAndSendProviders()
    expect(kua.vue.dernier("providersLoaded")?.kuaPanne).toBe("connexion")
    kua.moteur.statuts["/kua/modeles"] = 409
    await connecter(serveur, kua)
    await jusqua(() => kua.vue.dernier("providersLoaded")?.kuaPanne === "acces", "la raison « acces » au panneau")
  })

  it("le coffre refuse d'écrire : cette fenêtre se connecte quand même, et la console n'en dit pas le contenu", async () => {
    const lignes = ecouterConsole()
    const serveur = await serveurDeKua()
    const coffre = coffreDuMac()
    const kua = await fenetre(coffre, serveur.adresse)
    coffre.scene.panne = true
    await connecter(serveur, kua)
    await jusqua(() => kua.remises().length === 1, "le jeton au moteur")
    expect(coffre.contenu()).toBe("")
    expect(lignes.length).toBeGreaterThan(0)
    expect(secretsDans(lignes.join("\n"))).toEqual([])
  })

  it("sans adresse de serveur : ni écran, ni lecture du coffre ; la panne d'aujourd'hui reste", async () => {
    const coffre = coffreDuMac()
    await poserAcces(coffre, "http://127.0.0.1:1", JETON)
    const kua = await fenetre(coffre, undefined)
    await kua.vue.attendre("connecte")
    await kua.vue.dire("envoyer", INVITEE)
    await repit()
    expect(kua.vue.etats().every(({ etape }) => etape === "connecte")).toBe(true)
    expect(kua.acces.etat().kuaPanne).toBe("acces")
    expect(coffre.scene.lectures).toBe(0)
    expect(kua.chemins()).toEqual([])
  })

  it("les panneaux à part (Réglages, sous-agents) n'ont jamais l'écran ; un panneau rechargé le retrouve", async () => {
    const serveur = await serveurDeKua()
    const kua = await fenetre(coffreDuMac(), serveur.adresse)
    await kua.vue.attendre("adresse")
    const aPart = await kua.ouvrirPanneau({ hideTopBar: true })
    await demander(serveur, kua)
    expect(aPart.etats().map(({ etape }) => etape)).toEqual(["connecte"])
    const etats = kua.vue.etats().length
    await kua.vue.dire("etat")
    expect(kua.vue.etats()).toHaveLength(etats + 1)
    expect(kua.vue.etat().etape).toBe("lien")
  })

  it("l'heure du Mac est fausse : le lien vaut quand même un quart d'heure", async () => {
    setSystemTime(new Date(Date.parse("2031-01-01T00:00:00Z")))
    const serveur = await serveurDeKua()
    const kua = await fenetre(coffreDuMac(), serveur.adresse)
    await demander(serveur, kua)
    setSystemTime(new Date(Date.now() + 14 * MINUTE_MS))
    await kua.recevoir(await serveur.cliquer())
    await kua.vue.attendre("connecte")
  })
})
