// Couture : la passerelle, avec des modèles au nom inventé que seule la table connaît, un par format ouvert.
import { describe, expect, test } from "bun:test"
import type { Modele } from "../prix.ts"
import type { NomFournisseur, Objet, Usage } from "../types.ts"
import {
  DOLLAR,
  FLUX,
  JOUR,
  PIXEL,
  USAGE_ATTENDU,
  amontNormal,
  corpsCourt,
  creerBanc,
  demande,
  demandeImagee,
  fluxOctets,
  formatDe,
  jetonsReserves,
  lireListe,
  recu,
  reponseFlux,
} from "./outils.ts"
import type { Amont, OptionsBanc } from "./outils.ts"

const OUVERTS: NomFournisseur[] = ["anthropic", "openai", "qwen"]
const SORTIE = 700
const JETONS_IMAGE = 20_000
const GRAND = 1000 * DOLLAR
const nomInvente = (fournisseur: NomFournisseur) => `zorglub-9-${fournisseur}`

const inventer = (fournisseur: NomFournisseur, ecart: Partial<Modele> = {}): Modele => ({
  fournisseur,
  id: nomInvente(fournisseur),
  nom: "Zorglub 9",
  role: "fort",
  contexte: 300_000,
  sortieMax: SORTIE,
  outils: true,
  images: true,
  pdf: false,
  temperature: false,
  poidsOuverts: true,
  champReflexion: "pensees",
  reflexion: { niveaux: ["doux", "fort"], interrupteur: true },
  jetonsParImage: JETONS_IMAGE,
  sortieBornee: "essai réel du 1er janvier",
  paliers: [
    { jusqua: 50_000, entree: 3, cacheLecture: 0.5, cacheEcriture: 4, cacheEcritureLongue: 6, sortie: 20 },
    { jusqua: null, entree: 6, cacheLecture: 1, cacheEcriture: 8, cacheEcritureLongue: 12, sortie: 40 },
  ],
  ...ecart,
})
const TABLE_INVENTEE = OUVERTS.map((fournisseur) => inventer(fournisseur))

/** Les prix du premier palier ci-dessus, en nanodollars par jeton. */
const coutInvente = (usage: Usage) =>
  usage.entree * 3000 +
  usage.cacheLecture * 500 +
  usage.cacheEcriture * 4000 +
  usage.cacheEcritureLongue * 6000 +
  usage.sortie * 20_000

/** Une réponse sans usage : la réservation entière reste. */
const muet: Amont = () => reponseFlux(fluxOctets([": rien\n\n"]))
/** Les fermetures sont celles du code : ces fournisseurs sont vraiment ouverts. */
const bancInvente = (amont: Amont, options: OptionsBanc = {}) =>
  creerBanc(amont, { table: TABLE_INVENTEE, fermeturesDuCode: true, ...options })
const corpsInvente = (fournisseur: NomFournisseur): Objet => ({ ...corpsCourt(fournisseur), model: nomInvente(fournisseur) })

