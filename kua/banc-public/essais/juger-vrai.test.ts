// kua_change: fichier propre à Kua (banc public, fiche 2). Le juge des vrais exercices, sur des essais Harbor et des journaux de
// passerelle fabriqués. Coutures : jugerVrai et principal de juger-vrai.mjs. Aucun réseau, aucun exercice du banc.
import { afterAll, describe, expect, test } from "bun:test"
import { mkdirSync, mkdtempSync, rmSync, symlinkSync, truncateSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import path from "node:path"
import { jugerVrai, principal } from "../juger-vrai.mjs"

const RACINE = mkdtempSync(path.join(tmpdir(), "kua-vrais-"))
afterAll(() => rmSync(RACINE, { recursive: true, force: true }))

const SECRET = "TEXTE-DE-L-EXERCICE"
const outil = (tool: string, status = "completed") => ({ type: "tool_use", part: { tool, state: { status, input: { command: SECRET }, output: SECRET } } })
const depart = (outils = 12, octets = 9_000) => ({ evenement: "depart", n: 1, forme: { outils, octets, effort: "par défaut" } })
const fin = (reste: object = {}) => ({
  evenement: "fin", modele: "m", statut: 200, interrompue: false, coutNanodollars: 200_000_000, coutFournisseurNanodollars: 200_000_000, ...reste,
})
const refus = (code: string, cause = "amont_502") => ({ evenement: "refus", modele: "m", statut: 502, code, cause })
const BON_JOURNAL = [{ evenement: "credit", resteDollars: 6 }, depart(0, 3_000), fin(), depart(), fin()]
const exception = (exception_type: string) => ({ exception_type, exception_message: SECRET, exception_traceback: SECRET })
const PLANTE = exception("NonZeroAgentExitCodeError")

type Essai = { note?: number; exception?: object; trace?: object[] | null; journal?: object[] | null; sansAgent?: boolean; brut?: string | null; nonValable?: boolean }

/** Un job de Harbor d'un seul essai, et le journal de la passerelle à côté. */
function decor({ note, exception: panne, trace = [outil("bash"), outil("edit", "error"), outil("bash")], journal = BON_JOURNAL, sansAgent, brut, nonValable }: Essai) {
  const racine = mkdtempSync(path.join(RACINE, "job-"))
  const essai = path.join(racine, "job", "exercice__1")
  mkdirSync(path.join(essai, "agent"), { recursive: true })
  const resultat = {
    task_name: "banc/exercice",
    exception_info: panne ?? null,
    verifier_result: note === undefined ? null : { rewards: { reward: note } },
    reward_valid: note !== undefined && !nonValable,
    agent_execution: sansAgent ? null : { started_at: "2026-12-29T10:00:00Z", finished_at: "2026-12-29T10:42:30Z" },
  }
  if (brut !== null) writeFileSync(path.join(essai, "result.json"), brut ?? JSON.stringify(resultat))
  if (trace) writeFileSync(path.join(essai, "agent", "opencode.txt"), trace.map((un) => JSON.stringify(un)).join("\n"))
  const fichier = path.join(racine, "passerelle.jsonl")
  if (journal) writeFileSync(fichier, `passerelle sur 172.17.0.1:1\n${journal.map((un) => JSON.stringify(un)).join("\n")}\n`)
  return { job: path.join(racine, "job"), essai, journal: fichier }
}
const juger = (essai: Essai) => {
  const lieux = decor(essai)
  return jugerVrai(lieux.essai, lieux.journal)
}
const sortie = (args: string[]) => {
  const lignes: string[] = []
  const code = principal(args, (ligne: string) => lignes.push(ligne))
  return { code, texte: lignes.join("\n") }
}

describe("banc public vrais exercices", () => {
  test("nominal : note 1, juste ; coût, durée, demandes, résumés et outils sont rendus", () => {
    const resume = [depart(0, 400_000), fin()]
    expect(juger({ note: 1, journal: [...BON_JOURNAL, ...resume] })).toEqual({
      issue: "juste", raison: "note 1", coutDollars: 0.6, demandes: 3, pannes: 0, sansCoutEcrit: 0, resumes: 1, dureeSecondes: 2_550, verifications: null,
      efforts: ["par défaut"], outils: ["bash+", "edit-", "bash+"],
    })
  })

  test("nominal : note 0, fausse, même sans aucun outil ou sans trace", () => {
    for (const trace of [undefined, [], null]) expect(juger({ note: 0, trace }).issue).toBe("fausse")
  })

  test("nominal : le moteur s'arrête en erreur sans faute de la passerelle ni du fournisseur, fausse", () => {
    const lu = juger({ note: 0, exception: PLANTE })
    expect([lu.issue, lu.raison]).toEqual(["fausse", "note 0, moteur arrêté en erreur (NonZeroAgentExitCodeError)"])
    // Une panne passagère que le moteur a surmontée n'excuse pas ce qui suit.
    expect(juger({ note: 0, exception: PLANTE, journal: [depart(), refus("kua_passager"), ...[1, 2, 3].flatMap(() => [depart(), fin()])] }).issue).toBe("fausse")
    // Une conversation devenue trop longue est l'affaire du moteur.
    expect(juger({ note: 0, exception: PLANTE, journal: [...BON_JOURNAL, refus("kua_contexte", "amont_413")] }).issue).toBe("fausse")
  })

  test("échec : le moteur part pendant sa demande, ou en envoie une mal formée : c'est lui, fausse", () => {
    const parties = [
      fin({ interrompue: true, clientParti: true, coutFournisseurNanodollars: undefined }),
      { ...refus("kua_passager", "AbortError"), evenement: "panne", clientParti: true },
      refus("kua_demande", "amont_400"),
      refus("kua_route", "chemin"),
    ]
    for (const derniere of parties) expect(juger({ note: 0, exception: PLANTE, journal: [...BON_JOURNAL, depart(), derniere] }).issue).toBe("fausse")
  })

  test("limite : note 0 sans arrêt du moteur, mais des demandes en panne : fausse, et le compte rendu le dit", () => {
    const lieux = decor({ note: 0, journal: [depart(), refus("kua_passager"), ...BON_JOURNAL] })
    expect(jugerVrai(lieux.essai, lieux.journal)).toMatchObject({ issue: "fausse", pannes: 1 })
    expect(sortie([lieux.job, lieux.journal, "exemple"]).texte).toContain("1 en panne chez le fournisseur ou la passerelle")
  })

  test("limite : les vérifications de l'exercice sont comptées, sans leurs noms ; illisibles, c'est dit", () => {
    const ecrire = (contenu: string) => {
      const lieux = decor({ note: 0 })
      mkdirSync(path.join(lieux.essai, "verifier"))
      writeFileSync(path.join(lieux.essai, "verifier", "ctrf.json"), contenu)
      return { ...jugerVrai(lieux.essai, lieux.journal), texte: sortie([lieux.job, lieux.journal, "exemple"]).texte }
    }
    const lu = ecrire(JSON.stringify({ results: { summary: { tests: 3, passed: 1, failed: 2 }, tests: [{ name: SECRET, status: "failed" }, { name: SECRET, status: "passed" }, { name: SECRET, status: "failed" }] } }))
    expect(lu.verifications).toEqual({ passees: 1, ratees: 2, rangs: [1, 3] })
    expect(lu.texte).toContain("vérifications de l'exercice : 1 passée(s), 2 ratée(s), n° 1, 3")
    expect(lu.texte).not.toContain(SECRET)
    // Un détail absent ou illisible n'efface pas les nombres.
    for (const tests of [undefined, SECRET, [null, SECRET, { status: SECRET }]]) {
      const sans = ecrire(JSON.stringify({ results: { summary: { passed: 1, failed: 2 }, tests } }))
      expect(sans.verifications).toEqual({ passees: 1, ratees: 2, rangs: [] })
      expect(sans.texte).toContain("1 passée(s), 2 ratée(s)\n")
    }
    for (const contenu of ["{", "{}", JSON.stringify({ results: { summary: { passed: SECRET, failed: 3 } } })]) expect(ecrire(contenu)).toMatchObject({ issue: "fausse", verifications: null })
  })

  test("nominal : le compte rendu ne porte rien du contenu de l'exercice", () => {
    const lieux = decor({ note: 0, exception: PLANTE, trace: [outil("bash"), outil(SECRET), outil("webfetch", SECRET)] })
    const { code, texte } = sortie([lieux.job, lieux.journal, "bun-sourcemap-leak"])
    expect(code).toBe(0)
    expect(texte).toContain("bun-sourcemap-leak : fausse")
    expect(texte).toContain("coût : 0,40 $")
    expect(texte).toContain("bash+ autre+ webfetch?")
    expect(texte).not.toContain(SECRET)
  })

  test("limite : plafond atteint, pas pu vérifier ; mais juste si la note est 1, que Harbor la dise valable ou non", () => {
    const journal = [...BON_JOURNAL, { ...refus("kua_plafond", "global"), statut: 402 }]
    expect(juger({ note: 0, exception: PLANTE, journal })).toMatchObject({ issue: "pas-pu-verifier", raison: "notre plafond de dépense est atteint" })
    expect(juger({ note: 0, journal: [...BON_JOURNAL, { ...refus("kua_contexte", "plafond"), statut: 413 }] }).issue).toBe("pas-pu-verifier")
    expect(juger({ note: 1, exception: exception("ApiUsageLimitError"), nonValable: true, journal }).issue).toBe("juste")
  })

  test("limite : notre limite de temps, pas pu vérifier, quelle que soit la note", () => {
    for (const note of [undefined, 0, 1]) expect(juger({ note, exception: exception("AgentTimeoutError") })).toMatchObject({ issue: "pas-pu-verifier", raison: "notre limite de temps est atteinte" })
  })

  test("limite : un lien, ou un fichier démesuré, n'est jamais lu", () => {
    const ailleurs = path.join(RACINE, "ailleurs.txt")
    writeFileSync(ailleurs, JSON.stringify(outil("write")))
    const lien = decor({ note: 0, trace: null })
    symlinkSync(ailleurs, path.join(lien.essai, "agent", "opencode.txt"))
    expect(jugerVrai(lien.essai, lien.journal)).toMatchObject({ issue: "fausse", outils: null })
    const enorme = decor({ note: 0 })
    truncateSync(path.join(enorme.essai, "agent", "opencode.txt"), 512 * 1024 * 1024)
    expect(jugerVrai(enorme.essai, enorme.journal)).toMatchObject({ issue: "fausse", outils: null })
    const resultat = decor({ note: 1, brut: null })
    symlinkSync(ailleurs, path.join(resultat.essai, "result.json"))
    expect(jugerVrai(resultat.essai, resultat.journal).issue).toBe("pas-pu-verifier")
  })

  test("échec : panne de la passerelle ou du fournisseur au moment où le moteur s'arrête, pas pu vérifier", () => {
    const coupee = fin({ interrompue: true, coutFournisseurNanodollars: undefined })
    for (const derniere of [refus("kua_passager"), refus("kua_fournisseur"), refus("kua_session"), fin({ code: "kua_passager" }), coupee, { ...refus("kua_passager"), evenement: "panne" }]) {
      const lu = juger({ note: 0, exception: PLANTE, journal: [...BON_JOURNAL, depart(), derniere] })
      expect([lu.issue, lu.raison]).toEqual(["pas-pu-verifier", "panne de la passerelle ou du fournisseur (NonZeroAgentExitCodeError)"])
    }
  })

  test("échec : installation, machine ou juge en panne, note absente ou inattendue, pas pu vérifier", () => {
    const cas: Essai[] = [
      { exception: exception("RuntimeError"), sansAgent: true },
      { exception: PLANTE, sansAgent: true, note: 0 },
      { exception: exception("VerifierTimeoutError"), note: 0 },
      { exception: exception("EnvironmentStartTimeoutError") },
      { exception: PLANTE },
      {}, { note: 0.5 }, { note: 0, nonValable: true },
      { brut: null }, { brut: "null" }, { brut: '{"verifier_result":' },
    ]
    for (const essai of cas) expect(juger(essai).issue).toBe("pas-pu-verifier")
  })

  test("échec : aucune demande passée, ou aucun coût écrit par le fournisseur : jamais une issue rendue", () => {
    expect(juger({ note: 0, journal: [] })).toMatchObject({ issue: "pas-pu-verifier", coutDollars: null })
    expect(juger({ note: 0, journal: null })).toMatchObject({ issue: "pas-pu-verifier", coutDollars: null })
    const muet = decor({ note: 1, journal: [depart(), fin({ coutFournisseurNanodollars: undefined })] })
    expect(jugerVrai(muet.essai, muet.journal)).toMatchObject({ issue: "juste", coutDollars: null })
    expect(sortie([muet.job, muet.journal, "exemple"]).code).toBe(1)
  })

  test("échec : sortie 1 sans issue rendue ou autre que l'attendue, 2 demande mal formée, 3 dossier sans un seul essai", () => {
    const panne = decor({ exception: exception("RuntimeError"), sansAgent: true })
    expect(sortie([panne.job, panne.journal, "exemple"]).code).toBe(1)
    const faux = decor({ note: 0 })
    expect(sortie([faux.job, faux.journal, "exemple"]).code).toBe(0)
    expect(sortie([faux.job, faux.journal, "exemple", "--attendu", "juste"]).code).toBe(1)
    expect(sortie([faux.job, faux.journal, "exemple", "--attendu", "fausse"]).code).toBe(0)
    for (const args of [[], [faux.job, faux.journal], [faux.job, faux.journal, "../x"], [faux.job, faux.journal, "exemple", "--attendu", "bonne"]]) expect(sortie(args).code).toBe(2)
    expect(sortie([path.join(RACINE, "nulle-part"), faux.journal, "exemple"]).code).toBe(3)
    mkdirSync(path.join(faux.job, "exercice__2"))
    expect(sortie([faux.job, faux.journal, "exemple"]).code).toBe(3)
  })
})
