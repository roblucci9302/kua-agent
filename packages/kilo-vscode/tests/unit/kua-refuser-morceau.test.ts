// kua_change: essais de Kua. Refuser ce que l'agent a fait dans une demande, un fichier ou un morceau, sans rien perdre du
// travail de l'utilisateur. Couture : `refuser` (src/kua/refuser.ts) et la source `turn`, sur de vrais dossiers.
import { afterEach, describe, expect, it } from "bun:test"
import { chmodSync, readFileSync, statSync, symlinkSync } from "node:fs"
import * as path from "node:path"
import type { GitOps } from "../../src/agent-manager/GitOps"
import { createTurnDiffSource } from "../../src/diff/sources/turn"
import { refuser, type HoteRefus } from "../../src/kua/refuser"
import { changement, depot, dossierNeuf, ecrire, gitAbsent, hote, lancer, lire, morceauxDe, ranger, restes, vraiGit } from "./kua/decor-refuser"

type Changement = ReturnType<typeof changement>
type Plus = { morceau?: string; git?: GitOps; hote?: HoteRefus }

const lignes = (n: number) => Array.from({ length: n }, (_, i) => `ligne ${i + 1}\n`)
const avec = (base: string[], remplace: Record<number, string>) => base.map((l, i) => remplace[i + 1] ?? l).join("")
const demander = (dossier: string, vu: Changement, plus: Plus = {}) =>
  refuser({ dossier, fichier: vu.file, git: plus.git ?? vraiGit(), hote: plus.hote, morceau: plus.morceau, lire: async () => vu })

// Trente lignes ; l'utilisateur a changé la 15 sans la valider ; l'agent, ensuite, la 3, la 20 et la 28.
const BASE = lignes(30)
const MIEN = avec(BASE, { 15: "à moi, pas validé\n" })
const AGENT = { 3: "agent un\n", 20: "agent deux\n", 28: "agent trois\n" }
const APRES = avec(BASE, { 15: "à moi, pas validé\n", ...AGENT })

function scene() {
  const dossier = depot({ "a.txt": BASE.join("") })
  ecrire(dossier, "a.txt", APRES)
  const vu = changement("a.txt", MIEN, APRES)
  return { dossier, vu, morceaux: morceauxDe(vu.patch) }
}

afterEach(ranger)

