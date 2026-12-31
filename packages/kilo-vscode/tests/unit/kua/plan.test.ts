// kua_change: fichier propre à Kua (« le plan dans la conversation »). Côté application : seul un fichier `.md` du dossier
// de la conversation ou de son projet est lu, sur de vrais fichiers ; la carte est jouée par la fixture
// tests/fixtures/kua/carte-plan.tsx.
import { afterEach, describe, expect, it } from "bun:test"
import fs from "node:fs/promises"
import os from "node:os"
import path from "node:path"
import { enregistrerPlans, fermerPlans, guetteursDePlans, routerPlan, type ReponsePlan } from "../../../src/kua/plan-affiche"
import { texteKua } from "../../../webview-ui/src/kua/textes"
import { jouerCarte } from "./decor-carte"

const aRetirer: string[] = []
const ouverts: object[] = []
afterEach(async () => {
  for (const cle of ouverts.splice(0)) fermerPlans(cle)
  for (const dossier of aRetirer.splice(0)) await fs.rm(dossier, { recursive: true, force: true })
})

async function temporaire() {
  const dossier = await fs.mkdtemp(path.join(os.tmpdir(), "kua-plan-"))
  aRetirer.push(dossier)
  return dossier
}

async function ecrire(dossier: string, nom: string, texte: string) {
  const fichier = path.join(dossier, nom)
  await fs.mkdir(path.dirname(fichier), { recursive: true })
  await fs.writeFile(fichier, texte)
  return fichier
}

function panneau(...dossiers: string[]) {
  const recus: ReponsePlan[] = []
  const hote = { cle: {}, dossiers: () => dossiers, repondre: (reponse: ReponsePlan) => void recus.push(reponse) }
  ouverts.push(hote.cle)
  const suivre = (chemin: string) => routerPlan({ type: "kuaPlanSuivre", chemin, sessionID: "s1" }, hote)
  /** Attend la première réponse qui convient ; la limite de temps de l'essai borne l'attente. */
  const attendre = async (convient: (reponse: ReponsePlan) => boolean) => {
    while (true) {
      const trouve = recus.find(convient)
      if (trouve) return trouve
      await Bun.sleep(5)
    }
  }
  const lire = async (chemin: string) => {
    recus.length = 0
    expect(suivre(chemin)).toBe(true)
    return (await attendre((r) => r.chemin === chemin)).texte
  }
  return { hote, recus, suivre, attendre, lire }
}

