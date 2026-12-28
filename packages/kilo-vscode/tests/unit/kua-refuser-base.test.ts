// kua_change: essais de Kua. « Rétablir le fichier » dans la vue comparée à la base : rien n'est perdu, « Annuler » remet
// octets, droits et index. Couture : `WorktreeDiffReverter`, avec le vrai git.
import { afterEach, describe, expect, it } from "bun:test"
import { chmodSync, readdirSync, readFileSync, rmSync, statSync, symlinkSync } from "node:fs"
import * as path from "node:path"
import type { GitOps } from "../../src/agent-manager/GitOps"
import { diffFile } from "../../src/agent-manager/local-diff"
import { WorktreeDiffReverter, type StatusResolver } from "../../src/diff/shared/reverter"
import type { HoteRefus } from "../../src/kua/refuser"
import { depot, dossierNeuf, ecrire, gitAbsent, hote, lancer, lire, morceauxDe, ranger, restes, vraiGit } from "./kua/decor-refuser"

function outils(plus: { git?: GitOps; hote?: Partial<HoteRefus>; statut?: StatusResolver } = {}) {
  const git = plus.git ?? vraiGit()
  const { lui, annonces } = hote(plus.hote)
  const detail = (dossier: string, fichier: string) => diffFile(git, dossier, "base", fichier)
  const statut: StatusResolver = async (cible, fichier) => (await detail(cible.directory, fichier))?.status
  const lecteur = new WorktreeDiffReverter(git, plus.statut ?? statut, () => undefined, lui)
  const cible = (directory: string) => ({ directory, baseBranch: "base" })
  return {
    annonces,
    fichier: (dossier: string, nom: string) => lecteur.revertFile(cible(dossier), nom),
    morceau: (dossier: string, nom: string, texte: string) => lecteur.revertHunk(cible(dossier), nom, texte, detail),
  }
}

const etat = (dossier: string, nom: string) => ({
  octets: readFileSync(path.join(dossier, nom)).toString("hex"),
  droits: statSync(path.join(dossier, nom)).mode & 0o777,
  index: lancer(dossier, "ls-files", "--stage"),
})

afterEach(ranger)

