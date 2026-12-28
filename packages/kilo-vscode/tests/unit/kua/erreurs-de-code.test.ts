// Essai de Kua (M12b-3c) : les deux chemins que l'extension donne au moteur pour vérifier ce que l'agent écrit. Le moteur ne
// lance rien sans eux ; un chemin choisi ailleurs que dans l'application ferait exécuter un autre programme.
import { afterEach, describe, expect, it, spyOn } from "bun:test"
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import path from "node:path"
import { programmeDeVerification } from "../../../src/kua/erreurs-de-code"

/** Les noms que lit le moteur : pris dans sa source, qui ne se charge pas depuis l'extension. */
const lus = readFileSync(path.join(import.meta.dir, "../../../../opencode/src/kua/tsserver.ts"), "utf8")
const VARIABLES = {
  executable: /VARIABLES = \{ executable: "(\w+)"/.exec(lus)?.[1] ?? "absent du moteur",
  script: /VARIABLES = \{[^}]*script: "(\w+)"/.exec(lus)?.[1] ?? "absent du moteur",
}
const RIEN = { [VARIABLES.executable]: "", [VARIABLES.script]: "" }
const executable = "/Applications/Kua.app/Contents/Frameworks/Kua Helper (Plugin).app/Contents/MacOS/Kua Helper (Plugin)"
const dossiers: string[] = []

function application(avecTypeScript: boolean) {
  const appRoot = mkdtempSync(path.join(tmpdir(), "kua-app-"))
  dossiers.push(appRoot)
  const lib = path.join(appRoot, "extensions/node_modules/typescript/lib")
  if (avecTypeScript) {
    mkdirSync(lib, { recursive: true })
    writeFileSync(path.join(lib, "tsserver.js"), "")
  }
  return { appRoot, script: path.join(lib, "tsserver.js") }
}

afterEach(() => dossiers.splice(0).forEach((dossier) => rmSync(dossier, { recursive: true, force: true })))

describe("kua erreurs de code : extension", () => {
  it("sur Mac : l'exécutable de l'éditeur et le TypeScript de l'application, sous les noms que lit le moteur", () => {
    const { appRoot, script } = application(true)
    expect(programmeDeVerification({ appRoot, executable, plateforme: "darwin" })).toEqual({
      [VARIABLES.executable]: executable,
      [VARIABLES.script]: script,
    })
  })

  it("TypeScript absent, dossier inconnu ou autre système : deux valeurs vides, et l'absence est notée sur Mac", () => {
    const note = spyOn(console, "warn").mockImplementation(() => {})
    try {
      const { appRoot } = application(false)
      expect(programmeDeVerification({ appRoot, executable, plateforme: "darwin" })).toEqual(RIEN)
      expect(programmeDeVerification({ appRoot: undefined, executable, plateforme: "darwin" })).toEqual(RIEN)
      expect(note).toHaveBeenCalledTimes(2)
      expect(programmeDeVerification({ appRoot: application(true).appRoot, executable, plateforme: "linux" })).toEqual(RIEN)
      expect(note).toHaveBeenCalledTimes(2)
    } finally {
      note.mockRestore()
    }
  })

  it("posés au lancement du moteur après l'environnement de l'utilisateur, qui ne peut pas les remplacer", () => {
    const source = readFileSync(path.join(import.meta.dir, "../../../src/services/cli-backend/server-manager.ts"), "utf8")
    const [utilisateur, extra, nous] = ["resolveManagedServerEnv(process.env)", "...extraEnv", "...programmeDeVerification("].map((un) => source.lastIndexOf(un))
    expect(utilisateur).toBeGreaterThan(0)
    expect(extra).toBeGreaterThan(utilisateur!)
    expect(nous).toBeGreaterThan(extra!)
  })
})
