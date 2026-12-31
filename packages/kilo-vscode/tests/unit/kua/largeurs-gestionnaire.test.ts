// kua_change: essais de Kua. Dans le Gestionnaire d'agents, la conversation reste lisible quand un panneau latéral s'ouvre.
// Coutures : le calcul pur `partager`, et `gestesDeListe` (le bouton qui montre la liste des projets).
import { describe, expect, it } from "bun:test"
import { gestesDeListe, largeurEnregistree, partager } from "../../../webview-ui/src/kua/largeurs-gestionnaire"

const OUVERT = { liste: 260, ouvert: true, repliee: false, rouverte: false }

describe("kua largeurs du gestionnaire", () => {
  it("à 836 avec la liste : elle se replie tant que le panneau est ouvert, puis revient", () => {
    const etroit = partager({ ...OUVERT, fenetre: 836, voulue: 418 })
    expect(etroit).toMatchObject({ replier: true, panneau: 418 })
    expect(836 - etroit.panneau).toBeGreaterThanOrEqual(320)
    expect(partager({ ...OUVERT, fenetre: 836, voulue: 418, ouvert: false }).replier).toBe(false)
  })

  it("à 1440 : la liste reste, et le panneau laisse 320 points à la conversation", () => {
    expect(partager({ ...OUVERT, fenetre: 1440, voulue: 720 })).toMatchObject({ replier: false, panneau: 720 })
    expect(partager({ ...OUVERT, fenetre: 1440, voulue: 1100 })).toEqual({
      replier: false,
      panneau: 860,
      min: 360,
      max: 860,
    })
  })

  it("liste déjà repliée : rien à replier, toute la fenêtre compte", () => {
    const place = partager({ ...OUVERT, fenetre: 836, voulue: 600, repliee: true })
    expect(place).toMatchObject({ replier: false, panneau: 516, max: 516 })
  })

  it("fenêtre de 500 : trop petite même ainsi, partage à moitié", () => {
    for (const voulue of [250, 400])
      expect(partager({ ...OUVERT, fenetre: 500, voulue })).toEqual({ replier: true, panneau: 250, min: 250, max: 250 })
  })

  it("la largeur choisie revient quand la place revient", () => {
    const voulue = 600
    expect(partager({ ...OUVERT, fenetre: 836, voulue }).panneau).toBe(516)
    expect(partager({ ...OUVERT, fenetre: 1440, voulue }).panneau).toBe(600)
  })

  it("valeur enregistrée absurde : une largeur raisonnable", () => {
    for (const voulue of [undefined, "large", Number.NaN, Number.POSITIVE_INFINITY])
      expect(partager({ ...OUVERT, fenetre: 1440, voulue }).panneau).toBe(720)
    expect(partager({ ...OUVERT, fenetre: 1440, voulue: 99999 }).panneau).toBe(860)
    expect(partager({ ...OUVERT, fenetre: 1440, voulue: -50 }).panneau).toBe(360)
  })

  it("liste rouverte par l'utilisateur : son geste est respecté, sans toucher au réglage", () => {
    const place = partager({ ...OUVERT, fenetre: 836, voulue: 418, rouverte: true })
    expect(place).toMatchObject({ replier: false, panneau: 288 })

    const faits: string[] = []
    const etat = { repliee: false, replier: true }
    const liste = {
      collapsed: () => etat.repliee,
      expand: () => void faits.push("expand"),
      toggle: () => void faits.push("toggle"),
    }
    const gestes = gestesDeListe(
      liste,
      () => etat.replier,
      () => true,
      () => {
        faits.push("rouvrir")
        etat.replier = false
      },
    )
    expect(gestes.collapsed()).toBe(true)
    gestes.toggle()
    expect(faits).toEqual(["rouvrir", "expand"])
    expect(gestes.collapsed()).toBe(false)
    gestes.toggle()
    expect(faits).toEqual(["rouvrir", "expand", "toggle"])
  })

  it("la liste montrée d'office, sans geste de l'utilisateur, laisse sa place à la conversation", () => {
    const faits: string[] = []
    const liste = { collapsed: () => false, expand: () => void faits.push("expand"), toggle: () => undefined }
    const replier = () => true
    const gestes = gestesDeListe(liste, replier, replier, () => void faits.push("rouvrir"))
    gestes.expand()
    expect(faits).toEqual(["expand"])
    gestes.rouvrir()
    expect(faits).toEqual(["expand", "rouvrir", "expand"])
  })

  it("rouvrir dans une petite fenêtre ne réduit pas la largeur choisie", () => {
    const voulue = largeurEnregistree(1000, 900)
    expect(voulue).toBe(1000)
    expect(partager({ ...OUVERT, fenetre: 1600, voulue }).panneau).toBe(1000)
    for (const abimee of [undefined, "large", Number.NaN, -50, 0]) expect(largeurEnregistree(abimee, 1440)).toBe(720)
  })
})
