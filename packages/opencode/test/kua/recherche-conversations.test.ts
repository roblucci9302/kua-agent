// kua_change: `POST /kua/recherche-conversations` (src/kua/recherche-conversations-route.ts) : le vrai moteur, des messages
// écrits sans appel de modèle. Aucun réseau.
import { Database } from "bun:sqlite"
import { afterAll, beforeAll, describe, expect, test } from "bun:test"
import { readdir } from "node:fs/promises"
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

type Rangee = Record<string, string | number | null>

/** Recopie dans la base du moteur la conversation `modele` et son message ; rend celle qui porte le mot rare. */
async function remplir(maison: string, modele: string) {
  const fichiers = await readdir(maison, { recursive: true })
  const fichier = fichiers.find((nom) => nom.endsWith(".db"))
  if (!fichier) throw new Error("base du moteur introuvable")
  const base = new Database(path.join(maison, fichier))
  base.run("PRAGMA busy_timeout = 10000")
  const lire = (table: string, colonne: string) =>
    base.query(`SELECT * FROM ${table} WHERE ${colonne} = ?`).get(modele) as Rangee // as : une rangée de la table
  const inserer = (table: string, rangee: Rangee) => {
    const colonnes = Object.keys(rangee)
    base
      .query(`INSERT INTO ${table} (${colonnes.join(",")}) VALUES (${colonnes.map(() => "?").join(",")})`)
      .run(...Object.values(rangee))
  }
  const session = lire("session", "id")
  const message = lire("message", "session_id")
  const part = lire("part", "session_id")
  const phrase = "La préparation du déploiement a été vérifiée près de la fenêtre, à côté du théâtre. ".repeat(3)
  base.transaction(() => {
    for (let rang = 0; rang < 1_500; rang++) {
      const id = `ses_vitesse${String(rang).padStart(5, "0")}`
      inserer("session", { ...session, id })
      for (let passage = 0; passage < 20; passage++) {
        const suite = `vitesse${String(rang * 20 + passage).padStart(6, "0")}`
        const texte = rang === 700 && passage === 10 ? `${phrase} ornithogale` : phrase
        inserer("message", { ...message, id: `msg_${suite}`, session_id: id })
        const data = JSON.stringify({ type: "text", text: texte })
        inserer("part", { ...part, id: `prt_${suite}`, message_id: `msg_${suite}`, session_id: id, data })
      }
    }
  })()
  base.close()
  return "ses_vitesse00700"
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

  test("majuscules et accents ne comptent pas, dans un sens comme dans l'autre", async () => {
    const id = await ouvrir(projet, "Autre titre", ["Le DÉPLOIEMENT du Kangourou"])
    const nu = await ouvrir(projet, "Sans accent", ["la verification du wombat"])
    expect(ids(await chercher("déploiement"))).toEqual([id])
    expect(ids(await chercher("deploiement"))).toEqual([id])
    expect(ids(await chercher("vérification"))).toEqual([nu])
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
    // Des accents écrits en deux signes avant le mot : la coupe reste centrée sur lui dans le texte d'origine.
    const decompose = `${"e\u0301".repeat(300)} CIBLE\u0301E ${"a".repeat(300)}`
    expect(couper(decompose, "ciblee")).toContain("CIBLE\u0301E")
  })

  test("une conversation trouvée par son seul titre est rendue, sans extrait", async () => {
    const id = await ouvrir(projet, "La zibeline", [])
    expect((await chercher("zibeline")).resultats).toEqual([{ id, titre: "La zibeline", extrait: "" }])
  })

  // En dernier : il remplit la base.
  test("1 500 conversations de 20 passages : un mot rare en moins de 1 500 ms", async () => {
    const modele = await ouvrir(projet, "Modèle", ["passage"])
    const rare = await remplir(path.join(dossier.chemin, "maison"), modele)
    const depart = performance.now()
    const rendu = await chercher("ornithogale")
    const duree = Math.round(performance.now() - depart)
    console.log(`Recherche dans 30 000 passages : ${duree} ms`)
    expect(ids(rendu)).toEqual([rare])
    expect(duree).toBeLessThan(1_500)
  }, 60_000)
})
