// Couture : la passerelle vue de l'extérieur, son journal et la configuration. Ce qui est coupé, échu, limité ou mal
// formé est refusé, et rien de secret ne reste derrière.
import { describe, expect, test } from "bun:test"
import { lireConfiguration } from "../config.ts"
import {
  ADRESSE_ESSAI,
  ADRESSE_PUBLIQUE,
  INCONNUE,
  INVITEE,
  JOUR_MS,
  MINUTE_MS,
  SECRET_ADMIN,
  administrer,
  attendreRefus,
  cliquer,
  connecter,
  creerBancComptes,
  defiDe,
  demanderLien,
  echanger,
  espionner,
  hasard,
  inviter,
  lienRecu,
  lireJetonRendu,
  lireJson,
  ouvrir,
  poster,
  revoquer,
  vue,
} from "./compte-outils.ts"
import type { AppelNote, BancComptes, OptionsComptes } from "./compte-outils.ts"
import { JETON, amontNormal, creerBanc, demande, empreinteDe } from "./outils.ts"

const DUREE_TENTATIVE_MS = 15 * MINUTE_MS
const DUREE_JETON_MS = 180 * JOUR_MS

async function preparer(options: OptionsComptes = {}) {
  const banc = await creerBancComptes(options)
  await inviter(banc, INVITEE)
  return banc
}

const demanderModele = (banc: BancComptes, jeton: string) => banc.passerelle(demande("openai", { jeton }))
const refuseSession = async (reponse: Response) => attendreRefus(reponse, 401, "kua_session")
const refuseConnexion = async (reponse: Response) => attendreRefus(reponse, 401, "kua_connexion")

/** Demande un lien et dit s'il est parti. */
async function estParti(banc: BancComptes, adresse = INVITEE): Promise<boolean> {
  const avant = banc.envois.length
  await demanderLien(banc, adresse)
  return banc.envois.length > avant
}

