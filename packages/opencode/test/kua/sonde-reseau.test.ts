// kua : après une coupure du réseau, Kilo sonde kilo.ai, example.com et cloudflare.com pour savoir
// si la connexion est revenue. Dans Kua (KUA_SONDE_LOCALE=1), la réponse vient des interfaces
// réseau de la machine, sans aucun accès extérieur. Couture : la fonction pure (interfaces
// injectées) et SessionNetwork.probe(), `fetch` espionné.
import { afterEach, describe, expect, spyOn, test } from "bun:test"
import type { NetworkInterfaceInfo } from "node:os"
import { SessionNetwork } from "../../src/session/network"
import { KuaSondeReseau } from "@/kua/sonde-reseau"

const VARIABLE = "KUA_SONDE_LOCALE"
const avant = process.env[VARIABLE]

afterEach(() => {
  if (avant === undefined) delete process.env[VARIABLE]
  else process.env[VARIABLE] = avant
})

function ipv4(address: string, internal = false): NetworkInterfaceInfo {
  return { address, netmask: "255.255.255.0", family: "IPv4", mac: "00:00:00:00:00:00", internal, cidr: null }
}

function ipv6(address: string, internal = false): NetworkInterfaceInfo {
  return {
    address,
    netmask: "ffff:ffff:ffff:ffff::",
    family: "IPv6",
    mac: "00:00:00:00:00:00",
    internal,
    cidr: null,
    scopeid: 0,
  }
}

describe("kua/sonde-reseau : présence d'une interface active", () => {
  test("aucune interface : pas de réseau", () => {
    expect(KuaSondeReseau.interfaceActive({})).toBe(false)
    expect(KuaSondeReseau.interfaceActive({ en0: [] })).toBe(false)
    expect(KuaSondeReseau.interfaceActive({ en0: undefined })).toBe(false)
  })

  test("seulement la boucle locale (lo0, interne) : pas de réseau", () => {
    expect(KuaSondeReseau.interfaceActive({ lo0: [ipv4("127.0.0.1", true), ipv6("::1", true)] })).toBe(false)
  })

  test("seulement des adresses lien-local (fe80::, 169.254.) : pas de réseau", () => {
    expect(
      KuaSondeReseau.interfaceActive({
        lo0: [ipv4("127.0.0.1", true)],
        en0: [ipv6("fe80::1c2b:3d4e:5f60:7182"), ipv4("169.254.12.34")],
        awdl0: [ipv6("FE80::A"), ipv6("febf::1")],
      }),
    ).toBe(false)
  })

  test("une IPv4 non interne : réseau présent", () => {
    expect(
      KuaSondeReseau.interfaceActive({ lo0: [ipv4("127.0.0.1", true)], en0: [ipv6("fe80::1"), ipv4("192.168.1.20")] }),
    ).toBe(true)
  })

  test("une IPv6 non interne hors lien-local : réseau présent", () => {
    expect(KuaSondeReseau.interfaceActive({ en0: [ipv6("fe80::1"), ipv6("2a01:e0a:1:2::5")] })).toBe(true)
    expect(KuaSondeReseau.interfaceActive({ en0: [ipv6("fec0::1")] })).toBe(true)
  })

  test("seule la valeur 1 demande la sonde locale", () => {
    expect(KuaSondeReseau.demandee({ [VARIABLE]: "1" })).toBe(true)
    expect(KuaSondeReseau.demandee({})).toBe(false)
    expect(KuaSondeReseau.demandee({ [VARIABLE]: "0" })).toBe(false)
  })

  test("avec la variable, probe() ne fait aucun fetch et répond par les interfaces de la machine", async () => {
    process.env[VARIABLE] = "1"
    const appel = spyOn(globalThis, "fetch").mockResolvedValue(new Response(null, { status: 200 }))
    try {
      const reponse = await SessionNetwork.probe()
      expect(appel).not.toHaveBeenCalled()
      expect(reponse).toBe(KuaSondeReseau.interfaceActive())
    } finally {
      appel.mockRestore()
    }
  })

  test("sans la variable, probe() garde le chemin de Kilo (fetch simulé)", async () => {
    delete process.env[VARIABLE]
    const appel = spyOn(globalThis, "fetch").mockResolvedValue(new Response(null, { status: 200 }))
    try {
      expect(await SessionNetwork.probe()).toBe(true)
      expect(appel).toHaveBeenCalled()
    } finally {
      appel.mockRestore()
    }
  })
})
