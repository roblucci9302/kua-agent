// kua_change: essais de Kua (« le tutoiement ») : Kua tutoie toujours. Les textes lus sont ceux que l'utilisateur voit
// en français, après les remplacements de Kua : une reprise de Kilo qui rapporte un « vous » rend cet essai rouge.
import { describe, expect, it } from "bun:test"
import * as fs from "node:fs"
import * as path from "node:path"
import { nomsKua } from "../../../src/kua/marque"
import { translate } from "../../../src/services/i18n"
import { dict as hoteEn } from "../../../src/services/i18n/en"
import { dict as hoteFr } from "../../../src/services/i18n/fr"
import { dict as serveurEn } from "../../../src/services/cli-backend/i18n/en"
import { dict as serveurFr } from "../../../src/services/cli-backend/i18n/fr"
import { dict as appEn } from "../../../webview-ui/src/i18n/en"
import { dict as appFr } from "../../../webview-ui/src/i18n/fr"
import { dict as gestionnaireEn } from "../../../webview-ui/agent-manager/i18n/en"
import { dict as gestionnaireFr } from "../../../webview-ui/agent-manager/i18n/fr"
import dictionnaireFr from "../../../webview-ui/src/context/language-dictionaries/fr"
import { CLES_KILO_GARDEES, modeleKua } from "../../../webview-ui/src/kua/textes"
import { dict as uiEn } from "@kilocode/kilo-ui/i18n/en"
import { dict as uiFr } from "@kilocode/kilo-ui/i18n/fr"
import { dict as kiloEn } from "../../../../kilo-i18n/src/en"
import { dict as kiloFr } from "../../../../kilo-i18n/src/fr"
import { fixture } from "../../fixtures/run"

const racine = path.resolve(import.meta.dir, "../../..")
/** Les clés écrites dans un dictionnaire de Kua : celles que Kilo n'a pas (« kua.* ») sont lues aussi. */
const clesDe = (fichier: string) =>
  [...fs.readFileSync(path.join(racine, fichier), "utf8").matchAll(/"([A-Za-z][\w:-]*(?:\.[\w:-]+)+)":/g)].map(
    (trouve) => trouve[1]!,
  )

// Comme context/language.tsx : la même base anglaise, puis le dictionnaire français.
const base = { ...appEn, ...uiEn, ...kiloEn }
const anglais: Record<string, string> = { ...base, ...gestionnaireEn }
const francais = dictionnaireFr(base)

const panneau = () =>
  [...new Set([...Object.keys(francais), ...clesDe("webview-ui/src/kua/textes.ts")])].flatMap((cle) => {
    const texte = modeleKua("fr", cle, francais, anglais)
    return texte === undefined ? [] : [[cle, texte] as const]
  })

const extension = () => [
  ...[...new Set([...Object.keys(hoteEn), ...Object.keys(hoteFr), ...clesDe("src/kua/textes-hote.ts")])].map(
    (cle) => [cle, translate("fr", cle)] as const,
  ),
  ...Object.entries({ ...serveurEn, ...serveurFr }).map(([cle, texte]) => [cle, nomsKua(texte)] as const),
]

// « vous », « votre », « vos », « le vôtre », les impératifs et verbes en « -ez », et les quelques formes de « vous »
// sans « -ez ». Les paramètres {{…}} et les adresses ne sont pas des mots.
const VOUVOIEMENT =
  /(?<![\p{L}\p{N}_])(?:vous|votre|vos|vôtres?|faites|dites|êtes|soyez|(?!(?:assez|chez|nez|rez)(?![\p{L}]))\p{L}+ez)(?![\p{L}\p{N}_])/iu
const vouvoie = (texte: string) => VOUVOIEMENT.test(texte.replace(/\{\{[^}]*\}\}|https?:\/\/\S+/g, " "))
// Seule exception : les clés de Kilo que Kua n'affiche plus (nommées par kua/textes.ts).
const GARDEES = new Set<string>(CLES_KILO_GARDEES)
const fautifs = (textes: ReadonlyArray<readonly [string, string]>) =>
  textes.filter(([cle, texte]) => !GARDEES.has(cle) && vouvoie(texte)).map(([cle, texte]) => `${cle} : ${texte}`)
const parametres = (texte: string) => [...new Set(texte.match(/\{\{[^}]*\}\}/g) ?? [])].sort().join(" ")

describe("kua tutoiement", () => {
  it("le motif voit le vouvoiement et laisse les mots qui n'en sont pas", () => {
    for (const texte of ["Sélectionnez une ligne", "Veuillez réessayer", "Approuvé par vous", "Le vôtre", "Faites"])
      expect(vouvoie(texte), texte).toBe(true)
    for (const texte of ["Choisis-en assez", "Chez toi", "Approuvé par toi", "{{vos}}"])
      expect(vouvoie(texte), texte).toBe(false)
  })

  it("aucun texte français du panneau ne vouvoie", () => {
    const textes = panneau()
    expect(textes.length).toBeGreaterThan(1500)
    expect(fautifs(textes)).toEqual([])
  })

  it("aucun texte français de l'extension ne vouvoie", () => {
    expect(fautifs(extension())).toEqual([])
  })

  it("chaque texte affiché garde les paramètres {{…}} de celui de Kilo", () => {
    // L'invite de Kua n'a pas de touche de raccourci (kua/textes.ts, INVITE) ; l'échec d'un diagramme ne répète pas le
    // message anglais du moteur de dessin, qui va au journal.
    const sansTouche = new Set(["prompt.placeholder.hint", "ui.mermaid.renderError"])
    const kilo: Record<string, string> = { ...appFr, ...uiFr, ...kiloFr, ...gestionnaireFr }
    const ecarts = [
      ...panneau().filter(([cle]) => cle in kilo && !sansTouche.has(cle)),
      ...Object.entries(hoteFr).map(([cle]) => [cle, translate("fr", cle)] as const),
    ].flatMap(([cle, texte]) => {
      const origine = kilo[cle] ?? (hoteFr as Record<string, string>)[cle]!
      return parametres(texte) === parametres(origine) ? [] : [`${cle} : ${texte}`]
    })
    expect(ecarts).toEqual([])
  })

  it("une action approuvée à la main est « Approuvé par toi »", () => {
    expect(modeleKua("fr", "ui.approval.manual", francais, anglais)).toBe("Approuvé par toi")
  })

  it("carte de sortie du bac : « ? », « ! », « : » et « ; » ne passent jamais seuls à la ligne", () => {
    const sortie = clesDe("webview-ui/src/kua/textes.ts").filter((cle) => cle.startsWith("kua.sortie."))
    const textes = [...new Set(sortie)].map((cle) => modeleKua("fr", cle, francais, anglais)!)
    expect(textes.filter((texte) => / [?!:;]/.test(texte))).toEqual([])
    expect(modeleKua("fr", "kua.sortie.titre", francais, anglais)).toEndWith("\u00a0?")
  })

  it("carte de commande : une commande muette se lit « (aucune sortie) » en français, « (no output) » en anglais", async () => {
    await fixture("kua/sortie-vide")
  }, 30_000)

  it("chaque texte de Kilo passé au tutoiement existe encore chez Kilo", async () => {
    const { TUTOIEMENT } = await import("../../../webview-ui/src/kua/tutoiement")
    const { TUTOIEMENT_HOTE } = await import("../../../src/kua/tutoiement-hote")
    expect(Object.keys(TUTOIEMENT).filter((cle) => !(cle in francais))).toEqual([])
    expect(Object.keys(TUTOIEMENT_HOTE).filter((cle) => !(cle in hoteFr))).toEqual([])
  })
})
