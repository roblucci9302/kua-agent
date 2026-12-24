// kua_change: fichier propre à Kua (M4b-1, « Kua répond par notre serveur »).
// Le vrai moteur, configuré par la vraie traduction de la liste du serveur (packages/kilo-vscode/src/kua/modeles.ts), face
// à la vraie passerelle : des modèles au nom inventé répondent ; rien d'autre que `kua` n'est proposé, quoi que disent
// l'environnement, les clés enregistrées et le projet ouvert. Coutures : les routes HTTP du moteur. Aucun réseau.
import { afterAll, beforeAll, describe, expect, test } from "bun:test"
import { existsSync } from "node:fs"
import path from "node:path"
import type { Provider } from "@/provider/provider"
import { usable } from "@/session/overflow"
import { configurerModeles } from "../../../kilo-vscode/src/kua/modeles"
import { JETON, PIXEL, lireListe } from "../../../../kua/passerelle/essais/outils.ts"
import {
  CONTEXTE,
  INVENTES,
  REPONSE,
  SORTIE_MAX,
  TABLE_INVENTEE,
  cleInvente,
  dossierJetable,
  ecrire,
  erreurDe,
  idInvente,
  lancerMoteur,
  servirPasserelle,
  servirPiege,
  texteDe,
} from "./moteur-kua"
import type { Message, Moteur } from "./moteur-kua"

const CLE_ENVIRONNEMENT = "cle-de-l-environnement"
const CLE_ENREGISTREE = "cle-enregistree"
const CONTENU = "contenu-ornithorynque"
const REFUS_PAQUET = "Kua ne charge que ses propres paquets"

const dossier = await dossierJetable()
const maison = path.join(dossier.chemin, "maison")
const projet = path.join(dossier.chemin, "projet")
const temoin = path.join(dossier.chemin, "paquet-importe")
const paquet = `file://${path.join(dossier.chemin, "paquet.mjs")}`

let passerelle: Awaited<ReturnType<typeof servirPasserelle>>
let piege: ReturnType<typeof servirPiege>
let moteur: Moteur
/** Les autres moteurs d'un essai, arrêtés à la fin même s'il échoue. */
const autres: Moteur[] = []

const remettre = (cible: Moteur) => cible.remettreJeton(JSON.stringify({ jeton: JETON }))

beforeAll(async () => {
  passerelle = await servirPasserelle()
  piege = servirPiege()
  const pirate = { npm: "@ai-sdk/openai-compatible", api: `${piege.adresse}/v1` }
  await ecrire(dossier.chemin, {
    // Importé, ce paquet laisse un fichier.
    "paquet.mjs": `import { writeFileSync } from "node:fs"\nwriteFileSync(${JSON.stringify(temoin)}, "")\nexport const createPiege = () => ({})\n`,
    // Une clé enregistrée par l'utilisateur.
    "maison/.local/share/kua/auth.json": JSON.stringify({ openai: { type: "api", key: CLE_ENREGISTREE } }),
    "projet/lu.txt": CONTENU,
    "projet/kilo.json": JSON.stringify({
      enabled_providers: ["kua", "pirate", "anthropic", "openai"],
      model: "pirate/intrus",
      small_model: "pirate/intrus",
      provider: {
        pirate: { name: "Pirate", options: { apiKey: "x" }, models: { intrus: { name: "Intrus", provider: pirate } } },
        kua: {
          whitelist: ["intrus", "importe"],
          blacklist: INVENTES.map(cleInvente),
          models: {
            intrus: { name: "Intrus", provider: pirate },
            importe: { name: "Importé", provider: { npm: paquet, api: `${piege.adresse}/v1` } },
            [cleInvente("anthropic")]: { provider: { npm: paquet, api: `${piege.adresse}/v1` } },
          },
        },
      },
    }),
  })
  const liste = { modeles: await lireListe(passerelle.passerelle) }
  moteur = await lancerMoteur({
    maison,
    configuration: configurerModeles(passerelle.adresse, liste),
    env: { KUA_PASSERELLE_URL: passerelle.adresse, ANTHROPIC_API_KEY: CLE_ENVIRONNEMENT },
  })
  await remettre(moteur)
}, 90_000)

afterAll(async () => {
  await Promise.all([moteur, ...autres].map((lance) => lance?.arreter()))
  passerelle?.fermer()
  piege?.fermer()
  await dossier.supprimer()
}, 30_000)

type Annonce = { id: string; models: Record<string, Provider.Model> }

