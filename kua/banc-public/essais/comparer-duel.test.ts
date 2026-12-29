// kua_change: fichier propre à Kua (banc public). La comparaison du duel Kua contre OpenCode, sur des lignes fabriquées. Coutures :
// validerLigne et passagesDe de duel.mjs, comparer, reprisePermise et principal de comparer-duel.mjs. Aucun réseau, aucun exercice.
import { afterAll, describe, expect, test } from "bun:test"
import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import path from "node:path"
import { comparer, hasard, principal, reprisePermise } from "../comparer-duel.mjs"
import { EXERCICES, MODELE, passagesDe, validerLigne } from "../duel.mjs"

const RACINE = mkdtempSync(path.join(tmpdir(), "kua-duel-"))
afterAll(() => rmSync(RACINE, { recursive: true, force: true }))

const COMMIT = "a".repeat(40)
const EMPREINTES = { kua: "b".repeat(64), opencode: "c".repeat(64) }
type Outil = keyof typeof EMPREINTES
type Ligne = Record<string, unknown>
const MOTIF: Record<string, string> = { juste: "note-1", fausse: "note-0", limite: "temps", panne: "fournisseur", "non-parti": "reserve" }

const ligne = (outil: Outil, exercice: string, issue = "juste", reste: Ligne = {}): Ligne => ({
  outil, exercice, serie: exercice === EXERCICES[0] ? "premier" : "suite", modele: MODELE, commit: COMMIT, empreinte: EMPREINTES[outil],
  controle: issue === "non-parti" ? "sans-objet" : "hors-de-portee", issue, motif: MOTIF[issue], coutDollars: 0.02, dureeSecondes: 240, demandes: 12,
  efforts: ["par défaut"], passees: 3, ratees: 0, ...reste,
})
/** Les 24 lignes ; `kua` et `opencode` donnent les issues des premiers exercices, « juste » partout ailleurs. */
const duel = (kua: string[] = [], opencode: string[] = []) =>
  EXERCICES.flatMap((nom, rang) => [ligne("kua", nom, kua[rang]), ligne("opencode", nom, opencode[rang])])
const fois = (nombre: number, issue: string) => Array.from({ length: nombre }, () => issue)
const conclure = (lignes: Ligne[]) => comparer(lignes, { commit: COMMIT })
const refus = (lignes: Ligne[]) => conclure(lignes).refus.join(" ; ")

