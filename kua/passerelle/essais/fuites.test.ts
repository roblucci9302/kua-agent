// Couture : tout ce que la passerelle laisse derrière elle (magasin, journal, réponse d'erreur), fouillé en entier.
import { describe, expect, test } from "bun:test"
import {
  FORMATS,
  JETON,
  TEMOIN,
  TEMOIN_REPONSE,
  amontNormal,
  cleServeur,
  corpsAgent,
  creerBanc,
  demande,
  fluxOctets,
  reponseFlux,
  reponseJson,
} from "./outils.ts"
import type { Amont, OptionsDemande } from "./outils.ts"
import type { NomFournisseur } from "../types.ts"

const secretsDe = (fournisseur: NomFournisseur) => [TEMOIN, TEMOIN_REPONSE, JETON, cleServeur(fournisseur)]

async function tracesApres(fournisseur: NomFournisseur, amont: Amont, options: OptionsDemande = {}) {
  const { passerelle, magasin, journal } = await creerBanc(amont)
  const reponse = await passerelle(demande(fournisseur, options))
  const texte = await reponse.text().catch(() => "coupé")
  const traces = JSON.stringify([journal, await magasin.releve()])
  return { reponse, texte, traces, entrees: journal.length }
}

describe("passerelle fuites", () => {
  test("demande réussie : ni texte, ni réponse, ni jeton, ni clé dans le magasin et le journal", async () => {
    for (const fournisseur of FORMATS) {
      const { texte, traces, entrees } = await tracesApres(fournisseur, amontNormal(fournisseur))
      expect(texte).toContain(TEMOIN_REPONSE)
      expect(entrees).toBe(1)
      for (const secret of secretsDe(fournisseur)) expect(traces).not.toContain(secret)
    }
  })

  test("amont qui recopie la demande et la clé dans son erreur : rien n'en ressort", async () => {
    for (const fournisseur of FORMATS)
      for (const statut of [400, 401, 413, 429, 500]) {
        const amont: Amont = ({ brut, entetes }) =>
          reponseJson(statut, { error: { message: `${brut} ${[...entetes.values()].join(" ")}` } })
        const { texte, traces, reponse } = await tracesApres(fournisseur, amont)
        expect(reponse.headers.get("x-kua-erreur")).toContain("kua_")
        const sortie = `${texte}${traces}${JSON.stringify([...reponse.headers])}`
        for (const secret of secretsDe(fournisseur)) expect(sortie).not.toContain(secret)
      }
  })

  test("réseau qui tombe en citant la clé, coupure en plein flux : rien n'en ressort", async () => {
    for (const fournisseur of FORMATS) {
      const pannes: Amont[] = [
        ({ brut, entetes }) => {
          throw new Error(`${brut} ${[...entetes.values()].join(" ")}`)
        },
        () => reponseFlux(fluxOctets([`data: ${TEMOIN_REPONSE}`], true)),
      ]
      for (const amont of pannes) {
        const { texte, traces, entrees } = await tracesApres(fournisseur, amont)
        expect(entrees).toBe(1)
        for (const secret of secretsDe(fournisseur)) expect(texte + traces).not.toContain(secret)
      }
    }
  })

  test("demande refusée : ce que le client a glissé dans l'adresse, le modèle ou les champs n'est pas noté", async () => {
    const corps = { ...corpsAgent("openai"), model: TEMOIN, [JETON]: 1 }
    const chemin = `/v1/openai/${TEMOIN}?key=${JETON}`
    for (const options of [{ corps }, { chemin }, { brut: `{"${TEMOIN}` }, { jeton: TEMOIN }]) {
      const { texte, traces, reponse, entrees } = await tracesApres("openai", amontNormal("openai"), options)
      expect(reponse.status).toBeGreaterThanOrEqual(400)
      expect(entrees).toBe(1)
      for (const secret of secretsDe("openai")) expect(texte + traces).not.toContain(secret)
    }
  })

  test("au retour, seuls les en-têtes permis passent : ni cookie, ni organisation, ni encodage", async () => {
    const entetes = {
      "set-cookie": "a=b",
      "openai-organization": "org-1",
      "anthropic-organization-id": "org-1",
      "x-request-id": "r",
      "content-encoding": "identity",
      "content-length": "3",
      "retry-after": "4",
      server: "amont",
    }
    const permis = ["content-type", "retry-after", "x-kua-erreur"]
    const reussie = await tracesApres("openai", () => reponseFlux(fluxOctets([": abc\n\n"]), entetes))
    const refusee = await tracesApres("openai", () => reponseJson(429, {}, entetes))
    expect(reussie.texte).toBe(": abc\n\n")
    expect(refusee.reponse.status).toBe(429)
    for (const { reponse } of [reussie, refusee])
      for (const nom of reponse.headers.keys()) expect(permis).toContain(nom)
  })
})