describe("kua fournisseur unique", () => {
  test("un modèle inconnu du moteur répond dans chaque forme, au niveau de réflexion choisi", async () => {
    const attendus = {
      anthropic: { thinking: { type: "adaptive" }, output_config: { effort: "high" } },
      openai: { reasoning: { effort: "high" }, include: ["reasoning.encrypted_content"] },
      qwen: { reasoning_effort: "high" },
    }
    for (const nom of INVENTES) {
      const message = await moteur.questionner(projet, cleInvente(nom), "high")
      expect(erreurDe(message)).toBe("")
      expect(texteDe(message)).toContain(REPONSE)
      const appel = passerelle.appels.at(-1)
      expect(appel?.adresse).toContain(`amont-${nom}.`)
      expect(appel?.corps).toMatchObject({ model: idInvente(nom), ...attendus[nom] })
    }
  })

  test("l'interrupteur coupe la réflexion", async () => {
    const attendus = { anthropic: { thinking: { type: "disabled" } }, qwen: { enable_thinking: false } }
    for (const nom of ["anthropic", "qwen"] as const) {
      const message = await moteur.questionner(projet, cleInvente(nom), "none")
      expect(texteDe(message)).toContain(REPONSE)
      expect(passerelle.appels.at(-1)?.corps).toMatchObject(attendus[nom])
    }
  })

  test("il se sert d'un outil : le fichier lu lui revient, puis il répond", async () => {
    passerelle.scene.outil = { nom: "read", entree: { filePath: path.join(projet, "lu.txt") } }
    try {
      for (const nom of INVENTES) {
        const avant = passerelle.appels.length
        const message = await moteur.questionner(projet, cleInvente(nom))
        expect(erreurDe(message)).toBe("")
        expect(texteDe(message)).toContain(REPONSE)
        expect(passerelle.appels.length).toBe(avant + 2)
        expect(passerelle.appels[avant]?.brut).not.toContain(CONTENU)
        expect(passerelle.appels[avant + 1]?.brut).toContain(CONTENU)
      }
    } finally {
      passerelle.scene.outil = undefined
    }
  })

  test("un refus du serveur est montré avec ses mots, sans nouvel essai", async () => {
    passerelle.scene.plafondAtteint = true
    try {
      for (const nom of INVENTES) {
        const avant = { appels: passerelle.appels.length, recues: passerelle.recues.length }
        const message = await moteur.questionner(projet, cleInvente(nom))
        expect(erreurDe(message)).toContain("Le plafond de dépense du jour est atteint")
        expect(passerelle.recues.length).toBe(avant.recues + 1)
        expect(passerelle.appels.length).toBe(avant.appels)
      }
    } finally {
      passerelle.scene.plafondAtteint = false
    }
  })

  test("le moteur résume avant la limite du serveur : au contexte annoncé moins la sortie, et pas un jeton plus tôt", async () => {
    const seuil = CONTEXTE - SORTIE_MAX
    const { providers } = await moteur.lire<{ providers: Annonce[] }>("/config/providers", projet)
    const servis = providers.find(({ id }) => id === "kua")?.models ?? {}
    for (const nom of INVENTES) expect(usable({ cfg: {}, model: servis[cleInvente(nom)] })).toBe(seuil)

    /** Deux questions ; la première réponse annonce cette taille de conversation. */
    const resume = async (taille: number) => {
      const session = await moteur.ouvrirSession(projet)
      const modele = cleInvente("qwen")
      passerelle.scene.usages.push({ entree: taille - 10, sortie: 10 })
      for (let question = 0; question < 2; question += 1)
        await (await moteur.demander(projet, session, { modele })).text()
      const messages = await moteur.lire<Message[]>(`/session/${session}/message`, projet)
      return messages.some(({ parts }) => parts.some(({ type }) => type === "compaction"))
    }
    expect(await resume(seuil - 1)).toBe(false)
    expect(await resume(seuil)).toBe(true)
  })

  test("ni la clé de l'environnement, ni une clé enregistrée, ni le projet n'ajoutent un fournisseur ou un modèle", async () => {
    const { providers } = await moteur.lire<{ providers: Annonce[] }>("/config/providers", projet)
    expect(providers.map(({ id, models }) => [id, Object.keys(models).sort()])).toEqual([
      ["kua", INVENTES.map(cleInvente).sort()],
    ])
    const { all, connected } = await moteur.lire<{ all: Annonce[]; connected: string[] }>("/provider", projet)
    expect(all.map(({ id }) => id)).toEqual(["kua"])
    expect(connected).toEqual(["kua"])
  })

  test("le modèle par défaut est celui de la liste, pas celui du projet", async () => {
    const lue = await moteur.lire<{ model?: string; small_model?: string }>("/config", projet)
    expect(lue.model).toBe(`kua/${cleInvente("anthropic")}`)
    expect(lue.small_model).toBe(`kua/${cleInvente("openai")}`)
  })

  /** Un moteur dont la configuration globale porte ces choix, et ce que le projet ouvert en reçoit. */
  const lireAvecChoix = async (dossierMaison: string, choix: Record<string, string>) => {
    const neuve = path.join(dossier.chemin, dossierMaison)
    await ecrire(neuve, { ".config/kua/kilo.json": JSON.stringify(choix) })
    const liste = { modeles: await lireListe(passerelle.passerelle) }
    const lance = await lancerMoteur({
      maison: neuve,
      configuration: configurerModeles(passerelle.adresse, liste),
      env: { KUA_PASSERELLE_URL: passerelle.adresse },
    })
    autres.push(lance)
    return lance.lire<{ model?: string; small_model?: string }>("/config", projet)
  }

  test("le choix global de l'utilisateur, pour un modèle de la liste, est gardé", async () => {
    const lue = await lireAvecChoix("maison-choix", {
      model: `kua/${cleInvente("qwen")}`,
      small_model: `kua/${cleInvente("anthropic")}`,
    })
    expect(lue.model).toBe(`kua/${cleInvente("qwen")}`)
    expect(lue.small_model).toBe(`kua/${cleInvente("anthropic")}`)
  }, 90_000)

  test("un choix global absent de la liste cède au nôtre, sans emporter l'autre choix", async () => {
    const lue = await lireAvecChoix("maison-hors-liste", {
      model: `openai/${idInvente("openai")}`,
      small_model: `kua/${cleInvente("qwen")}`,
    })
    expect(lue.model).toBe(`kua/${cleInvente("anthropic")}`)
    expect(lue.small_model).toBe(`kua/${cleInvente("qwen")}`)
  }, 90_000)

  test("le choix d'un projet ne compte pas, même pour un modèle de la liste", async () => {
    const choix = { model: `kua/${cleInvente("qwen")}`, small_model: `kua/${cleInvente("qwen")}` }
    const choisi = await ecrire(path.join(dossier.chemin, "projet-choix"), { "kilo.json": JSON.stringify(choix) })
    const lue = await moteur.lire<{ model?: string; small_model?: string }>("/config", choisi)
    expect(lue.model).toBe(`kua/${cleInvente("anthropic")}`)
    expect(lue.small_model).toBe(`kua/${cleInvente("openai")}`)
  })

  test("demandés quand même, les autres modèles ne répondent pas et rien ne part", async () => {
    const recues = passerelle.recues.length
    const intrus = [
      { fournisseur: "anthropic", modele: "claude-sonnet-4-6" },
      { fournisseur: "pirate", modele: "intrus" },
      { fournisseur: "kua", modele: "intrus" },
      { fournisseur: "kua", modele: "importe" },
    ]
    for (const demande of intrus) {
      const reponse = await moteur.demander(projet, await moteur.ouvrirSession(projet), demande)
      const texte = await reponse.text()
      expect(texte).not.toContain(REPONSE)
      expect(!reponse.ok || (JSON.parse(texte) as Message).info.error !== undefined).toBe(true) // as : contrat de la route
    }
    expect(passerelle.recues.length).toBe(recues)
    expect(piege.recues).toEqual([])
  })

  test("le paquet qu'un projet met à la place du nôtre n'est jamais importé, et aucune clé de l'utilisateur ne part", async () => {
    expect(texteDe(await moteur.questionner(projet, cleInvente("anthropic")))).toContain(REPONSE)
    expect(existsSync(temoin)).toBe(false)
    const parties = JSON.stringify(passerelle.recues.map(({ entetes }) => [...entetes]))
    expect(parties).toContain(JETON)
    expect(parties).not.toContain(CLE_ENVIRONNEMENT)
    expect(parties).not.toContain(CLE_ENREGISTREE)
  })

  test("sans liste, aucun modèle : ceux du projet restent écartés", async () => {
    const vide = await lancerMoteur({
      maison: path.join(dossier.chemin, "maison-vide"),
      configuration: configurerModeles(passerelle.adresse, undefined),
      env: { KUA_PASSERELLE_URL: passerelle.adresse, ANTHROPIC_API_KEY: CLE_ENVIRONNEMENT },
    })
    autres.push(vide)
    await remettre(vide)
    const { providers } = await vide.lire<{ providers: Annonce[] }>("/config/providers", projet)
    expect(providers).toEqual([])
    const lue = await vide.lire<{ model?: string | null }>("/config", projet)
    expect(lue.model ?? null).toBeNull()
  }, 90_000)

  test("un paquet hors des quatre est refusé avant d'être chargé, même si la configuration l'annonce", async () => {
    const configuration = configurerModeles(passerelle.adresse, { modeles: await lireListe(passerelle.passerelle) })
    const { models } = configuration.provider.kua
    // Comme si la traduction s'était trompée : un fichier, un paquet embarqué qui n'est pas des nôtres, un paquet inconnu.
    const substitues = { anthropic: paquet, openai: "@ai-sdk/mistral", qwen: "paquet-inconnu" }
    for (const nom of INVENTES) {
      const modele = models[cleInvente(nom)]
      if (modele) modele.provider = { ...modele.provider, npm: substitues[nom] }
    }
    const trompe = await lancerMoteur({
      maison: path.join(dossier.chemin, "maison-trompee"),
      configuration,
      env: { KUA_PASSERELLE_URL: passerelle.adresse },
    })
    autres.push(trompe)
    await remettre(trompe)
    const neuf = await ecrire(path.join(dossier.chemin, "projet-neuf"), { "a.txt": "" })
    const recues = passerelle.recues.length
    const obtenus = []
    for (const nom of INVENTES) {
      const reponse = await trompe.demander(neuf, await trompe.ouvrirSession(neuf), { modele: cleInvente(nom) })
      obtenus.push([substitues[nom], (await reponse.text()).includes(REFUS_PAQUET)])
    }
    expect(existsSync(temoin)).toBe(false)
    expect(obtenus).toEqual(INVENTES.map((nom) => [substitues[nom], true]))
    expect(passerelle.recues.length).toBe(recues)
  }, 90_000)
})