describe("passerelle modele inconnu", () => {
  test("ajouté à la seule table, il est proposé avec ses capacités", async () => {
    const { passerelle } = await bancInvente(muet)
    const modeles = await lireListe(passerelle)
    expect(modeles.map(({ fournisseur, format, modele }) => [fournisseur, format, modele])).toEqual(
      OUVERTS.map((fournisseur) => [fournisseur, formatDe(fournisseur), nomInvente(fournisseur)]),
    )
    for (const modele of modeles) {
      expect(modele.nom).toBe("Zorglub 9")
      expect(modele.contexte).toBe(200_000 + SORTIE) // la plus longue entrée annoncée, plus sa sortie
      expect(modele.sortieMax).toBe(SORTIE)
      expect(modele.reflexion).toEqual({ niveaux: ["doux", "fort"], interrupteur: true })
      expect(modele.champReflexion).toBe("pensees")
      expect(modele.vitesse).toBe(1)
    }
  })

  test("il répond dans chaque format, avec sa borne de sortie et son niveau de réflexion, et se règle à son prix", async () => {
    const attendus: [NomFournisseur, Objet, Objet][] = [
      ["anthropic", { output_config: { effort: "doux" } }, { max_tokens: SORTIE }],
      ["openai", { reasoning: { effort: "doux" } }, { max_output_tokens: SORTIE }],
      ["qwen", { reasoning_effort: "doux" }, { max_completion_tokens: SORTIE }],
    ]
    for (const [fournisseur, reflexion, borne] of attendus) {
      const { passerelle, magasin, appels } = await bancInvente(amontNormal(fournisseur))
      const reponse = await passerelle(demande(fournisseur, { corps: { ...corpsInvente(fournisseur), ...reflexion } }))
      expect(reponse.status).toBe(200)
      expect(await reponse.text()).toBe(FLUX[formatDe(fournisseur)].join(""))
      expect(recu(appels).corps).toMatchObject({ model: nomInvente(fournisseur), ...reflexion, ...borne })
      const usage = USAGE_ATTENDU[formatDe(fournisseur)]
      const [ligne] = await magasin.releve()
      expect(ligne).toMatchObject({ fournisseur, modele: nomInvente(fournisseur), usage, cout: coutInvente(usage) })
      expect(await magasin.depense(JOUR)).toBe(coutInvente(usage))
    }
  })

  test("une image réserve son propre forfait, au jeton près", async () => {
    for (const fournisseur of OUVERTS)
      for (const images of [1, 2]) {
        const { passerelle, magasin, appels } = await bancInvente(muet)
        const envoi = demandeImagee(fournisseur, nomInvente(fournisseur), images)
        await (await passerelle(demande(fournisseur, envoi))).text()
        const entree = jetonsReserves(recu(appels)) + images * (JETONS_IMAGE - PIXEL.length)
        expect(entree).toBeLessThan(50_000)
        expect(await magasin.depense(JOUR)).toBe(entree * 4000 + SORTIE * 20_000)
      }
  })

  test("le plafond le refuse comme les autres : trop cher à lui seul, ou compte épuisé", async () => {
    for (const fournisseur of OUVERTS) {
      const envoi = { corps: corpsInvente(fournisseur) }
      const large = await bancInvente(muet)
      await (await large.passerelle(demande(fournisseur, envoi))).text()
      const juste = jetonsReserves(recu(large.appels)) * 4000 + SORTIE * 20_000
      expect(await large.magasin.depense(JOUR)).toBe(juste)

      const court = await bancInvente(muet, { plafonds: { global: juste - 1, compte: GRAND } })
      expect((await court.passerelle(demande(fournisseur, envoi))).status).toBe(413)
      expect(court.appels.length).toBe(0)

      const epuise = await bancInvente(muet, { plafonds: { global: GRAND, compte: juste } })
      for (const statut of [200, 402]) {
        const reponse = await epuise.passerelle(demande(fournisseur, envoi))
        await reponse.text()
        expect(reponse.status).toBe(statut)
      }
      expect(epuise.appels.length).toBe(1)
    }
  })

  test("sans preuve que sa sortie est bornée, il répond 424 sans appel et manque à la liste ; ses voisins restent servis", async () => {
    for (const fournisseur of OUVERTS) {
      const voisin = inventer(fournisseur, { id: "voisin-ouvert" })
      const table = [inventer(fournisseur, { sortieBornee: undefined }), voisin]
      const { passerelle, magasin, appels, journal } = await bancInvente(amontNormal(fournisseur), { table })
      const refus = await passerelle(demande(fournisseur, { corps: corpsInvente(fournisseur) }))
      expect(refus.status).toBe(424)
      expect(refus.headers.get("x-kua-erreur")).toBe("kua_fournisseur")
      expect(journal.at(-1)).toMatchObject({ evenement: "refus", modele: nomInvente(fournisseur), cause: "ferme" })
      expect(appels.length).toBe(0)
      expect(await magasin.depense(JOUR)).toBe(0)
      expect((await lireListe(passerelle)).map(({ modele }) => modele)).toEqual([voisin.id])
      const corps = { ...corpsInvente(fournisseur), model: voisin.id }
      expect((await passerelle(demande(fournisseur, { corps }))).status).toBe(200)
    }
  })
})
