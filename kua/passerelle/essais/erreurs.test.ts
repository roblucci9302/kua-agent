// Couture : la passerelle ; l'amont factice répond une erreur, on lit ce que l'agent reçoit.
import { describe, expect, test } from "bun:test"
import type { NomFournisseur, Objet } from "../types.ts"
import {
  FORMATS,
  JOUR,
  amontNormal,
  corpsCourt,
  creerBanc,
  demande,
  fluxOctets,
  montantReserve,
  reponseFlux,
  reponseJson,
  recu,
} from "./outils.ts"
import type { Amont } from "./outils.ts"

const TEXTE_AMONT = "texte-de-l-amont-org-1234"

async function obtenir(fournisseur: NomFournisseur, amont: Amont) {
  const banc = await creerBanc(amont)
  const reponse = await banc.passerelle(demande(fournisseur, { corps: corpsCourt(fournisseur) }))
  return { ...banc, reponse, texte: await reponse.text() }
}

/** Le corps doit se lire par le schéma d'erreur du SDK de chaque fournisseur. */
function verifierForme(fournisseur: NomFournisseur, texte: string, code: string, statut: number) {
  const corps = JSON.parse(texte) as { type?: string; error: Objet }
  expect(typeof corps.error.message).toBe("string")
  if (fournisseur === "anthropic") {
    expect(corps.type).toBe("error")
    expect(corps.error.type).toBe(code)
  } else if (fournisseur === "google") {
    expect(corps.error.code).toBe(statut)
    expect(corps.error.status).toBe(code)
  } else {
    expect(corps.error.type).toBe(code)
    expect(corps.error.code).toBe(code)
  }
}

async function verifier(fournisseur: NomFournisseur, amont: Amont, statut: number, code: string) {
  const { reponse, texte, magasin } = await obtenir(fournisseur, amont)
  expect(reponse.status).toBe(statut)
  expect(reponse.headers.get("x-kua-erreur")).toBe(code)
  expect(reponse.headers.get("content-type")).toBe("application/json")
  verifierForme(fournisseur, texte, code, statut)
  expect(texte).not.toContain(TEXTE_AMONT)
  expect(await magasin.depense(JOUR)).toBe(0)
}

