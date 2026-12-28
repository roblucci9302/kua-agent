// kua_change: essais de Kua. Le bouton « Refuser ce morceau » de la page des différences, et ses textes. Coutures :
// `annotationsMorceaux` et `boutonMorceau` (webview-ui/src/kua/refuser-morceau.ts), les deux dictionnaires de Kua.
import { afterAll, beforeAll, describe, expect, it } from "bun:test"
import { Window } from "happy-dom"
import { texteHoteKua } from "../../src/kua/textes-hote"
import { SourceController } from "../../src/diff/SourceController"
import { annotationsMorceaux, boutonMorceau } from "../../webview-ui/src/kua/refuser-morceau"
import { modeleKua } from "../../webview-ui/src/kua/textes"
import { dict as fr } from "../../webview-ui/src/i18n/fr"
import { dict as en } from "../../webview-ui/src/i18n/en"

const PATCH = [
  "diff --git a/a.txt b/a.txt",
  "--- a/a.txt",
  "+++ b/a.txt",
  "@@ -1,4 +1,5 @@",
  " a",
  "+un",
  "+deux",
  "-b",
  " c",
  " d",
  "@@ -20,3 +21,2 @@ titre",
  " x",
  "-parti",
  " z",
  "",
].join("\n")
const DIFF = { file: "dossier/a.txt", before: "", after: "", patch: PATCH, additions: 2, deletions: 2, status: "modified" as const }

describe("kua refuser ecran", () => {
  const avant = globalThis.document
  beforeAll(() => {
    // Le document de happy-dom suffit à ce bouton ; son type n'est pas celui du navigateur.
    globalThis.document = new Window().document as unknown as Document
  })
  afterAll(() => {
    globalThis.document = avant
  })

  it("une place par morceau, sous sa dernière ligne changée", () => {
    const places = annotationsMorceaux(DIFF, false)
    expect(places.map((p) => [p.side, p.lineNumber])).toEqual([
      ["deletions", 2],
      ["deletions", 21],
    ])
    expect(places.map((p) => p.metadata.texte.split("\n")[0])).toEqual(["@@ -1,4 +1,5 @@", "@@ -20,3 +21,2 @@ titre"])
  })

  it("aucune place pour une image, un fichier créé, supprimé ou trop gros", () => {
    for (const plus of [{ kind: "image" as const }, { status: "added" as const }, { status: "deleted" as const }, { patch: "" }, { patch: undefined }])
      expect(annotationsMorceaux({ ...DIFF, ...plus }, false)).toEqual([])
  })

  it("un vrai bouton, nommé, qui envoie son morceau une seule fois", () => {
    const [place] = annotationsMorceaux(DIFF, false)
    if (!place) throw new Error("aucune place")
    const envoyes: string[][] = []
    const hote = boutonMorceau(place.metadata, "fr", (file, texte) => envoyes.push([file, texte]))
    const bouton = hote.querySelector("button")
    expect(bouton?.type).toBe("button")
    expect(bouton?.textContent).toBe("Refuser ce morceau")
    expect(bouton?.getAttribute("aria-label")).toBe("Refuser ce morceau, lignes 1 à 5 de a.txt")
    bouton?.click()
    bouton?.click()
    expect(envoyes).toEqual([["dossier/a.txt", place.metadata.texte]])
  })

  it("pendant un refus sur ce fichier, le bouton est éteint ; en anglais, il est en anglais", () => {
    const [place] = annotationsMorceaux(DIFF, true)
    if (!place) throw new Error("aucune place")
    const bouton = boutonMorceau(place.metadata, "en", () => undefined).querySelector("button")
    expect([bouton?.disabled, bouton?.textContent]).toEqual([true, "Reject this change"])
  })

  it("le contrôleur passe le morceau à la source", async () => {
    const recus: unknown[][] = []
    const controle = new SourceController(
      (id) => ({
        descriptor: { id, type: "turn", group: "Session", capabilities: { revert: true, comments: true } },
        fetch: async () => ({ diffs: [], stopPolling: true }),
        revert: async (...args: unknown[]) => {
          recus.push(args)
          return { ok: true, message: "" }
        },
      }),
      () => [],
      () => undefined,
    )
    controle.setContext({ workspaceRoot: "/projet" })
    await controle.activate("turn:s:m")
    await controle.revertFile("a.txt", "@@ morceau")
    await controle.revertFile("a.txt")
    controle.dispose()
    expect(recus).toEqual([
      ["a.txt", "@@ morceau"],
      ["a.txt", undefined],
    ])
  })

  it("le bandeau du retour parle français, et chaque issue d'un refus a sa phrase dans les deux langues", () => {
    expect(modeleKua("fr", "revert.banner.hint", fr, en)).toBe("Tu peux rétablir ces modifications jusqu'à ton prochain message")
    const cas = ["fait.fichier", "fait.morceau", "fait.base", "annule", "annuler", "deja", "change", "ambigu", "present", "ouvert"]
    for (const cle of [...cas, "occupe", "illisible", "interdit", "echec", "abime", "copie"])
      for (const langue of ["fr", "en"]) expect([cle, langue, !!texteHoteKua(langue, `kua.refuser.${cle}`)]).toEqual([cle, langue, true])
  })
})
