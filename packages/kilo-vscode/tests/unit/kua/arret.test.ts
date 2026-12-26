// kua_change: essais de Kua : « Arrêter » sur la carte d'une commande en arrière-plan, côté page et côté extension.
import { describe, expect, it } from "bun:test"
import * as fs from "node:fs"
import * as path from "node:path"
import { repondreArriere } from "../../../src/kua/arriere"
import { aSurveiller, cliquer, derniereCarte, ligneArret, recevoir, SUIVI_VIDE } from "../../../webview-ui/src/kua/arriere"
import { texteKua } from "../../../webview-ui/src/kua/textes"

const carte = (id: string, input: object, metadata?: object, tool = "background_process") => ({
  id,
  tool,
  state: { input: { ...input }, metadata: metadata ? { ...metadata } : undefined },
})

describe("kua arret : page", () => {
  const cartes = [
    carte("prt_1", { action: "start" }, { processID: "bgp_a" }),
    carte("prt_3", { action: "logs", id: "bgp_a" }),
    carte("prt_2", { action: "start" }, { processID: "bgp_b" }),
    carte("prt_4", { id: "bgp_a" }, undefined, "bash"),
  ]
  const tourne = recevoir(SUIVI_VIDE, { geste: "etat", etat: "running", arretable: true })

  it("seule la carte la plus récente de la commande porte le bouton", () => {
    expect(derniereCarte(cartes, "bgp_a")).toBe("prt_3")
    expect(derniereCarte(cartes, "bgp_b")).toBe("prt_2")
    expect(derniereCarte(cartes, "bgp_c")).toBeUndefined()
    expect(ligneArret(tourne, false)).toEqual({})
  })
  it("une carte en erreur, que le fil remplace, ne prend pas le bouton", () => {
    const ratee = { id: "prt_5", tool: "background_process", state: { status: "error", input: { action: "logs", id: "bgp_a" } } }
    expect(derniereCarte([...cartes, ratee], "bgp_a")).toBe("prt_3")
  })
  it("le bouton n'existe que tant que la commande tourne, dans sa conversation", () => {
    expect(ligneArret(tourne, true)).toEqual({ bouton: "arreter" })
    expect(ligneArret(SUIVI_VIDE, true)).toEqual({})
    for (const etat of ["exited", "failed", "stopped", "absente"]) {
      expect(ligneArret(recevoir(SUIVI_VIDE, { geste: "etat", etat, arretable: true }), true)).toEqual({})
    }
    expect(ligneArret(recevoir(SUIVI_VIDE, { geste: "etat", etat: "running", arretable: false }), true)).toEqual({})
  })
  it("après le clic : « Arrêt en cours », puis l'état lu au moteur", () => {
    const clique = cliquer(tourne)
    expect(ligneArret(clique, true)).toEqual({ bouton: "encours" })
    // Une lecture partie avant l'arrêt ne rend pas le bouton.
    expect(ligneArret(recevoir(clique, { geste: "etat", etat: "running", arretable: true }), true)).toEqual({ bouton: "encours" })
    const fini = recevoir(clique, { geste: "arreter", etat: "stopped", arretable: true })
    expect(ligneArret(fini, true)).toEqual({ note: "kua.arriere.etat.stopped" })
    expect(aSurveiller(fini, true)).toBe(false)
  })
  it("échec : une phrase et le bouton revient", () => {
    const rate = recevoir(cliquer(tourne), { geste: "arreter", etat: "running", arretable: true, echec: true })
    expect(ligneArret(rate, true)).toEqual({ bouton: "arreter", note: "kua.arriere.arret.echec" })
  })
  it("échec d'une commande restée « en arrêt » : l'échec reste dit, et le bouton se reclique", () => {
    const rate = recevoir(cliquer(tourne), { geste: "arreter", etat: "running", arretable: true, echec: true })
    const relu = recevoir(rate, { geste: "etat", etat: "stopping", arretable: true })
    expect(ligneArret(relu, true)).toEqual({ bouton: "arreter", note: "kua.arriere.arret.echec" })
    // Un arrêt en cours, sans échec, garde le bouton grisé.
    expect(ligneArret(recevoir(tourne, { geste: "etat", etat: "stopping", arretable: true }), true)).toEqual({ bouton: "encours" })
  })
  it("la carte du fil porte la ligne d'arrêt", () => {
    const carteDuFil = fs.readFileSync(
      path.resolve(import.meta.dir, "../../../webview-ui/src/components/chat/VscodeToolOverrides.tsx"),
      "utf8",
    )
    expect(carteDuFil).toContain("suivreArriere(props, () => id())")
    expect(carteDuFil).toContain("<ArretArriere suivi={suivi}")
  })
  it("commande déjà finie au clic : la carte dit son vrai état", () => {
    const fini = recevoir(cliquer(tourne), { geste: "arreter", etat: "exited", arretable: true })
    expect(ligneArret(fini, true)).toEqual({ note: "kua.arriere.etat.exited" })
  })
  it("la carte la plus récente surveille une commande qui tourne, pas les autres", () => {
    expect(aSurveiller(tourne, true)).toBe(true)
    expect(aSurveiller(tourne, false)).toBe(false)
  })
  it("les textes existent en français et en anglais", () => {
    const cles = ["bouton", "encours", "nom", "echec", "note"].map((c) => `kua.arriere.arret.${c}`)
    cles.push("kua.arriere.etat.absente")
    expect(cles.filter((cle) => !texteKua("fr", cle) || !texteKua("en", cle))).toEqual([])
    expect(texteKua("fr", "kua.arriere.arret.bouton")).toBe("Arrêter")
    expect(texteKua("fr", "kua.arriere.arret.encours")).toBe("Arrêt en cours")
  })
})

