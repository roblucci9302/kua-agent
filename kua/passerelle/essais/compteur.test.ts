// Couture : la passerelle et son magasin ; faux flux de chaque format, usage et coût lus dans le relevé.
import { describe, expect, test } from "bun:test"
import { NANODOLLARS, TABLE, coutReel } from "../prix.ts"
import type { Ligne } from "../magasin.ts"
import type { NomFournisseur, Usage } from "../types.ts"
import {
  COMPTE,
  FLUX,
  FORMATS,
  FOURNISSEURS,
  JOUR,
  JSON_COMPLET,
  RANG_USAGE_FINAL,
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
  modeleFort,
  montantReserve,
  octets,
  reponseFlux,
  reponseJson,
  recu,
} from "./outils.ts"
import type { Amont, OptionsBanc } from "./outils.ts"

async function passer(fournisseur: NomFournisseur, amont: Amont, options: OptionsBanc = {}, corps?: unknown) {
  const banc = await creerBanc(amont, options)
  const reponse = await banc.passerelle(demande(fournisseur, { corps: corps ?? corpsCourt(fournisseur) }))
  await reponse.text().catch(() => "coupé")
  return banc
}

/** Laisse le règlement se terminer après un abandon. */
const souffler = () => new Promise((resoudre) => setTimeout(resoudre, 5))

const usageDe = (ecart: Partial<Usage>): Usage => ({
  entree: 0,
  cacheLecture: 0,
  cacheEcriture: 0,
  cacheEcritureLongue: 0,
  sortie: 0,
  ...ecart,
})

