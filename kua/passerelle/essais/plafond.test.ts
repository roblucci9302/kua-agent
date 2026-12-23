// Couture : la passerelle et son magasin ; le montant réservé se calcule depuis le corps que reçoit l'amont.
import { describe, expect, test } from "bun:test"
import {
  DOLLAR,
  FORMATS,
  FOURNISSEURS,
  JOUR,
  PIXEL,
  SORTIE_MAX,
  TABLE_ESSAI,
  USAGE_ATTENDU,
  amontNormal,
  corpsCourt,
  coutDe,
  creerBanc,
  demande,
  fluxOctets,
  formatDe,
  jetonsMajores,
  montantReserve,
  reponseFlux,
  reponseJson,
  recu,
} from "./outils.ts"
import type { Amont } from "./outils.ts"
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
        { global: GRAND, compte: 1 },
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

  test("demande plus chère à elle seule que le plafond : 413 kua_contexte, sans appel ni réservation", async () => {
    for (const fournisseur of FOURNISSEURS) {
      const corps = corpsCourt(fournisseur)
      const trop = (await reservation(fournisseur, corps)) - 1
      for (const plafonds of [
        { global: GRAND, compte: trop },
        { global: trop, compte: GRAND },
      ]) {
        const { passerelle, appels, magasin } = await creerBanc(muet, { plafonds })
        const reponse = await passerelle(demande(fournisseur, { corps }))
        expect(reponse.status).toBe(413)
        expect(reponse.headers.get("x-kua-erreur")).toBe("kua_contexte")
        expect(appels.length).toBe(0)
        expect(await magasin.depense(JOUR)).toBe(0)
      }
    }
  })

  test("sortie permise plus chère à elle seule que le plafond : 402, raccourcir n'y changerait rien", async () => {
    const sortieSeule = SORTIE_MAX * 10_000
    for (const [compte, statut] of [[sortieSeule - 1, 402], [sortieSeule, 413]] as const) {
      const { passerelle, appels } = await creerBanc(muet, { plafonds: { global: GRAND, compte } })
      expect((await passerelle(demande("openai", { corps: corpsCourt("openai") }))).status).toBe(statut)
      expect(appels.length).toBe(0)
    }
  })

  test("l'entrée est majorée : lettres par deux, chiffres, symboles et octets hors ASCII un par un", async () => {
    const corps = (content: string) => ({ ...corpsCourt("anthropic"), messages: [{ role: "user", content }] })
    const vide = await reservation("anthropic", corps(""))
    const cas: [string, number][] = [
      ["abcd", 2],
      ["abc", 2],
      ["a b", 3],
      ["    ", 4],
      ["{}[];", 5],
      ["12345", 5],
      ["ab1cd", 3],
      ["é", 2],
      ["漢字", 6],
      ["🙂", 4],
      ["a\nb", 3],
    ]
    for (const [texte, jetons] of cas) expect((await reservation("anthropic", corps(texte))) - vide).toBe(jetons * 2000)
  })

  test("palier choisi sur les octets envoyés, montant sur l'estimation", async () => {
    // 12 000 lettres : 6 000 jetons estimés, sous le palier de 10 000 ; mais elles peuvent en coûter 12 000.
    const corps = { ...corpsCourt("anthropic"), messages: [{ role: "user", content: "a".repeat(12_000) }] }
    const { passerelle, magasin, appels } = await creerBanc(muet)
    await (await passerelle(demande("anthropic", { corps }))).text()
    const attendu = jetonsMajores(recu(appels).brut) * 20_000 + SORTIE_MAX * 100_000
    expect(await magasin.depense(JOUR)).toBe(attendu)
  })

  test("si un palier baisse les prix, c'est le plus cher atteignable qui est réservé", async () => {
    const baisse = TABLE_ESSAI.map((modele) => {
      const [bas, haut] = modele.paliers
      return { ...modele, paliers: [{ ...haut!, jusqua: 10_000 }, { ...bas!, jusqua: null }] }
    })
    const corps = { ...corpsCourt("anthropic"), messages: [{ role: "user", content: "a".repeat(12_000) }] }
    const { passerelle, magasin, appels } = await creerBanc(muet, { table: baisse })
    await (await passerelle(demande("anthropic", { corps }))).text()
    const estimes = jetonsMajores(recu(appels).brut)
    expect(await magasin.depense(JOUR)).toBe(estimes * 20_000 + SORTIE_MAX * 100_000)
  })

  test("le montant réservé est exact : juste assez passe, un nanodollar de moins refuse", async () => {
    for (const fournisseur of FORMATS) {
      const corps = corpsCourt(fournisseur)
      const juste = await reservation(fournisseur, corps)
      const large = await creerBanc(amontNormal(fournisseur))
      await (await large.passerelle(demande(fournisseur, { corps }))).text()
      expect(juste).toBe(montantReserve(recu(large.appels)))
      for (const [compte, statut] of [[juste, 200], [juste - 1, 413]] as const) {
        const banc = await creerBanc(amontNormal(fournisseur), { plafonds: { global: GRAND, compte } })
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
    const plafonds = { global: GRAND, compte: reserve + coutDe(usage) }
    const { passerelle, magasin } = await creerBanc(amontNormal("openai"), { plafonds })
    for (const statut of [200, 200, 402]) {
      const reponse = await passerelle(demande("openai", { corps: corpsCourt("openai") }))
      await reponse.text()
      expect(reponse.status).toBe(statut)
    }
    expect(await magasin.depense(JOUR)).toBe(2 * coutDe(usage))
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
