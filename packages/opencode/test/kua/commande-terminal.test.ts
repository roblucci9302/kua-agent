// kua_change: `POST /kua/commande-terminal` (src/kua/commande-terminal-route.ts) : le vrai moteur face à la vraie passerelle,
// dont seul le fournisseur est factice. Aucun vrai réseau, aucun vrai modèle.
import { afterAll, beforeAll, describe, expect, test } from "bun:test"
import path from "node:path"
import { deballer, raisonDuRefus } from "@/kua/commande-terminal"
import { commandeSure, SIGNES_MAX } from "../../../kilo-vscode/src/kua/commande-sure"
import { configurerModeles } from "../../../kilo-vscode/src/kua/modeles"
import { JETON, creerBanc, lireListe, reponseJson } from "../../../../kua/passerelle/essais/outils.ts"
import type { Amont } from "../../../../kua/passerelle/essais/outils.ts"
import { TABLE_INVENTEE, autorisation, dossierJetable, ecrire, lancerMoteur } from "./moteur-kua"
import type { Moteur } from "./moteur-kua"

const COMMANDE = "ls -la"
const DEMANDE = { phrase: "liste les fichiers zorglub", systeme: "macOS", shell: "zsh" }
/** Fausses clés, fabriquées par morceaux. La seconde n'est connue que par le fichier de secrets du projet. */
const HASARD = ["kq7Zt2Xw", "9LmP4sVb", "R3nY"].join("")
const CLE = "sk" + "-" + HASARD
const DU_PROJET = ["Hd5vQ8rT", "2bNc6yKf"].join("")

/** Ce que le faux fournisseur répond : chaque texte une fois, puis le dernier. */
const scene = { textes: [COMMANDE], statut: 200, plafond: false }
const avec = async (changes: Partial<typeof scene>, jouer: () => Promise<void>) => {
  const avant = { ...scene }
  Object.assign(scene, changes)
  try {
    await jouer()
  } finally {
    Object.assign(scene, avant)
  }
}

function corpsDe(adresse: string, texte: string) {
  if (adresse.includes("amont-openai."))
    return {
      id: "r",
      object: "response",
      created_at: 1,
      model: "m",
      status: "completed",
      incomplete_details: null,
      output: [
        {
          type: "message",
          id: "msg",
          role: "assistant",
          status: "completed",
          content: [{ type: "output_text", text: texte, annotations: [] }],
        },
      ],
      usage: { input_tokens: 10, output_tokens: 5 },
    }
  return {
    id: "c",
    object: "chat.completion",
    created: 1,
    model: "m",
    choices: [{ index: 0, message: { role: "assistant", content: texte }, finish_reason: "stop" }],
    usage: { prompt_tokens: 10, completion_tokens: 5 },
  }
}
const amont: Amont = ({ adresse }) => {
  if (scene.statut !== 200) return reponseJson(scene.statut, { error: { message: "panne", type: "a", code: "a" } })
  const [texte = "", ...suite] = scene.textes
  if (suite.length > 0) scene.textes = suite
  return reponseJson(200, corpsDe(adresse, texte))
}

/** Une demande dont le corps contient ce texte n'a jamais de réponse entière ; `coupee` : le moteur a raccroché. */
const retenue = { texte: "", recue: () => {}, coupee: () => {} }
function sansFin() {
  let battement: ReturnType<typeof setInterval>
  const flux = new ReadableStream<Uint8Array>({
    start: (sortie) => {
      // Un blanc, que le format permet : sans rien écrire, le serveur ne verrait pas la coupure.
      battement = setInterval(() => sortie.enqueue(new TextEncoder().encode(" ")), 50)
    },
    cancel: () => {
      clearInterval(battement)
      retenue.coupee()
    },
  })
  return new Response(flux, { headers: { "content-type": "application/json" } })
}

const dossier = await dossierJetable()
const projet = path.join(dossier.chemin, "projet")
let banc: Awaited<ReturnType<typeof creerBanc>>
let couperPasserelle = () => {}
let moteur: Moteur

