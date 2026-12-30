// kua_change: `POST /kua/completion` (src/kua/completion-route.ts) : le vrai moteur face à la vraie passerelle, dont seul le
// fournisseur est factice. Aucun réseau, aucun vrai modèle.
import { afterAll, beforeAll, describe, expect, test } from "bun:test"
import { rm, symlink } from "node:fs/promises"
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
/** Fausses clés, fabriquées par morceaux. La seconde n'est connue que par le fichier de secrets du projet. */
const HASARD = ["kq7Zt2Xw", "9LmP4sVb", "R3nY"].join("")
const CLE = "sk" + "-" + HASARD
const DU_PROJET = ["Hd5vQ8rT", "2bNc6yKf"].join("")
/** Un modèle qui ne réfléchit pas : il n'y a rien à couper. */
const SIMPLE = { ...TABLE_INVENTEE[2]!, id: "zorglub-9-simple", nom: "Zorglub 9 simple", reflexion: undefined }
/** Les économiques d'Anthropic et d'OpenAI dont la réflexion se coupe : notre serveur ne sert la complétion qu'avec eux. */
const PETITS = [
  { ...TABLE_INVENTEE[0]!, id: "zorglub-9-petit", nom: "Zorglub 9 petit", role: "economique" as const },
  { ...TABLE_INVENTEE[1]!, id: "zorglub-9-bref", nom: "Zorglub 9 bref", reflexion: { niveaux: ["none", "low"], interrupteur: false } },
]
/** Les prix de Codestral, le plus cher que notre banc de complétion mesure : la plus longue demande doit y tenir. */
const PRIX = { jusqua: null, entree: 0.3, cacheLecture: 0.03, cacheEcriture: 0.3, cacheEcritureLongue: 0.3, sortie: 0.9 }
const MODELES = { qwen: `kua/${cleInvente("qwen")}`, anthropic: "kua/anthropic/zorglub-9-petit", openai: "kua/openai/zorglub-9-bref" }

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
  if (adresse.includes("amont-openai."))
    return reponseJson(200, {
      id: "r",
      object: "response",
      created_at: 1,
      model: "m",
      status: scene.coupee ? "incomplete" : "completed",
      incomplete_details: scene.coupee ? { reason: "max_output_tokens" } : null,
      output: [
        {
          type: "message",
          id: "msg",
          role: "assistant",
          status: "completed",
          content: [{ type: "output_text", text: scene.texte, annotations: [] }],
        },
      ],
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
    table: [...TABLE_INVENTEE, SIMPLE, ...PETITS].map((modele) => ({ ...modele, paliers: [PRIX] })),
    fermeturesDuCode: true,
    magasin: (memoire) => ({
      ...memoire,
      reserver: async (demande) => (scene.plafond ? { accordee: false, motif: "compte" } : memoire.reserver(demande)),
    }),
  })
  const serveur = Bun.serve({ hostname: "127.0.0.1", port: 0, idleTimeout: 0, fetch: (requete) => banc.passerelle(requete) })
  adresse = `http://127.0.0.1:${serveur.port}`
  couperPasserelle = () => void serveur.stop(true)
  await ecrire(dossier.chemin, {
    "projet/a.txt": "a",
    "projet/apps/.env": `SESSION=${DU_PROJET}\n`,
    "projet-neuf/.env": `SESSION=${DU_PROJET}\n`,
    "projet-abime/a.txt": "a",
  })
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

const envoyer = (corps: string, entetes?: Record<string, string>, vers = moteur, ou = projet) =>
  vers.appeler("/kua/completion", { projet: ou, methode: "POST", corps, entetes })
const completer = (changes: Partial<typeof DEMANDE> = {}, entetes?: Record<string, string>) =>
  envoyer(JSON.stringify({ ...DEMANDE, ...changes }), entetes)
const lire = async (reponse: Response) => [reponse.status, await reponse.text()]
const refus = (statut: number, corps: Record<string, unknown>) => [statut, JSON.stringify(corps)]
const RIEN = [200, JSON.stringify({ texte: "" })]
/** Les fichiers de secrets du projet n'ont pas pu être lus. */
const PAS_LU = [200, JSON.stringify({ texte: "", pasLu: true })]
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