type Demande = { processID: string; directory: string }

function moteur(options: { status?: string; session?: string; absent?: boolean; panne?: boolean }) {
  const arrets: Demande[] = []
  return {
    arrets,
    get: async (_: Demande) => {
      if (options.absent) return { response: { status: 404 } }
      return { data: { sessionID: options.session ?? "ses_a", status: options.status ?? "running" }, response: { status: 200 } }
    },
    stop: async (demande: Demande) => {
      arrets.push(demande)
      if (options.panne) throw new Error("panne")
      return { data: { sessionID: "ses_a", status: "stopped" } }
    },
  }
}

const demander = (api: ReturnType<typeof moteur> | undefined, geste = "arreter") =>
  repondreArriere(api, { type: "kuaArriere", geste, sessionID: "ses_a", processID: "bgp_a" }, () => "/projet")
const recu = { type: "kuaArriere" as const, geste: "arreter" as const, sessionID: "ses_a", processID: "bgp_a" }

describe("kua arret : extension", () => {
  it("arrête l'identifiant exact, dans le dossier de la conversation", async () => {
    const api = moteur({})
    expect(await demander(api)).toEqual({ ...recu, etat: "stopped", arretable: true })
    expect(api.arrets).toEqual([{ processID: "bgp_a", directory: "/projet" }])
  })
  it("refuse la commande d'une autre conversation", async () => {
    const api = moteur({ session: "ses_b" })
    expect(await demander(api)).toEqual({ ...recu, etat: "running", arretable: false, echec: true })
    expect(api.arrets).toEqual([])
  })
  it("ne touche pas à une commande finie ou que le moteur ne suit plus", async () => {
    const finie = moteur({ status: "exited" })
    expect(await demander(finie)).toEqual({ ...recu, etat: "exited", arretable: true })
    const absente = moteur({ absent: true })
    expect(await demander(absente)).toEqual({ ...recu, etat: "absente", arretable: false })
    expect([...finie.arrets, ...absente.arrets]).toEqual([])
  })
  it("dit l'échec d'un arrêt, et d'un moteur absent", async () => {
    expect(await demander(moteur({ panne: true }))).toEqual({ ...recu, etat: "running", arretable: true, echec: true })
    expect(await demander(undefined)).toEqual({ ...recu, echec: true })
  })
  it("lit l'état sans rien arrêter", async () => {
    const api = moteur({})
    expect(await demander(api, "etat")).toEqual({ ...recu, geste: "etat", etat: "running", arretable: true })
    expect(api.arrets).toEqual([])
  })
  it("ignore un message mal formé", async () => {
    const api = moteur({})
    expect(await repondreArriere(api, { type: "kuaArriere", geste: "arreter", processID: 12 }, () => "/projet")).toBeUndefined()
    expect(await demander(api, "autre")).toBeUndefined()
    expect(api.arrets).toEqual([])
  })
  it("le message de la page arrive à l'extension", () => {
    const lire = (fichier: string) => fs.readFileSync(path.resolve(import.meta.dir, "../../../src", fichier), "utf8")
    expect(lire("kilo-provider/early-message.ts")).toContain('message.type === "kuaArriere"')
    expect(lire("KiloProvider.ts")).toContain("repondreArriere(")
  })
})
