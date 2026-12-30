// kua_change: fichier propre à Kua (« l'historique »). Les dates suivent la langue affichée, que la page porte dans
// <html lang> (context/language.tsx) ; l'historique n'offre rien du service de sessions en ligne de l'amont, coupé dans Kua.
import { afterEach, describe, expect, it } from "bun:test"
import * as fs from "fs"
import * as path from "path"
import { formatRelativeDate } from "../../../webview-ui/src/utils/date"

const MINUTE = 60_000
const HEURE = 60 * MINUTE
const JOUR = 24 * HEURE
const ilYA = (ms: number) => new Date(Date.now() - ms).toISOString()

const page = Object.getOwnPropertyDescriptor(globalThis, "document")
/** Le français met une espace insécable entre le nombre et l'unité. */
const dire = (ms: number) => formatRelativeDate(ilYA(ms)).replace(/[\u00a0\u202f]/g, " ")
const afficherEn = (lang: string) =>
  Object.defineProperty(globalThis, "document", { value: { documentElement: { lang } }, configurable: true })

afterEach(() => {
  if (page) Object.defineProperty(globalThis, "document", page)
  else Reflect.deleteProperty(globalThis, "document")
})

describe("kua historique propre", () => {
  it("dit les dates en français quand Kua est en français", () => {
    afficherEn("fr")
    expect(dire(0)).toBe("maintenant")
    expect(dire(5 * MINUTE)).toBe("il y a 5 min")
    expect(dire(3 * HEURE)).toBe("il y a 3 h")
    expect(dire(2 * JOUR)).toBe("il y a 2 j")
    expect(dire(60 * JOUR)).toBe("il y a 2 mois")
  })

  it("garde les dates anglaises, même sous une langue illisible", () => {
    for (const lang of ["en", "", "pas une langue"]) {
      afficherEn(lang)
      expect(formatRelativeDate(ilYA(0))).toBe("just now")
      expect(formatRelativeDate(ilYA(5 * MINUTE))).toBe("5 min ago")
    }
  })

  it("n'offre ni onglet ni import du service en ligne", () => {
    const vue = path.join(import.meta.dir, "../../../webview-ui/src/components/history/HistoryView.tsx")
    expect(fs.readFileSync(vue, "utf8").match(/CloudSessionList|CloudImportDialog|session\.(tab\.cloud|cloud\.import)/g)).toBeNull()
  })
})