describe("kua completion cles", () => {
  /** Ce que la fausse IA a reçu pour ce texte ; `|` marque le curseur. */
  async function recu(marque: string) {
    const avant = banc.appels.length
    const rang = marque.indexOf("|")
    expect(await lire(await completer({ debut: marque.slice(0, rang), fin: marque.slice(rang + 1) }))).toEqual(REUSSITE)
    expect(banc.appels.length).toBe(avant + 1)
    return banc.appels.at(-1)?.brut ?? ""
  }

  test("une clé écrite dans le fichier n'arrive jamais à la fausse IA ; le code voisin, si", async () => {
    const formes = [`"${CLE}"`, `{ apiKey: "${HASARD}" }`, `"https://moi:${HASARD}@hote.example.com/base"`, `"${DU_PROJET}"`]
    for (const forme of formes) {
      const brut = await recu(`const avant = 1\nconst a = ${forme}\nconst total = |\nconst b = ${forme}\nconst apres = 2\n`)
      for (const cle of [HASARD, DU_PROJET]) expect(brut).not.toContain(cle)
      for (const voisin of ["const avant = 1", "const a = ", "const total = ", "const b = ", "const apres = 2"])
        expect(brut).toContain(voisin)
      expect(brut.split("masquée par Kua]").length - 1).toBe(2)
    }
  })

  test("docker-compose sans guillemets, Python sous une classe : la clé ne part pas, le reste du fichier si", async () => {
    const fichiers = [
      ["services:\n  base:\n    environment:\n      POSTGRES_PASSWORD: §\n      - AUTRE_PASSWORD=§\n    ports: |\n", ["services:", "POSTGRES_PASSWORD: ", "- AUTRE_PASSWORD=", "ports: "]],
      ['class Config:\n    api_key = "§"\n    password = "§"\n    port = |\n', ["class Config:", "api_key = ", "password = ", "port = "]],
    ] as const
    for (const [modele, voisins] of fichiers) {
      const brut = await recu(modele.replaceAll("§", HASARD))
      expect(brut).not.toContain(HASARD)
      for (const voisin of voisins) expect(brut).toContain(voisin)
      expect(brut.split("masquée par Kua]").length - 1).toBe(2)
    }
  })

  test("coupée par un bord de la fenêtre, une clé ne laisse aucun morceau", async () => {
    const moitie = Math.floor(HASARD.length / 2)
    const brut = await recu(
      `x = "${CLE}"\n${"a".repeat(DEBUT_MAX - moitie - 2)}|${"b".repeat(FIN_MAX - moitie - 7)}\ny = "${CLE}"`,
    )
    for (const morceau of [HASARD.slice(-moitie), HASARD.slice(0, moitie - 3)]) expect(brut).not.toContain(morceau)
    expect(brut).toContain("aaa")
    expect(brut).toContain("bbb")
  })

  test("un bloc de clé privée dont l'en-tête est loin du curseur ne part pas", async () => {
    const tirets = "-".repeat(5)
    const ligne = ["MIIEvQIBADANBgkq", "hkiG9w0BAQEFAASC"].join("").repeat(2)
    const lignes = `${ligne}\n`.repeat(Math.ceil((DEBUT_MAX * 1.5) / ligne.length))
    const bloc = `${tirets}BEGIN PRIV${"ATE KEY"}${tirets}\n${lignes}ab12\n${tirets}END PRIV${"ATE KEY"}${tirets}`
    const brut = await recu(`k = \`${bloc}\`\nconst total = |`)
    for (const morceau of [ligne, ligne.slice(-12), "ab12", "PRIVATE"]) expect(brut).not.toContain(morceau)
    expect(brut).toContain("const total = ")
  })

  test("curseur dans une clé, ou juste après : une réponse vide, et rien ne part ; juste avant, elle est masquée", async () => {
    const avant = banc.appels.length
    for (const [debut, fin] of [[`a = "${CLE.slice(0, 9)}`, `${CLE.slice(9)}"`], [`a = "${CLE}`, '"'], [`a = "${DU_PROJET}`, '"'], ['a = "sk' + "-", '"']])
      expect(await lire(await completer({ debut, fin }))).toEqual(RIEN)
    expect(banc.appels.length).toBe(avant)
    expect(await recu(`a = "|${CLE}"`)).not.toContain(HASARD)
  })

  test("une réponse qui montre la marque, même coupée, ne propose rien", async () => {
    for (const texte of ["[valeur de apiKey masquée par Kua]", "[valeur de api", "Key masquée par Kua]"])
      await avec({ texte, coupee: !texte.endsWith("]") }, async () => {
        expect(await lire(await completer())).toEqual(RIEN)
      })
  })
})