describe("passerelle erreurs", () => {
  test("clé refusée, solde vide, modèle absent, redirection : 424 kua_fournisseur, réservation rendue", async () => {
    const pannes: Amont[] = [
      () => reponseJson(401, { error: { message: TEXTE_AMONT } }),
      () => reponseJson(403, { error: { message: TEXTE_AMONT } }),
      () => reponseJson(402, { error: { message: TEXTE_AMONT } }),
      () => reponseJson(404, { error: { message: TEXTE_AMONT } }),
      () => reponseJson(400, { error: { code: 400, message: TEXTE_AMONT, details: [{ reason: "API_KEY_INVALID" }] } }),
      () => reponseJson(400, { error: { message: `Your credit balance is too low ${TEXTE_AMONT}` } }),
      () => reponseJson(400, { error: { code: "Arrearage", message: TEXTE_AMONT } }),
      () => reponseJson(429, { error: { code: "insufficient_quota", message: TEXTE_AMONT } }),
      () => new Response(null, { status: 302, headers: { location: "https://ailleurs.invalid/" } }),
      () => new Response(TEXTE_AMONT, { status: 307, headers: { location: "https://ailleurs.invalid/" } }),
    ]
    for (const fournisseur of FORMATS)
      for (const amont of pannes) await verifier(fournisseur, amont, 424, "kua_fournisseur")
  })

  test("une redirection n'est jamais suivie", async () => {
    const { appels } = await obtenir("openai", amontNormal("openai"))
    expect(appels.length).toBe(1)
    expect(recu(appels).options.redirect).toBe("manual")
  })

  test("clé du serveur absente : 424 kua_fournisseur, sans appel", async () => {
    for (const fournisseur of FORMATS) {
      const { passerelle, appels, magasin } = await creerBanc(amontNormal(fournisseur), { sansCle: fournisseur })
      const reponse = await passerelle(demande(fournisseur))
      expect(reponse.status).toBe(424)
      verifierForme(fournisseur, await reponse.text(), "kua_fournisseur", 424)
      expect(appels.length).toBe(0)
      expect(await magasin.depense(JOUR)).toBe(0)
    }
  })

  test("429 et 5xx : même statut, retry-after gardé, réservation rendue", async () => {
    for (const fournisseur of FORMATS)
      for (const statut of [429, 500, 503, 529]) {
        const amont = () => reponseJson(statut, { error: { message: TEXTE_AMONT } }, { "retry-after": "7" })
        await verifier(fournisseur, amont, statut, "kua_passager")
        expect((await obtenir(fournisseur, amont)).reponse.headers.get("retry-after")).toBe("7")
      }
    const douteux = () => reponseJson(429, {}, { "retry-after": `7; ${TEXTE_AMONT}` })
    expect((await obtenir("openai", douteux)).reponse.headers.get("retry-after")).toBe(null)
  })

  test("contexte dépassé : 413 kua_contexte", async () => {
    const messages: [number, Objet][] = [
      [400, { error: { type: "invalid_request_error", message: `prompt is too long: 9 tokens > 8 ${TEXTE_AMONT}` } }],
      [413, { error: { type: "request_too_large", message: TEXTE_AMONT } }],
      [400, { error: { code: "context_length_exceeded", message: TEXTE_AMONT } }],
      [400, { error: { message: `The input token count (9) exceeds the maximum number of tokens allowed ${TEXTE_AMONT}` } }],
      [400, { error: { message: `This model's maximum context length is 9 tokens ${TEXTE_AMONT}` } }],
      [400, { error: { message: `Range of input length should be [1, 9] ${TEXTE_AMONT}` } }],
    ]
    for (const fournisseur of FORMATS)
      for (const [statut, corps] of messages)
        await verifier(fournisseur, () => reponseJson(statut, corps), 413, "kua_contexte")
  })

  test("autre refus de l'amont : 400 kua_demande, texte de l'amont jamais recopié", async () => {
    for (const fournisseur of FORMATS)
      for (const statut of [400, 409, 422])
        await verifier(fournisseur, () => reponseJson(statut, { error: { message: TEXTE_AMONT } }), 400, "kua_demande")
    const page = () => new Response(`<html>${TEXTE_AMONT.repeat(100_000)}`, { status: 400 })
    await verifier("openai", page, 400, "kua_demande")
  })

  test("réseau injoignable avant l'envoi : 502, réservation rendue ; tombé après : 502, réservation gardée", async () => {
    const tomber = (code: string) => () => {
      throw Object.assign(new TypeError("fetch failed"), { cause: Object.assign(new Error(TEXTE_AMONT), { code }) })
    }
    await verifier("openai", tomber("ECONNREFUSED"), 502, "kua_passager")
    const { reponse, texte, magasin, appels } = await obtenir("openai", tomber("UND_ERR_SOCKET"))
    expect(reponse.status).toBe(502)
    expect(texte).not.toContain(TEXTE_AMONT)
    expect(await magasin.depense(JOUR)).toBe(montantReserve(recu(appels)))
  })

  test("magasin en panne : 503 sans appel, jamais une session refusée", async () => {
    for (const panne of ["compteDuJeton", "reserver"] as const) {
      const { passerelle, appels } = await creerBanc(amontNormal("openai"), {
        magasin: (magasin) => ({ ...magasin, [panne]: () => Promise.reject(new Error("base absente")) }),
      })
      const reponse = await passerelle(demande("openai"))
      expect(reponse.status).toBe(503)
      expect(reponse.headers.get("x-kua-erreur")).toBe("kua_passager")
      expect(await reponse.text()).not.toContain("base absente")
      expect(appels.length).toBe(0)
    }
  })

  test("réponse 200 qui porte une erreur dans le flux : relayée telle quelle, réservation gardée", async () => {
    const erreurs: Record<string, string> = {
      anthropic: 'event: error\ndata: {"type":"error","error":{"type":"overloaded_error","message":"Overloaded"}}\n\n',
      openai: 'data: {"type":"response.failed","response":{"id":"r","error":{"code":"server_error"},"usage":null}}\n\n',
      google: 'data: {"error":{"code":503,"message":"a","status":"UNAVAILABLE"}}\n\n',
      deepseek: 'data: {"error":{"message":"a","code":"x"}}\n\n',
    }
    for (const fournisseur of FORMATS) {
      const { reponse, texte, magasin, appels, journal } = await obtenir(fournisseur, () =>
        reponseFlux(fluxOctets([erreurs[fournisseur]!])),
      )
      expect(reponse.status).toBe(200)
      expect(texte).toBe(erreurs[fournisseur]!)
      expect(await magasin.depense(JOUR)).toBe(montantReserve(recu(appels)))
      expect(journal.at(-1)?.interrompue).toBe(true)
    }
  })
})
