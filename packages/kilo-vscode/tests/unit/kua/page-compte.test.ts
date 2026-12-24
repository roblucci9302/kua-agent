// kua_change: essais de Kua (M6b, « se déconnecter ») : la page « Compte ».
// Couture : les messages de l'extension, contre le contrat en tête de src/kua/compte-etat.ts
// (tests/fixtures/kua/page-compte.tsx).
import { describe, expect, it } from "bun:test"
import * as fs from "node:fs"
import * as path from "node:path"
import { translate } from "../../../src/services/i18n"
import { preparerFixture } from "./fixture"

const jouer = preparerFixture("page-compte")
const RACINE = path.resolve(import.meta.dir, "../../..")
const lire = (fichier: string) => fs.readFileSync(path.join(RACINE, fichier), "utf8")

describe("kua page compte", () => {
  for (const [cas, regle] of [
    ["adresse", "connecté : l'adresse, et le bouton qui envoie « deconnecter »"],
    ["sans-adresse", "un accès sans adresse : le bouton, sans adresse"],
    ["pas-connecte", "pas connecté : où se connecter, sans bouton"],
    ["aucun-serveur", "aucun serveur : où se connecter, sans bouton"],
    ["autre-fenetre", "la déconnexion d'une autre fenêtre est suivie, la reconnexion aussi"],
    ["inconnue", "état inconnu : ni bouton ni phrase"],
    ["panneau-a-part", "dans son panneau, l'écran de connexion ne la recouvre jamais"],
    ["gestionnaire", "le Gestionnaire d'agents dit où se reconnecter, même avec des modèles"],
  ] as const) {
    for (const langue of ["fr", "en"])
      it(`${regle} (${langue})`, async () => {
        await jouer(cas, langue)
      }, 30_000)
  }

  it("le composeur du panneau latéral et des sous-agents ne suit pas le compte", async () => {
    await jouer("lateral")
  }, 30_000)

  it("les deux endroits qui montraient la page de profil montrent la page de Kua", () => {
    for (const fichier of ["webview-ui/src/App.tsx", "webview-ui/settings/index.tsx"]) {
      expect(lire(fichier)).toContain("<PageCompteKua />")
      expect(lire(fichier)).not.toContain("ProfileView")
    }
  })

  it("le panneau et ses boutons s'appellent « Compte » ou « Account »", () => {
    expect(translate("fr", "kua.panneau.profil")).toBe("Compte")
    expect(translate("en", "kua.panneau.profil")).toBe("Account")
    const manifeste = JSON.parse(lire("package.json")) as { contributes: { commands: { command: string; title: string }[] } } // as : la seule partie lue
    const titres = manifeste.contributes.commands.filter((c) => c.command.endsWith("profileButtonClicked"))
    expect(titres.map((c) => c.title)).toEqual(["Account", "Account"])
  })
})
