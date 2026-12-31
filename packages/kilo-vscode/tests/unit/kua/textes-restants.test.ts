// kua_change: essais de Kua. Textes restés en anglais ou mal accordés à l'écran : le singulier des comptes, le titre de la
// vue des modifications, les lignes repliées d'une différence, la réponse coupée. Coutures : les fonctions qui rendent le
// texte, et les sources qui les appellent.
import { describe, expect, it } from "bun:test"
import fs from "node:fs"
import path from "node:path"
import { modeleKua } from "../../../webview-ui/src/kua/textes"
import { texteHoteKua } from "../../../src/kua/textes-hote"
import { resolveTemplate } from "../../../webview-ui/src/context/language-utils"

const depot = path.resolve(import.meta.dir, "../../../../..")
const source = (chemin: string) => fs.readFileSync(path.join(depot, "packages", chemin), "utf8")

const t =
  (langue: "fr" | "en") =>
  (cle: string, params?: Record<string, string | number>): string =>
    resolveTemplate(modeleKua(langue, cle, {}, {}, params?.count) ?? cle, params)

describe("kua textes restants : un seul", () => {
  const cas: [string, string, string][] = [
    ["session.review.filesChanged", "1 fichier modifié", "1 File Changed"],
    ["agentManager.review.fileCount", "1 fichier", "1 file"],
    ["session.outcome.incomplete", "Tour terminé avec 1 tâche restante", "Turn ended with 1 to-do remaining."],
    ["context.usage.olderSessions", "1 conversation précédente", "1 older session"],
    ["task.todos.allDone", "1 tâche terminée", "1 to-do done"],
    ["agentManager.documents.comments", "1 commentaire", "1 comment"],
  ]
  for (const [cle, fr, en] of cas) {
    it(`${cle} au singulier`, () => {
      expect(t("fr")(cle, { count: 1 })).toBe(fr)
      expect(t("en")(cle, { count: 1 })).toBe(en)
    })
  }

  it("laisse le pluriel au-delà de un, et à zéro", () => {
    const dictionnaire = { "session.review.filesChanged": "{{count}} fichiers modifiés" }
    for (const count of [0, 2, 11]) {
      expect(modeleKua("fr", "session.review.filesChanged", dictionnaire, dictionnaire, count)).toBe(
        "{{count}} fichiers modifiés",
      )
    }
  })

  it("reçoit le compte du panneau", () => {
    expect(source("kilo-vscode/webview-ui/src/context/language.tsx")).toContain("params?.count")
  })

  it("accorde l'info-bulle des modifications, sans anglais écrit en dur", () => {
    const vue = source("kilo-vscode/webview-ui/src/components/chat/ChatView.tsx")
    expect(vue).not.toContain("file changed")
    expect(vue).not.toContain("Open the changes view.")
    expect(t("fr")("kua.modifs.ouvrir")).toBe("Ouvre la vue des modifications.")
    expect(t("en")("kua.modifs.ouvrir")).toBe("Open the changes view.")
  })
})

describe("kua textes restants : mémoire du projet", () => {
  it("parle français, et ne nomme que Kua", () => {
    expect(t("fr")("chat.memory.updated")).toBe("Mémoire mise à jour")
    expect(t("fr")("chat.memory.rebuild")).toBe("Index de la mémoire reconstruit")
    for (const langue of ["fr", "en"] as const) {
      expect(t(langue)("chat.memory.project.empty")).toContain("Kua")
      expect(t(langue)("chat.memory.project.empty")).not.toContain("Kilo")
    }
  })
})

describe("kua textes restants : titre de la vue des modifications", () => {
  it("est dans la langue de l'utilisateur", () => {
    expect(texteHoteKua("fr", "kua.modifs.titre")).toBe("Modifications")
    expect(texteHoteKua("en", "kua.modifs.titre")).toBe("Changes")
    expect(source("kilo-vscode/src/diff/DiffViewerProvider.ts")).not.toMatch(/^\s*(title: )?"Changes",/m)
  })
})

