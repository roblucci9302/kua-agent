// Couture : `GET /v1/modeles`, puis la passerelle elle-même pour vérifier que ce qui est annoncé est vrai.
import { describe, expect, test } from "bun:test"
import { lireConfiguration } from "../config.ts"
import { TABLE, coutReel } from "../prix.ts"
import type { Modele } from "../prix.ts"
import type { NomFournisseur, Objet, Usage } from "../types.ts"
import {
  DOLLAR,
  FORMATS,
  JETON,
  PIXEL,
  TABLE_ESSAI,
  amontNormal,
  corpsCourt,
  creerBanc,
  demande,
  empreinteDe,
  formatDe,
  lireListe,
  octets,
} from "./outils.ts"

const CHAMPS_ANNONCES = [
  "champReflexion",
  "contexte",
  "entreeConseillee",
  "format",
  "fournisseur",
  "images",
  "modele",
  "nom",
  "outils",
  "pdf",
  "reflexion",
  "role",
  "sortieMax",
  "temperature",
  "vitesse",
]
const FACULTATIFS = ["champReflexion", "entreeConseillee", "reflexion"]

const prix = (entree: number, cacheLecture: number, cacheEcriture: number, sortie: number, jusqua: number | null = null) => ({
  jusqua,
  entree,
  cacheLecture,
  cacheEcriture,
  cacheEcritureLongue: 2 * cacheEcriture,
  sortie,
})

const modele = (fournisseur: NomFournisseur, id: string, ecart: Partial<Modele>): Modele => ({
  fournisseur,
  id,
  nom: `Nom de ${id}`,
  role: "economique",
  contexte: 1_000_000,
  sortieMax: 1_000,
  outils: false,
  images: false,
  pdf: false,
  temperature: false,
  poidsOuverts: true,
  jetonsParImage: 20_000,
  sortieBornee: "raison gardée pour nous",
  paliers: [prix(0.1, 0.01, 0.1, 1)],
  ...ecart,
})

/** Les plafonds d'un compte neuf, sans aucune variable réglée. */
async function plafondsParDefaut() {
  const jetons = JSON.stringify([{ empreinte: await empreinteDe(JETON), compte: "essai" }])
  return lireConfiguration({ KUA_PASSERELLE_PORT: "0", KUA_PASSERELLE_JETONS: jetons }).reglages.plafonds
}

/** Trois demandes d'une même conversation qui s'allonge. */
const USAGE_TYPE: Usage[] = [20_000, 90_000, 150_000].map((cacheLecture) => ({
  entree: 0,
  cacheLecture,
  cacheEcriture: 5_000,
  cacheEcritureLongue: 0,
  sortie: 1_000,
}))
const coutType = (candidat: Modele) => USAGE_TYPE.reduce((total, usage) => total + coutReel(candidat, usage), 0)

const OUTILS = 25
const APPELS = 40
const DESCRIPTION = "Lit un fichier du projet et en rend les lignes demandées."
const SCHEMA = {
  type: "object",
  properties: {
    chemin: { type: "string", description: DESCRIPTION },
    debut: { type: "number", description: DESCRIPTION },
    lignes: { type: "number", description: DESCRIPTION },
  },
  required: ["chemin"],
}

