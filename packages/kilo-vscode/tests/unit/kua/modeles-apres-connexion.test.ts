// kua_change: essais propres à Kua. Connecté, le panneau montre ses modèles, quel que soit l'ordre des événements : la liste
// ET le modèle par défaut, que portent les réglages. Sans lui, le composeur dit « Sélectionner un modèle » pour toujours.
// Le vrai accès (acces.ts) entre un faux serveur de Kua et un faux moteur, et un vrai KiloProvider dont les lectures au
// moteur, réglages compris, rendent ce que ce moteur sait au moment où elles partent.
import { afterEach, describe, expect, it } from "bun:test"
import { annonce, fauxMoteur, fauxPanneau, fauxServeur, fermerTout, liste, preparerAcces } from "./decor-acces"

const MODELE = "kua/qwen/zorglub-9"
const VIDE = { all: [], connected: [], default: {} }
const PLEINE = {
  all: [{ id: "kua", name: "Kua", models: { "qwen/zorglub-9": { id: "qwen/zorglub-9", name: "Zorglub 9" } } }],
  connected: ["kua"],
  default: {},
}

afterEach(fermerTout)

async function jusqua(vrai: () => boolean, quoi: string) {
  for (let essai = 0; essai < 150; essai++) {
    if (vrai()) return
    await Bun.sleep(20)
  }
  throw new Error(`jamais vu : ${quoi}`)
}
const repit = () => Bun.sleep(150)

/** Une fenêtre dont le moteur vient de démarrer ; `sansJeton` : pas encore connectée. */
async function fenetre({ sansJeton = true, arrete = false } = {}) {
  const serveur = await fauxServeur(liste(annonce()))
  const moteur = await fauxMoteur()
  const { acces, depart, poserJeton } = await preparerAcces({ serveur, moteur: arrete ? undefined : moteur, sansJeton })
  const servi = () => !sansJeton || moteur.demandes.some(({ chemin }) => chemin === "/kua/modeles")
  /** Les lectures à venir : chacune prend la première consigne, et rien de spécial ensuite. */
  const scene: { reglages: (Promise<void> | "panne")[]; liste: (Promise<void> | "panne")[] } = { reglages: [], liste: [] }
  const lectures = { reglages: 0, liste: 0 }
  /** Ce que le moteur répond à un enregistrement des réglages. */
  const ecriture = { repondre: async (): Promise<unknown> => ({}) }
  async function lire<T>(quoi: "reglages" | "liste", data: T) {
    lectures[quoi]++
    const consigne = scene[quoi].shift()
    if (consigne === "panne") throw new Error("lecture coupée")
    await consigne // la réponse est déjà faite : elle dit ce que le moteur savait avant
    return { data }
  }
  const vue = await fauxPanneau(acces, () => VIDE, {}, {
    provider: { list: () => lire("liste", servi() ? PLEINE : VIDE) },
    config: {
      get: () => lire("reglages", { model: servi() ? MODELE : null }),
      overlay: async () => ({ data: {} }),
      overlayUpdate: () => ecriture.repondre(),
    },
    global: { config: { get: async () => ({ data: {} }) } },
  })
  const { panneau, dernier } = vue
  const montre = () => ({
    liste: (dernier("providersLoaded")?.connected as string[] | undefined)?.includes("kua") ?? false,
    modele: (dernier("configLoaded")?.config as { model?: string | null } | undefined)?.model ?? null,
    panne: dernier("providersLoaded")?.kuaPanne,
  })
  return {
    ...vue,
    acces,
    moteur,
    scene,
    lectures,
    montre,
    connecter: poserJeton,
    demarrer: () => depart.remettre(moteur.port, "mot-de-passe-d-essai"),
    /** Le vrai branchement du panneau au moteur, sans ce qui ne regarde pas les modèles. */
    initialiser: () => {
      for (const nom of ["checkConfigWarnings", "syncWebviewState", "flushPendingSessionRefresh", "seedSessionStatusMap"])
        panneau[nom] = async () => {}
      // as : une méthode privée, celle qui ouvre le panneau
      return (panneau as unknown as { doInitializeConnection: () => Promise<void> }).doInitializeConnection()
    },
    /** L'utilisateur enregistre un réglage ; le moteur répond après `retenue`, ou refuse. */
    enregistrer: (config: object, retenue?: Promise<void>, refus = false) => {
      const cible = { path: "/reglages.json", revision: "1", exists: true, writable: true, raw: {} }
      const targets = { global: { ...cible, scope: "global" }, project: { ...cible, scope: "project" } }
      ecriture.repondre = async () => {
        await retenue
        if (refus) throw new Error("écriture refusée")
        return { data: { effective: config, targets } }
      }
      // as : deux méthodes privées, celle qui autorise l'enregistrement et celle qui le fait
      const prive = panneau as unknown as {
        bindingsFor: (dossier: string, cibles: object) => { global: { id: string } }
        handleUpdateConfig: (...arguments_: unknown[]) => Promise<void>
      }
      const { id } = prive.bindingsFor("/projet", targets).global
      return prive.handleUpdateConfig({ share: "disabled" }, {}, [], [], id)
    },
    /** La page qui s'ouvre demande tout. */
    ouvrir: () => Promise.all([panneau.fetchAndSendProviders(), panneau.fetchAndSendConfig()]),
    donnee: () => jusqua(() => moteur.demandes.some(({ chemin }) => chemin === "/kua/modeles"), "la liste donnée au moteur"),
    annoncer: () => panneau.handleEvent({ type: "global.disposed", properties: {} }),
  }
}
type Fenetre = Awaited<ReturnType<typeof fenetre>>