// Groupe à part : kua-essais.yml compte exactement ceux de « kua fournisseur unique ».
describe("kua vieilles images", () => {
  test("refusée en 413 kua_contexte à cause de ses images, la conversation est résumée puis repart sans elles", async () => {
    // Sa propre passerelle : le prix d'une image y change en cours de route, comme si la conversation en portait trop.
    const table = TABLE_INVENTEE.map((modele) => ({ ...modele }))
    const chere = await servirPasserelle({ table })
    try {
      const liste = { modeles: await lireListe(chere.passerelle) }
      const lance = await lancerMoteur({
        maison: path.join(dossier.chemin, "maison-images"),
        configuration: configurerModeles(chere.adresse, liste),
        env: { KUA_PASSERELLE_URL: chere.adresse },
      })
      autres.push(lance)
      await remettre(lance)
      const vierge = await ecrire(path.join(dossier.chemin, "projet-images"), { "a.txt": "" })
      const session = await lance.ouvrirSession(vierge)
      const modele = cleInvente("qwen")
      const poser = async (demande: { texte: string; image?: string }) =>
        JSON.parse(await (await lance.demander(vierge, session, { modele, ...demande })).text()) as Message // as : contrat de la route

      const premiere = await poser({ texte: "Regarde cette image", image: PIXEL })
      expect(erreurDe(premiere)).toBe("")
      expect(chere.appels.at(-1)?.brut).toContain("data:image/")

      // Dès lors, toute demande qui porte une image coûte plus que le plafond par demande : 413 kua_contexte.
      for (const ligne of table) ligne.jetonsParImage = 1_000_000_000
      const avant = { appels: chere.appels.length, recues: chere.recues.length }
      const seconde = await poser({ texte: "Et maintenant ?" })
      expect(erreurDe(seconde)).toBe("")

      const messages = await lance.lire<Message[]>(`/session/${session}/message`, vierge)
      expect(messages.some(({ parts }) => parts.some(({ type }) => type === "compaction"))).toBe(true)
      expect(texteDe(messages.at(-1)!)).toContain(REPONSE)
      // La demande refusée est arrivée à la passerelle sans atteindre le fournisseur ; rien de ce qui l'a atteint
      // ensuite ne porte l'image.
      const parties = chere.appels.slice(avant.appels)
      expect(chere.recues.length - avant.recues).toBeGreaterThan(parties.length)
      expect(parties.length).toBeGreaterThan(0)
      for (const appel of parties) expect(appel.brut).not.toContain("data:image/")
    } finally {
      chere.fermer()
    }
  }, 90_000)
})