describe("kua refuser base", () => {
  it("rétablit, puis annuler remet octets, droits et index à l'identique", async () => {
    const dossier = depot({ "a.txt": "départ\n", "b.txt": "b\n" })
    ecrire(dossier, "a.txt", "préparé\n")
    lancer(dossier, "add", "a.txt")
    chmodSync(ecrire(dossier, "a.txt", Buffer.from([0x70, 0xe9, 0x0a])), 0o755)
    const avant = etat(dossier, "a.txt")
    const { fichier, annonces } = outils()
    expect((await fichier(dossier, "a.txt")).ok).toBe(true)
    expect(lire(dossier, "a.txt")).toBe("départ\n")
    expect(annonces.map((a) => [a.quoi, a.refus.cas])).toEqual([["base", "fait"]])
    expect((await annonces[0]?.refus.annuler?.())?.cas).toBe("annule")
    expect(etat(dossier, "a.txt")).toEqual(avant)
  })

  it("un fichier ajouté et préparé : supprimé, puis remis avec son index", async () => {
    const dossier = depot({})
    ecrire(dossier, "neuf.txt", "un\n")
    lancer(dossier, "add", "neuf.txt")
    ecrire(dossier, "neuf.txt", "un\ndeux\n")
    const avant = etat(dossier, "neuf.txt")
    const { fichier, annonces } = outils()
    expect((await fichier(dossier, "neuf.txt")).ok).toBe(true)
    expect(lire(dossier, "neuf.txt")).toBeUndefined()
    expect(lancer(dossier, "ls-files")).toBe("")
    expect((await annonces[0]?.refus.annuler?.())?.ok).toBe(true)
    expect(etat(dossier, "neuf.txt")).toEqual(avant)
  })

  it("un fichier supprimé : revenu, puis annuler le retire de nouveau", async () => {
    const dossier = depot({ "a.txt": "départ\n" })
    rmSync(path.join(dossier, "a.txt"))
    const { fichier, annonces } = outils()
    expect((await fichier(dossier, "a.txt")).ok).toBe(true)
    expect(lire(dossier, "a.txt")).toBe("départ\n")
    expect((await annonces[0]?.refus.annuler?.())?.ok).toBe(true)
    expect(lire(dossier, "a.txt")).toBeUndefined()
    expect(lancer(dossier, "status", "--short")).toBe(" D a.txt\n")
  })

  it("annuler refuse si le fichier, ou ce qui est préparé, a encore changé", async () => {
    const dossier = depot({ "a.txt": "départ\n" })
    const { fichier, annonces } = outils()
    ecrire(dossier, "a.txt", "à moi\n")
    await fichier(dossier, "a.txt")
    ecrire(dossier, "a.txt", "encore autre chose\n")
    expect((await annonces[0]?.refus.annuler?.())?.cas).toBe("change")
    expect(lire(dossier, "a.txt")).toBe("encore autre chose\n")
    await fichier(dossier, "a.txt")
    lancer(dossier, "rm", "-q", "--cached", "a.txt")
    expect((await annonces[1]?.refus.annuler?.())?.cas).toBe("change")
    expect(lire(dossier, "a.txt")).toBe("départ\n")
  })

  it("statut illisible, absent ou en panne : pas pu vérifier, rien n'est touché", async () => {
    const dossier = depot({ "a.txt": "départ\n" })
    ecrire(dossier, "a.txt", "à moi\n")
    const pannes: StatusResolver[] = [async () => undefined, () => Promise.reject(new Error("panne"))]
    for (const statut of pannes) {
      const { fichier, annonces } = outils({ statut })
      expect((await fichier(dossier, "a.txt")).ok).toBe(false)
      expect(annonces[0]?.refus.cas).toBe("illisible")
    }
    expect(lire(dossier, "a.txt")).toBe("à moi\n")
  })

  it("mise de côté impossible, git absent, fichier non enregistré : pas de rétablissement", async () => {
    const dossier = depot({ "a.txt": "départ\n" })
    ecrire(dossier, "a.txt", "à moi\n")
    const statut: StatusResolver = async () => "modified"
    const cas = [
      [outils({ hote: { coffre: path.join(dossier, "absent") } }), "echec"],
      [outils({ git: gitAbsent(), statut }), "echec"],
      [outils({ hote: { ouvert: () => true } }), "ouvert"],
    ] as const
    for (const [{ fichier, annonces }, attendu] of cas) {
      expect((await fichier(dossier, "a.txt")).ok).toBe(false)
      expect(annonces[0]?.refus.cas).toBe(attendu)
    }
    expect(lire(dossier, "a.txt")).toBe("à moi\n")
  })

  it("git qui s'arrête au milieu : le fichier et l'index sont remis comme avant", async () => {
    const dossier = depot({ "a.txt": "départ\n" })
    ecrire(dossier, "a.txt", "à moi\n")
    const avant = etat(dossier, "a.txt")
    const git = vraiGit()
    git.revertFile = async (racine, _base, nom) => {
      rmSync(path.join(racine, nom))
      lancer(racine, "rm", "-q", "--cached", nom)
      return { ok: false, message: "disque plein" }
    }
    const { fichier, annonces } = outils({ git })
    expect((await fichier(dossier, "a.txt")).ok).toBe(false)
    expect(annonces[0]?.refus.cas).toBe("echec")
    expect(etat(dossier, "a.txt")).toEqual(avant)
  })

  it("la copie mise de côté est lisible, et retirée après l'annulation", async () => {
    const dossier = depot({ "a.txt": "départ\n" })
    const coffre = dossierNeuf()
    ecrire(dossier, "a.txt", "à moi\n")
    const { fichier, annonces } = outils({ hote: { coffre } })
    await fichier(dossier, "a.txt")
    expect(readFileSync(annonces[0]?.refus.copie ?? "", "utf8")).toBe("à moi\n")
    await annonces[0]?.refus.annuler?.()
    expect(readdirSync(coffre)).toEqual([])
  })

  it("annuler sert encore une fois la page fermée et son git arrêté", async () => {
    const dossier = depot({ "a.txt": "départ\n" })
    ecrire(dossier, "a.txt", "à moi\n")
    const page = vraiGit()
    const { fichier, annonces } = outils({ git: page, hote: { git: vraiGit() } })
    await fichier(dossier, "a.txt")
    page.dispose()
    expect((await annonces[0]?.refus.annuler?.())?.cas).toBe("annule")
    expect(lire(dossier, "a.txt")).toBe("à moi\n")
  })

  it("un nom à crochets ne rétablit pas ses voisins", async () => {
    const dossier = depot({ "[id].txt": "départ\n", "i.txt": "départ\n" })
    ecrire(dossier, "[id].txt", "agent\n")
    ecrire(dossier, "i.txt", "à moi\n")
    const { fichier } = outils({ statut: async () => "modified" })
    expect((await fichier(dossier, "[id].txt")).ok).toBe(true)
    expect([lire(dossier, "[id].txt"), lire(dossier, "i.txt")]).toEqual(["départ\n", "à moi\n"])
  })

  it("un projet rangé dans le dépôt : son fichier, jamais celui du même nom au-dessus", async () => {
    const dossier = depot({ "projet/été 1.txt": "départ\n", "x.txt": "départ\n" })
    ecrire(dossier, "projet/été 1.txt", "agent\n")
    ecrire(dossier, "x.txt", "à moi\n")
    const { fichier, annonces } = outils()
    const projet = path.join(dossier, "projet")
    expect((await fichier(projet, "projet/été 1.txt")).ok).toBe(true)
    expect(lire(dossier, "projet/été 1.txt")).toBe("départ\n")
    expect((await annonces[0]?.refus.annuler?.())?.ok).toBe(true)
    expect(lire(dossier, "projet/été 1.txt")).toBe("agent\n")
    expect((await fichier(projet, "x.txt")).ok).toBe(false)
    expect((await fichier(projet, "../x.txt")).ok).toBe(false)
    expect(lire(dossier, "x.txt")).toBe("à moi\n")
  })

  it("un lien symbolique n'est ni suivi ni remplacé", async () => {
    const dossier = depot({ "a.txt": "départ\n" })
    const dehors = ecrire(dossierNeuf(), "vrai.txt", "à moi\n")
    rmSync(path.join(dossier, "a.txt"))
    symlinkSync(dehors, path.join(dossier, "a.txt"))
    const { fichier, annonces } = outils({ statut: async () => "modified" })
    expect((await fichier(dossier, "a.txt")).ok).toBe(false)
    expect(annonces[0]?.refus.cas).toBe("interdit")
    expect(readFileSync(dehors, "utf8")).toBe("à moi\n")
  })

  it("un morceau seul, avec le même Annuler, sans toucher à l'index", async () => {
    const base = Array.from({ length: 20 }, (_, i) => `ligne ${i + 1}\n`).join("")
    const deux = base.replace("ligne 3\n", "un\n").replace("ligne 17\n", "deux\n")
    const dossier = depot({ "a.txt": base })
    ecrire(dossier, "a.txt", deux)
    lancer(dossier, "add", "a.txt")
    const avant = etat(dossier, "a.txt")
    const { morceau, annonces } = outils()
    const morceaux = morceauxDe(lancer(dossier, "diff", "base", "--", "a.txt"))
    expect((await morceau(dossier, "a.txt", morceaux[0] ?? "")).ok).toBe(true)
    expect(lire(dossier, "a.txt")).toBe(base.replace("ligne 17\n", "deux\n"))
    expect(lancer(dossier, "ls-files", "--stage")).toBe(avant.index)
    // Le second clic ne trouve plus ce morceau.
    expect((await morceau(dossier, "a.txt", morceaux[0] ?? "")).ok).toBe(false)
    expect((await annonces[0]?.refus.annuler?.())?.ok).toBe(true)
    expect(etat(dossier, "a.txt")).toEqual(avant)
  })

  it("un morceau d'un fichier que git range en LF et pose en CRLF", async () => {
    const dossier = depot({ ".gitattributes": "*.txt text eol=crlf\n", "a.txt": "a\nb\nc\n" })
    ecrire(dossier, "a.txt", "a\r\nagent\r\nc\r\n")
    const [seul = ""] = morceauxDe(lancer(dossier, "diff", "base", "--", "a.txt"))
    expect((await outils().morceau(dossier, "a.txt", seul)).ok).toBe(true)
    expect(lire(dossier, "a.txt")).toBe("a\r\nb\r\nc\r\n")
    expect(restes(dossier)).toEqual([])
  })
})
