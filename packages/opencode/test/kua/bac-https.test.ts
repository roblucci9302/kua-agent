// kua_change: le service de macOS qui juge un certificat ne s'ouvre au bac que si https peut y servir.
//
// La couture : le texte que `sandbox-exec` reçoit. Le vrai bac est joué par `bac-https-reel.test.ts`, sur Mac.
import { afterAll, describe, expect, test } from "bun:test"
import { profile } from "@/kilocode/sandbox/policy"
import type { Profile } from "@kilocode/sandbox"
import { networkPolicy } from "../../../kilo-sandbox/src/seatbelt-network"
import { contexte, creerMonde, detruireMondes } from "./decor-bac"

const SERVICE = '(allow mach-lookup (global-name "com.apple.TrustEvaluationAgent"))'
const relais = { url: "http://127.0.0.1:4321", token: "jeton-invente", allowedHosts: [], port: 4321 }

afterAll(detruireMondes)

function reseau(mode: Profile["network"]["mode"], avecRelais = false) {
  const monde = creerMonde()
  const bac = profile(contexte(monde.projet), mode, [], [], monde.lieux)
  return networkPolicy(bac, avecRelais ? relais : undefined)
}

describe("kua bac : https", () => {
  test("réseau ouvert, ou limité à des adresses choisies : le service est ouvert, et lui seul", () => {
    for (const texte of [reseau("allow"), reseau("proxy", true)]) {
      expect(texte).toContain(SERVICE)
      expect(texte.match(/mach-lookup/g)).toHaveLength(1)
    }
  })

  test("réseau coupé, ou relais absent : le service reste fermé", () => {
    for (const texte of [reseau("deny"), reseau("proxy")]) expect(texte).not.toContain("mach-lookup")
  })
})
