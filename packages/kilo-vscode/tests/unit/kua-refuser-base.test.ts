// kua_change: essais de Kua. « Rétablir le fichier » dans la vue comparée à la base : rien n'est perdu, « Annuler » remet
// octets, droits et index. Couture : `WorktreeDiffReverter`, avec le vrai git.
import { afterEach, describe, expect, it } from "bun:test"
import { chmodSync, readdirSync, readFileSync, rmSync, statSync, symlinkSync } from "node:fs"
import * as path from "node:path"
import type { GitOps } from "../../src/agent-manager/GitOps"
import { diffFile } from "../../src/agent-manager/local-diff"
import { WorktreeDiffReverter } from "../../src/diff/shared/reverter"
import type { HoteRefus } from "../../src/kua/refuser"
import { depot, dossierNeuf, ecrire, gitAbsent, hote, lancer, lire, morceauxDe, ranger, restes, vraiGit } from "./kua/decor-refuser"

/** Un git pendant lequel il se passe autre chose : `geste` a lieu une fois, juste après cette commande de Kua. */
function gitPendant(geste: () => void, commande = "merge-base"): GitOps {
  const git = vraiGit()
  const vrai = git.execGit.bind(git)
  const reste = [geste]
  git.execGit = async (args, cwd, options) => {
    const fait = await vrai(args, cwd, options)
    if (args.includes(commande)) reste.pop()?.()
    return fait
  }
  return git
}