describe("passerelle compteur", () => {
  test("usage et coût comptés par compte, emploi, mois, jour, fournisseur et modèle, dans chaque format", async () => {
    for (const fournisseur of FOURNISSEURS) {
      const { magasin, passerelle } = await passer(fournisseur, amontNormal(fournisseur))
      const usage = USAGE_ATTENDU[formatDe(fournisseur)]
      const ligne: Ligne = {
        compte: COMPTE,
        emploi: "agent",
        mois: "2026-12",
        jour: JOUR,
        fournisseur,
        modele: modeleFort(fournisseur),
        demandes: 1,
        interrompues: 0,
        usage,
        cout: coutDe(usage),
      }
      expect(await magasin.releve()).toEqual([ligne])
      expect(await magasin.depense(JOUR)).toBe(ligne.cout)
      await (await passerelle(demande(fournisseur, { corps: corpsCourt(fournisseur) }))).text()
      const [double] = await magasin.releve()
      expect(double?.demandes).toBe(2)
      expect(double?.usage.sortie).toBe(2 * usage.sortie)
      expect(double?.cout).toBe(2 * ligne.cout)
    }
  })

  test("le même usage se lit dans une réponse sans flux", async () => {
    for (const fournisseur of FORMATS) {
      const format = formatDe(fournisseur)
      const { passerelle, magasin, journal } = await creerBanc(() => reponseJson(200, JSON_COMPLET[format]))
      const corps = { ...corpsCourt(fournisseur), ...(fournisseur === "google" ? {} : { stream: false }) }
      const chemin = `/v1/google/models/${modeleFort("google")}:generateContent`
      await (await passerelle(demande(fournisseur, { corps, ...(fournisseur === "google" ? { chemin } : {}) }))).text()
      const [ligne] = await magasin.releve()
      expect(ligne?.usage).toEqual(USAGE_ATTENDU[format])
      expect(ligne?.interrompues).toBe(0)
      expect(journal.at(-1)?.code).toBeUndefined()
      expect(journal.at(-1)?.cause).toBeUndefined()
    }
  })

  test("une réponse sans flux n'est jamais jugée : telle quelle, sans code au journal, réservation gardée", async () => {
    for (const fournisseur of FORMATS)
      for (const brut of ["<html>", "[]", '{"error":{"code":"server_error","message":"m"}}']) {
        const entetes = { "content-type": "application/json" }
        const { passerelle, magasin, journal, appels } = await creerBanc(() => new Response(brut, { headers: entetes }))
        const reponse = await passerelle(demande(fournisseur, { corps: corpsCourt(fournisseur) }))
        expect(await reponse.text()).toBe(brut)
        expect(journal.at(-1)?.code).toBeUndefined()
        expect(await magasin.depense(JOUR)).toBe(montantReserve(recu(appels)))
      }
  })

  test("Anthropic, écriture de cache sans détail : au prix long seulement si une heure a été demandée", async () => {
    const usage = { input_tokens: 0, cache_creation_input_tokens: 10, output_tokens: 1 }
    for (const [ttl, prix] of [["5m", 2000], ["1h", 4000]] as const) {
      const reponse = { type: "message", stop_reason: "end_turn", usage }
      const { passerelle, magasin } = await creerBanc(() => reponseJson(200, reponse))
      const corps = { ...corpsCourt("anthropic"), cache_control: { type: "ephemeral", ttl } }
      await (await passerelle(demande("anthropic", { corps }))).text()
      expect(await magasin.depense(JOUR)).toBe(10 * prix + 10_000)
    }
  })

  test("usage lu quel que soit l'endroit où les morceaux sont coupés, même au milieu d'un caractère", async () => {
    for (const fournisseur of FORMATS) {
      const entier = octets(FLUX[formatDe(fournisseur)].join(""))
      const accent = entier.indexOf(0xc3)
      expect(accent).toBeGreaterThan(0)
      const decoupes: Uint8Array[][] = [[entier.slice(0, accent + 1), entier.slice(accent + 1)]]
      for (const taille of [1, 2, 3, 7, 64])
        decoupes.push(
          Array.from({ length: Math.ceil(entier.length / taille) }, (_, rang) =>
            entier.slice(rang * taille, (rang + 1) * taille),
          ),
        )
      for (const morceaux of decoupes) {
        const { magasin } = await passer(fournisseur, () => reponseFlux(fluxOctets(morceaux)))
        expect((await magasin.releve())[0]?.usage).toEqual(USAGE_ATTENDU[formatDe(fournisseur)])
      }
    }
  })

  test("fins de ligne CRLF et dernière ligne sans retour : usage lu", async () => {
    for (const fournisseur of FORMATS) {
      const utiles = FLUX[formatDe(fournisseur)].slice(0, RANG_USAGE_FINAL[formatDe(fournisseur)] + 1).join("")
      for (const texte of [utiles.replaceAll("\n", "\r\n"), utiles.trimEnd()]) {
        const { magasin } = await passer(fournisseur, () => reponseFlux(fluxOctets([texte])))
        expect((await magasin.releve())[0]?.usage).toEqual(USAGE_ATTENDU[formatDe(fournisseur)])
      }
    }
  })

  test("Anthropic : un compte nul dans le dernier événement laisse celui du début", async () => {
    const debut = FLUX.anthropic.slice(0, RANG_USAGE_FINAL.anthropic)
    const usage = { input_tokens: null, cache_read_input_tokens: null, output_tokens: 30 }
    const fin = `data: ${JSON.stringify({ type: "message_delta", delta: { stop_reason: "end_turn" }, usage })}\n\n`
    const { magasin } = await passer("anthropic", () => reponseFlux(fluxOctets([...debut, fin])))
    expect((await magasin.releve())[0]?.usage).toEqual(USAGE_ATTENDU.anthropic)
  })

  test("coupure de l'amont avant l'usage final : le montant réservé devient le coût, dans chaque format", async () => {
    for (const fournisseur of FORMATS) {
      const format = formatDe(fournisseur)
      for (const coupure of [true, false]) {
        const debut = FLUX[format].slice(0, RANG_USAGE_FINAL[format])
        const { magasin, appels, journal } = await passer(fournisseur, () => reponseFlux(fluxOctets(debut, coupure)))
        const [ligne] = await magasin.releve()
        expect(ligne?.interrompues).toBe(1)
        expect(ligne?.cout).toBe(montantReserve(recu(appels)))
        expect(await magasin.depense(JOUR)).toBe(montantReserve(recu(appels)))
        expect(journal.at(-1)?.interrompue).toBe(true)
      }
    }
  })

  test("Anthropic, coupure après le début : une entrée annoncée plus chère que la réservation est comptée", async () => {
    const debut = (input_tokens: number) => {
      const evenement = { type: "message_start", message: { usage: { input_tokens, output_tokens: 1 } } }
      return () => reponseFlux(fluxOctets([`data: ${JSON.stringify(evenement)}\n\n`], true))
    }
    for (const [entree, attendu] of [[1, undefined], [50_000, 50_000 * 10_000 + SORTIE_MAX * 100_000]] as const) {
      const { passerelle, magasin, appels } = await creerBanc(debut(entree))
      const reponse = await passerelle(demande("anthropic", { corps: corpsCourt("anthropic") }))
      await reponse.text().catch(() => undefined)
      expect(await magasin.depense(JOUR)).toBe(attendu ?? montantReserve(recu(appels)))
      expect((await magasin.releve())[0]?.interrompues).toBe(1)
    }
  })

  test("coupure après l'usage final : coût réel", async () => {
    for (const fournisseur of FORMATS) {
      const format = formatDe(fournisseur)
      const debut = FLUX[format].slice(0, RANG_USAGE_FINAL[format] + 1)
      const { magasin } = await passer(fournisseur, () => reponseFlux(fluxOctets(debut, true)))
      expect(await magasin.depense(JOUR)).toBe(coutDe(USAGE_ATTENDU[format]))
    }
  })

  test("un usage illisible ou négatif n'est pas un usage : montant réservé gardé", async () => {
    const usages = [{ prompt_tokens: -5, completion_tokens: 1 }, { prompt_tokens: "9", completion_tokens: 1 }, {}, 3]
    for (const usage of usages) {
      const flux = `data: ${JSON.stringify({ choices: [], usage })}\n\n`
      const { magasin, appels } = await passer("deepseek", () => reponseFlux(fluxOctets([flux])))
      expect(await magasin.depense(JOUR)).toBe(montantReserve(recu(appels)))
    }
  })

  test("client parti en plein flux : l'appel à l'amont est coupé, le montant réservé est gardé", async () => {
    for (const fournisseur of FORMATS) {
      let annule = false
      const premier = FLUX[formatDe(fournisseur)][0]!
      const sansFin = () =>
        new ReadableStream<Uint8Array>({
          start: (controleur) => controleur.enqueue(octets(premier)),
          cancel: () => {
            annule = true
          },
        })
      const { passerelle, magasin, appels } = await creerBanc(() => reponseFlux(sansFin()))
      const reponse = await passerelle(demande(fournisseur, { corps: corpsCourt(fournisseur) }))
      const lecteur = reponse.body!.getReader()
      await lecteur.read()
      await lecteur.cancel()
      await souffler()
      expect(annule).toBe(true)
      expect(recu(appels).options.signal?.aborted).toBe(true)
      expect(await magasin.depense(JOUR)).toBe(montantReserve(recu(appels)))
      expect((await magasin.releve())[0]?.interrompues).toBe(1)
    }
  })

  test("client parti avant la réponse : l'appel à l'amont est coupé, le montant réservé est gardé", async () => {
    const depart = new AbortController()
    const { passerelle, magasin, appels } = await creerBanc(
      ({ options }) =>
        new Promise((_, rejeter) => {
          options.signal!.addEventListener("abort", () => rejeter(new DOMException("coupé", "AbortError")))
          setTimeout(() => depart.abort(), 1)
        }),
    )
    await passerelle(demande("openai", { corps: corpsCourt("openai"), signal: depart.signal }))
    expect(recu(appels).options.signal?.aborted).toBe(true)
    expect(await magasin.depense(JOUR)).toBe(montantReserve(recu(appels)))
  })

  test("client déjà parti avant l'appel : rien n'est réservé ni envoyé", async () => {
    const parti = AbortSignal.abort()
    const avant = await creerBanc(amontNormal("openai"))
    await avant.passerelle(demande("openai", { corps: corpsCourt("openai"), signal: parti }))
    const depart = new AbortController()
    const pendant = await creerBanc(amontNormal("openai"), {
      magasin: (magasin) => ({
        ...magasin,
        reserver: async (reservation) => {
          const accord = await magasin.reserver(reservation)
          depart.abort()
          return accord
        },
      }),
    })
    await pendant.passerelle(demande("openai", { corps: corpsCourt("openai"), signal: depart.signal }))
    for (const { appels, magasin, journal } of [avant, pendant]) {
      expect(appels.length).toBe(0)
      expect(await magasin.depense(JOUR)).toBe(0)
      expect(await magasin.releve()).toEqual([])
      expect(journal.length).toBe(1)
    }
  })

  test("le coût va au jour UTC de la réservation, même si la réponse finit le lendemain", async () => {
    let instant = new Date("2026-12-31T23:59:59Z")
    const amont: Amont = () => {
      instant = new Date("2027-01-01T00:00:05Z")
      return amontNormal("openai")({} as never)
    }
    const { magasin } = await passer("openai", amont, { horloge: () => instant })
    expect(await magasin.depense("2026-12-31")).toBe(coutDe(USAGE_ATTENDU.openai))
    expect(await magasin.depense("2027-01-01")).toBe(0)
    expect((await magasin.releve())[0]?.mois).toBe("2026-12")
  })

  test("le prix suit le palier atteint par l'entrée entière, cache compris", () => {
    const modele = TABLE_ESSAI[0]!
    expect(coutReel(modele, usageDe({ entree: 9_000, cacheLecture: 1_000 }))).toBe(9_000_000 + 100_000)
    expect(coutReel(modele, usageDe({ entree: 9_000, cacheLecture: 1_001 }))).toBe(90_000_000 + 1_001_000)
    expect(coutReel(modele, usageDe({ cacheEcritureLongue: 10, sortie: 1 }))).toBe(40_000 + 10_000)
  })

  test("table des modèles : complète, un modèle au moins par fournisseur, sortie pleine à 0,25 $ au plus ou assez longue pour coder", () => {
    const entierPositif = (valeur: unknown) => Number.isInteger(valeur) && Number(valeur) > 0
    for (const fournisseur of FOURNISSEURS) expect(TABLE.some((modele) => modele.fournisseur === fournisseur)).toBe(true)
    expect(new Set(TABLE.map(({ fournisseur, id }) => `${fournisseur}/${id}`)).size).toBe(TABLE.length)
    for (const modele of TABLE) {
      expect<NomFournisseur[]>(FOURNISSEURS).toContain(modele.fournisseur)
      expect(["economique", "fort"]).toContain(modele.role)
      expect(modele.nom).toBeString()
      expect(modele.nom.trim().length).toBeGreaterThan(0)
      for (const valeur of [modele.sortieMax, modele.jetonsParImage, modele.contexte, modele.entreeMax ?? modele.contexte])
        expect(entierPositif(valeur)).toBe(true)
      expect(modele.sortieMax).toBeLessThan(modele.contexte)
      expect(modele.entreeMax ?? modele.contexte).toBeLessThanOrEqual(modele.contexte)
      for (const drapeau of [modele.outils, modele.images, modele.temperature, modele.poidsOuverts])
        expect(drapeau).toBeBoolean()
      expect(modele.pdf).toBe(false) // la passerelle refuse tout document
      for (const facultatif of [modele.champReflexion, modele.sortieBornee])
        if (facultatif !== undefined) expect(facultatif.length).toBeGreaterThan(0)
      if (modele.reflexion) {
        const { niveaux, interrupteur } = modele.reflexion
        expect(interrupteur).toBeBoolean()
        expect(niveaux.every((niveau) => typeof niveau === "string" && niveau.length > 0)).toBe(true)
        expect(new Set(niveaux).size).toBe(niveaux.length)
        expect(niveaux.length > 0 || interrupteur).toBe(true)
      }
      expect(modele.paliers.at(-1)?.jusqua).toBe(null)
      for (const [rang, palier] of modele.paliers.entries()) {
        const precedent = modele.paliers[rang - 1]
        // Par leur nom : un prix oublié doit rougir, pas passer inaperçu.
        for (const prix of ["entree", "cacheLecture", "cacheEcriture", "cacheEcritureLongue", "sortie"] as const) {
          expect(palier[prix]).toBeGreaterThan(0)
          if (precedent) expect(palier[prix]).toBeGreaterThanOrEqual(precedent[prix])
        }
        if (precedent) expect(palier.jusqua ?? Infinity).toBeGreaterThan(precedent.jusqua ?? Infinity)
      }
      // Au-delà de 0,25 $, un petit compte ne voit pas le modèle (liste.test.ts) : autant qu'il serve à quelque chose.
      const pleine = Math.max(...modele.paliers.map((palier) => (modele.sortieMax * palier.sortie) / 1_000_000))
      if (pleine > 0.25) expect(modele.sortieMax).toBeGreaterThanOrEqual(32_000)
    }
    const sortie = TABLE.find((modele) => modele.fournisseur === "anthropic" && modele.role === "fort")!
    expect(coutReel(sortie, usageDe({ sortie: 1_000_000 }))).toBe(10 * NANODOLLARS)
  })
})
