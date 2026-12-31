// kua_change: fichier propre à Kua. Le serveur expose aussi un second moteur (`/api/session/…`), qui ne lit pas les droits
// d'une conversation. Kua ne s'en sert pas : il s'y lit, rien ne s'y lance ni ne s'y change.
// Couture : le vrai moteur (`kilo serve`, un processus à part), face à la vraie passerelle et à un faux fournisseur.
import { afterAll, beforeAll, describe, expect, test } from "bun:test"
import path from "node:path"
import { configurerModeles } from "../../../kilo-vscode/src/kua/modeles"
import { JETON, lireListe } from "../../../../kua/passerelle/essais/outils.ts"
import { poser } from "./decor-projet"
import { REPONSE, cleInvente, dossierJetable, lancerMoteur, servirPasserelle, texteDe, type Moteur } from "./moteur-kua"

const REFUSEE = "QUESTION-REFUSEE"
const FERME = 403

const dossier = await dossierJetable()
const maison = path.join(dossier.chemin, "maison")
const projet = path.join(dossier.chemin, "projet")
let passerelle: Awaited<ReturnType<typeof servirPasserelle>>
let moteur: Moteur

beforeAll(async () => {
  passerelle = await servirPasserelle()
  poser(projet, { "lisez.txt": "x" })
  poser(maison, { ".config/kua/kilo.json": { sandbox: { enabled: false } } })
  moteur = await lancerMoteur({
    maison,
    configuration: configurerModeles(passerelle.adresse, { modeles: await lireListe(passerelle.passerelle) }),
    env: { KILO_CLIENT: "vscode", KUA_PASSERELLE_URL: passerelle.adresse },
  })
  expect((await moteur.remettreJeton(JSON.stringify({ jeton: JETON }))).status).toBe(200)
}, 90_000)

afterAll(async () => {
  await moteur?.arreter()
  passerelle?.fermer()
  await dossier.supprimer()
}, 30_000)

const envoyer = (chemin: string, corps: object = {}, entetes?: Record<string, string>) =>
  moteur.appeler(chemin, { projet, methode: "POST", corps: JSON.stringify(corps), entetes })

/** Une annexe et une conversation ordinaire, ouvertes par la route de Kua. */
async function lesDeux() {
  const ordinaire = await moteur.ouvrirSession(projet)
  const permission = [{ permission: "kua_annexe", pattern: ordinaire, action: "deny" }]
  const reponse = await envoyer("/session", { title: "Annexe", permission })
  const { id: annexe } = (await reponse.json()) as { id: string } // as : contrat de la route, l'identifiant sert aussitôt
  return [annexe, ordinaire]
}

describe("kua second moteur : fermé", () => {
  test("une question ou un changement d'agent y est refusé, pour une annexe comme pour une autre, sans appeler le modèle", async () => {
    for (const id of await lesDeux()) {
      const question = await envoyer(`/api/session/${id}/prompt`, { prompt: { text: REFUSEE } })
      expect(question.status).toBe(FERME)
      expect((await envoyer(`/api/session/${id}/agent`, { agent: "code" })).status).toBe(FERME)
      // Lire reste possible ; le mot de passe passe d'abord.
      expect((await moteur.appeler(`/api/session/${id}`, { projet })).status).toBe(200)
      expect((await envoyer(`/api/session/${id}/prompt`, {}, { authorization: "" })).status).toBe(401)
    }
    // La route de Kua répond, et le modèle n'a jamais reçu la question refusée.
    expect(texteDe(await moteur.questionner(projet, cleInvente("qwen")))).toContain(REPONSE)
    expect(passerelle.appels.length).toBeGreaterThan(0)
    expect(passerelle.appels.filter(({ brut }) => brut.includes(REFUSEE))).toEqual([])
  }, 60_000)

  test("aucun autre geste n'y change une conversation ni n'en ouvre une ; les terminaux ne sont pas touchés", async () => {
    const id = await moteur.ouvrirSession(projet)
    for (const chemin of ["", `/${id}/model`, `/${id}/compact`, `/${id}/interrupt`, `/${id}/revert/clear`])
      expect([chemin, (await envoyer(`/api/session${chemin}`)).status]).toEqual([chemin, FERME])

    const ouvert = await envoyer("/api/pty", { command: "/usr/bin/env", args: ["true"], title: "Essai" })
    expect(ouvert.status).toBe(200)
    const { data } = (await ouvert.json()) as { data: { id: string } } // as : idem
    expect((await moteur.appeler(`/api/pty/${data.id}`, { projet, methode: "DELETE" })).status).toBe(204)
  }, 60_000)
})
