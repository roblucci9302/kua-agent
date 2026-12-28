// Couture : la passerelle et son magasin ; le montant réservé se calcule depuis le corps que reçoit l'amont.
import { describe, expect, test } from "bun:test"
import {
  DOLLAR,
  FORMATS,
  FOURNISSEURS,
  JOUR,
  PIXEL,
  SORTIE_MAX,
  USAGE_ATTENDU,
  amontNormal,
  corpsCourt,
  coutDe,
  creerBanc,
  demande,
  demandeImagee,
  fluxOctets,
  formatDe,
  jetonsReserves,
  montantReserve,
  reponseFlux,
  reponseJson,
  recu,
} from "./outils.ts"
import type { Amont } from "./outils.ts"
import { creerHasard, reponseFacturee, tirerDemande } from "./facture.ts"
import { TABLE } from "../prix.ts"
import type { NomFournisseur } from "../types.ts"

const GRAND = 1000 * DOLLAR
/** Une réponse sans usage : la réservation entière reste. */
const muet: Amont = () => reponseFlux(fluxOctets([": rien\n\n"]))

async function reservation(fournisseur: NomFournisseur, corps: unknown): Promise<number> {
  const { passerelle, magasin } = await creerBanc(muet)
  await (await passerelle(demande(fournisseur, { corps }))).text()
  return magasin.depense(JOUR)
}

