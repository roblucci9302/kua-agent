// kua_change: essais de Kua (M4b-2, « vitesse et panne ») : notre serveur est absent quand Kua s'ouvre.
// L'extension relit la liste à la demande du panneau et la donne au moteur sans le relancer ; le panneau dit la panne par
// une carte, garde la demande et la laisse partir seule, une fois. Coutures : `creerAcces`, entre un faux serveur et un
// faux moteur ; KiloProvider, par les messages du panneau ; le vrai composeur (tests/fixtures/kua/serveur-absent.tsx).
import { afterEach, describe, expect, it } from "bun:test"
import type * as vscode from "vscode"
import { configurerModeles } from "../../../src/kua/modeles"
import { KiloConnectionService } from "../../../src/services/cli-backend/connection-service"
import { texteKua } from "../../../webview-ui/src/kua/textes"
import {
  AUTORISATION,
  JETON,
  MASQUE,
  POURVU,
  annonce,
  fauxMoteur,
  fauxPanneau,
  fauxServeur,
  fermerTout,
  liste,
  preparerAcces,
} from "./decor-acces"
import { jusqua } from "./decor-compte"
import { preparerFixture } from "./fixture"

const jouer = preparerFixture("serveur-absent")

afterEach(fermerTout)

const LISTE = liste(annonce())
const recus = ({ demandes }: { demandes: { chemin: string }[] }) => demandes.map(({ chemin }) => chemin)
/** La panne affichée, ou « aucune ». */
const panne = (acces: { etat?: () => { kuaPanne?: string } }) => acces.etat?.().kuaPanne ?? "aucune"

