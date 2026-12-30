// kua_change: `POST /kua/recherche-conversations` (src/kua/recherche-conversations-route.ts) : le vrai moteur, des messages
// écrits sans appel de modèle. Aucun réseau.
import { afterAll, beforeAll, describe, expect, test } from "bun:test"
import path from "node:path"
import { couper } from "@/kua/recherche-conversations-route"
import { configurerModeles } from "../../../kilo-vscode/src/kua/modeles"
import { lireListe } from "../../../../kua/passerelle/essais/outils.ts"
import { cleInvente, dossierJetable, ecrire, lancerMoteur, servirPasserelle } from "./moteur-kua"
import type { Moteur } from "./moteur-kua"

type Trouve = { id: string; titre: string; extrait: string }
type Rendu = { resultats: Trouve[]; partiel?: boolean }

const dossier = await dossierJetable()
const projet = path.join(dossier.chemin, "projet")
const autre = path.join(dossier.chemin, "autre")
const sous = path.join(projet, "sous")
let passerelle: Awaited<ReturnType<typeof servirPasserelle>>
let moteur: Moteur

async function ouvrir(dans: string, titre: string, textes: string[], parent?: string) {
  const creee = await moteur.appeler("/session", {
    projet: dans,
    methode: "POST",
    corps: JSON.stringify({ title: titre, ...(parent ? { parentID: parent } : {}) }),
  })
  const { id } = (await creee.json()) as { id: string } // as : contrat de la route
  for (const texte of textes) {
    const ecrit = await moteur.appeler(`/session/${id}/message`, {
      projet: dans,
      methode: "POST",
      corps: JSON.stringify({
        noReply: true,
        model: { providerID: "kua", modelID: cleInvente("qwen") },
        parts: [{ type: "text", text: texte }],
      }),
    })
    if (!ecrit.ok) throw new Error(`Message refusé : ${ecrit.status} ${await ecrit.text()}`)
  }
  return id
}

const demander = (corps: string, entetes?: Record<string, string>) =>
  moteur.appeler("/kua/recherche-conversations", { projet, methode: "POST", corps, entetes })

async function chercher(requete: string) {
  const reponse = await demander(JSON.stringify({ requete }))
  expect(reponse.status).toBe(200)
  return (await reponse.json()) as Rendu // as : contrat de la route, vérifié par les essais
}

const ids = (rendu: Rendu) => rendu.resultats.map((trouve) => trouve.id)

beforeAll(async () => {
  passerelle = await servirPasserelle()
  await ecrire(dossier.chemin, { "projet/a.txt": "a", "projet/sous/b.txt": "b", "autre/c.txt": "c" })
  moteur = await lancerMoteur({
    maison: path.join(dossier.chemin, "maison"),
    configuration: configurerModeles(passerelle.adresse, { modeles: await lireListe(passerelle.passerelle) }),
    env: { KUA_PASSERELLE_URL: passerelle.adresse },
  })
}, 90_000)

afterAll(async () => {
  await moteur?.arreter()
  passerelle?.fermer()
  await dossier.supprimer()
}, 30_000)

describe("kua historique contenu : moteur", () => {
  test("un mot écrit seulement dans le contenu retrouve la conversation, avec un extrait court autour de lui", async () => {
    const avant = "remplissage ".repeat(60)
    const id = await ouvrir(projet, "Titre neutre", [`${avant}ornithorynque ${avant}`])
    const rendu = await chercher("ornithorynque")
    expect(ids(rendu)).toEqual([id])
    expect(rendu.resultats[0]?.titre).toBe("Titre neutre")
    expect(rendu.resultats[0]?.extrait).toContain("ornithorynque")
    expect(rendu.resultats[0]?.extrait.length).toBeLessThanOrEqual(160)
    expect(rendu.partiel).toBeUndefined()
  })

  test("majuscules et accents : la casse ne compte pas, les accents se tapent", async () => {
    const id = await ouvrir(projet, "Autre titre", ["Le DÉPLOIEMENT du Kangourou"])
    expect(ids(await chercher("déploiement"))).toEqual([id])
    expect(ids(await chercher("KANGOUROU"))).toEqual([id])
  })

  test("plusieurs mots, dans n'importe quel ordre ; à défaut de tous, une réponse dite partielle", async () => {
    const id = await ouvrir(projet, "Encore un titre", ["la girafe traverse le marais"])
    expect(ids(await chercher("marais girafe"))).toEqual([id])
    const rendu = await chercher("girafe introuvablexyz")
    expect(ids(rendu)).toEqual([id])
    expect(rendu.partiel).toBe(true)
  })

  test("ni un autre projet, ni un sous-dossier, ni la conversation d'un sous-agent", async () => {
    const ici = await ouvrir(projet, "Ici", ["mot commun tamanoir"])
    await ouvrir(autre, "Ailleurs", ["mot commun tamanoir"])
    await ouvrir(sous, "Dessous", ["mot commun tamanoir"])
    await ouvrir(projet, "Sous-agent", ["mot commun tamanoir"], ici)
    expect(ids(await chercher("tamanoir"))).toEqual([ici])
  })

  test("sans le mot de passe du moteur : 401", async () => {
    const reponse = await demander(JSON.stringify({ requete: "tamanoir" }), { authorization: "" })
    expect(reponse.status).toBe(401)
  })

  test("un corps mal formé, vide ou trop long est refusé", async () => {
    const corps = [
      "pas du JSON",
      JSON.stringify({}),
      JSON.stringify({ requete: "   " }),
      JSON.stringify({ requete: "a".repeat(257) }),
      JSON.stringify({ requete: "a b c d e f g h i j k l m" }),
      JSON.stringify({ requete: "tamanoir", dossier: autre }),
    ]
    const statuts = []
    for (const envoye of corps) statuts.push((await demander(envoye)).status)
    expect(statuts).toEqual(corps.map(() => 400))
  })

  test("une conversation supprimée ne revient plus", async () => {
    const id = await ouvrir(projet, "À supprimer", ["le pangolin dort"])
    expect(ids(await chercher("pangolin"))).toEqual([id])
    expect((await moteur.appeler(`/session/${id}`, { projet, methode: "DELETE" })).ok).toBe(true)
    expect(ids(await chercher("pangolin"))).toEqual([])
  })

  test("l'extrait tient en 160 signes, sur une ligne, autour du mot, sans couper un signe en deux", () => {
    const long = `${"a".repeat(300)}\n\nCIBLE ${"😀".repeat(300)}`
    const extrait = couper(long, "cible")
    expect(extrait.length).toBeLessThanOrEqual(160)
    expect(extrait).toContain("CIBLE")
    expect(extrait).not.toContain("\n")
    expect(extrait).not.toMatch(/\p{Surrogate}/u)
    expect(couper("  court \n texte ", "texte")).toBe("court texte")
  })
})
