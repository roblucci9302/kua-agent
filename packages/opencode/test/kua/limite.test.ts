// kua_change: fichier propre à Kua (M6b-2) : la limite du jour vue par le vrai moteur face à la vraie passerelle (seul
// le fournisseur est factice). Ce que le panneau lit pour la reconnaître (kua/erreur.ts) est l'en-tête `x-kua-erreur`,
// rangé dans l'erreur du message ; et aucune nouvelle tentative ne part après ce refus.
import { afterAll, beforeAll, describe, expect, test } from "bun:test"
import path from "node:path"
import { configurerModeles } from "../../../kilo-vscode/src/kua/modeles"
import { JETON, lireListe } from "../../../../kua/passerelle/essais/outils.ts"
import { INVENTES, REPONSE, cleInvente, dossierJetable, ecrire, lancerMoteur, servirPasserelle, texteDe } from "./moteur-kua"
import type { Message, Moteur } from "./moteur-kua"

const dossier = await dossierJetable()
const projet = path.join(dossier.chemin, "projet")

let passerelle: Awaited<ReturnType<typeof servirPasserelle>>
let moteur: Moteur

beforeAll(async () => {
  passerelle = await servirPasserelle()
  await ecrire(dossier.chemin, { "projet/a.txt": "a" })
  moteur = await lancerMoteur({
    maison: path.join(dossier.chemin, "maison"),
    configuration: configurerModeles(passerelle.adresse, { modeles: await lireListe(passerelle.passerelle) }),
    env: { KUA_PASSERELLE_URL: passerelle.adresse },
  })
  expect((await moteur.remettreJeton(JSON.stringify({ jeton: JETON }))).status).toBe(200)
}, 90_000)

afterAll(async () => {
  await moteur?.arreter()
  passerelle?.fermer()
  await dossier.supprimer()
}, 30_000)

const demandesAuFournisseur = () => passerelle.recues.filter(({ chemin }) => chemin !== "/v1/modeles").length
const REFUS = {
  name: "APIError",
  data: { statusCode: 402, isRetryable: false, responseHeaders: { "x-kua-erreur": "kua_plafond" } },
}

describe("kua limite moteur", () => {
  test("la marque du plafond arrive dans l'erreur du message, et une seule demande part", async () => {
    passerelle.scene.plafondAtteint = true
    try {
      for (const nom of INVENTES) {
        const avant = demandesAuFournisseur()
        const message = await moteur.questionner(projet, cleInvente(nom))
        expect(message.info.error).toMatchObject(REFUS)
        expect(demandesAuFournisseur() - avant).toBe(1)
      }
    } finally {
      passerelle.scene.plafondAtteint = false
    }
  })

  test("l'erreur relue dans la session la porte encore, et la limite levée la demande suivante repart", async () => {
    const session = await moteur.ouvrirSession(projet)
    const demander = async () => {
      await (await moteur.demander(projet, session, { modele: cleInvente("qwen") })).text()
      const messages = await moteur.lire<Message[]>(`/session/${session}/message`, projet)
      return messages.at(-1)!
    }
    passerelle.scene.plafondAtteint = true
    try {
      expect((await demander()).info.error).toMatchObject(REFUS)
    } finally {
      passerelle.scene.plafondAtteint = false
    }
    expect(texteDe(await demander())).toContain(REPONSE)
  })
})