const PRET = { liste: true, modele: MODELE, panne: undefined }
const attendrePret = async (kua: Fenetre) => {
  await jusqua(() => kua.acces.pleine(), "le moteur pourvu")
  await jusqua(() => Bun.deepEquals(kua.montre(), PRET), `les modèles à l'écran, au lieu de ${JSON.stringify(kua.montre())}`).catch(
    () => {},
  )
  await repit()
  expect(kua.montre()).toEqual(PRET)
}

describe("kua modeles apres connexion", () => {
  it("connecté avant le démarrage du moteur : la liste et son modèle, dès la première lecture", async () => {
    const kua = await fenetre({ sansJeton: false })
    await kua.ouvrir()
    await attendrePret(kua)
    expect(kua.lectures).toEqual({ reglages: 1, liste: 1 })
  })

  for (const quoi of ["reglages", "liste"] as const) {
    it(`connecté avant le démarrage du moteur, et la première lecture (${quoi}) échoue`, async () => {
      const kua = await fenetre({ sansJeton: false })
      kua.scene[quoi].push("panne")
      await kua.initialiser()
      await attendrePret(kua)
    })
  }

  it("connecté pendant le démarrage du moteur", async () => {
    const kua = await fenetre({ arrete: true })
    await kua.connecter()
    await kua.demarrer()
    await kua.ouvrir()
    await kua.donnee()
    kua.annoncer()
    await attendrePret(kua)
  })

  it("connecté après le démarrage du moteur", async () => {
    const kua = await fenetre()
    await kua.ouvrir()
    expect(kua.montre()).toEqual({ liste: false, modele: null, panne: "connexion" })
    await kua.connecter()
    await kua.donnee()
    kua.annoncer()
    await attendrePret(kua)
  })

  it("des réglages lus avant la liste, et rendus après les nouveaux, ne les remplacent pas", async () => {
    const kua = await fenetre()
    await kua.ouvrir()
    const { promise, resolve } = Promise.withResolvers<void>()
    kua.scene.reglages.push(promise)
    const ancienne = kua.panneau.fetchAndSendConfig()
    await kua.connecter()
    await kua.donnee()
    kua.annoncer()
    await jusqua(() => kua.montre().modele === MODELE, "les nouveaux réglages")
    const avant = kua.recus("configLoaded").length
    resolve()
    await ancienne
    const suivants = kua.recus("configLoaded").slice(avant)
    expect(suivants.map(({ config }) => (config as { model?: string | null }).model ?? null)).not.toContain(null)
    await attendrePret(kua)
  })

  it("l'annonce du moteur est manquée : le panneau relit quand même", async () => {
    const kua = await fenetre()
    await kua.ouvrir()
    await kua.connecter()
    await attendrePret(kua)
  })

  it("le flux du moteur est coupé pendant toute la connexion, et l'annonce perdue : relu quand il revient", async () => {
    const kua = await fenetre()
    await kua.initialiser()
    await kua.passer("connecting")
    await kua.connecter()
    await jusqua(() => kua.acces.pleine(), "le moteur pourvu")
    await repit()
    await kua.passer("connected")
    await attendrePret(kua)
  })

  it("la liste arrive au panneau avant la fin du don : la raison de la panne d'avant ne reste pas", async () => {
    const kua = await fenetre()
    await kua.ouvrir()
    const { promise, resolve } = Promise.withResolvers<void>()
    kua.moteur.scene.retenues = { "/kua/modeles": promise }
    await kua.connecter()
    await kua.donnee()
    kua.annoncer()
    await jusqua(() => kua.montre().liste, "la liste à l'écran")
    resolve()
    await attendrePret(kua)
  })

  for (const quoi of ["reglages", "liste"] as const) {
    it(`${quoi} : la lecture qui suit l'annonce échoue une fois`, async () => {
      const kua = await fenetre()
      await kua.ouvrir()
      await kua.connecter()
      await jusqua(() => kua.acces.pleine(), "le moteur pourvu")
      await repit()
      kua.scene[quoi].push("panne")
      kua.annoncer()
      await attendrePret(kua)
    })
  }

  it("des lectures qui échouent toujours : jamais de boucle", async () => {
    const kua = await fenetre()
    await kua.ouvrir()
    kua.scene.reglages.push(...Array<"panne">(1000).fill("panne"))
    await kua.connecter()
    await kua.donnee()
    kua.annoncer()
    await repit()
    const { reglages } = kua.lectures
    expect(reglages).toBeLessThan(8)
    await repit()
    expect(kua.lectures.reglages).toBe(reglages)
  })

  it("le don reste sans réponse mais la liste est dans le moteur, et l'annonce est perdue : elle vient avec son modèle", async () => {
    const kua = await fenetre()
    await kua.ouvrir()
    kua.moteur.statuts["/kua/modeles"] = 504
    await kua.connecter()
    await jusqua(() => kua.montre().panne === "acces", "la raison « acces » au panneau")
    await repit()
    expect(kua.montre()).toEqual({ liste: true, modele: MODELE, panne: "acces" })
  })

  for (const quoi of ["reglages", "liste"] as const) {
    it(`au retour du flux, ${quoi} : la lecture échoue encore ; la carte peut paraître, et Réessayer rend les modèles`, async () => {
      const kua = await fenetre()
      await kua.initialiser()
      expect(kua.montre().panne).toBe("connexion")
      await kua.passer("connecting")
      await kua.connecter()
      await jusqua(() => kua.acces.pleine(), "le moteur pourvu")
      await repit()
      kua.scene[quoi].push(...Array<"panne">(1000).fill("panne"))
      await kua.passer("connected")
      // « connexion », ou aucune raison, cacherait la carte, et avec elle Réessayer et sa redemande.
      await jusqua(() => kua.montre().panne === "acces", "la raison « acces » au panneau")
      await repit()
      const lues = kua.lectures[quoi]
      await repit()
      expect(kua.lectures[quoi]).toBe(lues)
      kua.scene[quoi].length = 0
      await kua.recevoir({ type: "kuaRelireModeles" })
      await attendrePret(kua)
    })
  }

  for (const refus of [false, true]) {
    it(`un enregistrement ${refus ? "refusé" : "réussi"} pendant la connexion : les réglages, pas relus pendant ce temps, le sont ensuite`, async () => {
      const kua = await fenetre()
      await kua.ouvrir()
      const { promise, resolve } = Promise.withResolvers<void>()
      const enregistrement = kua.enregistrer({ model: null }, promise, refus)
      await kua.connecter()
      await jusqua(() => kua.acces.pleine(), "le moteur pourvu")
      kua.annoncer()
      await repit()
      expect(kua.montre().modele).toBeNull()
      resolve()
      await enregistrement
      await attendrePret(kua)
    })
  }

  it("des réglages lus avant un enregistrement, et rendus après lui, ne l'effacent pas", async () => {
    const kua = await fenetre({ sansJeton: false })
    await kua.ouvrir()
    const { promise, resolve } = Promise.withResolvers<void>()
    kua.scene.reglages.push(promise)
    const ancienne = kua.panneau.fetchAndSendConfig()
    await kua.enregistrer({ model: MODELE, share: "disabled" })
    resolve()
    await ancienne
    await repit()
    expect(kua.panneau.cachedConfigMessage).toMatchObject({ config: { share: "disabled" } })
  })

  /** Ce que dit un panneau qui a relu et n'a toujours pas ses modèles : la carte s'en sert pour paraître. */
  const attendreEchecDit = async (kua: Fenetre) => {
    await jusqua(() => kua.dernier("providersLoaded")?.kuaEchec === true, "l'échec dit au panneau")
    await repit()
    expect(kua.dernier("providersLoaded")).toMatchObject({ kuaPanne: "acces", kuaEchec: true })
  }

  it("panneau invalidé, puis la lecture et la relecture de la liste échouent : la panne est dite, et Réessayer répare", async () => {
    const kua = await fenetre({ sansJeton: false })
    await kua.initialiser()
    await attendrePret(kua)
    kua.scene.liste.push("panne", "panne")
    kua.annoncer()
    await attendreEchecDit(kua)
    expect(kua.dernier("providersLoaded")).toMatchObject({ loadFailed: true, connected: [] })
    expect(kua.panneau.cachedProvidersMessage).toBeNull() // jamais gardée comme une vraie liste
    await kua.recevoir({ type: "kuaRelireModeles" })
    await attendrePret(kua)
    expect(kua.dernier("providersLoaded")).not.toHaveProperty("kuaEchec")
  })

  it("les réglages n'ont jamais pu être lus : la panne est dite, et Réessayer répare", async () => {
    const kua = await fenetre({ sansJeton: false })
    kua.scene.reglages.push(...Array<"panne">(1000).fill("panne"))
    await kua.initialiser()
    await attendreEchecDit(kua)
    expect(kua.recus("configLoaded")).toHaveLength(0)
    kua.scene.reglages.length = 0
    await kua.recevoir({ type: "kuaRelireModeles" })
    await attendrePret(kua)
    expect(kua.dernier("providersLoaded")).not.toHaveProperty("kuaEchec")
  })

  it("ouverture normale, connectée ou non : aucun échec n'est jamais dit", async () => {
    for (const sansJeton of [false, true]) {
      const kua = await fenetre({ sansJeton })
      await kua.initialiser()
      await repit()
      expect(kua.recus("providersLoaded").length).toBeGreaterThan(0)
      expect(kua.recus("providersLoaded").filter((message) => message.kuaEchec || message.loadFailed)).toEqual([])
    }
  })

  it("déconnecté pendant que la liste est donnée : le moteur n'a plus d'accès, et n'en reçoit pas d'autre", async () => {
    const kua = await fenetre()
    await kua.ouvrir()
    const { promise, resolve } = Promise.withResolvers<void>()
    kua.moteur.scene.retenues = { "/kua/modeles": promise }
    await kua.connecter()
    await kua.donnee()
    const retrait = kua.acces.compte.deconnecter()
    kua.annoncer()
    resolve()
    await retrait
    await jusqua(() => kua.moteur.jeton() === undefined, "l'accès oublié")
    await repit()
    expect(kua.moteur.jeton()).toBeUndefined()
    expect(kua.acces.compte.jeton()).toBeUndefined()
    expect(kua.moteur.demandes.at(-1)?.methode).toBe("DELETE")
  })
})
