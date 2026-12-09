// kua : l'hôte d'extensions lit lui-même les adresses de Kilo au chargement
// (`@kilocode/kilo-gateway`, constante KILO_AI_GATEWAY_BASE) : le panneau a joint
// ai-gateway.kilo.ai pendant la séance observée (run 48328985867).
import { describe, it, expect } from "bun:test"
import * as fs from "fs"
import * as path from "path"
import { couperAdressesDuProcessus, ADRESSE_COUPEE } from "../../../src/kua/coupures"

describe("kua/coupures-hote : adresses coupées dans l'hôte d'extensions", () => {
  it("pose les adresses coupées, même par-dessus celles de l'utilisateur", () => {
    const env: Record<string, string | undefined> = { KILO_AI_GATEWAY_URL: "https://ai-gateway.kilo.ai", PATH: "/bin" }
    couperAdressesDuProcessus(env)
    expect(env.KILO_AI_GATEWAY_URL).toBe(ADRESSE_COUPEE)
    expect(env.KILO_API_URL).toBe(ADRESSE_COUPEE)
    expect(env.KILO_MARKETPLACE_BASE_URL).toBe(ADRESSE_COUPEE)
    expect(env.PATH).toBe("/bin")
  })

  it("est le premier module chargé par l'extension, avant tout code de Kilo", () => {
    const source = fs.readFileSync(path.join(__dirname, "../../../src/extension.ts"), "utf8")
    const premier = source.split("\n").find((ligne) => ligne.startsWith("import "))
    expect(premier).toContain('"./kua/coupures-hote"')
  })
})