describe("kua refuser morceau", () => {
  it("le fichier entier : le travail non validé d'avant l'agent est conservé", async () => {
    const { dossier, vu } = scene()
    expect((await demander(dossier, vu)).cas).toBe("fait")
    expect(lire(dossier, "a.txt")).toBe(MIEN)
    expect(restes(dossier)).toEqual([])
  })

  it("le morceau 2 sur 3 : les deux autres restent, l'index n'est pas touché", async () => {
    const { dossier, vu, morceaux } = scene()
    lancer(dossier, "add", "a.txt")
    const index = lancer(dossier, "ls-files", "--stage")
    expect(morceaux).toHaveLength(3)
    expect((await demander(dossier, vu, { morceau: morceaux[1] })).cas).toBe("fait")
    expect(lire(dossier, "a.txt")).toBe(avec(BASE, { 15: "à moi, pas validé\n", 3: AGENT[3], 28: AGENT[28] }))
    expect(lancer(dossier, "ls-files", "--stage")).toBe(index)
  })

  it("les lignes de l'utilisateur ailleurs, ajoutées en tête et en fin depuis, restent", async () => {
    const { dossier, vu, morceaux } = scene()
    ecrire(dossier, "a.txt", `en tête\n${APRES}en fin\n`)
    expect((await demander(dossier, vu, { morceau: morceaux[2] })).cas).toBe("fait")
    expect(lire(dossier, "a.txt")).toBe(`en tête\n${APRES.replace("agent trois", "ligne 28")}en fin\n`)
  })

  it("un ajout de l'agent en fin de fichier, suivi d'une ligne de l'utilisateur", async () => {
    const dossier = depot({ "a.txt": "a\nb\nc\n" })
    ecrire(dossier, "a.txt", "a\nb\nc\nagent\nà moi\n")
    expect((await demander(dossier, changement("a.txt", "a\nb\nc\n", "a\nb\nc\nagent\n"))).cas).toBe("fait")
    expect(lire(dossier, "a.txt")).toBe("a\nb\nc\nà moi\n")
  })

  it("un morceau retouché depuis : rien n'est écrit, pour lui comme pour le fichier entier", async () => {
    const { dossier, vu, morceaux } = scene()
    const retouche = APRES.replace("agent deux", "agent deux, repris par moi")
    ecrire(dossier, "a.txt", retouche)
    expect((await demander(dossier, vu, { morceau: morceaux[1] })).cas).toBe("change")
    expect((await demander(dossier, vu)).cas).toBe("change")
    expect(lire(dossier, "a.txt")).toBe(retouche)
  })

  it("un morceau que la page montrait et qui n'existe pas : rien n'est écrit", async () => {
    const { dossier, vu } = scene()
    expect((await demander(dossier, vu, { morceau: "@@ -1,1 +1,1 @@\n-x\n+y" })).cas).toBe("change")
    expect(lire(dossier, "a.txt")).toBe(APRES)
  })

  it("des passages identiques : le bon est retiré, et le même deux fois n'en retire qu'un", async () => {
    const bloc = "début\n  a\n  b\n  c\n  d\n  e\n  f\nfin\n"
    const neuf = bloc.replace("  c\n", "  neuf\n  c\n")
    const [avant, apres] = [bloc.repeat(3), neuf.repeat(3)]
    const dossier = depot({ "a.txt": avant })
    const vu = changement("a.txt", avant, apres)
    const [, deuxieme] = morceauxDe(vu.patch)
    expect(morceauxDe(vu.patch)).toHaveLength(3)
    ecrire(dossier, "a.txt", apres)
    expect((await demander(dossier, vu, { morceau: deuxieme })).cas).toBe("fait")
    const une = lire(dossier, "a.txt")
    expect(une?.split("neuf").length).toBe(3)
    expect((await demander(dossier, vu, { morceau: deuxieme })).cas).toBe("deja")
    expect(lire(dossier, "a.txt")).toBe(une)
  })

  it("des passages identiques, déplacés depuis : Kua ne devine pas", async () => {
    const vide = "x\nx\nx\n"
    const avant = `${vide}1\n${vide}milieu\n${vide}2\n${vide}`
    const apres = `${vide}neuf\n${vide}milieu\n${vide}neuf\n${vide}`
    const dossier = depot({ "a.txt": avant })
    const vu = changement("a.txt", avant, apres)
    ecrire(dossier, "a.txt", `à moi\n${apres}`)
    expect((await demander(dossier, vu, { morceau: morceauxDe(vu.patch)[0] })).cas).toBe("ambigu")
    expect(lire(dossier, "a.txt")).toBe(`à moi\n${apres}`)
  })

  it("fichier créé : supprimé s'il est encore celui de l'agent, gardé sinon", async () => {
    const dossier = depot({})
    const vu = changement("neuf.txt", undefined, "de l'agent\n")
    ecrire(dossier, "neuf.txt", "de l'agent\net de moi\n")
    expect((await demander(dossier, vu)).cas).toBe("change")
    expect(lire(dossier, "neuf.txt")).toBe("de l'agent\net de moi\n")
    ecrire(dossier, "neuf.txt", "de l'agent\n")
    const refus = await demander(dossier, vu)
    expect(refus.cas).toBe("fait")
    expect(lire(dossier, "neuf.txt")).toBeUndefined()
    expect((await refus.annuler?.())?.cas).toBe("annule")
    expect(lire(dossier, "neuf.txt")).toBe("de l'agent\n")
  })

  it("fichier supprimé : recréé si la place est libre, jamais par-dessus un autre", async () => {
    const dossier = depot({})
    const vu = changement("sous/parti.txt", "à moi\n", undefined)
    expect((await demander(dossier, vu)).cas).toBe("fait")
    expect(lire(dossier, "sous/parti.txt")).toBe("à moi\n")
    ecrire(dossier, "sous/parti.txt", "un autre\n")
    expect((await demander(dossier, vu)).cas).toBe("present")
    expect(lire(dossier, "sous/parti.txt")).toBe("un autre\n")
  })

  it("annuler remet les octets et les droits ; refusé si le fichier a encore changé", async () => {
    const { dossier, vu, morceaux } = scene()
    const chemin = path.join(dossier, "a.txt")
    chmodSync(chemin, 0o750)
    const refus = await demander(dossier, vu, { morceau: morceaux[0] })
    expect(statSync(chemin).mode & 0o777).toBe(0o750)
    expect((await refus.annuler?.())?.cas).toBe("annule")
    expect(lire(dossier, "a.txt")).toBe(APRES)
    expect(statSync(chemin).mode & 0o777).toBe(0o750)
    const encore = await demander(dossier, vu, { morceau: morceaux[0] })
    ecrire(dossier, "a.txt", "autre chose\n")
    expect((await encore.annuler?.())?.cas).toBe("change")
    expect(lire(dossier, "a.txt")).toBe("autre chose\n")
  })

  it("un fichier non enregistré dans l'éditeur : rien n'est écrit, ni au refus ni à l'annulation", async () => {
    const { dossier, vu } = scene()
    const etat = { ouvert: true }
    const { lui } = hote({ ouvert: (chemin) => etat.ouvert && chemin === path.join(dossier, "a.txt") })
    expect((await demander(dossier, vu, { hote: lui })).cas).toBe("ouvert")
    expect(lire(dossier, "a.txt")).toBe(APRES)
    etat.ouvert = false
    const refus = await demander(dossier, vu, { hote: lui })
    etat.ouvert = true
    expect((await refus.annuler?.())?.cas).toBe("ouvert")
    expect(lire(dossier, "a.txt")).toBe(MIEN)
  })

  it("CRLF et octets hors UTF-8 ailleurs dans le fichier sont gardés tels quels", async () => {
    const crlf = (texte: string) => texte.replaceAll("\n", "\r\n")
    const dossier = depot({ "a.txt": crlf(MIEN) })
    ecrire(dossier, "a.txt", Buffer.concat([Buffer.from([0xe9, 0x0d, 0x0a]), Buffer.from(crlf(APRES))]))
    const vu = changement("a.txt", crlf(MIEN), crlf(APRES))
    expect((await demander(dossier, vu)).cas).toBe("fait")
    expect(readFileSync(path.join(dossier, "a.txt"))).toEqual(Buffer.concat([Buffer.from([0xe9, 0x0d, 0x0a]), Buffer.from(crlf(MIEN))]))
  })

  it("un fichier sans retour final", async () => {
    const dossier = depot({ "a.txt": "a\nb" })
    ecrire(dossier, "a.txt", "a\nagent")
    expect((await demander(dossier, changement("a.txt", "a\nb", "a\nagent"))).cas).toBe("fait")
    expect(lire(dossier, "a.txt")).toBe("a\nb")
  })

  it("un nom avec espaces, accents et crochets, dans un projet rangé dans le dépôt", async () => {
    const nom = "projet/mes fiches/été [1].txt"
    const dossier = depot({ [nom]: MIEN })
    ecrire(dossier, nom, APRES)
    const vu = changement(nom, MIEN, APRES)
    expect((await demander(path.join(dossier, "projet"), vu, { morceau: morceauxDe(vu.patch)[1] })).cas).toBe("fait")
    expect(lire(dossier, nom)).toBe(APRES.replace("agent deux", "ligne 20"))
  })

  it("un projet sans git", async () => {
    const dossier = dossierNeuf()
    ecrire(dossier, "a.txt", APRES)
    expect((await demander(dossier, changement("a.txt", MIEN, APRES))).cas).toBe("fait")
    expect(lire(dossier, "a.txt")).toBe(MIEN)
  })

  it("lien symbolique, dossier lié et chemin hors du projet : refusés", async () => {
    const dehors = dossierNeuf()
    ecrire(dehors, "a.txt", APRES)
    const dossier = depot({ "projet/x.txt": "x\n" })
    ecrire(dossier, "a.txt", APRES)
    symlinkSync(path.join(dehors, "a.txt"), path.join(dossier, "lien.txt"))
    symlinkSync(dehors, path.join(dossier, "dossier"))
    const vu = changement("a.txt", MIEN, APRES)
    for (const file of ["lien.txt", "dossier/a.txt", "../a.txt", path.join(dehors, "a.txt"), ".git/config"])
      expect([file, (await demander(dossier, { ...vu, file })).cas]).toEqual([file, "interdit"])
    // Le dépôt autour du projet n'est pas le projet.
    expect((await demander(path.join(dossier, "projet"), vu)).cas).not.toBe("fait")
    expect(lire(dehors, "a.txt")).toBe(APRES)
    expect(lire(dossier, "a.txt")).toBe(APRES)
  })

  it("image, correctif vide ou illisible : rien n'est touché", async () => {
    const { dossier, vu, morceaux } = scene()
    const illisibles = ["", "Binary files a/a.txt and b/a.txt differ\n", `${vu.patch.slice(0, -40)}`, vu.patch.replace("agent un", "agent \uFFFD")]
    for (const patch of illisibles) expect((await demander(dossier, { ...vu, patch })).cas).toBe("illisible")
    expect((await demander(dossier, { ...vu, status: "added" }, { morceau: morceaux[0] })).cas).toBe("illisible")
    // Une image supprimée ne revient pas en fichier vide, un lien ou un autre dépôt ne revient pas en fichier.
    const partis = [["deleted file mode 100644", "Binary files a/x and /dev/null differ", "illisible"], ["deleted file mode 120000", "@@ -1 +0,0 @@\n-a.txt", "interdit"]] as const
    for (const [mode, corps, cas] of partis) {
      const patch = `diff --git a/x b/x\n${mode}\nindex 1111111..0000000\n--- a/x\n+++ /dev/null\n${corps}\n`
      expect((await demander(dossier, { ...vu, file: "x", patch, status: "deleted" })).cas).toBe(cas)
      expect(lire(dossier, "x")).toBeUndefined()
    }
    expect(lire(dossier, "a.txt")).toBe(APRES)
  })

  it("deux clics rapides : un seul effet", async () => {
    const { dossier, vu, morceaux } = scene()
    const deux = await Promise.all([1, 2].map(() => demander(dossier, vu, { morceau: morceaux[1] })))
    expect(deux.map((r) => r.cas).sort()).toEqual(["fait", "occupe"])
    expect(lire(dossier, "a.txt")).toBe(APRES.replace("agent deux", "ligne 20"))
  })

  it("git absent ou en panne : l'original est intact et l'échec est dit", async () => {
    const { dossier, vu } = scene()
    expect((await demander(dossier, vu, { git: gitAbsent() })).cas).toBe("echec")
    expect(lire(dossier, "a.txt")).toBe(APRES)
    expect(restes(dossier)).toEqual([])
  })

  it("un enregistrement de l'utilisateur pendant que git travaille ou échoue n'est jamais écrasé", async () => {
    for (const [code, cas] of [[0, "change"], [1, "echec"]] as const) {
      const { dossier, vu } = scene()
      const git = vraiGit()
      const vrai = git.execGit.bind(git)
      git.execGit = async (args, cwd, options) => {
        const fait = await vrai(args, cwd, options)
        ecrire(dossier, "a.txt", "enregistré à l'instant\n")
        return { ...fait, code }
      }
      expect((await demander(dossier, vu, { git })).cas).toBe(cas)
      expect(lire(dossier, "a.txt")).toBe("enregistré à l'instant\n")
    }
  })

  it("fichier supprimé que git range autrement que sur le disque : recréé tel qu'il était sur le disque", async () => {
    const dossier = depot({ ".gitattributes": "*.txt text working-tree-encoding=UTF-16LE\n" })
    expect((await demander(dossier, changement("a.txt", "é\n", undefined))).cas).toBe("fait")
    expect(readFileSync(path.join(dossier, "a.txt"))).toEqual(Buffer.from("é\n", "utf16le"))
  })

  it("un fichier créé par l'agent, enregistré par l'utilisateur pendant la lecture : gardé", async () => {
    const dossier = depot({})
    const vu = changement("neuf.txt", undefined, "de l'agent\n")
    ecrire(dossier, "neuf.txt", "de l'agent\n")
    const lire_ = async () => {
      ecrire(dossier, "neuf.txt", "de l'agent\net de moi\n")
      return vu
    }
    expect((await refuser({ dossier, fichier: "neuf.txt", git: vraiGit(), lire: lire_ })).cas).toBe("change")
    expect(lire(dossier, "neuf.txt")).toBe("de l'agent\net de moi\n")
  })

  it("mise de côté ou écriture impossible : l'original est intact", async () => {
    const { dossier, vu } = scene()
    const { lui } = hote({ coffre: path.join(dossier, "absent") })
    expect((await demander(dossier, vu, { hote: lui })).cas).toBe("echec")
    chmodSync(dossier, 0o555)
    const refus = await demander(dossier, vu)
    chmodSync(dossier, 0o755)
    // Pour l'administrateur, aucun dossier n'est fermé : l'écriture réussit, et il n'y a rien à prouver ici.
    if (process.getuid?.() !== 0) expect(refus.cas).toBe("echec")
    expect(lire(dossier, "a.txt")).toBe(process.getuid?.() === 0 ? MIEN : APRES)
    expect(restes(dossier)).toEqual([])
  })
})

