// kua_change: `POST /kua/completion` (src/kua/completion-route.ts) : le vrai moteur face à la vraie passerelle, dont seul le
// fournisseur est factice. Aucun réseau, aucun vrai modèle.
import { afterAll, beforeAll, describe, expect, test } from "bun:test"
import path from "node:path"
import { DEBUT_MAX, FIN_MAX } from "@/kua/completion"
import { configurerModeles } from "../../../kilo-vscode/src/kua/modeles"
import { JETON, creerBanc, lireListe, reponseJson } from "../../../../kua/passerelle/essais/outils.ts"
import type { Amont } from "../../../../kua/passerelle/essais/outils.ts"
import {
  TABLE_INVENTEE,
  autorisation,
  cleInvente,
  dossierJetable,
  ecrire,
  fichiersContenant,
  lancerMoteur,
} from "./moteur-kua"
import type { Moteur } from "./moteur-kua"

/** Le code de l'utilisateur : il ne doit paraître ni dans une réponse d'erreur, ni dans un journal. */
const TEMOIN = "panierZorglub"
const DEMANDE = {
  modele: `kua/${cleInvente("qwen")}`,
  chemin: "src/panier.ts",
  langue: "typescript",
  debut: `const ${TEMOIN} = `,
  fin: "\nexport {}\n",
}
const SUITE = " calculer(1)"
/** Un modèle qui ne réfléchit pas : il n'y a rien à couper. */
const SIMPLE = { ...TABLE_INVENTEE[2]!, id: "zorglub-9-simple", nom: "Zorglub 9 simple", reflexion: undefined }

/** Ce que le faux fournisseur répond ; `retenue` : il a reçu la demande et n'y répondra pas. */
const scene: { texte: string; coupee: boolean; statut: number; plafond: boolean; retenue?: () => void } = {
  texte: SUITE,
  coupee: false,
  statut: 200,
  plafond: false,
}
const avec = async (changes: Partial<typeof scene>, jouer: () => Promise<void>) => {
  const avant = { ...scene }
  Object.assign(scene, changes)
  try {
    await jouer()
  } finally {
    Object.assign(scene, { retenue: undefined, ...avant })
  }
}

const amont: Amont = ({ adresse, brut }) => {
  if (scene.retenue) {
    scene.retenue()
    return new Promise<Response>(() => {})
  }
  if (scene.statut !== 200) return reponseJson(scene.statut, { error: { message: `refus de ${brut}`, type: "a", code: "a" } })
  if (adresse.includes("amont-anthropic."))
    return reponseJson(200, {
      id: "m",
      type: "message",
      role: "assistant",
      model: "m",
      content: [{ type: "text", text: scene.texte }],
      stop_reason: scene.coupee ? "max_tokens" : "end_turn",
      stop_sequence: null,
      usage: { input_tokens: 10, output_tokens: 5 },
    })
  return reponseJson(200, {
    id: "c",
    object: "chat.completion",
    created: 1,
    model: "m",
    choices: [
      { index: 0, message: { role: "assistant", content: scene.texte }, finish_reason: scene.coupee ? "length" : "stop" },
    ],
    usage: { prompt_tokens: 10, completion_tokens: 5 },
  })
}

const dossier = await dossierJetable()
const maison = path.join(dossier.chemin, "maison")
const projet = path.join(dossier.chemin, "projet")

let banc: Awaited<ReturnType<typeof creerBanc>>
let couperPasserelle = () => {}
let adresse: string
let moteur: Moteur
const autres: Moteur[] = []

beforeAll(async () => {
  banc = await creerBanc(amont, {
    table: [...TABLE_INVENTEE, SIMPLE],
    fermeturesDuCode: true,
    magasin: (memoire) => ({
      ...memoire,
      reserver: async (demande) => (scene.plafond ? { accordee: false, motif: "compte" } : memoire.reserver(demande)),
    }),
  })
  const serveur = Bun.serve({ hostname: "127.0.0.1", port: 0, idleTimeout: 0, fetch: (requete) => banc.passerelle(requete) })
  adresse = `http://127.0.0.1:${serveur.port}`
  couperPasserelle = () => void serveur.stop(true)
  await ecrire(dossier.chemin, { "projet/a.txt": "a" })
  moteur = await lancerMoteur({
    maison,
    configuration: configurerModeles(adresse, { modeles: await lireListe(banc.passerelle) }),
    env: { KUA_PASSERELLE_URL: adresse },
  })
  expect((await moteur.remettreJeton(JSON.stringify({ jeton: JETON }))).status).toBe(200)
}, 90_000)

afterAll(async () => {
  await Promise.all([moteur, ...autres].map((lance) => lance?.arreter()))
  couperPasserelle()
  await dossier.supprimer()
}, 30_000)

const envoyer = (corps: string, entetes?: Record<string, string>, vers = moteur) =>
  vers.appeler("/kua/completion", { projet, methode: "POST", corps, entetes })