describe("passerelle compte refus", () => {
  test("invitation coupée entre l'envoi et le clic : aucun code, même après une réinvitation", async () => {
    const banc = await preparer()
    const { tentative } = await demanderLien(banc, INVITEE)
    const lien = lienRecu(banc)
    await revoquer(banc, INVITEE)
    expect(await ouvrir(banc, lien)).toEqual({ tentative, erreur: "expire" })
    await inviter(banc, INVITEE)
    expect(await ouvrir(banc, lien)).toEqual({ tentative, erreur: "expire" })
    await connecter(banc)
  })

  test("invitation coupée pendant le clic, ou entre le clic et l'échange : rien", async () => {
    const pendant: { couper?: () => Promise<void> } = {}
    const banc = await preparer({
      service: (faux) => ({
        ...faux,
        confirmer: async (demandee) => {
          const adresse = await faux.confirmer(demandee)
          await pendant.couper?.()
          return adresse
        },
      }),
    })
    const essai = await demanderLien(banc, INVITEE)
    const code = await cliquer(banc, lienRecu(banc))
    await revoquer(banc, INVITEE)
    await refuseConnexion(await echanger(banc, { ...essai, code }))
    await inviter(banc, INVITEE)
    await refuseConnexion(await echanger(banc, { ...essai, code }))

    const { tentative } = await demanderLien(banc, INVITEE)
    pendant.couper = () => revoquer(banc, INVITEE)
    expect(await ouvrir(banc, lienRecu(banc))).toEqual({ tentative, erreur: "expire" })
  })

  test("jeton d'une invitation coupée : refusé dès la demande suivante, et après une réinvitation", async () => {
    const banc = await preparer()
    const jeton = await connecter(banc)
    expect((await demanderModele(banc, jeton)).status).toBe(200)
    await revoquer(banc, INVITEE)
    await refuseSession(await demanderModele(banc, jeton))
    await inviter(banc, INVITEE)
    await refuseSession(await demanderModele(banc, jeton))
    expect((await demanderModele(banc, await connecter(banc))).status).toBe(200)
  })

  test("déconnexion : ferme le jeton présenté et lui seul", async () => {
    const banc = await preparer()
    const [jeton, autre] = [await connecter(banc), await connecter(banc)]
    const deconnecter = (porteur?: string) => banc.passerelle(poster("/compte/deconnexion", undefined, porteur))
    expect((await deconnecter(jeton)).status).toBe(204)
    await refuseSession(await demanderModele(banc, jeton))
    await refuseSession(await deconnecter(jeton))
    await refuseSession(await deconnecter())
    expect((await demanderModele(banc, autre)).status).toBe(200)
    // Les jetons fixes restent valables à côté des comptes, et ne se ferment pas par cette route.
    await refuseSession(await deconnecter(JETON))
    expect((await demanderModele(banc, JETON)).status).toBe(200)
  })

  test("jeton échu après 180 jours", async () => {
    const banc = await preparer()
    const jeton = await connecter(banc)
    banc.avancer(DUREE_JETON_MS - 1)
    expect((await demanderModele(banc, jeton)).status).toBe(200)
    banc.avancer(1)
    await refuseSession(await demanderModele(banc, jeton))
  })

  test("quinze minutes pour ouvrir le lien et échanger le code", async () => {
    const banc = await preparer()
    const aTemps = await demanderLien(banc, INVITEE)
    banc.avancer(DUREE_TENTATIVE_MS - 1)
    const code = await cliquer(banc, lienRecu(banc))
    await lireJetonRendu(await echanger(banc, { ...aTemps, code }))

    const clicTardif = await demanderLien(banc, INVITEE)
    banc.avancer(DUREE_TENTATIVE_MS)
    expect(await ouvrir(banc, lienRecu(banc))).toEqual({ tentative: clicTardif.tentative, erreur: "expire" })

    const echangeTardif = await demanderLien(banc, INVITEE)
    const codeTardif = await cliquer(banc, lienRecu(banc))
    banc.avancer(DUREE_TENTATIVE_MS)
    await refuseConnexion(await echanger(banc, { ...echangeTardif, code: codeTardif }))
  })

  test("l'heure de fin annoncée est celle de la tentative et du jeton", async () => {
    const banc = await preparer()
    const verificateur = hasard()
    const reponse = await banc.passerelle(poster("/compte/lien", { adresse: INVITEE, defi: defiDe(verificateur) }))
    const { tentative, expire } = await lireJson(reponse)
    expect(expire).toBe("2026-12-23T08:15:00.000Z")
    await banc.finir()
    const code = await cliquer(banc, lienRecu(banc))
    const rendu = await lireJson(await echanger(banc, { tentative, verificateur, code }))
    expect(rendu.expire).toBe("2027-06-21T08:00:00.000Z")
  })

  test("trois liens par quart d'heure et dix par jour pour une adresse, révocation comprise", async () => {
    const banc = await preparer()
    await inviter(banc, "voisine@example.com")
    const envois: boolean[] = []
    for (let rang = 0; rang < 4; rang += 1) envois.push(await estParti(banc))
    expect(envois).toEqual([true, true, true, false])
    expect(banc.journal.at(-1)).toMatchObject({ evenement: "refus", action: "envoi", cause: "limite_adresse" })
    expect(await estParti(banc, "voisine@example.com")).toBe(true)
    await revoquer(banc, INVITEE)
    await inviter(banc, INVITEE)
    expect(await estParti(banc)).toBe(false)
    for (let rang = 3; rang < 10; rang += 1) {
      banc.avancer(DUREE_TENTATIVE_MS)
      expect(await estParti(banc)).toBe(true)
    }
    banc.avancer(DUREE_TENTATIVE_MS)
    expect(await estParti(banc)).toBe(false)
    banc.avancer(JOUR_MS)
    expect(await estParti(banc)).toBe(true)
  })

  test("limite du jour, tentatives ouvertes et adresse réseau : chacune arrête l'envoi, et le journal la nomme", async () => {
    const adresses = Array.from({ length: 4 }, (_, rang) => `invitee-${rang}@example.com`)
    const cas: { options: OptionsComptes; cause: string; attente: number }[] = [
      { options: { limites: { totalParJour: 3 } }, cause: "limite_totale", attente: JOUR_MS },
      { options: { limites: { ouvertes: 3 } }, cause: "limite_ouvertes", attente: DUREE_TENTATIVE_MS },
      {
        options: { limites: { sourceParQuart: 3 }, source: () => "192.0.2.1" },
        cause: "limite_source",
        attente: DUREE_TENTATIVE_MS,
      },
    ]
    for (const { options, cause, attente } of cas) {
      const banc = await preparer(options)
      for (const adresse of adresses) await inviter(banc, adresse)
      // Une inconnue n'use aucune limite : sinon n'importe qui fermerait la porte aux invitées.
      for (let rang = 0; rang < 4; rang += 1) await demanderLien(banc, INCONNUE)
      const envois: boolean[] = []
      for (const adresse of adresses) envois.push(await estParti(banc, adresse))
      expect(envois).toEqual([true, true, true, false])
      expect(banc.journal.at(-1)).toMatchObject({ evenement: "refus", action: "envoi", cause })
      expect(JSON.stringify(banc.journal)).not.toContain("192.0.2.1")
      banc.avancer(attente)
      expect(await estParti(banc, adresses[3])).toBe(true)
    }
  })

  test("sans réglage : cent envois par jour en tout, cinquante tentatives ouvertes, dix par adresse réseau", async () => {
    const banc = await preparer()
    const compter = async (prefixe: string, essais: number) => {
      let partis = 0
      for (let rang = 0; rang < essais; rang += 1) {
        const adresse = `${prefixe}-${rang}@example.com`
        await inviter(banc, adresse)
        if (await estParti(banc, adresse)) partis += 1
      }
      return partis
    }
    expect(await compter("un", 51)).toBe(50)
    banc.avancer(DUREE_TENTATIVE_MS)
    expect(await compter("deux", 50)).toBe(50)
    banc.avancer(DUREE_TENTATIVE_MS)
    expect(await compter("trois", 1)).toBe(0)

    const source = await preparer({ source: () => "192.0.2.1" })
    let partis = 0
    for (let rang = 0; rang < 11; rang += 1) {
      await inviter(source, `invitee-${rang}@example.com`)
      if (await estParti(source, `invitee-${rang}@example.com`)) partis += 1
    }
    expect(partis).toBe(10)
  })

  test("un envoi raté est journalisé et compte dans la limite ; la réponse ne le dit pas", async () => {
    const panne = { active: true }
    const banc = await preparer({
      service: (faux) => ({
        ...faux,
        envoyerLien: async (envoi) => {
          if (panne.active) throw new Error(`échec pour ${envoi.adresse} vers ${envoi.retour}`)
          return faux.envoyerLien(envoi)
        },
      }),
    })
    for (let rang = 0; rang < 3; rang += 1) await demanderLien(banc, INVITEE)
    const pannes = banc.journal.filter(({ evenement }) => evenement === "panne")
    expect(pannes.map(({ action }) => action)).toEqual(["envoi", "envoi", "envoi"])
    expect(JSON.stringify(banc.journal)).not.toMatch(/example\.com|retour=/)
    panne.active = false
    expect(await estParti(banc)).toBe(false)
    banc.avancer(DUREE_TENTATIVE_MS)
    expect(await estParti(banc)).toBe(true)
  })

  test("service en panne au clic : l'échec est journalisé, et le même lien marche ensuite", async () => {
    const panne = { active: true }
    const banc = await preparer({
      service: (faux) => ({
        ...faux,
        confirmer: async (demandee) => {
          if (panne.active) throw new Error(`échec : ${demandee.parametres} ${demandee.etat}`)
          return faux.confirmer(demandee)
        },
      }),
    })
    const essai = await demanderLien(banc, INVITEE)
    expect(await ouvrir(banc, lienRecu(banc))).toEqual({ tentative: essai.tentative, erreur: "expire" })
    expect(banc.journal.at(-1)).toMatchObject({ evenement: "panne", action: "retour" })
    panne.active = false
    await lireJetonRendu(await echanger(banc, { ...essai, code: await cliquer(banc, lienRecu(banc)) }))
  })

  test("administration sans secret, avec un faux, ou non réglée : la réponse de n'importe quel chemin", async () => {
    const banc = await preparer()
    const sansReglage = await creerBancComptes({ sansSecret: true })
    const quelconque = await vue(await banc.passerelle(poster("/admin/autre", { adresse: INVITEE })))
    expect(quelconque.statut).toBe(401)
    for (const geste of ["inviter", "revoquer", "lien-essai"]) {
      const corps = { adresse: geste === "inviter" ? INCONNUE : INVITEE }
      for (const secret of [undefined, "", `${SECRET_ADMIN}x`, SECRET_ADMIN.slice(1), await empreinteDe(SECRET_ADMIN)])
        expect(await vue(await banc.passerelle(poster(`/admin/${geste}`, corps, secret)))).toEqual(quelconque)
      expect(await vue(await sansReglage.passerelle(poster(`/admin/${geste}`, corps, SECRET_ADMIN)))).toEqual(quelconque)
      // Avec un jeton valable, rien de plus qu'un chemin inconnu.
      await attendreRefus(await banc.passerelle(poster(`/admin/${geste}`, corps, JETON)), 400, "kua_route")
    }
    expect(await estParti(banc, INCONNUE)).toBe(false)
    expect(await estParti(banc)).toBe(true)
  })

  test("administration mal remplie : refusée, rien ne change", async () => {
    const banc = await preparer()
    const autre = "autre@example.com"
    for (const corps of [undefined, "{", [], { adresse: "a@b@example.com" }, { adresse: autre, essai: "false" }])
      await attendreRefus(await administrer(banc, "inviter", corps), 400, "kua_demande")
    await attendreRefus(await administrer(banc, "revoquer", { adresse: autre }), 400, "kua_demande")
    expect(await estParti(banc, autre)).toBe(false)
  })

  test("sans comptes réglés, aucune de ces routes n'existe", async () => {
    const { passerelle } = await creerBanc(amontNormal("openai"))
    for (const chemin of ["/compte/lien", "/compte/jeton", "/compte/deconnexion", "/admin/inviter"])
      await attendreRefus(await passerelle(poster(chemin, {}, JETON)), 400, "kua_route")
    // Et elles existent dès que les comptes le sont.
    const banc = await preparer()
    await attendreRefus(await banc.passerelle(poster("/compte/lien", {}, JETON)), 400, "kua_demande")
  })

  test("demande de lien mal formée : 400 avant toute recherche", async () => {
    const notes: AppelNote[] = []
    const banc = await preparer({ comptes: (memoire) => espionner(memoire, notes) })
    notes.length = 0
    const defi = defiDe(hasard())
    const kelvin = `\u212A${INVITEE}`
    const longue = `${"a".repeat(255 - "@example.com".length)}@example.com`
    const adresses = ["", "sans-arobase", "a@b@example.com", "é@example.com", kelvin, longue, "a b@example.com"]
    const listes = ["a@example.com,b@example.com", "a@example.com\nb@example.com", "<a@example.com>", 42, null, [INVITEE]]
    const corps: unknown[] = [...adresses, ...listes].map((adresse) => ({ adresse, defi }))
    corps.push({ adresse: INVITEE }, { adresse: INVITEE, defi: "court" }, { adresse: INVITEE, defi: `${defi}=` })
    corps.push(undefined, "{", "[]", "null", { adresse: INVITEE, defi, remplissage: "a".repeat(4096) })
    corps.push(JSON.stringify({ adresse: INVITEE, defi }) + " ".repeat(4096)) // valable même une fois tronqué
    for (const mauvais of corps)
      await attendreRefus(await banc.passerelle(poster("/compte/lien", mauvais)), 400, "kua_demande")
    await banc.finir()
    expect(notes).toEqual([])
    const juste = `${"a".repeat(254 - "@example.com".length)}@example.com`
    expect((await banc.passerelle(poster("/compte/lien", { adresse: juste, defi }))).status).toBe(200)
  })

  test("échange mal formé : la même réponse que tout autre échec", async () => {
    const banc = await preparer()
    const essai = await demanderLien(banc, INVITEE)
    const attendue = await vue(await echanger(banc, { ...essai, code: hasard() }))
    expect(attendue.statut).toBe(401)
    const corps: unknown[] = [undefined, "{", "[]", {}, { ...essai, code: 42 }, { ...essai, tentative: "constructor" }]
    corps.push({ ...essai, code: hasard(), remplissage: "a".repeat(4096) })
    for (const mauvais of corps)
      expect(await vue(await banc.passerelle(poster("/compte/jeton", mauvais)))).toEqual(attendue)
  })

  test("aucune réponse de compte n'est gardée en cache, et le navigateur ne dit pas d'où il vient", async () => {
    const banc = await preparer()
    const essai = await demanderLien(banc, INVITEE)
    const clic = await banc.passerelle(new Request(lienRecu(banc)))
    expect(clic.headers.get("referrer-policy")).toBe("no-referrer")
    const reponses = [
      clic,
      await banc.passerelle(new Request(`${ADRESSE_PUBLIQUE}/compte/retour`)),
      await banc.passerelle(poster("/compte/lien", { adresse: INVITEE, defi: defiDe(hasard()) })),
      await banc.passerelle(poster("/compte/lien", {})),
      await echanger(banc, essai),
      await banc.passerelle(poster("/compte/deconnexion")),
      await administrer(banc, "inviter", { adresse: INVITEE }),
      await administrer(banc, "inviter", {}),
    ]
    expect(reponses.map(({ status }) => status)).toEqual([302, 302, 200, 400, 401, 401, 200, 400])
    for (const reponse of reponses) expect(reponse.headers.get("cache-control")).toBe("no-store")
  })

  test("le journal ne garde ni adresse, ni jeton, ni code, ni vérificateur, ni tentative, ni secret", async () => {
    const banc = await preparer()
    await inviter(banc, ADRESSE_ESSAI, true)
    const essai = await demanderLien(banc, INVITEE)
    const lien = lienRecu(banc)
    await echanger(banc, { ...essai, code: hasard() })
    const code = await cliquer(banc, lien)
    const jeton = await lireJetonRendu(await echanger(banc, { ...essai, code }))
    await demanderLien(banc, INCONNUE)
    await demanderLien(banc, ADRESSE_ESSAI)
    const lienEssai = String((await lireJson(await administrer(banc, "lien-essai", { adresse: ADRESSE_ESSAI }))).lien)
    await (await demanderModele(banc, jeton)).text()
    await banc.passerelle(poster("/compte/deconnexion", undefined, jeton))
    await ouvrir(banc, lien)
    await revoquer(banc, INVITEE)
    await administrer(banc, "revoquer", { adresse: INCONNUE })
    const lignes = JSON.stringify(banc.journal)
    const vues = banc.journal.map(({ action }) => action)
    for (const action of ["lien", "envoi", "retour", "jeton", "deconnexion", "inviter", "revoquer", "lien-essai"] as const)
      expect(vues).toContain(action)
    const secrets = [INVITEE, INCONNUE, ADRESSE_ESSAI, "example.com", SECRET_ADMIN, jeton, code]
    secrets.push(essai.verificateur, defiDe(essai.verificateur), essai.tentative)
    for (const adresse of [lien, lienEssai]) secrets.push(...new URL(adresse).searchParams.values())
    for (const secret of secrets) expect(lignes).not.toContain(secret)
  })

  test("une tentative est oubliée au bout d'un jour", async () => {
    const banc = await preparer()
    const { tentative } = await demanderLien(banc, INVITEE)
    const lien = lienRecu(banc)
    banc.avancer(JOUR_MS)
    expect(await ouvrir(banc, lien)).toEqual({ tentative, erreur: "expire" })
    await demanderLien(banc, INVITEE)
    expect(await ouvrir(banc, lien)).toEqual({ erreur: "expire" })
  })

  test("configuration : les deux variables de compte rendent les jetons facultatifs, une seule est refusée", async () => {
    const comptes = { KUA_ADRESSE_PUBLIQUE: `${ADRESSE_PUBLIQUE}/`, KUA_SECRET_ADMIN: SECRET_ADMIN }
    const lue = lireConfiguration({ KUA_PASSERELLE_PORT: "0", ...comptes })
    expect(lue.jetons).toEqual([])
    expect(lue.comptes).toEqual({ adressePublique: ADRESSE_PUBLIQUE, secretAdmin: SECRET_ADMIN })
    const jetons = JSON.stringify([{ empreinte: await empreinteDe(JETON), compte: "essai" }])
    const avecJetons = { KUA_PASSERELLE_PORT: "0", KUA_PASSERELLE_JETONS: jetons }
    expect(lireConfiguration({ ...avecJetons, ...comptes }).jetons.length).toBe(1)
    expect(lireConfiguration(avecJetons).comptes).toBeUndefined()

    const mauvais: Record<string, string | undefined>[] = [
      { KUA_SECRET_ADMIN: undefined },
      { KUA_SECRET_ADMIN: "valeur-fautive" },
      { KUA_SECRET_ADMIN: `valeur-fautive ${"a".repeat(32)}` },
      { KUA_ADRESSE_PUBLIQUE: undefined },
      { KUA_ADRESSE_PUBLIQUE: "http://valeur-fautive.example" },
      { KUA_PASSERELLE_JETONS: "valeur-fautive" },
    ]
    for (const ecart of mauvais) {
      let message = "aucun refus"
      try {
        lireConfiguration({ ...avecJetons, ...comptes, ...ecart })
      } catch (erreur) {
        message = String(erreur)
      }
      expect(message).toContain(Object.keys(ecart)[0]!)
      expect(message).not.toContain("valeur-fautive")
    }
  })
})
