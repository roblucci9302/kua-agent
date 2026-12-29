// kua_change: fichier propre à Kua (banc public, fiche 1). Le juge à trois issues, sur des essais Harbor fabriqués d'après
// les champs de harbor/models/trial/result.py (0.32.0). Coutures : les fonctions exportées par juger.mjs. Aucun réseau.
import { afterAll, describe, expect, test } from "bun:test"
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import path from "node:path"
import { jugerDossier, principal } from "../juger.mjs"

const RACINE = mkdtempSync(path.join(tmpdir(), "kua-banc-public-"))
afterAll(() => rmSync(RACINE, { recursive: true, force: true }))

const OUTIL = { type: "tool_use", part: { type: "tool", tool: "write", state: { status: "completed" } } }
const TEXTE = { type: "text", part: { type: "text", text: "C'est fait." } }
const PANNE = {
  exception_type: "NonZeroAgentExitCodeError",
  exception_message: "OpenCode emitted error event(s): panne",
  exception_traceback: "",
  occurred_at: "2026-12-29T10:00:00Z",
  policy: { should_retry: true, should_grade: true, has_valid_reward: true },
}

type Essai = { recompense?: number; exception?: object; trace?: object[]; brut?: string; sansResultat?: boolean; etape?: object; nonValable?: boolean }

/** Un dossier de job de Harbor : un sous-dossier par essai, et ses propres fichiers à côté. */
function job(essais: Essai[]) {
  const dossier = mkdtempSync(path.join(RACINE, "job-"))
  writeFileSync(path.join(dossier, "result.json"), "{}")
  writeFileSync(path.join(dossier, "job.log"), "")
  essais.forEach((essai, rang) => {
    const nom = `bonjour__${rang}`
    mkdirSync(path.join(dossier, nom, "agent"), { recursive: true })
    const trace = essai.trace ?? [OUTIL, TEXTE]
    writeFileSync(path.join(dossier, nom, "agent", "opencode.txt"), trace.map((e) => JSON.stringify(e)).join("\n"))
    if (essai.sansResultat) return
    const resultat = {
      task_name: "kua/bonjour",
      trial_name: nom,
      exception_info: essai.exception ?? null,
      verifier_result: essai.recompense === undefined ? null : { rewards: { reward: essai.recompense } },
      reward_valid: essai.recompense !== undefined && !essai.nonValable,
      step_results: essai.etape ? [essai.etape] : null,
    }
    writeFileSync(path.join(dossier, nom, "result.json"), essai.brut ?? JSON.stringify(resultat))
  })
  return dossier
}

const issues = (essais: Essai[]) => jugerDossier(job(essais)).essais.map((essai) => essai.issue)
const sortie = (args: string[]) => {
  const lignes: string[] = []
  const code = principal(args, (ligne: string) => lignes.push(ligne))
  return { code, texte: lignes.join("\n") }
}

describe("banc public juge", () => {
  test("récompense 1 et un outil réussi : juste", () => {
    expect(issues([{ recompense: 1 }])).toEqual(["juste"])
    expect(sortie([job([{ recompense: 1 }])]).code).toBe(0)
  })

  test("récompense 0 et un outil réussi : fausse", () => {
    const dossier = job([{ recompense: 0 }])
    expect(sortie([dossier, "--attendu", "fausse"]).code).toBe(0)
    expect(sortie([dossier]).code).toBe(1)
  })

  test("agent planté noté 0 : pas pu vérifier, jamais fausse", () => {
    const dossier = job([{ recompense: 0, exception: PANNE }])
    expect(jugerDossier(dossier).essais[0].issue).toBe("pas-pu-verifier")
    expect(sortie([dossier, "--attendu", "fausse"]).code).toBe(1)
    expect(sortie([dossier, "--attendu", "pas-pu-verifier"]).code).toBe(0)
  })

  test("exception sur une étape : pas pu vérifier", () => {
    expect(issues([{ recompense: 1, etape: { exception_info: PANNE } }])).toEqual(["pas-pu-verifier"])
  })

  test("récompense 1 mais aucun outil réussi : pas pu vérifier", () => {
    const rate = { type: "tool_use", part: { type: "tool", tool: "write", state: { status: "error" } } }
    const inconnu = { type: "tool_use", part: { type: "tool", tool: "invalid", state: { status: "completed" } } }
    expect(issues([{ recompense: 1, trace: [TEXTE] }, { recompense: 1, trace: [rate, inconnu] }])).toEqual([
      "pas-pu-verifier",
      "pas-pu-verifier",
    ])
  })

  test("aucune récompense, ou une note entre 0 et 1 : pas pu vérifier", () => {
    expect(issues([{}, { recompense: 0.5 }])).toEqual(["pas-pu-verifier", "pas-pu-verifier"])
  })

  test("note 1 que Harbor déclare non valable : pas pu vérifier", () => {
    expect(issues([{ recompense: 1, nonValable: true }])).toEqual(["pas-pu-verifier"])
  })

  test("result.json absent ou abîmé : pas pu vérifier", () => {
    expect(issues([{ sansResultat: true }, { brut: '{"verifier_result":' }, { brut: "null" }])).toEqual([
      "pas-pu-verifier",
      "pas-pu-verifier",
      "pas-pu-verifier",
    ])
  })

  test("dossier vide ou illisible : sortie 3", () => {
    expect(sortie([job([])]).code).toBe(3)
    expect(sortie([path.join(RACINE, "nulle-part")]).code).toBe(3)
  })

  test("demande mal formée : sortie 2", () => {
    expect(sortie([]).code).toBe(2)
    expect(sortie([job([{ recompense: 1 }]), "--attendu", "bonne"]).code).toBe(2)
  })

  test("mélange : nos trois comptes, et le total de Harbor où une panne sans note vaut 0", () => {
    const dossier = job([{ recompense: 1 }, { recompense: 0 }, { exception: PANNE }, { recompense: 1, exception: PANNE }])
    const bilan = jugerDossier(dossier)
    expect(bilan.comptes).toEqual({ juste: 1, fausse: 1, "pas-pu-verifier": 2 })
    // Harbor note la réponse d'un agent planté après avoir écrit : 2 sur 4 chez lui, 1 seule chez nous.
    expect(bilan.totalHarbor).toBe(2)
    const { code, texte } = sortie([dossier])
    expect(code).toBe(1)
    expect(texte).toContain("juste 1, fausse 1, pas-pu-verifier 2")
    expect(texte).toContain("total Harbor : 2 sur 4")
  })
})
