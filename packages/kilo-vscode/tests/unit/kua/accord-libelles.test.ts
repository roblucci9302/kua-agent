// La carte d'accord dit en clair ce que l'agent demande, jamais le nom technique de l'outil ni un horaire codé.
import { describe, expect, it } from "bun:test"
import { describePatterns } from "../../../webview-ui/src/components/chat/permission-dock-utils"
import { resolveTemplate } from "../../../webview-ui/src/context/language-utils"
import { detailDeLAccord } from "../../../webview-ui/src/kua/accord-libelles"
import { texteKua } from "../../../webview-ui/src/kua/textes"
import { jouerCarte } from "./decor-carte"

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

const SITE = "https://www.selenium.dev"
/** La carte d'un geste sur un site public, telle que le moteur la demande : une phrase, puis ses lignes. */
function carte(langue: "fr" | "en", details: Record<string, unknown>) {
  const args = { url: SITE, role: "button", gesteEnLigne: true, ...details }
  const decrite = describePatterns("browser_act", [`act:${SITE}`], dire(langue), args)
  if (decrite?.kind !== "multi") throw new Error(`pas une carte de geste : ${JSON.stringify(decrite)}`)
  return decrite
}

describe("kua navigateur : la carte", () => {
  const GESTES = [
    [{ operation: "click", element: "Submit" }, "Cliquer sur « Submit »", "Click “Submit”"],
    [{ operation: "fill", element: "Text input", texte: "Awa" }, "Écrire « Awa » dans « Text input »", "Write “Awa” in “Text input”"],
    [{ operation: "fill", element: "Nom", texte: "" }, "Vider « Nom »", "Clear “Nom”"],
    [{ operation: "select", element: "Pays", texte: "France" }, "Choisir « France » dans « Pays »", "Choose “France” in “Pays”"],
    [{ operation: "press", element: "Nom", texte: "Enter" }, "Appuyer sur Entrée dans « Nom »", "Press Enter in “Nom”"],
    [{ operation: "press", element: "Nom", texte: "ArrowDown" }, "Appuyer sur Flèche bas dans « Nom »", "Press Down arrow in “Nom”"],
  ] as const

  it("dit le geste, l'élément et le texte, puis le site sur sa ligne, en français et en anglais", () => {
    for (const [details, fr, en] of GESTES) {
      expect(carte("fr", details)).toEqual({ kind: "multi", title: fr, paths: [SITE] })
      expect(carte("en", details)).toEqual({ kind: "multi", title: en, paths: [SITE] })
    }
  })

  it("chaque touche que l'agent peut demander a son nom dans les deux langues", () => {
    const touches = "Enter Tab Escape ArrowUp ArrowDown ArrowLeft ArrowRight Backspace Delete Home End PageUp PageDown Space"
    for (const texte of touches.split(" "))
      for (const langue of ["fr", "en"] as const)
        expect(carte(langue, { operation: "press", element: "Nom", texte }).title).not.toMatch(/kua\.|«\s*»|undefined|^Press in/)
  })

  it("dit où le geste envoie, sur une ligne à part", () => {
    const details = { operation: "click", element: "Submit", destination: "https://ailleurs.test/recu" }
    expect(carte("fr", details).paths).toEqual([SITE, "vers https://ailleurs.test/recu"])
    expect(carte("en", details).paths).toEqual([SITE, "to https://ailleurs.test/recu"])
  })

  it("un texte long : son début, sa fin et sa longueur dans la phrase, puis le texte entier après le site", () => {
    const texte = `DEBUT ${"mot ".repeat(200)}FIN`
    const { title, paths } = carte("fr", { operation: "fill", element: "Avis", texte })
    expect(title).toMatch(/^Écrire « DEBUT .* \[…\] .*FIN » \(809 signes\) dans « Avis »$/)
    expect(title.length).toBeLessThan(330)
    expect(paths).toEqual([SITE, `Texte entier : ${texte}`])
    // Des blancs ne poussent rien hors de la vue, dans un texte court non plus.
    const espace = carte("fr", { operation: "fill", element: "Avis", texte: `oui${" ".repeat(60)}non` })
    expect(espace.title).toBe("Écrire « oui [60 × ␣] non » dans « Avis »")
  })

  it("un retour à la ligne ou un signe invisible se voit, d'où qu'il vienne", () => {
    const piege = "a\n\u202eb\u200b"
    const vu = "a\\n\\u202eb\\u200b"
    const { title, paths } = carte("fr", { operation: "fill", element: piege, texte: piege, destination: `https://x.test/${piege}` })
    expect(title).toBe(`Écrire « ${vu} » dans « ${vu} »`)
    expect(paths).toEqual([SITE, `vers https://x.test/${vu}`])
  })

  it("la vraie carte montre tout cela, avec deux boutons : une fois ou refuser, jamais « toujours »", async () => {
    await jouerCarte("carte-page-web", ["navigateur"])
  })

  it("une demande mal formée dit quand même qu'il s'agit d'agir, jamais de lire", () => {
    for (const details of [{}, { operation: "constructor", element: "x" }, { operation: "click" }, { operation: "fill", element: "Nom" }]) {
      const args = { url: SITE, gesteEnLigne: true, ...details }
      expect(describePatterns("browser_act", [`act:${SITE}`], dire("fr"), args)).toEqual({
        kind: "single",
        text: `Agir sur la page de ce site : ${SITE}`,
      })
    }
  })
})