describe("kua textes restants : lignes repliées d'une différence", () => {
  const morceau = (textContent: string) => ({ textContent })
  const racine = (lignes: { textContent: string }[], boutons: { textContent: string }[] = []) => ({
    querySelectorAll: (selecteur: string) => (selecteur === "[data-unmodified-lines]" ? lignes : boutons),
  })

  it("accorde en français et traduit le bouton", async () => {
    const { traduireSeparateurs } = await import("../../../../kilo-ui/src/kua/separateurs")
    const lignes = [morceau("2 unmodified lines"), morceau("1 unmodified line")]
    const boutons = [morceau("Expand all")]
    traduireSeparateurs(racine(lignes, boutons), t("fr"))
    expect(lignes.map((l) => l.textContent)).toEqual(["2 lignes inchangées", "1 ligne inchangée"])
    expect(boutons[0]?.textContent).toBe("Tout afficher")
  })

  it("reste juste en anglais", async () => {
    const { traduireSeparateurs } = await import("../../../../kilo-ui/src/kua/separateurs")
    const lignes = [morceau("2 unmodified lines"), morceau("1 unmodified line")]
    traduireSeparateurs(racine(lignes), t("en"))
    expect(lignes.map((l) => l.textContent)).toEqual(["2 unmodified lines", "1 unmodified line"])
  })

  it("laisse un texte qu'il ne connaît pas", async () => {
    const { traduireSeparateurs } = await import("../../../../kilo-ui/src/kua/separateurs")
    const lignes = [morceau("@@ -1,2 +1,3 @@")]
    traduireSeparateurs(racine(lignes), t("fr"))
    expect(lignes[0]?.textContent).toBe("@@ -1,2 +1,3 @@")
  })

  it("est branché sur l'affichage des différences", () => {
    expect(source("kilo-ui/src/components/diff.tsx")).toContain("separateurs.suivre(root")
  })
})

describe("kua textes restants : réponse coupée", () => {
  // Les phrases lues dans le moteur : s'il les change, cet essai le dit.
  const moteur = (nom: string) =>
    new RegExp(`${nom} =\\s*"([^"]+)"`).exec(source("opencode/src/kilocode/session/processor.ts"))?.[1] ?? ""

  it("est dite dans la langue de l'utilisateur", async () => {
    const { traduireCoupure } = await import("../../../../kilo-ui/src/kua/coupure")
    const reponse = moteur("OUTPUT_LENGTH_WARNING")
    const reflexion = moteur("REASONING_LENGTH_WARNING")
    expect(traduireCoupure(reponse, t("fr"))).toBe(
      "Le modèle a atteint sa longueur maximale\u00a0: cette réponse est peut-être incomplète.",
    )
    expect(traduireCoupure(reponse, t("en"))).toBe(reponse)
    expect(traduireCoupure(reflexion, t("fr"))).toBe(
      "Le modèle a atteint sa longueur maximale pendant sa réflexion, sans rien produire d'utilisable. Désactive la réflexion ou augmente la longueur maximale de réponse.",
    )
    expect(traduireCoupure(reflexion, t("en"))).toBe(reflexion)
  })

  it("laisse tout autre texte, et une clé sans traduction", async () => {
    const { traduireCoupure } = await import("../../../../kilo-ui/src/kua/coupure")
    expect(traduireCoupure("Bonjour", t("fr"))).toBe("Bonjour")
    expect(traduireCoupure(moteur("OUTPUT_LENGTH_WARNING"), (cle) => cle)).toBe(moteur("OUTPUT_LENGTH_WARNING"))
  })

  it("n'est traduite que sur l'avertissement du moteur", () => {
    expect(source("kilo-ui/src/components/message-part.tsx")).toMatch(/ignored \? traduireCoupure\(/)
  })
})