/** Une session de 25 outils et 40 appels, dont chaque résultat a la longueur donnée. */
function session(fournisseur: NomFournisseur, model: string, longueurs: number[]): Objet {
  const entree = { chemin: "src/exemple.ts", debut: 1 }
  const ecrite = JSON.stringify(entree)
  const texte = (longueur: number) => "a".repeat(longueur)
  const outils = Array.from({ length: OUTILS }, (_, rang) => `outil_${rang}`)
  const format = formatDe(fournisseur)
  if (format === "anthropic")
    return {
      model,
      stream: true,
      tools: outils.map((name) => ({ name, description: DESCRIPTION, input_schema: SCHEMA })),
      messages: longueurs.flatMap((longueur, rang) => [
        { role: "assistant", content: [{ type: "tool_use", id: `appel_${rang}`, name: "outil_1", input: entree }] },
        {
          role: "user",
          content: [{ type: "tool_result", tool_use_id: `appel_${rang}`, content: [{ type: "text", text: texte(longueur) }] }],
        },
      ]),
    }
  if (format === "openai")
    return {
      model,
      stream: true,
      tools: outils.map((name) => ({ type: "function", name, description: DESCRIPTION, parameters: SCHEMA })),
      input: longueurs.flatMap((longueur, rang) => [
        { type: "function_call", call_id: `appel_${rang}`, name: "outil_1", arguments: ecrite },
        { type: "function_call_output", call_id: `appel_${rang}`, output: texte(longueur) },
      ]),
    }
  return {
    model,
    stream: true,
    tools: outils.map((name) => ({ type: "function", function: { name, description: DESCRIPTION, parameters: SCHEMA } })),
    messages: longueurs.flatMap((longueur, rang) => [
      {
        role: "assistant",
        content: null,
        tool_calls: [{ id: `appel_${rang}`, type: "function", function: { name: "outil_1", arguments: ecrite } }],
      },
      { role: "tool", tool_call_id: `appel_${rang}`, content: texte(longueur) },
    ]),
  }
}

/** La même session, dont le corps entier pèse exactement `taille` octets. */
function sessionDe(fournisseur: NomFournisseur, model: string, taille: number): string {
  const vide = Array<number>(APPELS).fill(0)
  const reste = taille - octets(JSON.stringify(session(fournisseur, model, vide))).length
  const part = Math.floor(reste / APPELS)
  const longueurs = [...vide.slice(1).fill(part), reste - part * (APPELS - 1)]
  const brut = JSON.stringify(session(fournisseur, model, longueurs))
  expect(octets(brut).length).toBe(taille)
  return brut
}

