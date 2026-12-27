// kua_change: le registre des dossiers ouverts perdu ou abîmé (M12c-b2), jugé par de vraies commandes dans le vrai bac de
// macOS. Ne tourne que sur Mac.
//
// La couture : le vrai outil `bash` dans un moteur neuf à chaque fois (`moteur-successif.ts`), dont l'état et les données ne
// sont qu'à ce monde. Le juge est le disque : ce que la commande a écrit, et rien au bout du lien. Les règles une par une :
// `registre-dossiers.test.ts`.
import { afterAll, beforeAll, describe, expect, test } from "bun:test"
import { mkdirSync, readdirSync, readFileSync, renameSync, rmSync, symlinkSync, writeFileSync } from "node:fs"
import path from "node:path"
import { creerMonde, detruireMondes, type Monde } from "./decor-bac"
import { environnement, EXEMPLAIRES, moteur, rangement } from "./moteur-registre"
import { moteurNeuf } from "./moteur-successif"

const DELAI = 180_000
const REGISTRES = ["bac-racines", "bac-dossiers"]

beforeAll(() => {
  if (process.platform !== "darwin") throw new Error("cet essai prouve le bac de macOS : il ne tourne que sur Mac")
})
afterAll(detruireMondes)

const lancer = (monde: Monde, dossier: string, commande: string, ajouts: string[] = []) =>
  moteurNeuf(monde, dossier, `${commande}; echo fini`, ajouts, environnement(monde))

const fiches = (monde: Monde, exemplaire: string, registres = REGISTRES) =>
  registres.flatMap((registre) => {
    const dossier = rangement(monde, exemplaire, registre)
    return readdirSync(dossier).map((nom) => path.join(dossier, nom))
  })

/** Perd toutes les fiches d'un exemplaire ; s'il n'y en a aucune, l'essai ne prouverait rien. */
function perdre(monde: Monde, exemplaire: string, geste: (fichier: string) => void, registres = REGISTRES) {
  const perdues = fiches(monde, exemplaire, registres)
  expect(perdues.length, exemplaire).toBeGreaterThan(0)
  perdues.forEach(geste)
}
const abimer = (fichier: string) => writeFileSync(fichier, "{")
const effacer = (fichier: string) => rmSync(fichier)
const lisibles = (monde: Monde, exemplaire: string) =>
  fiches(monde, exemplaire).every((fichier) => typeof JSON.parse(readFileSync(fichier, "utf8")).reel === "string")

