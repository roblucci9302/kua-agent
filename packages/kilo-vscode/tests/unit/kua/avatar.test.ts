// kua : l'avatar de l'organisation GitHub d'un projet était téléchargé depuis
// github.com/<nom>.png par l'hôte d'extensions. Kua ne le télécharge plus : la barre latérale
// garde son repli (la tuile à lettre, avatar indéfini), comme après un téléchargement échoué.
// Couture : avatar() de Kilo, `fetch` espionné.
import { afterEach, beforeEach, describe, expect, it, spyOn } from "bun:test"
import * as fs from "fs"
import * as os from "os"
import * as path from "path"
import { avatar } from "../../../src/agent-manager/project/avatar"

const HUIT_JOURS = 8 * 24 * 60 * 60 * 1000
const avant = process.env.XDG_CACHE_HOME

function depot(organisation: string): string {
  const racine = fs.mkdtempSync(path.join(os.tmpdir(), "kua-avatar-"))
  fs.mkdirSync(path.join(racine, ".git"))
  fs.writeFileSync(
    path.join(racine, ".git", "config"),
    `[remote "origin"]\n\turl = git@github.com:${organisation}/projet.git\n`,
  )
  return racine
}

/** Laisse partir un téléchargement lancé sans attente (`void download(...)`). */
async function laisserPartir(): Promise<void> {
  await new Promise((fin) => setTimeout(fin, 20))
}

let appel: ReturnType<typeof spyOn<typeof globalThis, "fetch">>

beforeEach(() => {
  process.env.XDG_CACHE_HOME = fs.mkdtempSync(path.join(os.tmpdir(), "kua-avatar-cache-"))
  const image = new Response(new Uint8Array([137, 80, 78, 71]), { headers: { "content-type": "image/png" } })
  appel = spyOn(globalThis, "fetch").mockResolvedValue(image)
})

afterEach(() => {
  appel.mockRestore()
  if (avant === undefined) delete process.env.XDG_CACHE_HOME
  else process.env.XDG_CACHE_HOME = avant
})

describe("kua/avatar : aucun téléchargement", () => {
  it("projet GitHub sans avatar en cache : pas d'avatar, aucun fetch, rien rappelé", async () => {
    let rappels = 0
    const racine = depot("Kua-Essai-Sans-Cache")
    expect(avatar(racine, () => rappels++)).toBeUndefined()
    await laisserPartir()
    expect(appel).not.toHaveBeenCalled()
    expect(rappels).toBe(0)
  })

  it("demandé à nouveau : toujours pas d'avatar, toujours aucun fetch", async () => {
    const racine = depot("Kua-Essai-Repete")
    for (let i = 0; i < 3; i++) {
      expect(avatar(racine)).toBeUndefined()
      await laisserPartir()
    }
    expect(appel).not.toHaveBeenCalled()
  })

  it("avatar en cache périmé (plus de 7 jours) : servi depuis le disque, pas rafraîchi", async () => {
    const dossier = path.join(process.env.XDG_CACHE_HOME as string, "kua", "project-avatars") // as : posé par beforeEach ; dossier « kua » (M1)
    fs.mkdirSync(dossier, { recursive: true })
    const fichier = path.join(dossier, "kua-essai-perime.png")
    fs.writeFileSync(fichier, "png")
    const vieux = new Date(Date.now() - HUIT_JOURS)
    fs.utimesSync(fichier, vieux, vieux)
    expect(avatar(depot("Kua-Essai-Perime"))).toBe(`data:image/png;base64,${Buffer.from("png").toString("base64")}`)
    await laisserPartir()
    expect(appel).not.toHaveBeenCalled()
  })
})
