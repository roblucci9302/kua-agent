// La carte d'accord dit en clair ce que l'agent demande, jamais le nom technique de l'outil ni un horaire codé.
import { describe, expect, it } from "bun:test"
import { describePatterns } from "../../../webview-ui/src/components/chat/permission-dock-utils"
import { resolveTemplate } from "../../../webview-ui/src/context/language-utils"
import { detailDeLAccord } from "../../../webview-ui/src/kua/accord-libelles"
import { texteKua } from "../../../webview-ui/src/kua/textes"

const dire = (langue: "fr" | "en") => (cle: string, valeurs?: Record<string, string>) =>
  resolveTemplate(texteKua(langue, cle) ?? cle, valeurs)

const TACHE = {
  fr: "Programmer une tâche répétée pendant 7 jours (chaque départ consomme ta limite) :",
  en: "Schedule a repeating task for 7 days (each run uses your limit):",
}

const HORAIRES = {
  fr: [
    ["* * * * *", "chaque minute"],
    ["*/5 * * * *", "toutes les 5 minutes"],
    ["7 * * * *", "chaque heure, à la minute 7"],
    ["30 4 * * *", "chaque jour à 4 h 30"],
    ["0 9 * * 1-5", "du lundi au vendredi à 9 h 00"],
    ["5 18 * * 0", "chaque dimanche à 18 h 05"],
    ["5 18 * * 7", "chaque dimanche à 18 h 05"],
  ],
  en: [
    ["* * * * *", "every minute"],
    ["*/5 * * * *", "every 5 minutes"],
    ["7 * * * *", "every hour, at minute 7"],
    ["30 4 * * *", "every day at 4:30"],
    ["0 9 * * 1-5", "Monday to Friday at 9:00"],
    ["5 18 * * 0", "every Sunday at 18:05"],
    ["5 18 * * 7", "every Sunday at 18:05"],
  ],
} as const

describe("kua accord, libellés", () => {
  for (const langue of ["fr", "en"] as const)
    it(`une tâche répétée dit son horaire en mots (${langue})`, () => {
      for (const [horaire, mots] of HORAIRES[langue])
        expect(describePatterns("cron_create", [horaire], dire(langue))).toEqual({
          kind: "single",
          text: `${TACHE[langue]} ${mots}`,
        })
    })

  it("un horaire que Kua ne sait pas dire reste montré tel quel, jamais simplifié", () => {
    for (const horaire of ["*/7 * * * *", "0 9 1 * *", "0,30 9 * * *", "0 9 1 * 1", "0 9-17 * * *", "99 99 * * *", "0 9 * * 8"])
      expect(describePatterns("cron_create", [horaire], dire("fr"))).toEqual({
        kind: "single",
        text: `${TACHE.fr} selon l'horaire « ${horaire} »`,
      })
  })

  it("une ancienne conversation d'un autre dossier", () => {
    expect(describePatterns("recall", ["/projet/copie"], dire("fr"))).toEqual({
      kind: "single",
      text: "Lire une conversation d'un autre dossier /projet/copie",
    })
  })

  it("la mémoire : ce que l'agent veut faire, et le texte qu'il veut retenir", () => {
    const phrases = [
      ["remember", "Retenir dans la mémoire du projet"],
      ["correct", "Corriger la mémoire du projet"],
      ["forget", "Effacer de la mémoire du projet"],
    ]
    for (const [action, text] of phrases)
      expect(describePatterns("kilo_memory_save", [action], dire("fr"))).toEqual({ kind: "single", text })
    expect(describePatterns("kilo_memory_save", ["remember"], dire("en"))).toEqual({
      kind: "single",
      text: "Save to the project memory",
    })
    expect(detailDeLAccord("kilo_memory_save", { text: "Les prix sont hors taxe." })).toBe("Les prix sont hors taxe.")
    expect(detailDeLAccord("kilo_memory_save", { query: "prix" })).toBe("prix")
  })

  it("le détail d'un autre outil reste sa description, et rien quand il n'en donne pas", () => {
    expect(detailDeLAccord("cron_create", { description: "Relis les essais" })).toBe("Relis les essais")
    expect(detailDeLAccord("edit", { text: "contenu" })).toBeUndefined()
    expect(detailDeLAccord("kilo_memory_save", { text: 3 })).toBeUndefined()
    expect(detailDeLAccord("bash", undefined)).toBeUndefined()
  })
})
