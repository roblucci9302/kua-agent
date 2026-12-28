// Couture : la passerelle, vue de l'extérieur (une requête HTTP entre, une réponse sort) ; faux amont injecté.
import { describe, expect, test } from "bun:test"
import { lireConfiguration } from "../config.ts"
import { TABLE } from "../prix.ts"
import {
  CHEMINS,
  FOURNISSEURS,
  JETON,
  JETON_REVOQUE,
  amontNormal,
  cleServeur,
  creerBanc,
  demande,
  empreinteDe,
  enteteJeton,
  recu,
} from "./outils.ts"

async function attendreRefusSession(reponse: Response) {
  expect(reponse.status).toBe(401)
  expect(reponse.headers.get("x-kua-erreur")).toBe("kua_session")
}

describe("passerelle acces", () => {
  test("sans jeton, jeton inconnu ou révoqué : 401 kua_session, l'amont ne reçoit rien", async () => {
    for (const fournisseur of FOURNISSEURS) {
      const { passerelle, appels } = await creerBanc(amontNormal(fournisseur))
      for (const jeton of [null, "", "jeton-inconnu", JETON_REVOQUE])
        await attendreRefusSession(await passerelle(demande(fournisseur, { jeton })))
      expect(appels.length).toBe(0)
    }
  })

  test("le jeton n'est lu que dans l'en-tête du SDK : ni dans l'adresse, ni dans un autre en-tête", async () => {
    const { passerelle, appels } = await creerBanc(amontNormal("google"))
    const dansAdresse = `${CHEMINS.google}&key=${JETON}`
    await attendreRefusSession(await passerelle(demande("google", { jeton: null, chemin: dansAdresse })))
    const croise = { jeton: null, entetes: enteteJeton("anthropic", JETON) }
    await attendreRefusSession(await passerelle(demande("google", croise)))
    await attendreRefusSession(await passerelle(demande("openai", croise)))
    await attendreRefusSession(await passerelle(demande("openai", { jeton: null, entetes: { authorization: JETON } })))
    expect(appels.length).toBe(0)
  })

  test("un jeton accompagné d'une clé dans l'adresse est refusé sans appel", async () => {
    const { passerelle, appels } = await creerBanc(amontNormal("google"))
    const reponse = await passerelle(demande("google", { chemin: `${CHEMINS.google}&key=autre` }))
    expect(reponse.status).toBe(400)
    expect(reponse.headers.get("x-kua-erreur")).toBe("kua_route")
    expect(appels.length).toBe(0)
  })

  test("le magasin est interrogé par l'empreinte SHA-256, jamais par le jeton", async () => {
    const demandes: string[] = []
    const { passerelle } = await creerBanc(amontNormal("openai"), {
      magasin: (magasin) => ({
        ...magasin,
        compteDuJeton: (empreinte) => {
          demandes.push(empreinte)
          return magasin.compteDuJeton(empreinte)
        },
      }),
    })
    await (await passerelle(demande("openai"))).text()
    expect(demandes).toEqual([await empreinteDe(JETON)])
  })

  test("jeton valide : l'amont reçoit la clé du serveur, à l'adresse et dans l'en-tête du fournisseur", async () => {
    const adresses = {
      anthropic: "https://amont-anthropic.invalid/base/messages",
      openai: "https://amont-openai.invalid/base/responses",
      google: "https://amont-google.invalid/base/models/fort-google:streamGenerateContent?alt=sse",
      deepseek: "https://amont-deepseek.invalid/base/chat/completions",
      qwen: "https://amont-qwen.invalid/base/chat/completions",
      openrouter: "https://amont-openrouter.invalid/base/chat/completions",
    }
    for (const fournisseur of FOURNISSEURS) {
      const { passerelle, appels } = await creerBanc(amontNormal(fournisseur))
      const reponse = await passerelle(demande(fournisseur))
      expect(reponse.status).toBe(200)
      await reponse.text()
      expect(appels.length).toBe(1)
      expect(recu(appels).adresse).toBe(adresses[fournisseur])
      for (const [nom, valeur] of Object.entries(enteteJeton(fournisseur, cleServeur(fournisseur))))
        expect(recu(appels).entetes.get(nom)).toBe(valeur)
    }
  })

  test("seuls les en-têtes permis partent vers l'amont ; les options bêta sont triées", async () => {
    const { passerelle, appels } = await creerBanc(amontNormal("anthropic"))
    const entetes = {
      cookie: "a=b",
      "user-agent": "Kilo-Code/1",
      "x-session-id": "ses_1",
      "openai-organization": "org",
      "x-forwarded-for": "192.0.2.1",
      authorization: "Bearer autre",
      "anthropic-beta":
        "interleaved-thinking-2025-05-14, fast-mode-2026-02-01,thinking-binding-controls-2026-08-01,files-api-2025-04-14",
    }
    await (await passerelle(demande("anthropic", { entetes }))).text()
    const recus = [...recu(appels).entetes.keys()].sort()
    expect(recus).toEqual([
      "accept-encoding",
      "anthropic-beta",
      "anthropic-version",
      "content-type",
      "user-agent",
      "x-api-key",
    ])
    expect(recu(appels).entetes.get("anthropic-beta")).toBe(
      "interleaved-thinking-2025-05-14,thinking-binding-controls-2026-08-01",
    )
    expect(recu(appels).entetes.get("user-agent")).toBe("kua-passerelle")
  })

  test("la liste des modèles demande un jeton et rend la table", async () => {
    const { passerelle } = await creerBanc(amontNormal("openai"), { table: TABLE })
    const chemin = "/v1/modeles"
    await attendreRefusSession(await passerelle(demande("openai", { methode: "GET", chemin, jeton: null })))
    const reponse = await passerelle(demande("openai", { methode: "GET", chemin }))
    expect(reponse.status).toBe(200)
    const { modeles } = (await reponse.json()) as { modeles: { modele: string }[] }
    expect(modeles.length).toBeGreaterThan(0)
    expect(modeles.map((modele) => modele.modele)).toEqual(TABLE.map((modele) => modele.id))
  })

  test("DeepSeek et Google restent fermés par le code : 424 sans appel, absents de la liste", async () => {
    const fermes = ["deepseek", "google"]
    for (const fournisseur of FOURNISSEURS) {
      const { passerelle, appels, magasin } = await creerBanc(amontNormal(fournisseur), { fermeturesDuCode: true })
      const reponse = await passerelle(demande(fournisseur))
      await reponse.text()
      const ferme = fermes.includes(fournisseur)
      expect(reponse.status).toBe(ferme ? 424 : 200)
      expect(reponse.headers.get("x-kua-erreur")).toBe(ferme ? "kua_fournisseur" : null)
      expect(appels.length).toBe(ferme ? 0 : 1)
      if (ferme) expect(await magasin.depense("2026-12-23")).toBe(0)
    }
    const { passerelle } = await creerBanc(amontNormal("openai"), { table: TABLE, fermeturesDuCode: true })
    const reponse = await passerelle(demande("openai", { methode: "GET", chemin: "/v1/modeles" }))
    const { modeles } = (await reponse.json()) as { modeles: { fournisseur: string }[] }
    expect([...new Set(modeles.map(({ fournisseur }) => fournisseur))].sort()).toEqual(["anthropic", "openai", "qwen"])
  })

  test("configuration valide : clés, adresses, plafonds et jetons lus dans l'environnement", async () => {
    const empreinte = await empreinteDe(JETON)
    const configuration = lireConfiguration({
      KUA_PASSERELLE_PORT: "8123",
      KUA_PASSERELLE_JETONS: JSON.stringify([{ empreinte, compte: "essai" }]),
      KUA_CLE_DEEPSEEK: "cle-de-demonstration",
      KUA_AMONT_DEEPSEEK: "http://127.0.0.1:9/v1/",
    })
    expect(configuration.port).toBe(8123)
    expect(configuration.jetons).toEqual([[empreinte, { id: "essai", revoque: false }]])
    expect(configuration.reglages.plafonds).toEqual({ global: 3_500_000_000, compte: 1_000_000_000 })
    expect(configuration.reglages.simultanees).toBe(4)
    expect(configuration.reglages.fournisseurs.deepseek).toEqual({
      cle: "cle-de-demonstration",
      adresse: "http://127.0.0.1:9/v1",
    })
    expect(configuration.reglages.fournisseurs.openai).toEqual({ adresse: "https://api.openai.com/v1" })
  })

  test("configuration invalide : refus qui nomme la variable, jamais sa valeur", async () => {
    const bon = {
      KUA_PASSERELLE_PORT: "0",
      KUA_PASSERELLE_JETONS: JSON.stringify([{ empreinte: await empreinteDe(JETON), compte: "essai" }]),
    }
    const mauvais: Record<string, string | undefined>[] = [
      { KUA_PASSERELLE_PORT: "valeur-fautive" },
      { KUA_PASSERELLE_PORT: "70000" },
      { KUA_PASSERELLE_JETONS: undefined },
      { KUA_PASSERELLE_JETONS: "[]" },
      { KUA_PASSERELLE_JETONS: "valeur-fautive" },
      { KUA_PASSERELLE_JETONS: '[{"empreinte":"valeur-fautive","compte":"essai"}]' },
      { KUA_PLAFOND_JOUR_DOLLARS: "valeur-fautive" },
      { KUA_PLAFOND_JOUR_DOLLARS: "0" },
      { KUA_PLAFOND_COMPTE_DOLLARS: "-1" },
      { KUA_PLAFOND_COMPTE_DOLLARS: "" },
      { KUA_DEMANDES_SIMULTANEES: "0" },
      { KUA_DEMANDES_SIMULTANEES: "" },
      { KUA_DEMANDES_SIMULTANEES: "valeur-fautive" },
      { KUA_AMONT_OPENAI: "http://valeur-fautive.example" },
      { KUA_AMONT_OPENAI: "https://valeur-fautive.example/?a=b" },
      { KUA_AMONT_OPENAI: "valeur-fautive" },
      { KUA_CLE_OPENAI: "valeur-fautive\nsuite" },
    ]
    for (const ecart of mauvais) {
      const nom = Object.keys(ecart)[0]!
      let message = "aucun refus"
      try {
        lireConfiguration({ ...bon, ...ecart })
      } catch (erreur) {
        message = String(erreur)
      }
      expect(message).toContain(nom)
      expect(message).not.toContain("valeur-fautive")
    }
  })
})
