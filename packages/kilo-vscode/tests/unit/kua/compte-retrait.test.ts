// kua_change: essais de Kua (M6b, « se déconnecter ») : l'accès se retire partout, et rien d'autre que nous ne le retire.
// Coutures : les messages du panneau, le coffre de secrets du Mac, ce que reçoit le moteur, et ce que répond ensuite la
// vraie passerelle (kua/passerelle/) ; puis le vrai service de connexion, avec un moteur qui est un vrai processus.
import { afterEach, describe, expect, it } from "bun:test"
import { administrer } from "../../../../../kua/passerelle/essais/compte-outils"
import { demande } from "../../../../../kua/passerelle/essais/outils"
import { annonce, fauxPanneau, fauxServeur, fermer, fermerTout, liste } from "./decor-acces"
import { coffreDuMac, poserAcces, type CoffreDuMac } from "./decor-coffre"
import {
  INVITEE,
  MOT_DE_PASSE,
  connecter,
  demander,
  ecouterConsole,
  fenetre,
  jusqua,
  repit,
  secretsDans,
  serveurDeKua,
  type Fenetre,
  type ServeurDeKua,
} from "./decor-compte"
import { serviceReel, vivant } from "./decor-moteur"

afterEach(fermerTout)

const JETON = `kua_${"a".repeat(43)}`
const AUTRE_JETON = `kua_${"b".repeat(43)}`
const CLE = "kua.acces"
const OUBLI = "DELETE /kua/jeton"
const REMISE = "PUT /kua/jeton"
const LISTE = "PUT /kua/modeles"

/** Une fenêtre connectée par un lien, son moteur pourvu ; et son jeton. */
async function connectee(serveur: ServeurDeKua, coffre: CoffreDuMac = coffreDuMac()) {
  const kua = await fenetre(coffre, serveur.adresse)
  await connecter(serveur, kua)
  await jusqua(() => kua.demandes().length === 2, "le jeton puis la liste au moteur")
  return { kua, coffre, jeton: kua.remises()[0]! }
}

/** Ce que notre serveur répond à une demande de modèle faite avec ce jeton. */
async function reponseA(serveur: ServeurDeKua, jeton: string) {
  const reponse = await serveur.passerelle(demande("openai", { jeton }))
  await reponse.text()
  return [reponse.status, reponse.headers.get("x-kua-erreur")]
}
const OUVERT = [200, null]
const FERME = [401, "kua_session"]

/** L'écran, le moteur et le coffre n'ont plus rien. */
async function attendreRetrait(kua: Fenetre, coffre: CoffreDuMac, raison?: string) {
  await kua.vue.attendre("adresse")
  await jusqua(() => kua.moteur.jeton() === undefined, "le jeton oublié du moteur")
  await jusqua(() => secretsDans(coffre.contenu()).length === 0, "le coffre vidé")
  expect(kua.vue.etat()).toEqual({ etape: "adresse", adresse: "", ...(raison ? { raison } : {}) })
}

const deconnexions = (serveur: ServeurDeKua) => serveur.vers("/compte/deconnexion")

