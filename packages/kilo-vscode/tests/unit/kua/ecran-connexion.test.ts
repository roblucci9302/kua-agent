// kua_change: essais de Kua (M6a, « se connecter à Kua ») : l'écran de connexion, par-dessus les vues du panneau.
// Couture : les messages de l'extension, dans le vrai composeur et le vrai arbre des contextes
// (tests/fixtures/kua/ecran-connexion.tsx). Les repères `data-kua` sont le contrat du banc d'écran
// (kua/ecran/mesurer-coque.mjs, « Connexion par un lien »).
import { describe, expect, it } from "bun:test"
import * as fs from "node:fs"
import * as path from "node:path"
import { preparerFixture } from "./fixture"

const jouer = preparerFixture("ecran-connexion")

describe("kua ecran connexion", () => {
  for (const [cas, regle] of [
    ["inconnu", "état inconnu : un fond neutre, le chat inerte ; puis connecté, sans que l'écran ait paru"],
    ["adresse", "l'adresse : le champ, le bouton, et l'étape ne change qu'à la réponse"],
    ["erreurs", "les erreurs sont dites sous le champ, et la saisie est gardée"],
    ["fermee", "l'accès fermé par notre serveur : l'écran dit pourquoi, le brouillon est gardé"],
    ["lien", "le lien demandé : l'adresse, Renvoyer, Changer d'adresse, et Réessayer après une panne"],
    ["expire", "le lien expiré : Renvoyer et Changer d'adresse"],
    ["bloque", "Renvoyer bloqué dit dans combien de minutes, et se rouvre seul"],
  ] as const) {
    for (const langue of ["fr", "en"])
      it(`${regle} (${langue})`, async () => {
        await jouer(cas, langue)
      }, 30_000)
  }

  for (const [cas, regle] of [
    ["brouillon", "le brouillon du composeur est gardé sous l'écran, inerte"],
    ["clavier", "le clavier va au champ, au titre de l'étape, puis au composeur une fois connecté"],
    ["sans-modeles", "la carte « sans modèles » ne paraît pas pendant la connexion"],
  ] as const) {
    it(regle, async () => {
      await jouer(cas)
    }, 30_000)
  }

  for (const langue of ["fr", "en"])
    it(`le Gestionnaire d'agents garde sa carte, qui dit où se connecter (${langue})`, async () => {
      await jouer("gestionnaire", langue)
    }, 30_000)

  it("l'écran enveloppe toutes les vues du panneau, d'un seul endroit", () => {
    const source = fs.readFileSync(path.resolve(import.meta.dir, "../../../webview-ui/src/App.tsx"), "utf8")
    expect(source.match(/<ConnexionKua>/g)).toHaveLength(1)
    expect(source).toMatch(/<ConnexionKua>\s*<AppContent \/>\s*<\/ConnexionKua>/)
  })
})