describe("passerelle liste", () => {
  test("chaque modèle servi, champ par champ ; fermé ou sans prix complet, il est omis", async () => {
    const { cacheLecture: _, ...sansLecture } = prix(0.1, 0.01, 0.1, 1)
    const table = [
      modele("anthropic", "complet", {
        role: "fort",
        sortieMax: 10_000,
        outils: true,
        images: true,
        temperature: true,
        champReflexion: "pensees",
        reflexion: { niveaux: ["none", "doux"], interrupteur: true },
        paliers: [prix(1, 0.1, 2, 10)],
      }),
      modele("openai", "a-paliers", { contexte: 50_000, paliers: [prix(0.1, 0.01, 0.1, 0.5, 100_000), prix(0.2, 0.02, 0.2, 1)] }),
      modele("qwen", "entree-bornee", { contexte: 60_000, entreeMax: 40_000 }),
      // Moins chers que tous les autres : aucun ne doit servir de référence à la vitesse.
      modele("anthropic", "ferme", { sortieBornee: undefined, paliers: [prix(0.001, 0.001, 0.001, 0.001)] }),
      modele("google", "chez-un-ferme", { paliers: [prix(0.001, 0.001, 0.001, 0.001)] }),
      modele("openai", "sans-palier", { paliers: [] }),
      modele("openai", "dernier-palier-borne", { paliers: [prix(0.1, 0.01, 0.1, 1, 100_000)] }),
      // Un oubli dans la table, que le type ne voit pas : elle vient d'un fichier JSON.
      modele("openai", "prix-oublie", { paliers: [sansLecture as Modele["paliers"][number]] }),
    ]
    const plafonds = { global: 1_100_000_000, compte: DOLLAR }
    const { passerelle, appels } = await creerBanc(amontNormal("openai"), { table, plafonds, fermeturesDuCode: true })
    const communs = { pdf: false, outils: false, images: false, temperature: false, role: "economique" as const, sortieMax: 1_000 }
    expect(await lireListe(passerelle)).toStrictEqual([
      {
        fournisseur: "anthropic",
        format: "anthropic",
        modele: "complet",
        nom: "Nom de complet",
        role: "fort",
        sortieMax: 10_000,
        // 1,10 $, moins 0,10 $ de sortie, paient 500 000 jetons, dont 12 000 pour les consignes et les balises.
        contexte: 10_000 + 488_000 / 5,
        outils: true,
        images: true,
        pdf: false,
        temperature: true,
        champReflexion: "pensees",
        reflexion: { niveaux: ["none", "doux"], interrupteur: true },
        vitesse: 12.1, // 0,0860 $ contre 0,0071 $
      },
      { ...communs, fournisseur: "openai", format: "openai", modele: "a-paliers", nom: "Nom de a-paliers", contexte: 50_000, vitesse: 1.1 },
      { ...communs, fournisseur: "qwen", format: "chat", modele: "entree-bornee", nom: "Nom de entree-bornee", contexte: 41_000, vitesse: 1 },
    ])
    // Sans tous ses prix, un modèle n'est pas servi non plus : son coût réel ne se calculerait pas.
    for (const id of ["sans-palier", "dernier-palier-borne", "prix-oublie"]) {
      const refus = await passerelle(demande("openai", { corps: { ...corpsCourt("openai"), model: id } }))
      expect(refus.headers.get("x-kua-erreur")).toBe("kua_route")
    }
    expect(appels.length).toBe(0)
  })

  test("sans clé, un fournisseur manque à la liste, et ne sert pas de référence à la vitesse des autres", async () => {
    // Le modèle du fournisseur sans clé serait le moins cher.
    const table = [
      modele("anthropic", "sans-cle", { paliers: [prix(0.001, 0.001, 0.001, 0.001)] }),
      modele("openai", "servi", {}),
      modele("qwen", "servi-aussi", {}),
    ]
    const lister = async (options: Parameters<typeof creerBanc>[1]) =>
      (await lireListe((await creerBanc(amontNormal("openai"), { table, ...options })).passerelle)).map(
        ({ modele: id, vitesse }) => [id, vitesse],
      )
    expect((await lister({})).map(([id]) => id)).toEqual(["sans-cle", "servi", "servi-aussi"])
    expect(await lister({ sansCle: "anthropic" })).toEqual([
      ["servi", 1],
      ["servi-aussi", 1],
    ])
  })

  test("un prix qui monte avec la longueur : la liste conseille de rester dessous, si la conversation peut y arriver", async () => {
    const monte = (jusqua: number) => [prix(0.1, 0.01, 0.1, 0.5, jusqua), prix(0.5, 0.05, 0.5, 2.5)]
    const table = [
      modele("openai", "monte", { paliers: monte(100_000) }),
      modele("openai", "trop-loin", { paliers: monte(900_000) }),
      modele("openai", "baisse", { paliers: [prix(0.5, 0.05, 0.5, 2.5, 100_000), prix(0.1, 0.01, 0.1, 0.5)] }),
      // Seule la relecture monte : c'est elle qui fait le prix d'une longue conversation.
      modele("openai", "relecture-seule", { paliers: [prix(0.1, 0.01, 0.1, 0.5, 100_000), prix(0.1, 0.05, 0.1, 0.5)] }),
      modele("openai", "plat", {}),
    ]
    const { passerelle } = await creerBanc(amontNormal("openai"), { table, plafonds: { global: 100 * DOLLAR, compte: DOLLAR } })
    expect((await lireListe(passerelle)).map(({ modele: id, entreeConseillee }) => [id, entreeConseillee])).toEqual([
      ["monte", 100_000],
      ["trop-loin", undefined],
      ["baisse", undefined],
      ["relecture-seule", 100_000],
      ["plat", undefined],
    ])
  })

  test("la vraie liste ne dit ni prix, ni note, ni source, ni poids ouverts, et ne rend jamais null", async () => {
    const { passerelle } = await creerBanc(amontNormal("openai"), { table: TABLE })
    const modeles = await lireListe(passerelle)
    expect(modeles.length).toBe(TABLE.length)
    for (const annonce of modeles) {
      const champs = Object.keys(annonce)
      expect(champs.filter((champ) => !CHAMPS_ANNONCES.includes(champ))).toEqual([])
      expect(CHAMPS_ANNONCES.filter((champ) => !champs.includes(champ) && !FACULTATIFS.includes(champ))).toEqual([])
      expect(Object.values(annonce)).not.toContain(null)
    }
    expect(JSON.stringify(modeles)).not.toMatch(/recoup|https?:|palier|poids|prix|ferme|borne/i)
  })

  test("ce qui coûte plus cher consomme plus vite ; le moins cher vaut 1", async () => {
    const { passerelle } = await creerBanc(amontNormal("openai"), { table: TABLE, plafonds: await plafondsParDefaut() })
    const annonces = await lireListe(passerelle)
    const couts = annonces.map(({ modele: id }) => coutType(TABLE.find((candidat) => candidat.id === id)!))
    const vitesses = annonces.map(({ vitesse }) => vitesse)
    // Relevé lisible dans le journal du run : ce que Kua montrera pour chaque modèle.
    for (const { modele: id, contexte, sortieMax, vitesse } of annonces)
      console.info(`relevé ${id} : contexte ${contexte}, sortie ${sortieMax}, vitesse ${vitesse}`)
    expect(vitesses).toEqual(couts.map((cout) => Math.round((cout / Math.min(...couts)) * 10) / 10))
    expect(Math.min(...vitesses)).toBe(1)
    for (const [rang, cout] of couts.entries())
      for (const [autre, coutAutre] of couts.entries())
        if (cout > coutAutre) expect(vitesses[rang]!).toBeGreaterThanOrEqual(vitesses[autre]!)
  })

  test("une sortie pleine qui dépasse 0,25 $ : ni annoncé ni servi, sauf si le plafond la paie quatre fois", async () => {
    const cher = { ...TABLE_ESSAI[0]!, sortieMax: 5_000 } // 0,50 $ au palier le plus cher
    const juste = 2 * DOLLAR
    for (const [compte, global, servi] of [
      [juste, juste, true],
      [juste - 1, 1000 * DOLLAR, false],
      [1000 * DOLLAR, juste - 1, false],
    ] as const) {
      const { passerelle, appels } = await creerBanc(amontNormal("anthropic"), { table: [cher], plafonds: { compte, global } })
      expect((await lireListe(passerelle)).length).toBe(servi ? 1 : 0)
      const reponse = await passerelle(demande("anthropic", { corps: corpsCourt("anthropic") }))
      await reponse.text()
      expect([reponse.status, reponse.headers.get("x-kua-erreur")]).toEqual(servi ? [200, null] : [424, "kua_fournisseur"])
      expect(appels.length).toBe(servi ? 1 : 0)
    }
  })

  test("la vraie table : un compte neuf ne voit aucune sortie à plus de 0,25 $ ; Opus et Fable demandent un plafond plus haut", async () => {
    const pleine = ({ sortieMax, paliers }: Modele) => (sortieMax * paliers.at(-1)!.sortie) / 1_000_000
    const chers = TABLE.filter((candidat) => pleine(candidat) > 0.25).map(({ id }) => id)
    expect(chers).toEqual(["claude-opus-5-6", "claude-fable-5-2"])
    const annonces = async (plafonds: { compte: number; global: number }) =>
      (await lireListe((await creerBanc(amontNormal("anthropic"), { table: TABLE, plafonds })).passerelle)).map(({ modele: id }) => id)
    expect(await annonces(await plafondsParDefaut())).toEqual(TABLE.map(({ id }) => id).filter((id) => !chers.includes(id)))
    expect(await annonces({ compte: 5 * DOLLAR, global: 5 * DOLLAR })).toContain("claude-opus-5-6")
    expect(await annonces({ compte: 5 * DOLLAR, global: 5 * DOLLAR })).not.toContain("claude-fable-5-2")
    expect(await annonces({ compte: 8 * DOLLAR, global: 8 * DOLLAR })).toContain("claude-fable-5-2")
  })

  test("une conversation aussi longue que le contexte annoncé est acceptée par un compte neuf", async () => {
    const plafonds = await plafondsParDefaut()
    const { passerelle } = await creerBanc(amontNormal("openai"), { table: TABLE, plafonds, fermeturesDuCode: true })
    const annonces = await lireListe(passerelle)
    expect(annonces.length).toBeGreaterThan(0)
    for (const { fournisseur, modele: id, contexte, sortieMax } of annonces) {
      const source = TABLE.find((candidat) => candidat.fournisseur === fournisseur && candidat.id === id)!
      expect(contexte).toBeGreaterThan(sortieMax)
      expect(contexte).toBeLessThanOrEqual(source.entreeMax ?? source.contexte)
      const banc = await creerBanc(amontNormal(fournisseur), { table: TABLE, plafonds, fermeturesDuCode: true })
      const brut = sessionDe(fournisseur, id, 5 * (contexte - sortieMax))
      const reponse = await banc.passerelle(demande(fournisseur, { brut }))
      await reponse.text()
      expect(reponse.status).toBe(200)
    }
  })

  test("le contexte annoncé suit le plafond de l'ensemble, jusqu'à ne laisser que la sortie ; jamais la limite du compte", async () => {
    const contexteSous = async (global: number, compte: number) => {
      const table = [TABLE_ESSAI[0]!]
      const { passerelle } = await creerBanc(amontNormal("anthropic"), { table, plafonds: { global, compte } })
      return (await lireListe(passerelle))[0]!.contexte
    }
    // Au second palier : 0,10 $ de sortie, puis 20 $ le million ; 50 000 jetons, dont 12 000 de consignes et de balises.
    for (const compte of [1, 1_100_000_000, 1000 * DOLLAR]) {
      expect(await contexteSous(1_100_000_000, compte)).toBe(1_000 + 38_000 / 5)
      expect(await contexteSous(1, compte)).toBe(1_000)
      // Un ensemble qui paierait bien plus : 200 000 jetons d'entrée, pas la fenêtre du fabricant.
      expect(await contexteSous(1000 * DOLLAR, compte)).toBe(1_000 + 200_000)
    }
  })

  test("un PDF est annoncé refusé, et il l'est dans chaque format", async () => {
    const donnees = `data:application/pdf;base64,${PIXEL}`
    const messages = (piece: Objet) => [{ role: "user", content: [piece] }]
    const corps: Record<ReturnType<typeof formatDe>, Objet> = {
      anthropic: { messages: messages({ type: "document", source: { type: "base64", media_type: "application/pdf", data: PIXEL } }) },
      openai: { input: messages({ type: "input_file", filename: "a.pdf", file_data: donnees }) },
      google: { contents: [{ role: "user", parts: [{ inlineData: { mimeType: "application/pdf", data: PIXEL } }] }] },
      chat: { messages: messages({ type: "file", file: { filename: "a.pdf", file_data: donnees } }) },
    }
    for (const fournisseur of FORMATS) {
      const { passerelle, appels } = await creerBanc(amontNormal(fournisseur))
      const envoi = { ...corpsCourt(fournisseur), ...corps[formatDe(fournisseur)] }
      const reponse = await passerelle(demande(fournisseur, { corps: envoi }))
      expect(reponse.status).toBe(400)
      expect(reponse.headers.get("x-kua-erreur")).toBe("kua_demande")
      expect(appels.length).toBe(0)
      expect((await lireListe(passerelle)).every(({ pdf }) => pdf === false)).toBe(true)
    }
  })
})