describe("kua plan affiché", () => {
  it("lit un plan du dossier de la conversation, ou de son projet", async () => {
    const conversation = await temporaire()
    const projet = await temporaire()
    await ecrire(conversation, ".kilo/plans/a.md", "# Ici")
    const autre = await ecrire(projet, "b.md", "# Projet")
    const page = panneau(conversation, projet)
    expect(await page.lire(".kilo/plans/a.md")).toBe("# Ici")
    expect(await page.lire(autre)).toBe("# Projet")
    expect(page.recus[0]?.sessionID).toBe("s1")
  })

  it("refuse un chemin dehors, sans dire s'il existe", async () => {
    const conversation = await temporaire()
    const dehors = await temporaire()
    const secret = await ecrire(dehors, "secret.md", "secret")
    const page = panneau(conversation)
    expect(await page.lire(secret)).toBeNull()
    expect(await page.lire(path.relative(conversation, secret))).toBeNull()
    expect(await page.lire(path.join(dehors, "nulle-part.md"))).toBeNull()
    expect(guetteursDePlans(page.hote.cle)).toBe(0)
  })

  it("refuse un lien symbolique qui sort du dossier", async () => {
    const conversation = await temporaire()
    const secret = await ecrire(await temporaire(), "secret.md", "secret")
    await fs.symlink(secret, path.join(conversation, "lien.md"))
    await fs.symlink(path.dirname(secret), path.join(conversation, "dossier"))
    const page = panneau(conversation)
    expect(await page.lire("lien.md")).toBeNull()
    expect(await page.lire("dossier/secret.md")).toBeNull()
  })

  it("refuse un autre type de fichier, même derrière un lien en .md", async () => {
    const conversation = await temporaire()
    const env = await ecrire(conversation, "reglages.txt", "secret")
    await fs.symlink(env, path.join(conversation, "faux.md"))
    const page = panneau(conversation)
    expect(await page.lire("reglages.txt")).toBeNull()
    expect(await page.lire("faux.md")).toBeNull()
  })

  it("lit jusqu'à 256 Ko, refuse au-delà", async () => {
    const conversation = await temporaire()
    await ecrire(conversation, "juste.md", "x".repeat(256 * 1024))
    await ecrire(conversation, "gros.md", "x".repeat(256 * 1024 + 1))
    const page = panneau(conversation)
    expect((await page.lire("juste.md"))?.length).toBe(256 * 1024)
    expect(await page.lire("gros.md")).toBeNull()
  })

  it("montre la nouvelle version après un enregistrement, et dit quand le fichier disparaît", async () => {
    const conversation = await temporaire()
    const fichier = await ecrire(conversation, "plan.md", "avant")
    const page = panneau(conversation)
    expect(await page.lire("plan.md")).toBe("avant")
    await fs.writeFile(fichier, "après")
    await page.attendre((r) => r.texte === "après")
    await fs.rm(fichier)
    await page.attendre((r) => r.texte === null)
  })

  it("un fichier absent, puis créé, finit par s'afficher", async () => {
    const conversation = await temporaire()
    const page = panneau(conversation)
    expect(await page.lire("plan.md")).toBeNull()
    await ecrire(conversation, "plan.md", "arrivé")
    await page.attendre((r) => r.texte === "arrivé")
  })

  it("un seul guetteur par fichier, arrêté quand la page se ferme", async () => {
    const conversation = await temporaire()
    await ecrire(conversation, "plan.md", "texte")
    const page = panneau(conversation)
    await page.lire("plan.md")
    await page.lire("plan.md")
    await page.lire(path.join(conversation, "plan.md"))
    expect(guetteursDePlans(page.hote.cle)).toBe(1)
    fermerPlans(page.hote.cle)
    expect(guetteursDePlans(page.hote.cle)).toBe(0)
  })

  it("sans git, lit le plan rangé dans le dossier des plans de Kua, et rien à côté", async () => {
    const donnees = await temporaire()
    const plan = await ecrire(donnees, "kua/plans/1-plan.md", "# Sans git")
    const voisin = await ecrire(donnees, "kua/notes.md", "privé")
    const avant = process.env.XDG_DATA_HOME
    process.env.XDG_DATA_HOME = donnees
    try {
      const page = panneau(await temporaire())
      expect(await page.lire(plan)).toBe("# Sans git")
      expect(await page.lire(voisin)).toBeNull()
    } finally {
      if (avant === undefined) delete process.env.XDG_DATA_HOME
      else process.env.XDG_DATA_HOME = avant
    }
  })

  it("avant ma réponse, enregistre le plan resté modifié dans l'éditeur, et aucun autre fichier", async () => {
    const conversation = await temporaire()
    const plan = await ecrire(conversation, "plan.md", "ancien")
    const autre = await ecrire(conversation, "autre.md", "ancien")
    const page = panneau(conversation)
    await page.lire("plan.md")
    const document = (fsPath: string, isDirty: boolean) => ({
      uri: { fsPath },
      isDirty,
      save: async () => {
        await fs.writeFile(fsPath, "modifié")
        return true
      },
    })
    await enregistrerPlans(page.hote.cle, [document(plan, true), document(autre, true)])
    expect(await fs.readFile(plan, "utf8")).toBe("modifié")
    expect(await fs.readFile(autre, "utf8")).toBe("ancien")
    await fs.writeFile(plan, "propre")
    await enregistrerPlans(page.hote.cle, [document(plan, false)])
    expect(await fs.readFile(plan, "utf8")).toBe("propre")
  })

  it("laisse passer les autres messages, et ignore une demande mal formée", () => {
    const page = panneau()
    expect(routerPlan({ type: "openFile", filePath: "a.md" }, page.hote)).toBe(false)
    expect(routerPlan({ type: "kuaPlanSuivre", chemin: 3 }, page.hote)).toBe(false)
  })

  it("les textes de la carte, en français et en anglais, sans mot technique", () => {
    expect(texteKua("fr", "kua.plan.tout")).toBe("Tout afficher")
    expect(texteKua("fr", "kua.plan.replier")).toBe("Replier")
    expect(texteKua("fr", "kua.plan.modifier")).toBe("Modifier")
    expect(texteKua("fr", "kua.plan.absent")).toBe("Le plan ne peut pas s'afficher ici : ouvre-le avec le lien.")
    expect(texteKua("en", "kua.plan.tout")).toBe("Show all")
    expect(texteKua("en", "kua.plan.replier")).toBe("Collapse")
    expect(texteKua("en", "kua.plan.modifier")).toBe("Edit")
    expect(texteKua("en", "kua.plan.absent")).toBe("The plan can't be shown here: open it with the link.")
  })

  it("la carte : plan dessiné sans HTML brut, replié puis déplié, mis à jour, absent", async () => {
    await jouerCarte("carte-plan", [], {}, { modules: /context\/vscode$/, par: "doublure-vscode" })
  }, 30_000)
})