describe("kua serveur absent", () => {
  it("textes de la carte, en français et en anglais", () => {
    const textes = (langue: string) =>
      ["titre", "reseau", "acces", "gardee"].map((cle) => texteKua(langue, `kua.erreur.modeles.${cle}`))
    expect(textes("fr")).toEqual([
      "Kua ne joint pas ses modèles",
      "Vérifie ta connexion.",
      "Le service ne répond pas comme prévu.",
      "Ta demande est gardée.",
    ])
    expect(textes("en")).toEqual([
      "Kua can't reach its models",
      "Check your connection.",
      "The service isn't responding as expected.",
      "Your request is kept.",
    ])
  })

  it("relire : la liste revenue est donnée au moteur, sans lui redonner le jeton", async () => {
    const serveur = await fauxServeur(503)
    const moteur = await fauxMoteur()
    const { acces } = await preparerAcces({ serveur, moteur })
    expect(recus(moteur)).toEqual(["/kua/jeton"])
    serveur.scene.repondre = LISTE
    await acces.relire?.()
    expect(moteur.demandes[1]).toEqual({
      methode: "PUT",
      chemin: "/kua/modeles",
      autorisation: AUTORISATION,
      corps: JSON.stringify(configurerModeles(serveur.adresse, JSON.parse(LISTE))),
    })
    expect(moteur.demandes).toHaveLength(2)
    expect(serveur.demandes.map(({ autorisation }) => autorisation)).toEqual([`Bearer ${MASQUE}`, `Bearer ${MASQUE}`])
    expect(acces.etat()).toEqual({ vitesses: { "qwen/zorglub-9": 1 } })
  })

  it("un jeton jamais remis est donné au moteur dès qu'il arrive, avant la liste", async () => {
    const serveur = await fauxServeur(LISTE)
    const moteur = await fauxMoteur()
    const { acces, poserJeton } = await preparerAcces({ serveur, moteur, sansJeton: true })
    expect(recus(moteur)).toEqual([])
    await poserJeton()
    await jusqua(() => acces.pleine(), "la liste au moteur")
    expect(recus(moteur)).toEqual(["/kua/jeton", "/kua/modeles"])
    expect(moteur.demandes[0]?.corps).toBe(JSON.stringify({ jeton: MASQUE }))
  })

  it("relire sans aucun modèle : le moteur ne reçoit rien, et la panne reste", async () => {
    const serveur = await fauxServeur(503)
    const moteur = await fauxMoteur()
    const { acces } = await preparerAcces({ serveur, moteur })
    for (const reponse of [503, liste(), liste(annonce({ format: "inconnu" }))]) {
      serveur.scene.repondre = reponse
      await acces.relire?.()
    }
    expect(serveur.demandes).toHaveLength(4)
    expect(recus(moteur)).toEqual(["/kua/jeton"])
    expect(panne(acces)).toBe("acces")
  })

  it("panne « reseau » : le serveur ne répond pas ; elle devient « acces » quand il répond mal", async () => {
    const eteint = await fauxServeur(LISTE)
    await eteint.couper()
    const { acces } = await preparerAcces({ serveur: eteint, moteur: await fauxMoteur() })
    expect(panne(acces)).toBe("reseau")
    await fauxServeur(401, eteint.port)
    await acces.relire()
    expect(panne(acces)).toBe("acces")
  })

  it("panne « acces » : sans adresse, jeton refusé ou réponse invalide ; « connexion » : pas encore de jeton", async () => {
    const pannes = [panne((await preparerAcces({})).acces)]
    pannes.push(panne((await preparerAcces({ sansJeton: true })).acces))
    const sansJeton = await preparerAcces({ serveur: await fauxServeur(LISTE), sansJeton: true })
    expect(panne(sansJeton.acces)).toBe("connexion")
    for (const reponse of [401, "illisible", liste(), LISTE.padEnd(256 * 1024 + 1)])
      pannes.push(panne((await preparerAcces({ serveur: await fauxServeur(reponse) })).acces))
    expect(pannes).toEqual(Array.from({ length: 6 }, () => "acces"))
  })

  it("des demandes simultanées n'en font qu'une : une lecture, un envoi au moteur", async () => {
    const serveur = await fauxServeur(503)
    const moteur = await fauxMoteur()
    const { acces } = await preparerAcces({ serveur, moteur })
    const { promise, resolve } = Promise.withResolvers<void>()
    Object.assign(serveur.scene, { repondre: LISTE, retenue: promise })
    const relectures = [acces.relire?.(), acces.relire?.(), acces.relire?.()]
    resolve()
    await Promise.all(relectures)
    expect(serveur.demandes).toHaveLength(2)
    expect(recus(moteur)).toEqual(["/kua/jeton", "/kua/modeles"])
  })

  it("le moteur a déjà ses modèles : rien n'est demandé à personne", async () => {
    const serveur = await fauxServeur(LISTE)
    const moteur = await fauxMoteur()
    const { acces } = await preparerAcces({ serveur, moteur })
    expect(acces.pleine?.()).toBe(true)
    await acces.relire()
    expect(serveur.demandes).toHaveLength(1)
    expect(recus(moteur)).toEqual(["/kua/jeton"])
    expect(panne(acces)).toBe("aucune")
  })

  it("le moteur refuse la liste (une session travaille) : la panne reste, et la relecture suivante la redonne", async () => {
    const eteint = await fauxServeur(LISTE)
    await eteint.couper()
    const moteur = await fauxMoteur({ "/kua/modeles": 409 })
    const { acces } = await preparerAcces({ serveur: eteint, moteur })
    await fauxServeur(LISTE, eteint.port)
    await acces.relire?.()
    expect([recus(moteur).at(-1), acces.pleine?.(), panne(acces)]).toEqual(["/kua/modeles", false, "reseau"])
    moteur.statuts["/kua/modeles"] = 200
    await acces.relire()
    expect([recus(moteur).length, acces.pleine(), panne(acces)]).toEqual([3, true, "aucune"])
  })

  it("un échec inattendu ne lève pas et ne montre pas le jeton", async () => {
    const serveur = await fauxServeur(LISTE)
    const moteur = await fauxMoteur({ "/kua/jeton": 401 })
    const { acces, poserJeton } = await preparerAcces({ serveur, moteur, sansJeton: true })
    const lignes: unknown[] = []
    const vrais = { warn: console.warn, error: console.error }
    Object.assign(console, { warn: (...l: unknown[]) => lignes.push(l), error: (...l: unknown[]) => lignes.push(l) })
    try {
      await poserJeton()
      await jusqua(() => panne(acces) === "acces", "la panne « acces »")
      await acces.relire()
    } finally {
      Object.assign(console, vrais)
    }
    expect(recus(moteur)).toEqual(["/kua/jeton", "/kua/jeton"])
    expect(panne(acces)).toBe("acces")
    expect(lignes).toHaveLength(2)
    expect(JSON.stringify(lignes).includes(JETON)).toBe(false)
  })

  it("le service de connexion donne l'accès de son moteur aux panneaux", () => {
    const service = new KiloConnectionService({} as vscode.ExtensionContext)
    try {
      expect(typeof service.kuaAcces?.relire).toBe("function")
    } finally {
      service.dispose()
    }
  })

  it("le message des fournisseurs porte la raison de la panne, et la perd avec elle", async () => {
    const etat: { vitesses: object; kuaPanne?: string } = { vitesses: {}, kuaPanne: "reseau" }
    const { panneau, dernier } = await fauxPanneau({ etat: () => etat })
    await panneau.fetchAndSendProviders()
    expect(dernier("providersLoaded")?.kuaPanne).toBe("reseau")
    delete etat.kuaPanne
    await panneau.fetchAndSendProviders()
    expect(dernier("providersLoaded")).not.toHaveProperty("kuaPanne")
  })

  it("Réessayer : la liste est relue, et le panneau n'est prévenu que si la raison change", async () => {
    const etat = { vitesses: {}, kuaPanne: "reseau" }
    let relectures = 0
    let suivante = "reseau"
    const relire = async () => {
      relectures++
      etat.kuaPanne = suivante
    }
    const { panneau, recevoir, recus, dernier, relus } = await fauxPanneau({ etat: () => etat, pleine: () => false, relire })
    await panneau.fetchAndSendProviders()
    const avant = recus("providersLoaded").length
    await recevoir({ type: "kuaRelireModeles" })
    expect(relectures).toBe(1)
    expect(recus("providersLoaded")).toHaveLength(avant)
    suivante = "acces"
    await recevoir({ type: "kuaRelireModeles" })
    for (let essai = 0; essai < 50 && recus("providersLoaded").length === avant; essai++) await Bun.sleep(20)
    expect(dernier("providersLoaded")?.kuaPanne).toBe("acces")
    expect(relus.reglages).toBe(0)
  })

  it("Réessayer alors que le moteur a déjà ses modèles : ce panneau relit les fournisseurs et les réglages", async () => {
    let relectures = 0
    const kuaAcces = { etat: () => ({ vitesses: {} }), pleine: () => true, relire: async () => void relectures++ }
    const { recevoir, recus, relus } = await fauxPanneau(kuaAcces, () => POURVU)
    const avant = { listes: recus("providersLoaded").length, reglages: relus.reglages }
    await recevoir({ type: "kuaRelireModeles" })
    for (let essai = 0; essai < 50 && recus("providersLoaded").length === avant.listes; essai++) await Bun.sleep(20)
    expect(recus("providersLoaded").length).toBe(avant.listes + 1)
    expect(relus.reglages).toBe(avant.reglages + 1)
    expect(relectures).toBe(0)
  })

  it("deux panneaux : une seule lecture, et chacun relit les fournisseurs et les réglages quand le moteur a la liste", async () => {
    const serveur = await fauxServeur(503)
    const moteur = await fauxMoteur()
    const { acces } = await preparerAcces({ serveur, moteur })
    const fournisseurs = () => (acces.pleine() ? POURVU : { all: [], connected: [], default: {} })
    const panneaux = [await fauxPanneau(acces, fournisseurs), await fauxPanneau(acces, fournisseurs)]
    for (const { panneau } of panneaux) await panneau.fetchAndSendProviders()
    const { promise, resolve } = Promise.withResolvers<void>()
    Object.assign(serveur.scene, { repondre: LISTE, retenue: promise })
    const demandes = panneaux.map(({ recevoir }) => recevoir({ type: "kuaRelireModeles" }))
    resolve()
    await Promise.all(demandes)
    for (let essai = 0; essai < 50 && moteur.demandes.length < 2; essai++) await Bun.sleep(20)
    expect(recus(moteur)).toEqual(["/kua/jeton", "/kua/modeles"])
    expect(serveur.demandes).toHaveLength(2)
    const avant = panneaux.map(({ recus, relus }) => [recus("providersLoaded").length, relus.reglages])
    // Ce que le moteur annonce à tous une fois la liste en place.
    for (const { panneau } of panneaux) panneau.handleEvent({ type: "global.disposed", properties: {} })
    await Bun.sleep(200)
    expect(panneaux.map(({ recus, relus }) => [recus("providersLoaded").length, relus.reglages])).toEqual(
      avant.map(([listes, reglages]) => [listes! + 1, reglages! + 1]),
    )
    for (const { dernier } of panneaux) expect(dernier("providersLoaded")?.kuaPanne).toBeUndefined()
  })

  for (const [cas, regle] of [
    ["carte", "la carte : seulement moteur connecté, liste et réglages reçus, aucun modèle ; sa phrase selon la raison"],
    ["sans-defaut", "la liste sans son modèle par défaut, et une raison de panne : la carte aussi ; sans raison, il arrive"],
    ["conversation", "la carte aussi dans une conversation, et jamais deux cartes de panne à la fois"],
    ["reessayer", "Réessayer relit la liste, puis toutes les 10 s tant que la carte est là ; ensuite, plus rien"],
    ["gardee", "envoyée sans modèle, la demande reste dans le composeur, sans message, et part seule une fois"],
    ["reglages-dabord", "les réglages relus avant la liste : la demande part seule, une fois"],
    ["liste-dabord", "la liste avant les réglages : la demande attend les réglages, et part sur leur modèle"],
    ["retenue", "retenue avant la liste puis rendue sans modèle : tout son contenu revient, puis elle part seule"],
    ["retenues", "deux demandes retenues : rien n'est perdu, et rien ne part seul"],
    ["modifiee", "texte ou contexte changé pendant la panne : elle ne part pas seule"],
    ["autre-conversation", "une autre conversation est affichée à la réparation : elle reste en brouillon"],
    ["commande", "une commande est gardée et part seule, comme un message"],
    ["objectif", "un objectif garde son texte, et part à la main"],
    ["tache", "une tâche lancée depuis l'éditeur vient dans le composeur, puis part seule"],
    ["tache-tot", "une tâche lancée avant la liste, serveur absent : gardée elle aussi, puis part seule"],
    ["tache-tot-presente", "une tâche lancée avant la liste, serveur présent : elle attend, et part une fois"],
    ["liste-en-echec", "l'extension n'a pas pu relire la liste : la carte, qui redemande, puis part"],
    ["reglages-jamais-lus", "l'extension n'a jamais pu lire les réglages : la carte, jusqu'à leur lecture"],
    ["ouverture-normale", "à l'ouverture normale, la carte ne paraît à aucun moment"],
  ] as const) {
    it(
      `composeur : ${regle}`,
      async () => {
        await jouer(cas)
      },
      30_000,
    )
  }
})
