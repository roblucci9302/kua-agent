// kua_change: le bac à sable est allumé par défaut sur Mac, dans l'application (M12a, partie A), et l'agent sait ce qu'il
// refuse (partie E).
import { describe, expect, test } from "bun:test"
import { SandboxConfig } from "@/kilocode/sandbox/config"
import { consignesDeLArrierePlan, consignesDuShell } from "@/kua/bac-consignes"
import { ShellPrompt } from "@/tool/shell/prompt"
import { avecBac } from "../../../kilo-vscode/src/shared/bac"

const MAC = { plateforme: "darwin", client: "vscode", tenu: true } as const
const AILLEURS = [
  { ...MAC, client: "cli" },
  { ...MAC, plateforme: "linux" },
  { ...MAC, plateforme: "win32" },
  { ...MAC, tenu: false },
] as const

describe("kua bac : defaut", () => {
  test("sans réglage, sur Mac, dans l'application : allumé, réseau ouvert", () => {
    for (const sandbox of [undefined, {}, { writable_paths: ["/ailleurs"] }]) {
      const vu = SandboxConfig.resolve({ sandbox }, MAC)
      expect(vu.enabled).toBe(true)
      expect(vu.mode).toBe("allow")
    }
  })

  test("éteint par l'utilisateur : il reste éteint", () => {
    expect(SandboxConfig.resolve({ sandbox: { enabled: false } }, MAC).enabled).toBe(false)
  })

  test("un réseau choisi par l'utilisateur est respecté", () => {
    expect(SandboxConfig.resolve({ sandbox: { network: "deny" } }, MAC)).toMatchObject({ enabled: true, mode: "deny" })
    const filtre = SandboxConfig.resolve({ sandbox: { allowed_hosts: ["api.github.com:443"] } }, MAC)
    expect(filtre).toMatchObject({ enabled: true, mode: "proxy" })
    // Allumé à la main du temps où le réseau était fermé par défaut : il le reste.
    expect(SandboxConfig.resolve({ sandbox: { enabled: true } }, MAC).mode).toBe("deny")
  })

  test("ailleurs, le défaut hérité ne change pas : éteint, réseau fermé", () => {
    for (const ici of AILLEURS) {
      expect(SandboxConfig.resolve({}, ici)).toMatchObject({ enabled: false, mode: "deny" })
    }
  })

  test("la page de réglages montre ce que le moteur applique", () => {
    const reglages: SandboxConfig.Info[] = [
      {},
      { enabled: false },
      { enabled: true },
      { network: "allow" },
      { network: "deny" },
      { allowed_hosts: ["api.github.com:443"] },
      { enabled: true, network: "allow" },
    ]
    for (const sandbox of reglages) {
      // Lu sans défaut : il ne reste que ce que la page montre.
      const montre = SandboxConfig.resolve(avecBac({ sandbox }, true), { ...MAC, client: "cli" })
      expect(montre).toEqual(SandboxConfig.resolve({ sandbox }, MAC))
    }
  })

  test("l'agent sait que l'accord git ne sort pas du bac, et qu'un refus se dit au lieu de se contourner", () => {
    const herite = ShellPrompt.render("bash", "darwin", { maxLines: 100, maxBytes: 100 }, 1000).description
    expect(herite).toContain("run unsandboxed only for that command")
    for (const texte of [consignesDuShell(herite, MAC), consignesDeLArrierePlan("Run a process.", MAC)]) {
      expect(texte).not.toContain("unsandboxed")
      expect(texte).toContain("do not insist")
    }
    // Dit une fois, dans `bash` ; un programme en arrière-plan y renvoie.
    expect(consignesDuShell(herite, MAC)).toContain("they cannot read the user's keys")
    expect(consignesDeLArrierePlan("Run a process.", MAC)).toContain("rules written in `bash` apply here too")
    expect(consignesDuShell(herite, AILLEURS[0])).toBe(herite)
    expect(consignesDeLArrierePlan("Run a process.", AILLEURS[1])).toBe("Run a process.")
  })
})