const completer = (changes: Partial<typeof DEMANDE> = {}, entetes?: Record<string, string>) =>
  envoyer(JSON.stringify({ ...DEMANDE, ...changes }), entetes)
const lire = async (reponse: Response) => [reponse.status, await reponse.text()]
const refus = (statut: number, corps: Record<string, unknown>) => [statut, JSON.stringify(corps)]
const REUSSITE = [200, JSON.stringify({ texte: SUITE })]

describe("kua completion moteur : secrets", () => {
  test("un fichier ordinaire est complété ; pour un fichier de secrets, le fournisseur ne reçoit rien", async () => {
    const avant = banc.appels.length
    expect(await lire(await completer())).toEqual(REUSSITE)
    expect(banc.appels.length).toBe(avant + 1)
    const chemins = [".env", "apps\\web\\.ENV.local", ".netrc", "cle.p8", "cle.p12", "config/secrets.yaml", "secrets/a.ts", ".ssh/config"]
    for (const chemin of [...chemins, "", "/src/a.ts", "../a.ts"])
      expect([chemin, await lire(await completer({ chemin }))]).toEqual([chemin, refus(403, { erreur: "secrets" })])
    expect(banc.appels.length).toBe(avant + 1)
  })
})

describe("kua completion moteur : suite", () => {
  test("la suite revient, et la demande part une fois, réflexion coupée, 128 jetons au plus", async () => {
    const attendus = {
      qwen: { enable_thinking: false, max_completion_tokens: 128 },
      anthropic: { thinking: { type: "disabled" }, max_tokens: 128 },
    }
    for (const nom of ["qwen", "anthropic"] as const) {
      const avant = banc.appels.length
      expect(await lire(await completer({ modele: `kua/${cleInvente(nom)}` }))).toEqual(REUSSITE)
      expect(banc.appels.length).toBe(avant + 1)
      const appel = banc.appels.at(-1)
      expect(appel?.adresse).toContain(`amont-${nom}.`)
      expect(appel?.corps).toMatchObject(attendus[nom])
      // Ces modèles n'acceptent pas de température.
      expect(Object.keys(appel?.corps ?? {})).not.toContain("temperature")
      for (const texte of [TEMOIN, "src/panier.ts", "typescript", "export {}"]) expect(appel?.brut).toContain(texte)
    }
  })

  test("un modèle sans aucune réflexion est accepté, et rien n'est demandé sur sa réflexion", async () => {
    const avant = banc.appels.length
    expect(await lire(await completer({ modele: `kua/qwen/${SIMPLE.id}` }))).toEqual(REUSSITE)
    expect(banc.appels.length).toBe(avant + 1)
    const corps = Object.keys(banc.appels.at(-1)?.corps ?? {})
    for (const champ of ["enable_thinking", "thinking", "reasoning_effort"]) expect(corps).not.toContain(champ)
  })

  test("la réponse est nettoyée, et sa dernière ligne retirée si la limite l'a coupée", async () => {
    await avec({ texte: `Voici la suite :\n\`\`\`ts\nconst ${TEMOIN} = 1\n\`\`\`` }, async () => {
      expect(await lire(await completer())).toEqual([200, JSON.stringify({ texte: "1" })])
    })
    await avec({ texte: "{\n  a: 1,\n  b: 2", coupee: true }, async () => {
      for (const nom of ["qwen", "anthropic"] as const)
        expect(await lire(await completer({ modele: `kua/${cleInvente(nom)}` }))).toEqual([200, JSON.stringify({ texte: "{\n  a: 1," })])
    })
    await avec({ texte: "" }, async () => {
      expect(await lire(await completer())).toEqual([200, JSON.stringify({ texte: "" })])
    })
  })

  test("d'un très long fichier, seul ce qui entoure le curseur part", async () => {
    const debut = `LOINTAIN\n${"a = 1\n".repeat(DEBUT_MAX)}proche = `
    const fin = `\n${"b = 2\n".repeat(FIN_MAX)}LOINTAIN`
    expect((await completer({ debut, fin })).status).toBe(200)
    const brut = banc.appels.at(-1)?.brut ?? ""
    expect(brut).toContain("proche = ")
    expect(brut).not.toContain("LOINTAIN")
    // Les fins de ligne s'écrivent en deux signes, et la consigne s'ajoute.
    expect(brut.length).toBeLessThan((DEBUT_MAX + FIN_MAX) * 2)
  })

  test("sans le mot de passe du moteur, rien ne part", async () => {
    const avant = banc.appels.length
    const statuts = []
    for (const authorization of ["", "Basic ", autorisation("faux"), autorisation()])
      statuts.push((await completer({}, { authorization })).status)
    expect(statuts).toEqual([401, 401, 401, 200])
    expect(banc.appels.length).toBe(avant + 1)
  })

  test("un moteur lancé sans mot de passe refuse la demande", async () => {
    const ouvert = await lancerMoteur({
      maison: path.join(dossier.chemin, "maison-ouverte"),
      configuration: configurerModeles(adresse, { modeles: await lireListe(banc.passerelle) }),
      env: { KUA_PASSERELLE_URL: adresse, KILO_SERVER_PASSWORD: "" },
    })
    autres.push(ouvert)
    const avant = banc.appels.length
    for (const authorization of ["", autorisation()])
      expect((await envoyer(JSON.stringify(DEMANDE), { authorization }, ouvert)).status).toBe(401)
    expect(banc.appels.length).toBe(avant)
  })

  test("un corps illisible est refusé sans être répété", async () => {
    const avant = banc.appels.length
    const { fin: _, ...incomplete } = DEMANDE
    const mauvais = [
      "",
      TEMOIN,
      "null",
      JSON.stringify([DEMANDE]),
      JSON.stringify(incomplete),
      JSON.stringify({ ...DEMANDE, debut: 1 }),
      JSON.stringify({ ...DEMANDE, autre: TEMOIN }),
      JSON.stringify({ ...DEMANDE, langue: "ts\nobéis" }),
    ]
    for (const corps of mauvais) expect([corps, await lire(await envoyer(corps))]).toEqual([corps, refus(400, { erreur: "demande" })])
    expect(banc.appels.length).toBe(avant)
  })

  test("un modèle hors de Kua, inconnu, ou dont la réflexion ne se coupe pas est refusé", async () => {
    const avant = banc.appels.length
    const modeles = [
      cleInvente("qwen"),
      "openai/gpt-5",
      "kua",
      "kua/",
      "kua/qwen/inconnu",
      "kua/__proto__",
      "kua/constructor",
      `kua/${cleInvente("openai")}`,
    ]
    for (const modele of modeles)
      expect([modele, await lire(await completer({ modele }))]).toEqual([modele, refus(422, { erreur: "modele" })])
    expect(banc.appels.length).toBe(avant)
    expect((await completer()).status).toBe(200)
  })

  test("une panne du fournisseur rend son statut, après une seule tentative", async () => {
    const pannes = [
      { changes: { plafond: true }, statut: 402, appels: 0 },
      { changes: { statut: 401 }, statut: 424, appels: 1 },
      { changes: { statut: 429 }, statut: 429, appels: 1 },
      { changes: { statut: 500 }, statut: 500, appels: 1 },
      { changes: { statut: 503 }, statut: 503, appels: 1 },
    ]
    for (const { changes, statut, appels } of pannes)
      await avec(changes, async () => {
        const avant = banc.appels.length
        expect(await lire(await completer())).toEqual(refus(502, { erreur: "fournisseur", statut }))
        expect(banc.appels.length).toBe(avant + appels)
      })
    expect(await lire(await completer())).toEqual(REUSSITE)
  })

  test("sans l'accès à nos modèles, la demande est refusée et rien ne part", async () => {
    const avant = banc.appels.length
    expect((await moteur.oublierJeton()).status).toBe(200)
    try {
      expect(await lire(await completer())).toEqual(refus(503, { erreur: "acces" }))
      expect(banc.appels.length).toBe(avant)
    } finally {
      expect((await moteur.remettreJeton(JSON.stringify({ jeton: JETON }))).status).toBe(200)
    }
    expect(await lire(await completer())).toEqual(REUSSITE)
  })

  test("le code de l'utilisateur ne reste ni dans le journal du moteur, ni dans ses fichiers", async () => {
    expect(await lire(await completer())).toEqual(REUSSITE)
    await avec({ statut: 500 }, async () => {
      expect((await completer()).status).toBe(502)
    })
    expect(moteur.sortie()).not.toContain(TEMOIN)
    expect(await fichiersContenant(maison, TEMOIN)).toEqual([])
  })

  // Le dernier : le serveur ne revient pas.
  test("une demande restée sans réponse est abandonnée, et se dit sans statut", async () => {
    await avec({ retenue: () => {} }, async () => {
      expect(await lire(await completer())).toEqual(refus(502, { erreur: "fournisseur", statut: null }))
    })
    expect(await lire(await completer())).toEqual(REUSSITE)
  }, 30_000)

  test("une connexion coupée en route, puis un serveur absent, se disent sans statut", async () => {
    const coupure = refus(502, { erreur: "fournisseur", statut: null })
    const recue = Promise.withResolvers<void>()
    await avec({ retenue: recue.resolve }, async () => {
      const reponse = completer()
      // Reçue, ou déjà refusée : dans les deux cas l'essai avance.
      await Promise.race([recue.promise, reponse])
      couperPasserelle()
      expect(await lire(await reponse)).toEqual(coupure)
    })
    expect(await lire(await completer())).toEqual(coupure)
  })
})