describe("kua refuser demande", () => {
  function source(dossier: string, vu: Changement[], lui?: HoteRefus, message = crypto.randomUUID()) {
    const outils = { git: vraiGit(), hote: lui }
    return createTurnDiffSource("séance", message, async () => vu, dossier, undefined, outils)
  }

  it("la page des changements d'une demande sait refuser ; sans ses outils, non", () => {
    expect(source("/projet", []).descriptor.capabilities.revert).toBe(true)
    expect(createTurnDiffSource("s", "m", async () => [], "/projet").descriptor.capabilities.revert).toBe(false)
  })

  it("le morceau refusé quitte la page, l'annulation le ramène", async () => {
    const { dossier, vu, morceaux } = scene()
    const { lui, annonces } = hote()
    const page = source(dossier, [vu], lui)
    expect((await page.revert?.("a.txt", morceaux[1]))?.ok).toBe(true)
    const [reste] = (await page.fetch()).diffs
    expect(morceauxDe(reste?.patch ?? "")).toEqual([morceaux[0], morceaux[2]])
    expect([reste?.additions, reste?.deletions]).toEqual([2, 2])
    expect(annonces.map((a) => [a.quoi, a.fichier, a.refus.cas])).toEqual([["morceau", "a.txt", "fait"]])
    expect((await annonces[0]?.refus.annuler?.())?.ok).toBe(true)
    expect((await page.fetch()).diffs[0]?.patch).toBe(vu.patch)
    expect(lire(dossier, "a.txt")).toBe(APRES)
  })

  it("le fichier refusé quitte la page, même rouverte ; un échec n'y change rien", async () => {
    const { dossier, vu } = scene()
    const message = crypto.randomUUID()
    ecrire(dossier, "a.txt", "tout autre chose\n")
    expect((await source(dossier, [vu], hote().lui, message).revert?.("a.txt"))?.ok).toBe(false)
    expect((await source(dossier, [vu], undefined, message).fetch()).diffs).toHaveLength(1)
    ecrire(dossier, "a.txt", APRES)
    expect((await source(dossier, [vu], hote().lui, message).revert?.("a.txt"))?.ok).toBe(true)
    expect((await source(dossier, [vu], undefined, message).fetch()).diffs).toEqual([])
  })

  it("un fichier que la demande n'a pas changé : rien n'est touché", async () => {
    const { dossier, vu } = scene()
    ecrire(dossier, "b.txt", "à moi\n")
    const { lui, annonces } = hote()
    expect((await source(dossier, [vu], lui).revert?.("b.txt"))?.ok).toBe(false)
    expect(annonces[0]?.refus.cas).toBe("illisible")
    expect(lire(dossier, "b.txt")).toBe("à moi\n")
  })
})
