// Couture : la passerelle vue de l'extérieur, tenue par un voleur. Chaque vol est suivi du parcours honnête, qui doit
// réussir : un refus de tout ne prouverait rien.
import { describe, expect, test } from "bun:test"
import {
  ADRESSE_ESSAI,
  ADRESSE_PUBLIQUE,
  INVITEE,
  administrer,
  attendreRefus,
  cliquer,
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
} from "./compte-outils.ts"
import type { AppelNote, OptionsComptes } from "./compte-outils.ts"

const ECHECS_PERMIS = 4

async function preparer(options: OptionsComptes = {}) {
  const banc = await creerBancComptes(options)
  await inviter(banc, INVITEE)
  return banc
}

const refuse = async (reponse: Response) => attendreRefus(reponse, 401, "kua_connexion")

describe("passerelle compte vol", () => {
  test("lien demandé au nom d'une invitée : son clic ne donne rien à qui n'a que le vérificateur", async () => {
    const banc = await preparer()
    const voleur = await demanderLien(banc, INVITEE)
    await refuse(await echanger(banc, voleur))
    const code = await cliquer(banc, lienRecu(banc))
    await refuse(await echanger(banc, voleur))
    await refuse(await echanger(banc, { ...voleur, code: hasard() }))
    // Seul qui tient les deux entre : le Kua qui a demandé, sur l'ordinateur où le lien s'est ouvert.
    await lireJetonRendu(await echanger(banc, { ...voleur, code }))
  })

  test("un code deviné avant le clic ne vaut rien", async () => {
    const banc = await preparer()
    const essai = await demanderLien(banc, INVITEE)
    for (const code of ["", "undefined", hasard(), null]) await refuse(await echanger(banc, { ...essai, code }))
    await lireJetonRendu(await echanger(banc, { ...essai, code: await cliquer(banc, lienRecu(banc)) }))
  })

  test("le code sans le bon vérificateur ne rend rien, même avec le défi à sa place", async () => {
    const banc = await preparer()
    const { tentative, verificateur } = await demanderLien(banc, INVITEE)
    const code = await cliquer(banc, lienRecu(banc))
    await refuse(await echanger(banc, { tentative, code }))
    await refuse(await echanger(banc, { tentative, code, verificateur: hasard() }))
    await refuse(await echanger(banc, { tentative, code, verificateur: defiDe(verificateur) }))
    await lireJetonRendu(await echanger(banc, { tentative, code, verificateur }))
  })

  test("le code d'une autre tentative ne rend rien", async () => {
    const banc = await preparer()
    const premiere = await demanderLien(banc, INVITEE)
    const codePremiere = await cliquer(banc, lienRecu(banc))
    const seconde = await demanderLien(banc, INVITEE)
    const codeSeconde = await cliquer(banc, lienRecu(banc))
    await refuse(await echanger(banc, { ...premiere, code: codeSeconde }))
    await refuse(await echanger(banc, { ...seconde, code: codePremiere }))
    await lireJetonRendu(await echanger(banc, { ...premiere, code: codePremiere }))
    await lireJetonRendu(await echanger(banc, { ...seconde, code: codeSeconde }))
  })

  test("un code rejoué ne rend pas un second jeton", async () => {
    const banc = await preparer()
    const essai = await demanderLien(banc, INVITEE)
    const code = await cliquer(banc, lienRecu(banc))
    await lireJetonRendu(await echanger(banc, { ...essai, code }))
    await refuse(await echanger(banc, { ...essai, code }))
  })

  test("deux échanges simultanés : un seul jeton", async () => {
    const banc = await preparer()
    const essai = await demanderLien(banc, INVITEE)
    const code = await cliquer(banc, lienRecu(banc))
    const reponses = await Promise.all([echanger(banc, { ...essai, code }), echanger(banc, { ...essai, code })])
    expect(reponses.map(({ status }) => status).sort()).toEqual([200, 401])
  })

  test("cinq échecs ferment la tentative ; quatre la laissent ouverte", async () => {
    const banc = await preparer()
    for (const echecs of [ECHECS_PERMIS, ECHECS_PERMIS + 1]) {
      const essai = await demanderLien(banc, INVITEE)
      const code = await cliquer(banc, lienRecu(banc))
      for (let rang = 0; rang < echecs; rang += 1) await refuse(await echanger(banc, { ...essai, code: hasard() }))
      const reponse = await echanger(banc, { ...essai, code })
      if (echecs === ECHECS_PERMIS) await lireJetonRendu(reponse)
      else await refuse(reponse)
    }
  })

  test("adresse confirmée autre que celle demandée : aucun code, même si elle est invitée", async () => {
    const autre = "autre@example.com"
    const confirmee = { adresse: autre }
    const banc = await preparer({
      service: (faux) => ({
        ...faux,
        confirmer: async (demande) => ((await faux.confirmer(demande)) === undefined ? undefined : confirmee.adresse),
      }),
    })
    await inviter(banc, autre)
    const essai = await demanderLien(banc, INVITEE)
    expect(await ouvrir(banc, lienRecu(banc))).toEqual({ tentative: essai.tentative, erreur: "expire" })
    confirmee.adresse = INVITEE.toUpperCase()
    await lireJetonRendu(await echanger(banc, { ...essai, code: await cliquer(banc, lienRecu(banc)) }))
  })

  test("un lien dont le service ne reconnaît pas la preuve ne rend aucun code", async () => {
    const banc = await preparer()
    const { tentative } = await demanderLien(banc, INVITEE)
    const lien = new URL(lienRecu(banc))
    const retour = lien.searchParams.get("retour") ?? ""
    const nu = `${ADRESSE_PUBLIQUE}/compte/retour?retour=${retour}`
    expect(nu).not.toBe(lien.href)
    expect(await ouvrir(banc, nu)).toEqual({ tentative, erreur: "expire" })
    await cliquer(banc, lien.href)
  })

  test("le secret d'administration n'ouvre pas le compte d'une invitée", async () => {
    const notes: AppelNote[] = []
    const banc = await preparer({ service: (faux) => espionner(faux, notes) })
    await demanderLien(banc, INVITEE)
    notes.length = 0
    await attendreRefus(await administrer(banc, "lien-essai", { adresse: INVITEE }), 400, "kua_demande")
    // Ni en changeant la marque de son invitation, avant ou après l'avoir coupée.
    await attendreRefus(await administrer(banc, "inviter", { adresse: INVITEE, essai: true }), 400, "kua_demande")
    await attendreRefus(await administrer(banc, "lien-essai", { adresse: INVITEE }), 400, "kua_demande")
    await administrer(banc, "revoquer", { adresse: INVITEE })
    await attendreRefus(await administrer(banc, "inviter", { adresse: INVITEE, essai: true }), 400, "kua_demande")
    expect(notes.map(({ nom }) => nom)).not.toContain("lienSansEnvoi")
    expect(notes.at(-1)).toEqual({ nom: "retirer", parametres: [INVITEE] })

    await inviter(banc, ADRESSE_ESSAI, true)
    await attendreRefus(await administrer(banc, "inviter", { adresse: ADRESSE_ESSAI }), 400, "kua_demande")
    await demanderLien(banc, ADRESSE_ESSAI)
    const permis = await administrer(banc, "lien-essai", { adresse: ADRESSE_ESSAI })
    expect((await lireJson(permis)).lien).toBeString()
  })

  test("secret de retour inconnu, absent, ou tentative à sa place : le service n'est pas appelé", async () => {
    const notes: AppelNote[] = []
    const banc = await preparer({ service: (faux) => espionner(faux, notes) })
    const { tentative } = await demanderLien(banc, INVITEE)
    const lien = lienRecu(banc)
    notes.length = 0
    for (const retour of [hasard(), tentative, "", "a"]) {
      const force = new URL(lien)
      force.searchParams.set("retour", retour)
      expect(await ouvrir(banc, force.href)).toEqual({ erreur: "expire" })
    }
    expect(await ouvrir(banc, `${ADRESSE_PUBLIQUE}/compte/retour`)).toEqual({ erreur: "expire" })
    expect(notes).toEqual([])
    await cliquer(banc, lien)
    await ouvrir(banc, lien) // déjà ouvert : inutile de le confirmer
    expect(notes.map(({ nom }) => nom)).toEqual(["confirmer"])
  })

  test("un lien déjà ouvert ne rend pas un second code, et le premier reste bon", async () => {
    const banc = await preparer()
    const essai = await demanderLien(banc, INVITEE)
    const code = await cliquer(banc, lienRecu(banc))
    expect(await ouvrir(banc, lienRecu(banc))).toEqual({ tentative: essai.tentative, erreur: "expire" })
    await lireJetonRendu(await echanger(banc, { ...essai, code }))
  })

  test("deux clics simultanés : un seul code", async () => {
    const banc = await preparer()
    await demanderLien(banc, INVITEE)
    const lien = lienRecu(banc)
    const retours = await Promise.all([ouvrir(banc, lien), ouvrir(banc, lien)])
    expect(retours.filter(({ code }) => code !== undefined).length).toBe(1)
  })

  test("le magasin ne reçoit jamais un jeton, un code, un vérificateur ni un secret de retour", async () => {
    const notes: AppelNote[] = []
    const banc = await preparer({ comptes: (memoire) => espionner(memoire, notes) })
    const essai = await demanderLien(banc, INVITEE)
    const lien = lienRecu(banc)
    const code = await cliquer(banc, lien)
    const jeton = await lireJetonRendu(await echanger(banc, { ...essai, code }))
    const recus = JSON.stringify(notes)
    expect(recus).toContain("echanger")
    const retour = new URL(lien).searchParams.get("retour") ?? ""
    expect(retour).toHaveLength(43)
    for (const secret of [jeton, code, essai.verificateur, retour]) expect(recus).not.toContain(secret)
  })
})