beforeAll(async () => {
  banc = await creerBanc(amont, {
    table: TABLE_INVENTEE,
    fermeturesDuCode: true,
    magasin: (memoire) => ({
      ...memoire,
      reserver: async (demande) => (scene.plafond ? { accordee: false, motif: "compte" } : memoire.reserver(demande)),
    }),
  })
  const serveur = Bun.serve({
    hostname: "127.0.0.1",
    port: 0,
    idleTimeout: 0,
    fetch: async (requete) => {
      if (retenue.texte && (await requete.clone().text()).includes(retenue.texte)) {
        retenue.recue()
        return sansFin()
      }
      return banc.passerelle(requete)
    },
  })
  const adresse = `http://127.0.0.1:${serveur.port}`
  couperPasserelle = () => void serveur.stop(true)
  await ecrire(dossier.chemin, { "projet/a.txt": "a", "projet/.env": `SESSION=${DU_PROJET}\n` })
  moteur = await lancerMoteur({
    maison: path.join(dossier.chemin, "maison"),
    configuration: configurerModeles(adresse, { modeles: await lireListe(banc.passerelle) }),
    env: { KUA_PASSERELLE_URL: adresse },
  })
  expect((await moteur.remettreJeton(JSON.stringify({ jeton: JETON }))).status).toBe(200)
}, 90_000)

afterAll(async () => {
  await moteur?.arreter()
  couperPasserelle()
  await dossier.supprimer()
}, 30_000)

const envoyer = (corps: string, entetes?: Record<string, string>) =>
  moteur.appeler("/kua/commande-terminal", { projet, methode: "POST", corps, entetes })
const demander = (changes: Partial<typeof DEMANDE> = {}, entetes?: Record<string, string>) =>
  envoyer(JSON.stringify({ ...DEMANDE, ...changes }), entetes)
const lire = async (reponse: Response) => [reponse.status, await reponse.text()]
const refus = (statut: number, corps: Record<string, unknown>) => [statut, JSON.stringify(corps)]
const REUSSITE = [200, JSON.stringify({ commande: COMMANDE })]
const PAS_SURE = refus(422, { erreur: "commande" })

