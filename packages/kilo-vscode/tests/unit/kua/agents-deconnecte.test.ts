// kua_change: essais de Kua (M6b-3) : le Gestionnaire d'agents déconnecté n'envoie rien et ne perd rien.
// Couture : les messages entre l'extension et la vue, contre le vrai composeur et le vrai dialogue « Nouvelle tâche »
// (tests/fixtures/kua/agents-deconnecte.tsx).
import { describe, expect, it } from "bun:test"
import * as fs from "node:fs"
import * as path from "node:path"
import { preparerFixture } from "./fixture"

const jouer = preparerFixture("agents-deconnecte")
const WEBVIEW = path.resolve(import.meta.dir, "../../../webview-ui")
const lire = (fichier: string) => fs.readFileSync(path.join(WEBVIEW, fichier), "utf8")

describe("kua agents deconnecte", () => {
  for (const [cas, regle] of [
    ["gardee", "la demande reste avec son image et son contexte, puis part à la main, une fois"],
    ["dialogue", "« Nouvelle tâche » ne crée rien, reste ouvert et le dit"],
  ] as const) {
    for (const langue of ["fr", "en"])
      it(`${regle} (${langue})`, async () => {
        await jouer(cas, langue)
      }, 30_000)
  }

  for (const [cas, regle] of [
    ["commande", "une commande du serveur est gardée, et ne part pas seule"],
    ["continuer", "« Continuer » est retenu"],
    ["tache", "une tâche lancée depuis l'éditeur reste dans le composeur"],
    ["tache-tot", "une tâche retenue avant la liste revient au composeur au lieu de partir"],
    ["panne-puis-deconnecte", "gardée pendant la panne « aucun modèle » puis déconnecté : elle ne part pas seule"],
    ["panne-connectee", "connecté, la panne « aucun modèle » envoie toujours seule"],
    ["lateral", "le panneau ordinaire ne change pas et n'envoie pas « compte »"],
  ] as const)
    it(
      regle,
      async () => {
        await jouer(cas)
      },
      30_000,
    )

  // Le panneau d'un sous-agent ne monte pas de composeur : il ne peut donc pas envoyer « compte ».
  it("un panneau de sous-agent est en lecture seule, sans composeur", () => {
    expect(lire("src/App.tsx")).toContain("<ChatView readonly />")
    expect(lire("agent-manager/SubagentPanel.tsx")).toContain("<ChatView readonly ")
    expect(lire("src/components/chat/ChatView.tsx")).toMatch(
      /<Show when=\{ownsPrompts\(\) && !props\.readonly\}>\s*<PromptInput/,
    )
  })
})