describe("passerelle plafond", () => {
  test("plafond atteint : 402 kua_plafond, sans appel, pour le compte comme pour l'ensemble", async () => {
    for (const fournisseur of FOURNISSEURS)
      for (const plafonds of [
        // Une limite de zéro est atteinte avant toute dépense.
        { global: GRAND, compte: 0 },
        { global: 1, compte: GRAND },
      ]) {
        const { passerelle, appels, magasin } = await creerBanc(amontNormal(fournisseur), { plafonds })
        const reponse = await passerelle(demande(fournisseur))
        expect(reponse.status).toBe(402)
        expect(reponse.headers.get("x-kua-erreur")).toBe("kua_plafond")
        expect(reponse.headers.get("retry-after")).toBe(null)
        expect(appels.length).toBe(0)
        expect(await magasin.depense(JOUR)).toBe(0)
      }
  })

  test("demande plus chère à elle seule que le plafond de l'ensemble : 413 kua_contexte, sans appel ni réservation", async () => {
    for (const fournisseur of FOURNISSEURS) {
      const corps = corpsCourt(fournisseur)
      const trop = (await reservation(fournisseur, corps)) - 1
      const { passerelle, appels, magasin } = await creerBanc(muet, { plafonds: { global: trop, compte: GRAND } })
      const reponse = await passerelle(demande(fournisseur, { corps }))
      expect(reponse.status).toBe(413)
      expect(reponse.headers.get("x-kua-erreur")).toBe("kua_contexte")
      expect(appels.length).toBe(0)
      expect(await magasin.depense(JOUR)).toBe(0)
    }
  })

  test("sortie permise plus chère à elle seule que le plafond : 402, raccourcir n'y changerait rien", async () => {
    const sortieSeule = SORTIE_MAX * 10_000
    for (const [global, statut] of [[sortieSeule - 1, 402], [sortieSeule, 413]] as const) {
      const { passerelle, appels } = await creerBanc(muet, { plafonds: { global, compte: GRAND } })
      expect((await passerelle(demande("openai", { corps: corpsCourt("openai") }))).status).toBe(statut)
      expect(appels.length).toBe(0)
    }
  })

  test("aucune facture ne dépasse la réservation, pour chaque modèle et des demandes au hasard", async () => {
    const hasard = creerHasard(20_261_223)
    for (const modele of TABLE)
      for (let tour = 0; tour < 8; tour += 1) {
        const { fournisseur } = modele
        const sortie = [1, 1 + hasard(modele.sortieMax), modele.sortieMax][hasard(3)]!
        let reserve = 0
        const amont: Amont = async (appel) => {
          reserve = await banc.magasin.depense(JOUR)
          return reponseFacturee(fournisseur, appel, sortie)
        }
        const banc = await creerBanc(amont, { table: TABLE })
        const reponse = await banc.passerelle(demande(fournisseur, tirerDemande(hasard, modele, sortie)))
        expect(reponse.status).toBe(200)
        await reponse.text()
        expect(banc.journal.at(-1)?.interrompue).toBe(false)
        expect(await banc.magasin.depense(JOUR)).toBeLessThanOrEqual(reserve)
      }
  })

  test("cas extrêmes, contre-exemples de la relecture compris : la facture reste sous la réservation", async () => {
    const appel = (ecrit: string) => ({
      messages: [{ role: "assistant", tool_calls: [{ type: "function", function: { name: "f", arguments: ecrit } }] }],
    })
    const liste = (valeur: string, fois: number) => `[${Array(fois).fill(valeur).join(",")}]`
    const parametres = Array.from({ length: 5_000 }, (_, rang) => `"${rang.toString(36)}":""`)
    const image = { type: "input_image", image_url: `data:image/png;base64,${PIXEL}` }
    const cas: [NomFournisseur, Record<string, unknown>][] = [
      // Les nombres s'allongent à la réécriture, le texte échappé raccourcit : l'un ne compense pas l'autre.
      ["qwen", appel(`{"a":${liste("1e15", 18_000)},"b":"${"\\ua015".repeat(43_200)}"}`)],
      ["qwen", appel(`{"a":${liste("1e15", 5_000)},"b":${liste("12345678901234567890123456789012345678", 9_000)}}`)],
      // Les accents se posent sur le « r » du JSON échappé, pas sur le retour chariot du texte.
      ["qwen", { messages: [{ role: "user", content: "\r\u0323\u0304".repeat(30_000) + "\u{1D160}".repeat(20_000) }] }],
      ["deepseek", appel(`{${parametres.join(",")}}`)],
      ["qwen", { messages: [], tools: [{ type: "function", function: { name: "f", parameters: { enum: Array(20_000).fill("") } } }] }],
      ["openai", { input: [{ role: "user", content: [image, image, image] }] }],
      ["deepseek", { messages: Array(5_000).fill({ role: "assistant", content: "" }) }],
    ]
    for (const [fournisseur, corps] of cas) {
      const modele = TABLE.find((candidat) => candidat.fournisseur === fournisseur && candidat.role === "fort")!
      let reserve = 0
      const banc = await creerBanc(async (recue) => {
        reserve = await banc.magasin.depense(JOUR)
        return reponseFacturee(fournisseur, recue, 1)
      }, { table: TABLE })
      const borne = fournisseur === "openai" ? { max_output_tokens: 1 } : { max_tokens: 1 }
      const envoye = { ...corps, ...borne, model: modele.id, stream: true }
      expect(await (await banc.passerelle(demande(fournisseur, { corps: envoye }))).text()).toContain("usage")
      expect(await banc.magasin.depense(JOUR)).toBeLessThanOrEqual(reserve)
    }
  })

  test("palier et montant suivent la même grandeur, au jeton près", async () => {
    const corps = (content: string) => ({ ...corpsCourt("anthropic"), messages: [{ role: "user", content }] })
    const banc = await creerBanc(muet)
    await (await banc.passerelle(demande("anthropic", { corps: corps("") }))).text()
    const juste = 10_000 - jetonsReserves(recu(banc.appels))
    expect(await reservation("anthropic", corps("a".repeat(juste)))).toBe(10_000 * 2000 + SORTIE_MAX * 10_000)
    expect(await reservation("anthropic", corps("a".repeat(juste + 1)))).toBe(10_001 * 20_000 + SORTIE_MAX * 100_000)
  })

  test("le montant réservé est exact : juste assez passe, un nanodollar de moins refuse", async () => {
    for (const fournisseur of FORMATS) {
      const corps = corpsCourt(fournisseur)
      const juste = await reservation(fournisseur, corps)
      const large = await creerBanc(amontNormal(fournisseur))
      await (await large.passerelle(demande(fournisseur, { corps }))).text()
      expect(juste).toBe(montantReserve(recu(large.appels)))
      for (const [global, statut] of [[juste, 200], [juste - 1, 413]] as const) {
        const banc = await creerBanc(amontNormal(fournisseur), { plafonds: { global, compte: GRAND } })
        expect((await banc.passerelle(demande(fournisseur, { corps }))).status).toBe(statut)
      }
    }
  })

  test("la réservation suit la borne de sortie demandée", async () => {
    const court = { ...corpsCourt("anthropic"), max_tokens: 10 }
    const long = { ...corpsCourt("anthropic"), max_tokens: 90 }
    expect((await reservation("anthropic", long)) - (await reservation("anthropic", court))).toBe(80 * 10_000)
  })

  test("une image en ligne est comptée au forfait, pas à son poids", async () => {
    const image = (donnees: string) => ({
      ...corpsCourt("anthropic"),
      messages: [{ role: "user", content: [{ type: "image", source: { type: "base64", media_type: "image/png", data: donnees } }] }],
    })
    const petite = await reservation("anthropic", image(PIXEL))
    expect(await reservation("anthropic", image("A".repeat(100_000)))).toBe(petite)
    // Le forfait dépasse à lui seul le premier palier de la table d'essai : prix du second.
    expect(petite).toBeGreaterThan(16_000 * 20_000)
  })

  test("chaque modèle réserve toujours 16 386 jetons par image, au jeton près", async () => {
    const IMAGES = 2
    for (const { fournisseur, id, sortieMax, paliers } of TABLE) {
      const { passerelle, magasin, appels } = await creerBanc(muet, { table: TABLE })
      await (await passerelle(demande(fournisseur, demandeImagee(fournisseur, id, IMAGES)))).text()
      const entree = jetonsReserves(recu(appels)) + IMAGES * (16_386 - PIXEL.length)
      const { cacheEcriture, sortie } = paliers[0]!
      expect(await magasin.depense(JOUR)).toBe(Math.ceil((entree * cacheEcriture + sortieMax * sortie) * 1000))
    }
  })

  test("au-delà du palier, la réservation prend le prix du palier supérieur, cache d'une heure compris", async () => {
    const corps = (texte: string, ttl?: string) => ({
      ...corpsCourt("anthropic"),
      messages: [{ role: "user", content: [{ type: "text", text: texte, cache_control: { type: "ephemeral", ...(ttl ? { ttl } : {}) } }] }],
    })
    const gros = "a".repeat(20_000)
    const cinqMinutes = await reservation("anthropic", corps(gros, "5m"))
    const uneHeure = await reservation("anthropic", corps(gros, "1h"))
    expect(cinqMinutes).toBeGreaterThan(10_000 * 20_000 + 1000 * 100_000)
    expect(uneHeure - 1000 * 100_000).toBe(2 * (cinqMinutes - 1000 * 100_000))
  })

  test("le coût réel remplace la réservation et libère le reste", async () => {
    const usage = USAGE_ATTENDU.openai
    const reserve = await reservation("openai", corpsCourt("openai"))
    // L'ensemble juge le maximum de la demande suivante ; le compte, ce qu'il a déjà dépensé.
    for (const plafonds of [
      { global: reserve + coutDe(usage), compte: GRAND },
      { global: GRAND, compte: 2 * coutDe(usage) },
    ]) {
      const { passerelle, magasin } = await creerBanc(amontNormal("openai"), { plafonds })
      for (const statut of [200, 200, 402]) {
        const reponse = await passerelle(demande("openai", { corps: corpsCourt("openai") }))
        await reponse.text()
        expect(reponse.status).toBe(statut)
      }
      expect(await magasin.depense(JOUR)).toBe(2 * coutDe(usage))
    }
  })

  test("des erreurs de l'amont répétées ne consomment rien ; des coupures répétées finissent au plafond", async () => {
    const corps = corpsCourt("deepseek")
    const compte = 3 * (await reservation("deepseek", corps))
    const enErreur = await creerBanc(() => reponseJson(500, {}), { plafonds: { global: GRAND, compte } })
    for (let essai = 0; essai < 8; essai += 1)
      expect((await enErreur.passerelle(demande("deepseek", { corps }))).status).toBe(500)
    const enCoupure = await creerBanc(muet, { plafonds: { global: GRAND, compte } })
    const statuts: number[] = []
    for (let essai = 0; essai < 5; essai += 1) {
      const reponse = await enCoupure.passerelle(demande("deepseek", { corps }))
      await reponse.text()
      statuts.push(reponse.status)
    }
    expect(statuts).toEqual([200, 200, 200, 402, 402])
  })

  test("le plafond se rouvre au jour UTC suivant ; un autre compte garde le sien", async () => {
    let instant = new Date("2026-12-23T23:59:59Z")
    const corps = corpsCourt("openai")
    const compte = await reservation("openai", corps)
    const { passerelle } = await creerBanc(muet, {
      plafonds: { global: GRAND, compte },
      horloge: () => instant,
      comptes: { "jeton-deux": "compte-deux" },
    })
    const statut = async (jeton?: string) => {
      const reponse = await passerelle(demande("openai", { corps, ...(jeton ? { jeton } : {}) }))
      await reponse.text()
      return reponse.status
    }
    expect(await statut()).toBe(200)
    expect(await statut()).toBe(402)
    expect(await statut("jeton-deux")).toBe(200)
    instant = new Date("2026-12-24T00:00:00Z")
    expect(await statut()).toBe(200)
  })

  test("le format de l'erreur est celui du fournisseur", async () => {
    for (const fournisseur of FORMATS) {
      const { passerelle } = await creerBanc(muet, { plafonds: { global: 1, compte: 1 } })
      const corps = (await (await passerelle(demande(fournisseur))).json()) as { error: { message: string } }
      expect(corps.error.message.length).toBeGreaterThan(10)
      expect(formatDe(fournisseur) === "anthropic").toBe("type" in corps)
    }
  })
})