describe("banc public duel", () => {
  test("nominal : un petit écart ne démontre rien, et la chance est écrite", () => {
    const lu = conclure(duel(fois(2, "juste"), fois(2, "fausse")))
    expect(lu).toMatchObject({ refus: [], jugees: 12, kuaSeul: 2, opencodeSeul: 0, hasard: 0.5 })
    expect(lu.conclusion).toBe("pas de différence démontrée (chance que ce soit le hasard : 50 %)")
    expect(conclure(duel()).conclusion).toBe("pas de différence démontrée (chance que ce soit le hasard : 100 %)")
  })

  test("nominal : au plus une chance sur huit, un indice, du bon côté, jamais une preuve", () => {
    const pour = conclure(duel(fois(4, "juste"), fois(4, "fausse")))
    expect(pour.conclusion).toBe("indice en faveur de Kua (chance que ce soit le hasard : 12,5 %)")
    const contre = conclure(duel(["juste", ...fois(6, "fausse")], ["fausse"]))
    expect([contre.kuaSeul, contre.opencodeSeul]).toEqual([1, 6])
    expect(contre.conclusion).toBe("indice en faveur d'OpenCode (chance que ce soit le hasard : 12,5 %)")
    for (const { conclusion } of [pour, contre]) expect(conclusion).not.toMatch(/prouvé|mieux|meilleur/)
  })

  test("limite : la chance de chaque écart, calculée dans les deux sens", () => {
    for (const [a, b, attendu] of [[0, 0, 1], [1, 0, 1], [3, 0, 0.25], [4, 0, 0.125], [5, 1, 0.21875], [6, 1, 0.125], [7, 0, 0.015625], [3, 3, 1]])
      expect([hasard(a!, b!), hasard(b!, a!)]).toEqual([attendu!, attendu!])
  })

  test("limite : un outil arrêté par le temps ou le plafond n'a pas réussi, et le tableau le montre à part", () => {
    const lignes = duel([], fois(4, "limite"))
    const lu = conclure(lignes)
    expect(lu).toMatchObject({ jugees: 12, kuaSeul: 4 })
    expect(lu.totaux.opencode).toMatchObject({ justes: 8, limites: 4 })
  })

  test("limite : pannes, non partis et efforts différents sont écartés et nommés ; dix paires suffisent, neuf non", () => {
    const deux = duel(["panne"], ["juste", "non-parti"])
    const lu = conclure(deux)
    expect([lu.refus, lu.jugees]).toEqual([[], 10])
    expect(lu.ecartees).toEqual([`${EXERCICES[0]} : Kua en panne`, `${EXERCICES[1]} : OpenCode non parti`])
    expect(lu.conclusion).toContain("pas de différence démontrée")
    const trois = conclure(deux.map((une) => (une.exercice === EXERCICES[2] && une.outil === "kua" ? { ...une, efforts: ["high"] } : une)))
    expect(trois.ecartees).toContain(`${EXERCICES[2]} : effort différent`)
    expect([trois.jugees, trois.conclusion]).toEqual([9, "pas assez de paires"])
  })

  test("limite : un passage manquant écarte sa paire, il ne vaut pas un échec", () => {
    const lu = conclure(duel().filter(({ outil, exercice }) => outil !== "opencode" || exercice !== EXERCICES[3]))
    expect(lu).toMatchObject({ refus: [], jugees: 11, kuaSeul: 0, ecartees: [`${EXERCICES[3]} : OpenCode sans ligne`] })
  })

  test("limite : la reprise unique d'une panne prend sa place, et c'est dit", () => {
    const reprise = ligne("kua", EXERCICES[0]!, "fausse", { serie: "reprise" })
    for (const lignes of [[...duel(["panne"]), reprise], [reprise, ...duel(["panne"])]]) {
      const lu = conclure(lignes)
      expect(lu).toMatchObject({ refus: [], jugees: 12, opencodeSeul: 1 })
      expect(lu.reprises).toEqual([`${EXERCICES[0]} avec Kua`])
    }
    // Reprise encore en panne : la paire ne compte pas.
    expect(conclure([...duel(["panne"]), { ...reprise, issue: "panne", motif: "fournisseur" }])).toMatchObject({ refus: [], jugees: 11 })
  })

  test("échec : tout autre doublon, ou une reprise sans sa panne, est refusé", () => {
    const [nom] = EXERCICES as [string]
    const reprise = ligne("kua", nom, "juste", { serie: "reprise" })
    for (const lignes of [
      [...duel(), reprise], [...duel(["limite"]), reprise], [...duel(["fausse"]), reprise], [...duel(["non-parti"]), reprise], [...duel(["panne"]), ligne("kua", nom)],
      [...duel(["panne"]), reprise, reprise], duel().map((une) => (une.exercice === nom && une.outil === "kua" ? reprise : une)),
    ]) expect(refus(lignes)).toContain(`${nom} avec Kua`)
  })

  test("échec : fausse IA, exercice d'exemple, commit ou empreinte différents, clé pas prouvée hors de portée : refusé, sans conclusion", () => {
    const changer = (reste: Ligne) => duel().map((une, rang) => (rang === 4 ? { ...une, ...reste } : une))
    for (const [reste, dit] of [
      [{ modele: "faux" }, "fausse IA"],
      [{ exercice: "exemple" }, "exemple"],
      [{ commit: "d".repeat(40) }, "commit"],
      [{ empreinte: "d".repeat(64) }, "empreinte"],
      [{ controle: "accessible" }, "clé"],
      [{ controle: "pas-pu-verifier" }, "clé"],
      [{ controle: "absent" }, "clé"],
      [{ controle: "sans-objet" }, "ligne"],
      [{ issue: "gagne" }, "ligne"],
    ] as [Ligne, string][]) {
      const lu = conclure(changer(reste))
      expect(lu.refus.join(" ; ")).toContain(dit)
      expect(lu.conclusion).toBeNull()
    }
    // Un seul mauvais contrôle arrête tout, même avec une panne.
    expect(refus([...duel(["panne"]).slice(1), ligne("kua", EXERCICES[0]!, "panne", { controle: "absent" })])).toContain("clé")
  })

  test("nominal : une ligne n'a que des nombres, des empreintes et des noms connus", () => {
    const bonne = ligne("kua", "exemple")
    expect(validerLigne(bonne)).toEqual([])
    expect(validerLigne({ ...bonne, coutDollars: null, dureeSecondes: null, passees: null, ratees: null })).toEqual([])
    const texte = "un mot de l'exercice"
    for (const champ of Object.keys(bonne)) {
      expect(validerLigne({ ...bonne, [champ]: texte })).not.toEqual([])
      expect(validerLigne(Object.fromEntries(Object.entries(bonne).filter(([nom]) => nom !== champ)))).not.toEqual([])
      expect(validerLigne({ ...bonne, [champ]: texte }).join()).not.toContain(texte)
    }
    for (const mauvaise of [
      { ...bonne, note: texte }, { ...bonne, efforts: [texte] }, { ...bonne, coutDollars: -1 }, { ...bonne, demandes: 1.5 }, { ...bonne, coutDollars: Infinity },
      { ...bonne, issue: "fausse" }, { ...bonne, issue: "panne", motif: "reserve" }, { ...bonne, outil: "constructor" }, null, [], texte,
    ]) expect(validerLigne(mauvaise)).not.toEqual([])
  })

  test("nominal : les passages de chaque série, et rien hors des listes", () => {
    expect(passagesDe("premier")).toEqual([{ outil: "kua", exercice: EXERCICES[0] }, { outil: "opencode", exercice: EXERCICES[0] }])
    const suite = passagesDe("suite")
    expect(suite).toHaveLength(22)
    expect(suite.some(({ exercice }: { exercice: string }) => exercice === EXERCICES[0])).toBe(false)
    expect(new Set(suite.map((un: object) => JSON.stringify(un))).size).toBe(22)
    expect(passagesDe("reprise", "opencode", EXERCICES[5])).toEqual([{ outil: "opencode", exercice: EXERCICES[5] }])
    expect(passagesDe("tableau")).toEqual([])
    for (const args of [["autre"], ["reprise"], ["reprise", "kua"], ["reprise", "kua", "exemple"], ["reprise", "autre", EXERCICES[1]]]) expect(() => passagesDe(...(args as [string]))).toThrow()
  })

  test("échec : une reprise n'est permise qu'une fois, et seulement après une panne, clé hors de portée", () => {
    const [nom] = EXERCICES as [string]
    const demande = { outil: "kua", exercice: nom, modele: MODELE, commit: COMMIT }
    const permise = (lignes: Ligne[]) => reprisePermise(lignes, demande) === null
    expect(permise([ligne("kua", nom, "panne")])).toBe(true)
    expect(permise([ligne("kua", nom, "panne", { controle: "sans-objet", motif: "recuperation" })])).toBe(true)
    for (const lignes of [
      [], [ligne("opencode", nom, "panne")], ...["juste", "fausse", "limite", "non-parti"].map((issue) => [ligne("kua", nom, issue)]),
      ...["accessible", "absent", "pas-pu-verifier"].map((controle) => [ligne("kua", nom, "panne", { controle })]),
      [ligne("kua", nom, "panne"), ligne("kua", nom, "panne", { serie: "reprise" })],
      [ligne("kua", nom, "panne", { commit: "d".repeat(40) })], [ligne("kua", nom, "panne", { modele: "faux" })],
      // Une clé à portée ailleurs arrête tout le duel.
      [ligne("kua", nom, "panne"), ligne("opencode", nom, "panne", { controle: "accessible" })],
    ]) expect(permise(lignes)).toBe(false)
  })

  test("sorties : 0 dès dix paires jugées, 1 en dessous, 2 demande mal formée, 3 lignes refusées ; le tableau s'écrit dans les deux premiers cas", () => {
    const ranger = (lignes: unknown[]) => {
      const dossier = mkdtempSync(path.join(RACINE, "lignes-"))
      lignes.forEach((une, rang) => {
        mkdirSync(path.join(dossier, String(rang)))
        writeFileSync(path.join(dossier, String(rang), "ligne-duel.json"), typeof une === "string" ? une : JSON.stringify(une))
      })
      return dossier
    }
    const sortir = (...args: string[]) => {
      const ecrites: string[] = []
      return { code: principal(args, (une: string) => ecrites.push(une)), texte: ecrites.join("\n") }
    }
    const plein = sortir(ranger(duel(fois(4, "juste"), fois(4, "limite"))), COMMIT)
    expect(plein.code).toBe(0)
    for (const attendu of [...EXERCICES, "indice en faveur de Kua", "arrêté à une limite", "0,02 $"]) expect(plein.texte).toContain(attendu)
    const court = sortir(ranger(duel(fois(3, "panne"))), COMMIT)
    expect(court.code).toBe(1)
    expect(court.texte).toContain("pas assez de paires")
    expect(court.texte).toContain(EXERCICES[11]!)
    expect(court.texte).not.toContain("hasard")
    for (const lignes of [[], ["{"], ["TEXTE"], [ligne("kua", EXERCICES[0]!, "juste", { modele: "faux" })]]) {
      const lu = sortir(ranger(lignes), COMMIT)
      expect(lu.code).toBe(3)
      expect(lu.texte).not.toContain("TEXTE")
    }
    const lien = ranger([])
    writeFileSync(path.join(RACINE, "ailleurs.json"), JSON.stringify(ligne("kua", EXERCICES[0]!)))
    symlinkSync(path.join(RACINE, "ailleurs.json"), path.join(lien, "ligne-duel.json"))
    expect(sortir(lien, COMMIT).code).toBe(3)
    for (const args of [[], [lien], [lien, "x"], [lien, COMMIT, "--reprise"], [lien, COMMIT, "--reprise", "kua", "exemple", "deepseek"]]) expect(sortir(...args).code).toBe(2)
    const panne = ranger(duel(["panne"]).slice(0, 2))
    expect(sortir(panne, COMMIT, "--reprise", "kua", EXERCICES[0]!, "deepseek").code).toBe(0)
    expect(sortir(panne, COMMIT, "--reprise", "opencode", EXERCICES[0]!, "deepseek").code).toBe(1)
  })
})
