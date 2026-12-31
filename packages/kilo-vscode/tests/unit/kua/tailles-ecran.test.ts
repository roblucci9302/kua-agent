// kua_change: essais de Kua. Le navigateur intégré dessine la page en téléphone, tablette ou ordinateur, réduite pour
// tenir dans le volet. Coutures : le calcul pur `kua/tailles-ecran`, `point`/`wheel` de stream-input, et la vraie vue
// (tests/fixtures/kua/tailles-ecran.tsx) pour le bouton du menu et la taille envoyée à Chrome.
import { describe, expect, it } from "bun:test"
import { VIEWPORT_LIMIT } from "../../../src/shared/browser-stream"
import { point, wheel } from "../../../webview-ui/browser/stream-input"
import {
  cadre,
  echelle,
  lireChoix,
  NOMS_TAILLES,
  tailleDe,
  TAILLES,
  VOLET,
} from "../../../webview-ui/src/kua/tailles-ecran"
import { jouerCarte } from "./decor-carte"

const MODIFIEUR = { altKey: false, ctrlKey: false, metaKey: false, shiftKey: false }

describe("kua tailles d'écran", () => {
  it("la table : trois tailles exactes, sous la limite du flux", () => {
    expect(NOMS_TAILLES.map((nom) => [nom, TAILLES[nom].width, TAILLES[nom].height])).toEqual([
      ["telephone", 390, 844],
      ["tablette", 820, 1180],
      ["ordinateur", 1440, 900],
    ])
    for (const nom of NOMS_TAILLES) {
      expect(TAILLES[nom].width).toBeLessThanOrEqual(VIEWPORT_LIMIT.width)
      expect(TAILLES[nom].height).toBeLessThanOrEqual(VIEWPORT_LIMIT.height)
    }
  })

  it("l'échelle : réduit pour tenir en entier, n'agrandit jamais", () => {
    expect(echelle(TAILLES.telephone, { width: 500, height: 422 })).toBe(0.5)
    expect(echelle(TAILLES.ordinateur, { width: 720, height: 900 })).toBe(0.5)
    expect(echelle(TAILLES.telephone, { width: 2000, height: 2000 })).toBe(1)
    expect(cadre(TAILLES.telephone, { width: 500, height: 422 })).toEqual({ width: 195, height: 422 })
  })

  it("un volet nul, illisible ou minuscule ne donne jamais de taille négative ni infinie", () => {
    for (const volet of [{ width: 0, height: 500 }, { width: 500, height: 0 }, { width: -4, height: 500 }, { width: NaN, height: 500 }])
      expect(echelle(TAILLES.tablette, volet)).toBe(0)
    const petit = cadre(TAILLES.ordinateur, { width: 1, height: 1 })
    expect(petit.width).toBeGreaterThan(0)
    expect(petit.width).toBeLessThanOrEqual(1)
    expect(petit.height).toBeLessThanOrEqual(1)
  })

  it("image réduite, le clic et la molette visent le même endroit de la page", () => {
    const reduit = cadre(TAILLES.telephone, { width: 500, height: 422 })
    const bornes = { left: 152.5, top: 10, width: reduit.width, height: reduit.height }
    // Un bouton à (300, 600) dans la page de 390 × 844, là où il paraît dans le volet.
    const vise = { clientX: bornes.left + 150, clientY: bornes.top + 300, ...MODIFIEUR }
    const vu = point(vise, bornes)
    expect(vu && [vu.x * 390, vu.y * 844]).toEqual([300, 600])
    const molette = wheel({ ...vise, deltaX: 0, deltaY: 40, deltaMode: 0 }, bornes)
    expect(molette && [molette.x, molette.y, molette.deltaY]).toEqual([vu?.x, vu?.y, 40])
  })

  it("« Taille du volet » et toute valeur inconnue reviennent à la taille du volet", () => {
    expect(lireChoix("tablette")).toBe("tablette")
    for (const valeur of [VOLET, "", "montre"]) expect(lireChoix(valeur)).toBeUndefined()
    expect(tailleDe(undefined)).toBeUndefined()
    expect(tailleDe("telephone")).toEqual(TAILLES.telephone)
  })

  it("le bouton du menu a son nom, s'éteint sans page et marque le choix en cours", async () => {
    await jouerCarte("tailles-ecran", ["bouton"])
  })

  it("le menu parle la langue de Kua dans le Gestionnaire et dans l'onglet du navigateur", async () => {
    for (const vue of ["agent-manager/BrowserPanel.tsx", "browser-tab/BrowserTabApp.tsx"])
      expect(await Bun.file(new URL(`../../../webview-ui/${vue}`, import.meta.url)).text()).toContain("langue={language.locale}")
  })

  it("Chrome reçoit la taille choisie, puis de nouveau celle du volet", async () => {
    await jouerCarte("tailles-ecran", ["flux"])
  })
})