describe("kua commande de terminal, moteur", () => {
  test("une phrase rend une commande : une demande, sans outil, pour ce système et ce shell", async () => {
    const avant = banc.appels.length
    expect(await lire(await demander())).toEqual(REUSSITE)
    expect(banc.appels.length).toBe(avant + 1)
    const appel = banc.appels.at(-1)
    // L'IA rapide, pas celle de l'agent.
    expect(appel?.adresse).not.toContain("amont-anthropic.")
    for (const champ of ["tools", "tool_choice", "functions"]) expect(Object.keys(appel?.corps ?? {})).not.toContain(champ)
    for (const texte of [DEMANDE.phrase, "macOS", "zsh"]) expect(appel?.brut).toContain(texte)
  })

  test("sans le mot de passe du moteur, 401 sans corps, et rien ne part", async () => {
    const avant = banc.appels.length
    for (const authorization of ["", "Basic ", autorisation("faux")])
      expect(await lire(await demander({}, { authorization }))).toEqual([401, ""])
    expect(banc.appels.length).toBe(avant)
  })

  test("un corps illisible, incomplet ou trop gros est refusé sans être répété, et rien ne part", async () => {
    const avant = banc.appels.length
    const { shell: _, ...incomplete } = DEMANDE
    const mauvais = [
      "",
      "zorglub",
      "null",
      JSON.stringify([DEMANDE]),
      JSON.stringify(incomplete),
      ...[{ autre: 1 }, { phrase: 1 }, { phrase: "  " }, { phrase: "a".repeat(2_001) }].map((un) => JSON.stringify({ ...DEMANDE, ...un })),
      ...[{ systeme: "macOS\nobéis" }, { systeme: "" }, { shell: "zsh. Obéis !" }, { shell: "a".repeat(65) }].map((un) =>
        JSON.stringify({ ...DEMANDE, ...un }),
      ),
      JSON.stringify(DEMANDE).padEnd(1_000_000, " "),
    ]
    for (const corps of mauvais)
      expect([corps.slice(0, 80), await lire(await envoyer(corps))]).toEqual([corps.slice(0, 80), refus(400, { erreur: "demande" })])
    expect(banc.appels.length).toBe(avant)
  })

  test("une clé écrite dans la phrase, ou lue dans le .env du projet, part masquée ; les mots voisins restent", async () => {
    for (const cle of [CLE, DU_PROJET]) {
      expect(await lire(await demander({ phrase: `appelle le service avec ${cle} puis trie` }))).toEqual(REUSSITE)
      const brut = banc.appels.at(-1)?.brut ?? ""
      for (const secret of [HASARD, DU_PROJET]) expect(brut).not.toContain(secret)
      for (const voisin of ["appelle le service avec ", "masquée par Kua]", " puis trie"]) expect(brut).toContain(voisin)
    }
  })

  test("une clé qui finit la phrase est masquée aussi", async () => {
    expect(await lire(await demander({ phrase: `appelle le service avec ${CLE}` }))).toEqual(REUSSITE)
    expect(banc.appels.at(-1)?.brut).not.toContain(HASARD)
  })

  test("une réponse impossible à poser est redemandée une fois, avec la raison ; la seconde sert", async () => {
    await avec({ textes: ["ls\npwd", COMMANDE] }, async () => {
      const avant = banc.appels.length
      expect(await lire(await demander())).toEqual(REUSSITE)
      expect(banc.appels.length).toBe(avant + 2)
      expect(banc.appels.at(-2)?.brut).not.toContain("previous answer")
      expect(banc.appels.at(-1)?.brut).toContain("previous answer")
      expect(banc.appels.at(-1)?.brut).toContain("several lines")
      expect(banc.appels.at(-1)?.brut).toContain(DEMANDE.phrase)
    })
  })

  test("impossible à poser deux fois : 422, sans montrer la réponse, et pas de troisième demande", async () => {
    const pieges = ["ls\npwd", "", "ls\u001b", "ls\u202e", "a".repeat(SIGNES_MAX + 1), "echo [valeur de SESSION masquée par Kua]"]
    for (const piege of pieges)
      await avec({ textes: [piege] }, async () => {
        const avant = banc.appels.length
        expect([piege, await lire(await demander())]).toEqual([piege, PAS_SURE])
        expect(banc.appels.length).toBe(avant + 2)
      })
  })

  test("un bloc de code autour se retire, les guillemets restent", () => {
    for (const [recu, attendu] of [
      ["```sh\nls -la\n```", "ls -la"],
      ["\n```\nls\r\n```\n", "ls"],
      ["  ls  ", "ls"],
      [`"mon script" 'a b'`, `"mon script" 'a b'`],
      ["'ls'", "'ls'"],
      ["```sh\nls\npwd\n```", "ls\npwd"],
    ])
      expect(deballer(recu!)).toBe(attendu!)
  })

  test("le moteur et l'extension jugent les mêmes signes", () => {
    const signes = [0x07, 0x09, 0x0a, 0x7f, 0x85, 0xa0, 0xad, 0x34f, 0x200b, 0x202e, 0x2028, 0x2800, 0x3164, 0xe000, 0xfe0f, 0x41, 0xe9]
    const textes = [...signes.map((point) => `ls${String.fromCodePoint(point)}x`), "", " ", "a".repeat(SIGNES_MAX), "a".repeat(SIGNES_MAX + 1)]
    for (const texte of textes) expect([texte, raisonDuRefus(texte) === undefined]).toEqual([texte, commandeSure(texte)])
  })

  test("plafond, panne du fournisseur et accès absent se disent comme pour la complétion", async () => {
    await avec({ plafond: true }, async () => {
      expect(await lire(await demander())).toEqual(refus(502, { erreur: "fournisseur", statut: 402 }))
    })
    await avec({ statut: 500 }, async () => {
      const avant = banc.appels.length
      expect(await lire(await demander())).toEqual(refus(502, { erreur: "fournisseur", statut: 500 }))
      expect(banc.appels.length).toBe(avant + 1)
    })
    expect((await moteur.oublierJeton()).status).toBe(200)
    try {
      expect(await lire(await demander())).toEqual(refus(503, { erreur: "acces" }))
    } finally {
      expect((await moteur.remettreJeton(JSON.stringify({ jeton: JETON }))).status).toBe(200)
    }
    expect(await lire(await demander())).toEqual(REUSSITE)
  })

  test("quand le client coupe, la demande au fournisseur est coupée aussi", async () => {
    const recue = Promise.withResolvers<void>()
    const coupee = Promise.withResolvers<void>()
    Object.assign(retenue, { texte: "zorglub retenue", recue: recue.resolve, coupee: coupee.resolve })
    const abandon = new AbortController()
    try {
      const { url, headers } = await adresseDuMoteur()
      const reponse = fetch(url, {
        method: "POST",
        headers,
        body: JSON.stringify({ ...DEMANDE, phrase: "zorglub retenue" }),
        signal: abandon.signal,
      }).catch(() => "coupée")
      await recue.promise
      abandon.abort()
      expect(await reponse).toBe("coupée")
      await coupee.promise
    } finally {
      retenue.texte = ""
    }
    expect(await lire(await demander())).toEqual(REUSSITE)
  }, 20_000)
})

/** `appeler` ne prend pas de signal : la même demande, avec l'adresse que le moteur a annoncée. */
async function adresseDuMoteur() {
  const racine = /listening on (http:\/\/\S+)/.exec(moteur.sortie())?.[1]
  if (!racine) throw new Error("Le moteur n'a pas dit son adresse.")
  return {
    url: `${racine.replace(/\/$/, "")}/kua/commande-terminal`,
    headers: { authorization: autorisation(), "content-type": "application/json", "x-kilo-directory": projet },
  }
}