describe("kua compte retrait", () => {
  it("se déconnecter : l'écran, le moteur et le coffre n'ont plus l'accès, et le serveur refuse l'ancien jeton", async () => {
    const serveur = await serveurDeKua()
    const { kua, coffre, jeton } = await connectee(serveur)
    expect(await reponseA(serveur, jeton)).toEqual(OUVERT)
    await kua.vue.dire("deconnecter")
    await attendreRetrait(kua, coffre)
    await jusqua(() => deconnexions(serveur).length === 1, "la déconnexion au serveur")
    expect(deconnexions(serveur)[0]).toMatchObject({ methode: "POST", autorisation: `Bearer ${jeton}`, corps: "{}" })
    await repit()
    expect(await reponseA(serveur, jeton)).toEqual(FERME)
    expect(kua.demandes()).toEqual([REMISE, LISTE, OUBLI])
    expect(kua.acces.compte.jeton()).toBeUndefined()
  })

  it("le serveur tarde : l'accès est retiré ici sans l'attendre", async () => {
    const serveur = await serveurDeKua()
    const { kua, coffre } = await connectee(serveur)
    const { promise, resolve } = Promise.withResolvers<void>()
    serveur.scene.retenue = promise
    await kua.vue.dire("deconnecter")
    await attendreRetrait(kua, coffre)
    await jusqua(() => deconnexions(serveur).length === 1, "la déconnexion au serveur")
    resolve()
  })

  it("serveur injoignable : l'accès est retiré ici, sans erreur à l'écran", async () => {
    const serveur = await serveurDeKua()
    const { kua, coffre } = await connectee(serveur)
    await serveur.couper()
    await kua.vue.dire("deconnecter")
    await attendreRetrait(kua, coffre)
    await repit()
    expect(kua.vue.etats().filter(({ erreur }) => erreur !== undefined)).toEqual([])
  })

  it("deux fenêtres : l'autre suit, moteur compris", async () => {
    const serveur = await serveurDeKua()
    const { kua, coffre } = await connectee(serveur)
    const autre = await fenetre(coffre, serveur.adresse)
    await autre.vue.attendre("connecte")
    expect(autre.moteur.jeton()).toBeDefined()
    await kua.vue.dire("deconnecter")
    await attendreRetrait(kua, coffre)
    await attendreRetrait(autre, coffre)
  })

  it("une fenêtre qui vit sur un secours suit aussi, et son propre jeton est fermé chez nous", async () => {
    const serveur = await serveurDeKua()
    const coffre = coffreDuMac()
    const secours = await fenetre(coffre, serveur.adresse)
    coffre.scene.panne = true
    await connecter(serveur, secours)
    await jusqua(() => secours.moteur.jeton() !== undefined, "le jeton au moteur")
    const sien = secours.moteur.jeton()!
    coffre.scene.panne = false
    const { kua } = await connectee(serveur, coffre)
    await repit()
    expect(secours.moteur.jeton()).toBe(sien)
    await kua.vue.dire("deconnecter")
    await attendreRetrait(kua, coffre)
    await attendreRetrait(secours, coffre)
    await jusqua(() => deconnexions(serveur).length === 2, "les deux déconnexions")
    await repit()
    expect(await reponseA(serveur, sien)).toEqual(FERME)
  })

  it("la session d'un secours est fermée par notre serveur : le jeton d'une autre fenêtre reste, et sert à celle-ci", async () => {
    const serveur = await serveurDeKua()
    const coffre = coffreDuMac()
    const secours = await fenetre(coffre, serveur.adresse)
    coffre.scene.panne = true
    await connecter(serveur, secours)
    await jusqua(() => secours.moteur.jeton() !== undefined, "le jeton au moteur")
    coffre.scene.panne = false
    const { kua, jeton } = await connectee(serveur, coffre)
    await secours.acces.compte.fermee(secours.moteur.jeton()!)
    expect(secours.vue.etat().raison).toBe("fermee")
    expect(coffre.contenu()).toContain(jeton)
    expect(kua.vue.etat().etape).toBe("connecte")
    coffre.prevenir(CLE)
    await jusqua(() => secours.moteur.jeton() === jeton, "le jeton de l'autre fenêtre")
  })

  it("un vieux jeton dormait au trousseau sous un secours : il ne se réveille pas", async () => {
    const serveur = await serveurDeKua()
    const coffre = coffreDuMac()
    await poserAcces(coffre, serveur.adresse, JETON)
    coffre.scene.muet = true // illisible à l'ouverture
    const kua = await fenetre(coffre, serveur.adresse)
    await kua.vue.attendre("adresse")
    Object.assign(coffre.scene, { muet: false, panne: true })
    await connecter(serveur, kua)
    await jusqua(() => kua.demandes().length === 2, "le jeton puis la liste au moteur")
    coffre.scene.panne = false
    expect(coffre.contenu()).toContain(JETON)
    await kua.vue.dire("deconnecter")
    await attendreRetrait(kua, coffre)
    await repit()
    expect(kua.vue.etat().etape).toBe("adresse")
    const rouverte = await fenetre(coffre, serveur.adresse)
    await rouverte.vue.attendre("adresse")
  })

  it("une autre fenêtre vient de se reconnecter : son jeton, plus récent, n'est pas effacé", async () => {
    const serveur = await serveurDeKua()
    const { kua, coffre } = await connectee(serveur)
    coffre.ecrireSansPrevenir(CLE, JSON.stringify({ adresse: serveur.adresse, jeton: AUTRE_JETON }))
    await kua.vue.dire("deconnecter")
    await kua.vue.attendre("adresse")
    await repit()
    expect(secretsDans(coffre.contenu())).toEqual([AUTRE_JETON])
  })

  it("le trousseau refuse d'effacer : un accès vide prend la place, les autres fenêtres suivent", async () => {
    const serveur = await serveurDeKua()
    const { kua, coffre } = await connectee(serveur)
    const autre = await fenetre(coffre, serveur.adresse)
    await autre.vue.attendre("connecte")
    coffre.scene.ineffacable = true
    await kua.vue.dire("deconnecter")
    await attendreRetrait(kua, coffre)
    await attendreRetrait(autre, coffre)
    const rouverte = await fenetre(coffre, serveur.adresse)
    await rouverte.vue.attendre("adresse")
    expect(rouverte.demandes()).toEqual([])
  })

  it("le trousseau refuse tout : le jeton retiré n'est plus jamais repris, et la fenêtre rouverte dit la session fermée", async () => {
    const lignes = ecouterConsole()
    const serveur = await serveurDeKua()
    const { kua, coffre } = await connectee(serveur)
    Object.assign(coffre.scene, { ineffacable: true, panne: true })
    await kua.vue.dire("deconnecter")
    await kua.vue.attendre("adresse")
    await jusqua(() => deconnexions(serveur).length === 1, "la déconnexion au serveur")
    coffre.prevenir(CLE)
    await repit()
    expect(kua.vue.etat().etape).toBe("adresse")
    expect(kua.moteur.jeton()).toBeUndefined()
    expect(secretsDans(lignes.join("\n"))).toEqual([])
    const rouverte = await fenetre(coffre, serveur.adresse)
    await rouverte.vue.attendre("adresse", ({ raison }) => raison === "fermee")
  })

  it("trousseau illisible un instant : personne n'est déconnecté ; se déconnecter l'efface quand même", async () => {
    const lignes = ecouterConsole()
    const serveur = await serveurDeKua()
    const { kua, coffre } = await connectee(serveur)
    coffre.scene.muet = true
    coffre.prevenir(CLE)
    await repit()
    expect(kua.vue.etat().etape).toBe("connecte")
    expect(kua.demandes()).not.toContain(OUBLI)
    await kua.vue.dire("deconnecter")
    await kua.vue.attendre("adresse")
    await jusqua(() => secretsDans(coffre.contenu()).length === 0, "le coffre vidé")
    expect(secretsDans(lignes.join("\n"))).toEqual([])
  })

  it("le moteur refuse d'oublier une fois : redemandé, il oublie, et il n'est pas arrêté", async () => {
    const serveur = await serveurDeKua()
    const { kua, coffre } = await connectee(serveur)
    kua.moteur.statuts[OUBLI] = [500]
    await kua.vue.dire("deconnecter")
    await attendreRetrait(kua, coffre)
    await repit()
    expect(kua.demandes().slice(2)).toEqual([OUBLI, OUBLI])
    expect(kua.moteur.refus()).toBe(1)
    expect(kua.service).toEqual({ arrets: 0, relances: 0 })
  })

  it("le moteur refuse d'oublier deux fois : il est arrêté, et relancé au jeton suivant", async () => {
    const serveur = await serveurDeKua()
    const { kua, coffre } = await connectee(serveur)
    kua.moteur.statuts[OUBLI] = [500, 500]
    await kua.vue.dire("deconnecter")
    await kua.vue.attendre("adresse")
    await jusqua(() => kua.service.arrets === 1, "le moteur arrêté")
    await repit()
    expect(kua.demandes().slice(2)).toEqual([OUBLI, OUBLI])
    expect(kua.service).toEqual({ arrets: 1, relances: 0 })
    expect(kua.acces.pleine()).toBe(false) // il n'y a plus de moteur
    await connecter(serveur, kua)
    await jusqua(() => kua.demandes().length === 5, "le jeton au moteur relancé")
    await repit()
    expect(kua.service).toEqual({ arrets: 1, relances: 1 })
    expect(kua.demandes().slice(4)).toEqual([REMISE])
    expect(kua.moteur.jeton()).toBe(kua.acces.compte.jeton())
    await poserAcces(coffre, serveur.adresse, AUTRE_JETON)
    await jusqua(() => kua.moteur.jeton() === AUTRE_JETON, "un autre jeton au même moteur")
    expect(kua.service.relances).toBe(1)
  })

  it("le moteur qui n'oublie pas a été remplacé entre-temps : le nouveau n'est pas arrêté", async () => {
    const serveur = await serveurDeKua()
    const { kua } = await connectee(serveur)
    const { promise, resolve } = Promise.withResolvers<void>()
    kua.moteur.scene.retenue = promise
    kua.moteur.statuts[OUBLI] = [500, 500]
    await kua.vue.dire("deconnecter")
    await jusqua(() => kua.demandes().at(-1) === OUBLI, "le retrait en route")
    const relance = kua.demarrer()
    await repit()
    resolve()
    await relance
    await repit()
    expect(kua.service).toEqual({ arrets: 0, relances: 0 })
  })

  it("déconnexion pendant que le moteur en marche reçoit le jeton : une demande à la fois, et il l'oublie", async () => {
    const serveur = await serveurDeKua()
    const coffre = coffreDuMac()
    const kua = await fenetre(coffre, serveur.adresse)
    const { promise, resolve } = Promise.withResolvers<void>()
    kua.moteur.scene.retenue = promise
    await connecter(serveur, kua)
    await jusqua(() => kua.demandes().length === 1, "le jeton en route")
    await kua.vue.dire("deconnecter")
    await repit()
    expect(kua.demandes()).toEqual([REMISE])
    resolve()
    await attendreRetrait(kua, coffre)
    await repit()
    expect(kua.demandes()).toEqual([REMISE, OUBLI])
  })

  it("moteur muet : une remise sans réponse ne bloque pas le retrait, un retrait sans réponse l'arrête", async () => {
    const jamais = new Promise<void>(() => {})
    const surRemise = async () => {
      const serveur = await serveurDeKua()
      const kua = await fenetre(coffreDuMac(), serveur.adresse)
      kua.moteur.scene.retenue = jamais
      await connecter(serveur, kua)
      await jusqua(() => kua.demandes().length === 1, "le jeton en route")
      kua.moteur.scene.retenue = undefined
      await kua.vue.dire("deconnecter")
      await jusqua(() => kua.demandes().at(-1) === OUBLI, "le retrait après la remise abandonnée", 40_000)
    }
    const surRetrait = async () => {
      const serveur = await serveurDeKua()
      const { kua } = await connectee(serveur)
      kua.moteur.scene.retenue = jamais
      await kua.vue.dire("deconnecter")
      await jusqua(() => kua.service.arrets === 1, "le moteur arrêté", 40_000)
    }
    await Promise.all([surRemise(), surRetrait()])
  }, 60_000)

  it("déconnexion avant que le moteur démarré reçoive le jeton : il ne le reçoit jamais", async () => {
    const serveur = await serveurDeKua()
    const { coffre } = await connectee(serveur)
    const kua = await fenetre(coffre, serveur.adresse, { arretee: true })
    await kua.vue.attendre("connecte")
    const depart = await kua.acces.preparer()
    await kua.vue.dire("deconnecter")
    await kua.vue.attendre("adresse")
    await depart.remettre(kua.moteur.port, MOT_DE_PASSE)
    await repit()
    expect(kua.demandes()).toEqual([])
    expect(kua.acces.etat().kuaPanne).toBeUndefined()
  })

  for (const [nom, refus, statutRemise] of [
    ["le jeton est repris aussitôt", 0, 200],
    ["la remise échoue : il oublie quand même, et le démarrage réussit", 0, 500],
    ["le moteur refuse deux fois de l'oublier : le démarrage échoue, ce qui l'arrête", 2, 200],
  ] as const)
    it(`déconnexion pendant que le moteur démarré reçoit le jeton : ${nom}`, async () => {
      const serveur = await serveurDeKua()
      const { coffre } = await connectee(serveur)
      const kua = await fenetre(coffre, serveur.adresse, { arretee: true })
      const depart = await kua.acces.preparer()
      const { promise, resolve } = Promise.withResolvers<void>()
      kua.moteur.scene.retenue = promise
      kua.moteur.statuts[REMISE] = [statutRemise]
      kua.moteur.statuts[OUBLI] = Array.from({ length: refus }, () => 500)
      const remise = depart.remettre(kua.moteur.port, MOT_DE_PASSE).then(
        () => "prêt",
        () => "échec",
      )
      await jusqua(() => kua.demandes().length === 1, "le jeton en route")
      await kua.vue.dire("deconnecter")
      await kua.vue.attendre("adresse")
      resolve()
      expect(await remise).toBe(refus === 0 ? "prêt" : "échec")
      expect(kua.demandes()).toEqual([REMISE, OUBLI, ...(refus === 0 ? [] : [OUBLI])])
      expect(kua.moteur.jeton() === undefined).toBe(refus === 0)
      expect(kua.service.arrets).toBe(0) // le démarrage qui échoue tue déjà le moteur
    })

  it("remise dont on ne sait pas l'issue, puis déconnexion : le moteur doit oublier quand même", async () => {
    const serveur = await serveurDeKua()
    const coffre = coffreDuMac()
    const kua = await fenetre(coffre, serveur.adresse)
    kua.moteur.statuts[REMISE] = [500]
    await connecter(serveur, kua)
    await jusqua(() => kua.moteur.refus() === 1, "une remise ratée, la première")
    await repit()
    await kua.vue.dire("deconnecter")
    await attendreRetrait(kua, coffre)
    await repit()
    expect(kua.demandes()).toEqual([REMISE, OUBLI])
  })

  it("déconnexion pendant une relecture de la liste : le moteur oublie sans l'attendre, et rien ne lui rend l'ancien jeton", async () => {
    const serveur = await serveurDeKua()
    const { coffre } = await connectee(serveur)
    await serveur.couper()
    const kua = await fenetre(coffre, serveur.adresse) // parti sans modèle
    expect(kua.acces.pleine()).toBe(false)
    serveur.rouvrir()
    const { promise, resolve } = Promise.withResolvers<void>()
    serveur.scene.retenue = promise
    const lues = serveur.vers("/v1/modeles").length
    void kua.acces.relire()
    await jusqua(() => serveur.vers("/v1/modeles").length === lues + 1, "la relecture en cours")
    await kua.vue.dire("deconnecter")
    await attendreRetrait(kua, coffre)
    resolve()
    await jusqua(() => kua.acces.etat().kuaPanne === "connexion", "la raison « connexion »")
    await repit()
    expect(kua.demandes()).toEqual([REMISE, OUBLI])
  })

  it("reconnexion : le même moteur reçoit le nouveau jeton, et sert", async () => {
    const serveur = await serveurDeKua()
    const { kua, coffre, jeton } = await connectee(serveur)
    await kua.vue.dire("deconnecter")
    await attendreRetrait(kua, coffre)
    await connecter(serveur, kua)
    await jusqua(() => kua.moteur.jeton() !== undefined, "le nouveau jeton au moteur")
    await repit()
    expect(kua.demandes()).toEqual([REMISE, LISTE, OUBLI, REMISE])
    expect(kua.moteur.jeton()).not.toBe(jeton)
    expect(await reponseA(serveur, kua.moteur.jeton()!)).toEqual(OUVERT)
    expect(kua.service).toEqual({ arrets: 0, relances: 0 })
    await kua.acces.compte.fermee(jeton) // une réponse tardive sur l'ancienne session
    expect(kua.vue.etat().etape).toBe("connecte")
  })

  it("les liens en attente sont effacés : aucun ne reconnecte Kua", async () => {
    const serveur = await serveurDeKua()
    const coffre = coffreDuMac()
    const kua = await fenetre(coffre, serveur.adresse)
    await demander(serveur, kua)
    const attente = (await coffre.secrets.get("kua.connexion"))!
    const premier = await serveur.cliquer()
    await kua.recevoir(premier)
    await kua.vue.attendre("connecte")
    await repit()
    await coffre.secrets.store("kua.connexion", attente)
    await kua.vue.dire("deconnecter")
    await attendreRetrait(kua, coffre)
    const appels = serveur.vers("/compte/jeton").length
    await kua.recevoir(premier)
    await repit()
    expect(serveur.vers("/compte/jeton")).toHaveLength(appels)
    expect(kua.vue.etat().etape).toBe("adresse")
  })

  it("déjà déconnecté, ou sans adresse de serveur : le geste ne fait rien", async () => {
    const serveur = await serveurDeKua()
    const kua = await fenetre(coffreDuMac(), serveur.adresse)
    await kua.vue.attendre("adresse")
    const coffre = coffreDuMac()
    const sansServeur = await fenetre(coffre, undefined)
    for (const { vue } of [kua, sansServeur]) await vue.dire("deconnecter")
    await repit()
    expect(serveur.appels).toEqual([])
    expect([...kua.demandes(), ...sansServeur.demandes()]).toEqual([])
    expect(coffre.scene.lectures).toBe(0)
    expect(sansServeur.vue.etat()).toEqual({ etape: "connecte" })
  })

  // --- La session refusée ---------------------------------------------------------------------

  /** Le vrai service d'une fenêtre, moteur jamais lancé, et ce que son moteur annoncerait. */
  async function fenetreEcoutee(serveur: { adresse: string }, coffre: CoffreDuMac) {
    const { service } = serviceReel(coffre, serveur.adresse)
    const { compte } = service.kuaAcces
    await compte.jetonLu()
    // as : l'essai joue l'arrivée d'un événement du moteur, sans lui
    const { broadcast } = service as unknown as { broadcast: (evenement: object, dossier: string) => void }
    return {
      service,
      compte,
      echec: (statusCode: number, name = "APIError") =>
        broadcast.call(
          service,
          {
            id: `evt_${crypto.randomUUID()}`,
            type: "session.error",
            properties: {
              sessionID: "ses_1",
              error: { name, data: { message: "kua_session", statusCode, responseHeaders: { "x-kua-erreur": "kua_session" } } },
            },
          },
          "/projet",
        ),
    }
  }

  it("401 forgé dans le fil : une seule question à notre serveur, quel que soit le nombre de panneaux, et rien ne change", async () => {
    const serveur = await serveurDeKua()
    const { coffre, jeton } = await connectee(serveur)
    const { service, compte, echec } = await fenetreEcoutee(serveur, coffre)
    for (const _ of [1, 2]) await fauxPanneau(service.kuaAcces)
    const avant = serveur.vers("/v1/modeles").length
    for (const statut of [400, 402, 403, 500]) echec(statut)
    echec(401, "ProviderAuthError")
    await repit()
    expect(serveur.vers("/v1/modeles")).toHaveLength(avant)
    for (const _ of [1, 2, 3]) echec(401)
    await jusqua(() => serveur.vers("/v1/modeles").length > avant, "la question à notre serveur")
    await repit()
    expect(serveur.vers("/v1/modeles")).toHaveLength(avant + 1)
    expect(serveur.vers("/v1/modeles").at(-1)?.autorisation).toBe(`Bearer ${jeton}`)
    expect(compte.etat().etape).toBe("connecte")
    expect(compte.jeton()).toBe(jeton)
  })

  it("compte coupé par l'administration : au premier refus, l'écran de connexion dit la session fermée", async () => {
    const serveur = await serveurDeKua()
    const { coffre, kua } = await connectee(serveur)
    const { compte, echec } = await fenetreEcoutee(serveur, coffre)
    expect((await administrer(serveur, "revoquer", { adresse: INVITEE })).status).toBe(200)
    echec(401)
    await jusqua(() => compte.etat().etape === "adresse", "l'écran de connexion")
    expect(compte.etat()).toEqual({ etape: "adresse", adresse: "", raison: "fermee" })
    await attendreRetrait(kua, coffre) // l'autre fenêtre suit
    // Une nouvelle demande efface la raison.
    await compte.envoyer("autre@exemple.test")
    expect(compte.etat()).toMatchObject({ etape: "lien" })
    expect(compte.etat()).not.toHaveProperty("raison")
  })

  it("401 sans notre en-tête, refus d'une autre sorte, panne, serveur coupé : on reste connecté", async () => {
    const reponses = [
      new Response(null, { status: 401 }),
      new Response(null, { status: 401, headers: { "x-kua-erreur": "kua_connexion" } }),
      new Response(null, { status: 403, headers: { "x-kua-erreur": "kua_session" } }),
      new Response(null, { status: 503, headers: { "x-kua-erreur": "kua_session" } }),
      new Response("{}", { status: 200, headers: { "x-kua-erreur": "kua_session" } }),
    ]
    let lues = 0
    const serveur = Bun.serve({ hostname: "127.0.0.1", port: 0, fetch: () => reponses[lues++ % reponses.length]!.clone() })
    fermer(() => void serveur.stop(true))
    const adresse = `http://127.0.0.1:${serveur.port}`
    const coffre = coffreDuMac()
    await poserAcces(coffre, adresse, JETON)
    const kua = await fenetre(coffre, adresse)
    for (const _ of reponses) await kua.acces.verifierSession()
    expect(lues).toBe(reponses.length + 1) // plus la lecture du démarrage
    await serveur.stop(true)
    await kua.acces.verifierSession()
    await repit()
    expect(kua.vue.etat().etape).toBe("connecte")
    expect(kua.moteur.jeton()).toBe(JETON)
    expect(coffre.contenu()).toContain(JETON)
  })

  it("session fermée vue au démarrage, en lisant la liste : l'écran le dit, et le moteur part sans l'accès", async () => {
    const serveur = await serveurDeKua()
    const { jeton } = await connectee(serveur)
    const coffre = coffreDuMac() // un autre Mac : la fenêtre d'ici est seule
    await poserAcces(coffre, serveur.adresse, jeton)
    await administrer(serveur, "revoquer", { adresse: INVITEE })
    const kua = await fenetre(coffre, serveur.adresse)
    await attendreRetrait(kua, coffre, "fermee")
    expect(kua.demandes()).toEqual([])
    expect(kua.acces.etat().kuaPanne).toBe("connexion")
    await repit()
    expect(deconnexions(serveur)).toEqual([]) // elle est déjà fermée
  })

  // --- Le panneau du compte -------------------------------------------------------------------

  it("le panneau du compte : l'adresse e-mail, gardée avec l'accès, puis la déconnexion d'une autre fenêtre", async () => {
    const serveur = await serveurDeKua()
    const { coffre } = await connectee(serveur)
    const kua = await fenetre(coffre, serveur.adresse)
    const panneau = await kua.ouvrirPanneau({ hideTopBar: true })
    expect(panneau.etats()).toEqual([{ etape: "connecte" }])
    await panneau.dire("compte")
    expect(panneau.etat()).toEqual({ etape: "connecte", session: true, courriel: INVITEE })
    const autre = await fenetre(coffre, serveur.adresse)
    await autre.vue.attendre("connecte")
    await autre.vue.dire("deconnecter")
    await panneau.attendre("adresse")
    // Un accès rangé avant que l'adresse e-mail soit gardée.
    await poserAcces(coffre, serveur.adresse, AUTRE_JETON)
    await panneau.attendre("connecte")
    expect(panneau.etat()).toEqual({ etape: "connecte", session: true })
    await panneau.dire("deconnecter")
    await panneau.attendre("adresse")
    await kua.vue.attendre("adresse")
    // L'écran de connexion couvre le panneau de l'agent, jamais celui du compte.
    const ecrans = (vue: typeof panneau) => new Set(vue.recus("kuaConnexionEtat").map(({ ecran }) => ecran))
    expect(ecrans(panneau)).toEqual(new Set([false]))
    expect(ecrans(kua.vue)).toEqual(new Set([true]))
  })

  it("rien de secret à la console ni au panneau, et l'adresse e-mail seulement dans l'état", async () => {
    const lignes = ecouterConsole()
    const serveur = await serveurDeKua()
    const { kua, coffre } = await connectee(serveur)
    coffre.scene.ineffacable = true
    kua.moteur.statuts[OUBLI] = [500, 500]
    await serveur.couper()
    await kua.vue.dire("deconnecter")
    await jusqua(() => kua.service.arrets === 1, "le moteur arrêté")
    await repit()
    expect(secretsDans(lignes.join("\n"))).toEqual([])
    expect(lignes.join("\n")).not.toContain(INVITEE)
    expect(secretsDans(JSON.stringify(kua.vue.messages))).toEqual([])
    const ailleurs = kua.vue.messages.filter(({ type }) => type !== "kuaConnexionEtat")
    expect(JSON.stringify(ailleurs)).not.toContain(INVITEE)
  })

  // --- Le vrai service, un vrai processus -----------------------------------------------------

  it("le moteur ne veut pas oublier : il est arrêté pour de bon, sans phrase d'erreur, puis relancé au jeton suivant", async () => {
    const serveur = await fauxServeur(liste(annonce()))
    const coffre = coffreDuMac()
    await poserAcces(coffre, serveur.adresse, JETON)
    const { service, etats, regler, connecter: lancer, pids, recus } = serviceReel(coffre, serveur.adresse)
    await lancer()
    const [premier] = pids()
    expect(recus(premier)).toEqual(["PUT"])
    regler({ oubli: 500, retenir: false })
    await service.kuaAcces.compte.deconnecter()
    await jusqua(() => service.getConnectionState() === "disconnected", "le service arrêté", 10_000)
    await jusqua(() => !vivant(premier!), "le moteur mort", 10_000)
    expect(recus(premier)).toEqual(["PUT", "DELETE", "DELETE"])
    await repit()
    expect(pids()).toHaveLength(1)

    regler({ oubli: 200, retenir: false })
    await poserAcces(coffre, serveur.adresse, AUTRE_JETON)
    await jusqua(() => service.getConnectionState() === "connected", "le service reparti", 10_000)
    expect(pids()).toHaveLength(2)
    expect(recus(pids()[1])).toEqual(["PUT"])
    expect(etats).not.toContain("error")
  }, 20_000)

  it("pendant son démarrage, il ne veut pas oublier : il est tué, et Kua repart sans l'accès, sans phrase d'erreur", async () => {
    const serveur = await fauxServeur(liste(annonce()))
    const coffre = coffreDuMac()
    await poserAcces(coffre, serveur.adresse, JETON)
    const { service, etats, regler, connecter: lancer, pids, recus } = serviceReel(coffre, serveur.adresse)
    regler({ oubli: 500, retenir: true })
    const lancement = lancer()
    await jusqua(() => recus(pids()[0]).length === 1, "le jeton en route", 10_000)
    await service.kuaAcces.compte.deconnecter()
    regler({ oubli: 500, retenir: false })
    await lancement
    expect(service.getConnectionState()).toBe("connected")
    const [premier, second] = pids()
    expect(recus(premier)).toEqual(["PUT", "DELETE", "DELETE"])
    await jusqua(() => !vivant(premier!), "le premier moteur mort", 10_000)
    expect(recus(second)).toEqual([])
    expect(etats).not.toContain("error")
  }, 20_000)
})