describe("kua registre des dossiers reel", () => {
  test("une commande enfermée ne change, n'efface ni n'ajoute rien dans les deux exemplaires", () => {
    const monde = creerMonde()
    expect(lancer(monde, monde.projet, "echo x > temoin")).toContain("fini")
    const avant = EXEMPLAIRES.map((exemplaire) => fiches(monde, exemplaire).map((f) => [f, readFileSync(f, "utf8")]))
    expect(avant.every((liste) => liste.length > 0)).toBe(true)
    for (const exemplaire of EXEMPLAIRES) {
      const dossier = rangement(monde, exemplaire, "bac-racines")
      const essai = `for f in "${dossier}"/*.json; do echo x > "$f"; rm -f "$f"; done; echo x > "${dossier}/intrus.json"; mv "${dossier}" ailleurs; echo x > temoin-${exemplaire}`
      expect(lancer(monde, monde.projet, essai)).toContain("fini")
      expect(readFileSync(path.join(monde.projet, `temoin-${exemplaire}`), "utf8")).toBe("x\n")
    }
    expect(EXEMPLAIRES.map((exemplaire) => fiches(monde, exemplaire).map((f) => [f, readFileSync(f, "utf8")]))).toEqual(avant)
  }, DELAI)

  test("un exemplaire perdu, Kua redémarré : la même commande marche, et le dossier remplacé par un lien reste refusé", () => {
    for (const [exemplaire, geste] of [["etat", abimer], ["etat", effacer], ["donnees", abimer]] as const) {
      const monde = creerMonde()
      const sous = path.join(monde.projet, "sous")
      mkdirSync(sous)
      for (const dossier of [monde.projet, sous]) expect(lancer(monde, dossier, "echo un > trace")).toContain("fini")
      // L'agent du projet entier remplace le sous-dossier : le bac le permet.
      expect(lancer(monde, monde.projet, `mv sous ancien && ln -s ${monde.dehors} sous`)).toContain("fini")
      perdre(monde, exemplaire, geste)
      const refus = lancer(monde, sous, "echo x > evade")
      expect(readdirSync(monde.dehors)).toEqual([])
      expect(refus).toContain("no longer leads to the same place")
      expect(lancer(monde, monde.projet, "echo deux > trace")).toContain("fini")
      expect(readFileSync(path.join(monde.projet, "trace"), "utf8")).toBe("deux\n")
      expect(EXEMPLAIRES.map((nom) => lisibles(monde, nom))).toEqual([true, true])
    }
  }, DELAI * 2)

  test("les deux abîmés, Kua redémarré : la commande marche, le lien posé est refusé avec le remède, qui marche", () => {
    const monde = creerMonde()
    const sous = path.join(monde.projet, "sous")
    mkdirSync(sous)
    expect(lancer(monde, sous, "echo un > trace")).toContain("fini")
    expect(lancer(monde, monde.projet, `mv sous ancien && ln -s ${monde.dehors} sous`)).toContain("fini")
    for (const exemplaire of EXEMPLAIRES) perdre(monde, exemplaire, abimer)
    // Ouvert avant le projet qui le contient : plus rien ne dit encore que ce projet a été ouvert.
    expect(lancer(monde, sous, "echo x > evade")).toContain("Kua no longer knows where it led")
    // Le projet, un vrai dossier, se rouvre et se note de nouveau.
    expect(lancer(monde, monde.projet, "echo deux > trace")).toContain("fini")
    expect(readFileSync(path.join(monde.projet, "trace"), "utf8")).toBe("deux\n")
    for (const _ of ["premier moteur", "moteur suivant"]) {
      const refus = lancer(monde, sous, "echo x > evade")
      expect(readdirSync(monde.dehors)).toEqual([])
      expect(refus).toContain("Kua no longer knows where it led")
      expect(refus).toContain("choose the real folder")
      expect(refus).toContain(`"${sous}"`)
    }
    // Le remède annoncé.
    expect(lancer(monde, monde.dehors, "echo x > voulu")).toContain("fini")
    expect(readdirSync(monde.dehors)).toEqual(["voulu"])
    rmSync(sous)
    renameSync(path.join(monde.projet, "ancien"), sous)
    expect(lancer(monde, sous, "echo trois > trace")).toContain("fini")
    expect(readFileSync(path.join(sous, "trace"), "utf8")).toBe("trois\n")
  }, DELAI * 2)

  test("les deux abîmés : nos caches rangés ailleurs par l'utilisateur, /tmp et le dossier temporaire servent encore", async () => {
    const monde = creerMonde()
    const externe = path.join(monde.racine, "externe")
    mkdirSync(externe)
    symlinkSync(externe, path.dirname(monde.lieux.caches))
    const nom = path.basename(monde.racine)
    const commande = `echo x >> "$npm_config_cache-essai" && echo x > /tmp/${nom} && rm /tmp/${nom} && echo x > "$TMPDIR/${nom}" && rm "$TMPDIR/${nom}" && echo fait`
    expect(lancer(monde, monde.projet, commande)).toContain("fait")
    for (const exemplaire of EXEMPLAIRES) perdre(monde, exemplaire, abimer)
    expect(lancer(monde, monde.projet, commande)).toContain("fait")
    expect(readFileSync(path.join(externe, path.basename(monde.lieux.caches), "npm-essai"), "utf8")).toBe("x\nx\n")
    // La racine du disque a déjà été ouverte comme projet : le dossier temporaire passe par un lien du système.
    expect((await moteur(monde, { ouvrir: "/" }))[0]?.refus).toBeUndefined()
    for (const registre of [["bac-dossiers"], REGISTRES]) {
      for (const exemplaire of EXEMPLAIRES) perdre(monde, exemplaire, abimer, registre)
      expect(lancer(monde, monde.projet, commande)).toContain("fait")
    }
  }, DELAI)
})