describe("kua completion premiere", () => {
  const CORPS = JSON.stringify({ ...DEMANDE, debut: `const a = "${DU_PROJET}"\nconst total = ` })

  test("dans un projet que rien n'a ouvert, la première demande rend une suite, et la valeur du .env part masquée", async () => {
    const neuf = path.join(dossier.chemin, "projet-neuf")
    const avant = banc.appels.length
    expect(await lire(await envoyer(CORPS, undefined, moteur, neuf))).toEqual(REUSSITE)
    expect(banc.appels.length).toBe(avant + 1)
    const brut = banc.appels.at(-1)?.brut ?? ""
    expect(brut).toContain("[valeur de SESSION masquée par Kua]")
    expect(brut).toContain("const total = ")
    expect(brut).not.toContain(DU_PROJET)
  })

  test("un fichier de secrets illisible : rien ne part, et la réponse le dit ; réparé, la suite revient masquée", async () => {
    const abime = path.join(dossier.chemin, "projet-abime")
    // Un lien vers lui-même : le système rend une erreur, à chaque lecture.
    await symlink(".env", path.join(abime, ".env"))
    const avant = banc.appels.length
    for (let fois = 0; fois < 2; fois++) expect(await lire(await envoyer(CORPS, undefined, moteur, abime))).toEqual(PAS_LU)
    expect(banc.appels.length).toBe(avant)
    await rm(path.join(abime, ".env"))
    await ecrire(dossier.chemin, { "projet-abime/.env": `SESSION=${DU_PROJET}\n` })
    expect(await lire(await envoyer(CORPS, undefined, moteur, abime))).toEqual(REUSSITE)
    expect(banc.appels.length).toBe(avant + 1)
    expect(banc.appels.at(-1)?.brut).not.toContain(DU_PROJET)
  })
})

describe("kua completion moteur : suite", () => {
  test("la suite revient, et la demande part une fois, réflexion coupée, 128 jetons au plus", async () => {
    const attendus = {
      qwen: { enable_thinking: false, max_completion_tokens: 128 },
      anthropic: { thinking: { type: "disabled" }, max_tokens: 128 },
      openai: { max_output_tokens: 128 },
    }
    for (const nom of ["qwen", "anthropic", "openai"] as const) {
      const avant = banc.appels.length
      expect([nom, await lire(await completer({ modele: MODELES[nom] }))]).toEqual([nom, REUSSITE])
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
        expect(await lire(await completer({ modele: MODELES[nom] }))).toEqual([200, JSON.stringify({ texte: "{\n  a: 1," })])
    })
    await avec({ texte: "" }, async () => {
      expect(await lire(await completer())).toEqual(RIEN)
    })
  })

  test("la demande se dit « complétion » à notre serveur, et le fabricant n'en sait rien", async () => {
    for (const modele of Object.values(MODELES)) {
      expect(await lire(await completer({ modele }))).toEqual(REUSSITE)
      expect([modele, banc.journal.at(-1)?.emploi]).toEqual([modele, "completion"])
      const appel = banc.appels.at(-1)
      expect([...(appel?.entetes.keys() ?? [])].filter((nom) => nom.startsWith("x-kua"))).toEqual([])
      expect(appel?.brut).not.toContain("x-kua")
    }
  })

  test("la plus longue demande de l'éditeur, écrite en signes de trois octets, passe chez notre serveur", async () => {
    const ligne = `${"漢".repeat(60)}\n`
    const debut = ligne.repeat(DEBUT_MAX / 60)
    const chemin = `src/${"漢".repeat(1_000)}.ts`
    for (const modele of Object.values(MODELES))
      expect([modele, await lire(await completer({ modele, chemin, debut, fin: `\n${debut}` }))]).toEqual([modele, REUSSITE])
    expect(banc.journal.at(-1)?.emploi).toBe("completion")
  })

  test("un modèle fort est refusé par notre serveur, et rien ne part chez le fabricant", async () => {
    const avant = banc.appels.length
    const modele = `kua/${cleInvente("anthropic")}`
    expect(await lire(await completer({ modele }))).toEqual(refus(502, { erreur: "fournisseur", statut: 400 }))
    expect(banc.appels.length).toBe(avant)
    expect(banc.journal.at(-1)?.cause).toBe("completion_modele")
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

  test("une demande restée sans réponse est abandonnée, et se dit sans statut", async () => {
    await avec({ retenue: () => {} }, async () => {
      expect(await lire(await completer())).toEqual(refus(502, { erreur: "fournisseur", statut: null }))
    })
    expect(await lire(await completer())).toEqual(REUSSITE)
  }, 30_000)

  // Le dernier : le serveur ne revient pas.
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