function outils(plus: { git?: GitOps; hote?: Partial<HoteRefus>; base?: string } = {}) {
  const git = plus.git ?? vraiGit()
  const { lui, annonces } = hote(plus.hote)
  const detail = (dossier: string, fichier: string) => diffFile(git, dossier, "base", fichier)
  // Le statut n'est pas cru : une panne n'y change rien.
  const statut = () => Promise.reject(new Error("statut en panne"))
  const lecteur = new WorktreeDiffReverter(git, statut, () => undefined, lui)
  const cible = (directory: string) => ({ directory, baseBranch: plus.base ?? "base" })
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

  it("départ de la branche introuvable : rien n'est touché, même un fichier qui paraîtrait nouveau", async () => {
    const dossier = depot({ "a.txt": "départ\n" })
    ecrire(dossier, "neuf.txt", "à moi\n")
    const { fichier, annonces } = outils({ base: "branche-absente" })
    expect((await fichier(dossier, "neuf.txt")).ok).toBe(false)
    expect(annonces[0]?.refus.cas).toBe("echec")
    expect(lire(dossier, "neuf.txt")).toBe("à moi\n")
  })

  it("un fichier déjà comme au départ : rien n'est écrit", async () => {
    const dossier = depot({ "a.txt": "départ\n" })
    const { fichier, annonces } = outils()
    await fichier(dossier, "a.txt")
    expect(annonces.map((a) => [a.refus.cas, !!a.refus.annuler])).toEqual([["deja", false]])
  })

  it("mise de côté impossible, git absent, fichier non enregistré : pas de rétablissement", async () => {
    const dossier = depot({ "a.txt": "départ\n" })
    ecrire(dossier, "a.txt", "à moi\n")
    const cas = [
      [outils({ hote: { coffre: path.join(dossier, "absent") } }), "echec"],
      [outils({ git: gitAbsent() }), "echec"],
      [outils({ hote: { ouvert: () => true } }), "ouvert"],
    ] as const
    for (const [{ fichier, annonces }, attendu] of cas) {
      expect((await fichier(dossier, "a.txt")).ok).toBe(false)
      expect(annonces[0]?.refus.cas).toBe(attendu)
    }
    expect(lire(dossier, "a.txt")).toBe("à moi\n")
  })

  it("index pris par un autre git, ou écriture impossible : le fichier et l'index restent comme avant", async () => {
    const dossier = depot({ "sous/a.txt": "départ\n" })
    ecrire(dossier, "sous/a.txt", "préparé\n")
    lancer(dossier, "add", "-A")
    ecrire(dossier, "sous/a.txt", "à moi\n")
    const avant = etat(dossier, "sous/a.txt")
    const verrou = ecrire(dossier, ".git/index.lock", "")
    const premier = outils()
    expect((await premier.fichier(dossier, "sous/a.txt")).ok).toBe(false)
    expect(premier.annonces[0]?.refus.cas).toBe("echec")
    rmSync(verrou)
    expect(etat(dossier, "sous/a.txt")).toEqual(avant)
    chmodSync(path.join(dossier, "sous"), 0o555)
    const second = outils()
    const { ok } = await second.fichier(dossier, "sous/a.txt")
    chmodSync(path.join(dossier, "sous"), 0o755)
    // Pour l'administrateur, aucun dossier n'est fermé : il n'y a rien à prouver ici.
    if (process.getuid?.() === 0) return
    expect([ok, second.annonces[0]?.refus.cas]).toEqual([false, "echec"])
    expect(etat(dossier, "sous/a.txt")).toEqual(avant)
  })

  it("un enregistrement pendant que Kua lit n'est jamais écrasé, que git soit libre ou occupé", async () => {
    for (const occupe of [false, true]) {
      const dossier = depot({ "a.txt": "départ\n" })
      ecrire(dossier, "a.txt", "à moi\n")
      const git = gitPendant(() => {
        ecrire(dossier, "a.txt", "enregistré à l'instant\n")
        if (occupe) ecrire(dossier, ".git/index.lock", "")
      })
      const { fichier } = outils({ git })
      expect((await fichier(dossier, "a.txt")).ok).toBe(false)
      expect(lire(dossier, "a.txt")).toBe("enregistré à l'instant\n")
    }
  })

  it("le fichier devient non enregistré pendant que Kua lit : rien n'est écrit", async () => {
    const dossier = depot({ "a.txt": "départ\n" })
    ecrire(dossier, "a.txt", "à moi\n")
    const vu = { ouvert: false }
    const git = gitPendant(() => {
      vu.ouvert = true
    })
    const { fichier, annonces } = outils({ git, hote: { ouvert: () => vu.ouvert } })
    expect((await fichier(dossier, "a.txt")).ok).toBe(false)
    expect(annonces[0]?.refus.cas).toBe("ouvert")
    expect(lire(dossier, "a.txt")).toBe("à moi\n")
  })

  it("un enregistrement juste après le rétablissement n'est pas pris pour l'œuvre de Kua", async () => {
    const dossier = depot({ "a.txt": "départ\n" })
    ecrire(dossier, "a.txt", "à moi\n")
    const git = vraiGit()
    const vrai = git.execGit.bind(git)
    git.execGit = async (args, cwd, options) => {
      if (lire(dossier, "a.txt") === "départ\n") ecrire(dossier, "a.txt", "enregistré après\n")
      return vrai(args, cwd, options)
    }
    const { fichier, annonces } = outils({ git })
    expect((await fichier(dossier, "a.txt")).ok).toBe(true)
    expect((await annonces[0]?.refus.annuler?.())?.cas).toBe("change")
    expect(lire(dossier, "a.txt")).toBe("enregistré après\n")
  })

  it("ce que l'utilisateur prépare pendant que Kua lit reste préparé", async () => {
    const dossier = depot({ "a.txt": "départ\n" })
    ecrire(dossier, "a.txt", "à moi\n")
    const { fichier, annonces } = outils({ git: gitPendant(() => lancer(dossier, "add", "a.txt")) })
    expect((await fichier(dossier, "a.txt")).ok).toBe(false)
    expect(annonces[0]?.refus.cas).toBe("change")
    expect([lire(dossier, "a.txt"), lancer(dossier, "show", ":a.txt")]).toEqual(["à moi\n", "à moi\n"])
  })

  it("ce que l'utilisateur prépare pendant que Kua écrit dans l'index reste préparé", async () => {
    const dossier = depot({ "a.txt": "départ\n" })
    ecrire(dossier, "a.txt", "ancien\n")
    lancer(dossier, "add", "a.txt")
    const geste = () => {
      ecrire(dossier, "a.txt", "nouveau\n")
      lancer(dossier, "add", "a.txt")
    }
    const { fichier, annonces } = outils({ git: gitPendant(geste, "--index-info") })
    expect((await fichier(dossier, "a.txt")).ok).toBe(false)
    expect(annonces[0]?.refus.cas).toBe("change")
    expect([lire(dossier, "a.txt"), lancer(dossier, "show", ":a.txt")]).toEqual(["nouveau\n", "nouveau\n"])
  })

  it("ce qui n'existait que préparé dans git est mis de côté aussi", async () => {
    const dossier = depot({ "a.txt": "départ\n" })
    ecrire(dossier, "a.txt", "préparé seulement\n")
    lancer(dossier, "add", "a.txt")
    rmSync(path.join(dossier, "a.txt"))
    const { fichier, annonces } = outils({ hote: { coffre: dossierNeuf() } })
    expect((await fichier(dossier, "a.txt")).ok).toBe(true)
    expect(lire(annonces[0]?.refus.copie ?? "", "git-a.txt")).toBe("préparé seulement\n")
  })

  it("supprimé dans un commit de la branche, puis recréé : rétabli, il quitte la page", async () => {
    const dossier = depot({ "a.txt": "départ\n" })
    lancer(dossier, "rm", "-q", "a.txt")
    lancer(dossier, "commit", "-q", "-m", "sans a")
    ecrire(dossier, "a.txt", "autre\n")
    expect((await outils().fichier(dossier, "a.txt")).ok).toBe(true)
    expect(lire(dossier, "a.txt")).toBe("départ\n")
    expect(lancer(dossier, "diff", "--name-only", "base")).toBe("")
  })

  it("un nom qui peut désigner deux fichiers : Kua ne devine pas", async () => {
    const dossier = depot({ "app/x.txt": "départ\n" })
    ecrire(dossier, "app/x.txt", "à moi\n")
    ecrire(dossier, "app/app/x.txt", "neuf\n")
    const { fichier, annonces } = outils()
    expect((await fichier(path.join(dossier, "app"), "app/x.txt")).ok).toBe(false)
    expect(annonces[0]?.refus.cas).toBe("illisible")
    expect([lire(dossier, "app/x.txt"), lire(dossier, "app/app/x.txt")]).toEqual(["à moi\n", "neuf\n"])
  })

  it("dossier ouvert sous celui du dépôt : un fichier neuf y est retiré, sauf si son nom est aussi celui d'un disparu", async () => {
    const dossier = depot({ "x.txt": "départ\n", "app/b.txt": "b\n" })
    const { fichier, annonces } = outils()
    ecrire(dossier, "app/neuf.txt", "agent\n")
    expect((await fichier(path.join(dossier, "app"), "neuf.txt")).ok).toBe(true)
    expect(lire(dossier, "app/neuf.txt")).toBeUndefined()
    rmSync(path.join(dossier, "x.txt"))
    ecrire(dossier, "app/x.txt", "à moi\n")
    expect((await fichier(path.join(dossier, "app"), "x.txt")).ok).toBe(false)
    expect(annonces[1]?.refus.cas).toBe("illisible")
    expect(lire(dossier, "app/x.txt")).toBe("à moi\n")
  })

  it("un nom accentué rangé en deux signes est rétabli, pas supprimé", async () => {
    const nom = "été.txt".normalize("NFD")
    const dossier = depot({ "b.txt": "b\n" })
    ecrire(dossier, nom, "départ\n")
    lancer(dossier, "-c", "core.precomposeunicode=false", "add", "-A")
    lancer(dossier, "commit", "-q", "-m", "accent")
    lancer(dossier, "branch", "-f", "base")
    lancer(dossier, "config", "core.precomposeunicode", "true")
    ecrire(dossier, nom, "agent\n")
    expect((await outils().fichier(dossier, nom)).ok).toBe(true)
    expect(lire(dossier, nom)).toBe("départ\n")
  })

  it("un fichier renommé par la seule casse n'est pas remplacé sous son ancien nom", async () => {
    const dossier = depot({ "Lire.md": "départ\n" })
    lancer(dossier, "mv", "-f", "Lire.md", "LIRE.md")
    ecrire(dossier, "LIRE.md", "à moi\n")
    // Seul un disque qui ignore la casse, celui d'un Mac, confond les deux noms : ailleurs, l'ancien revient à côté.
    const confond = lire(dossier, "Lire.md") !== undefined
    const { fichier, annonces } = outils()
    await fichier(dossier, "Lire.md")
    expect(annonces[0]?.refus.cas).toBe(confond ? "present" : "fait")
    expect(lire(dossier, "LIRE.md")).toBe("à moi\n")
  })

  it("le fichier rétabli a les fins de ligne que git lui donne", async () => {
    const dossier = depot({ ".gitattributes": "*.txt text eol=crlf\n", "a.txt": "a\nb\n" })
    // Le fichier que git a posé lui-même, comme dans un vrai projet : il en a noté la taille.
    rmSync(path.join(dossier, "a.txt"))
    lancer(dossier, "checkout", "--", "a.txt")
    ecrire(dossier, "a.txt", "agent\r\n")
    expect((await outils().fichier(dossier, "a.txt")).ok).toBe(true)
    expect(lire(dossier, "a.txt")).toBe("a\r\nb\r\n")
    expect(lancer(dossier, "status", "--short")).toBe("")
  })

  it("la copie mise de côté est lisible de l'utilisateur seul, et retirée après l'annulation", async () => {
    const dossier = depot({ "a.txt": "départ\n" })
    const coffre = dossierNeuf()
    ecrire(dossier, "a.txt", "à moi\n")
    const { fichier, annonces } = outils({ hote: { coffre } })
    await fichier(dossier, "a.txt")
    const copie = path.join(annonces[0]?.refus.copie ?? "", "a.txt")
    expect(readFileSync(copie, "utf8")).toBe("à moi\n")
    expect(statSync(copie).mode & 0o777).toBe(0o600)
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
    const { fichier } = outils()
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
    const { fichier, annonces } = outils()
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
