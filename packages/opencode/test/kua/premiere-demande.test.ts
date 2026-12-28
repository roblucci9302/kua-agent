// kua_change: ce que pèse la première demande qu'une conversation envoie au modèle, partie par partie.
//
// La couture : le vrai moteur, lancé avec l'environnement que pose l'extension, face à la vraie passerelle dont seul le
// fournisseur est factice. Le corps est lu à l'arrivée sur la passerelle, tel que le moteur l'envoie. Le modèle est le
// Claude Haiku de la table du serveur : c'est son nom qui choisit le texte système.
//
// Unités : octets (UTF-8) et caractères, exacts ; « jetons_estimes » est une ESTIMATION (caractères / 4). Le poids d'une
// partie est celui de son texte, avant l'échappement JSON ; « enveloppe » est le reste (clés, échappement, réglages).
import { afterAll, beforeAll, describe, expect, test } from "bun:test"
import { chmodSync, readFileSync } from "node:fs"
import path from "node:path"
import { consignesDeLArrierePlan, consignesDuShell } from "@/kua/bac-consignes"
import { parametresDuFond, parametresDuShell } from "@/kua/bac-sortie"
import { pourLeModele } from "@/kua/consignes-modele"
import { Params as ChampsDuFond } from "@/kilocode/tool/background-process"
import { ToolJsonSchema } from "@/tool/json-schema"
import { parameterSchema } from "@/tool/shell/prompt"
import { Corps, ENV_DE_L_EXTENSION, lire, monter, texteSysteme, toutFermer } from "./demande-kua"

const DELAI = 180_000
/**
 * Plafonds du corps entier, en caractères : les deux tiers de ce qu'il pesait le 27/12/2026 (80 365 sur Linux, 86 495
 * sur Mac, où le bac ajoute ses consignes), avant les textes courts de src/kua/demande-legere.ts. À BAISSER, jamais à relever sans raison écrite ici : chaque caractère ajouté se paie à chaque
 * conversation.
 */
const PLAFONDS: Partial<Record<NodeJS.Platform, number>> = { linux: 53_570, darwin: 57_660 }
const PLAFOND = PLAFONDS[process.platform] ?? 0

/** Posées aussi par l'extension, sans effet sur la demande (ou seulement sans dossier ouvert). */
const SANS_EFFET = [
  "KILO_SERVER_PASSWORD",
  "KILO_PARENT_PID",
  "KILO_MACHINE_ID",
  "KILO_APP_VERSION",
  "KILO_VSCODE_VERSION",
  "KILOCODE_VERSION",
  "KILOCODE_EDITOR_NAME",
  "KILO_TELEMETRY_HOST_DISABLED",
  "KILO_DISABLE_CODEBASE_INDEXING",
]

// --- Le corps et ses parties ------------------------------------------------------------------------

const poids = (texte: string) => ({ car: texte.length, octets: Buffer.byteLength(texte) })

/** Le texte système découpé en morceaux nommés ; ce qu'aucun nom ne couvre sort en « reste ». */
function morceauxDuSysteme(texte: string) {
  const trouves: { nom: string; debut: number; fin?: number }[] = []
  const exact = (nom: string, morceau: string) => {
    const debut = texte.indexOf(morceau)
    if (debut < 0) throw new Error(`pas pu mesurer : « ${nom} » n'est pas dans le texte système`)
    trouves.push({ nom, debut, fin: debut + morceau.length })
  }
  exact("personnalité (soul.txt)", pourLeModele(lire("packages/opencode/src/kilocode/soul.txt").trim(), "vscode"))
  exact("consignes du modèle (anthropic.txt)", pourLeModele(lire("packages/opencode/src/session/prompt/anthropic.txt"), "vscode"))
  const entre = (nom: string, ouvre: string, ferme: string) => {
    const debut = texte.indexOf(ouvre)
    if (debut < 0) return
    const fin = texte.indexOf(ferme, debut)
    if (fin < 0) throw new Error(`pas pu mesurer : « ${nom} » ne se ferme pas`)
    trouves.push({ nom, debut, fin: fin + ferme.length })
  }
  entre("environnement", "You are powered by the model named", "</env>")
  entre("références du projet", "Project references provide", "</available_references>")
  entre("consignes des serveurs MCP", "<mcp_instructions>", "</mcp_instructions>")
  entre("liste des skills", "Skills provide specialized instructions", "</available_skills>")
  const tableau = texte.indexOf("You share a persistent board")
  if (tableau >= 0) trouves.push({ nom: "consignes du tableau partagé", debut: tableau })
  for (const { index } of texte.matchAll(/^Instructions from: /gm)) trouves.push({ nom: "consignes du projet", debut: index })

  const tries = trouves.toSorted((a, b) => a.debut - b.debut)
  const morceaux: { nom: string; texte: string }[] = []
  let ici = 0
  const reste = (jusqua: number) => {
    const trou = texte.slice(ici, jusqua)
    if (trou.trim()) morceaux.push({ nom: "reste", texte: trou })
  }
  for (const [rang, { nom, debut, fin }] of tries.entries()) {
    reste(debut)
    ici = fin ?? tries[rang + 1]?.debut ?? texte.length
    morceaux.push({ nom, texte: texte.slice(debut, ici) })
  }
  reste(texte.length)
  return morceaux
}

function parties(corps: Corps) {
  const systeme = morceauxDuSysteme(texteSysteme(corps))
  const outils = corps.tools.map((outil) => ({
    nom: outil.name,
    description: outil.description,
    schema: JSON.stringify(outil.input_schema),
  }))
  const messages = corps.messages.flatMap(({ role, content }, rang) =>
    (typeof content === "string" ? [{ type: "text", text: content }] : content).map((bloc) => ({
      nom: `${role} ${rang} : ${bloc.text?.trimStart().startsWith("<environment_details>") ? "environment_details" : bloc.type}`,
      texte: bloc.text ?? JSON.stringify(bloc),
    })),
  )
  return { systeme, outils, messages }
}

/** Les longues lignes écrites dans deux parties au moins. */
function doublons(corps: Corps) {
  const { systeme, outils, messages } = parties(corps)
  const ou = new Map<string, string[]>()
  const toutes = [
    ...systeme,
    ...outils.map((outil) => ({ nom: `outil ${outil.nom}`, texte: outil.description })),
    ...messages,
  ]
  for (const { nom, texte } of toutes) {
    for (const ligne of texte.split("\n").map((brute) => brute.trim())) {
      if (ligne.length < 60) continue
      ou.set(ligne, [...(ou.get(ligne) ?? []), nom])
    }
  }
  return [...ou]
    .filter(([, noms]) => noms.length > 1)
    .map(([ligne, noms]) => ({ car: ligne.length, fois: noms.length, dans: [...new Set(noms)], debut: ligne.slice(0, 80) }))
    .toSorted((a, b) => b.car * (b.fois - 1) - a.car * (a.fois - 1))
}

/** Ce que le bac de Kua ajoute sur un Mac, calculé par ses propres modules à partir de la demande envoyée ailleurs. */
function ajoutDuBac(corps: Corps) {
  const mac = { plateforme: "darwin", client: "vscode" } as const
  const description = (nom: string) => {
    const outil = corps.tools.find((un) => un.name === nom)
    if (!outil) throw new Error(`pas pu mesurer : l'outil ${nom} manque`)
    return outil.description
  }
  const schema = (champs: Parameters<typeof ToolJsonSchema.fromSchema>[0]) =>
    JSON.stringify(ToolJsonSchema.fromSchema(champs)).length
  const shell = parameterSchema("x")
  return {
    bash_description: consignesDuShell(description("bash"), mac).length - description("bash").length,
    bash_schema: schema(parametresDuShell(shell, mac)) - schema(shell),
    background_process_description:
      consignesDeLArrierePlan(description("background_process"), mac).length - description("background_process").length,
    background_process_schema: schema(parametresDuFond(ChampsDuFond, mac)) - schema(ChampsDuFond),
  }
}

function mesure(brut: string) {
  const corps = Corps.parse(JSON.parse(brut))
  const { systeme, outils, messages } = parties(corps)
  const compte = [
    ...systeme.map(({ texte }) => texte),
    ...outils.flatMap(({ description, schema }) => [description, schema]),
    ...messages.map(({ texte }) => texte),
  ].reduce((somme, texte) => somme + texte.length, 0)
  return {
    corps,
    rapport: {
      total: { ...poids(brut), jetons_estimes: Math.round(brut.length / 4) },
      systeme: systeme.map(({ nom, texte }) => ({ nom, ...poids(texte) })),
      outils: outils.map(({ nom, description, schema }) => ({ nom, description: poids(description), schema: poids(schema) })),
      messages: messages.map(({ nom, texte }) => ({ nom, ...poids(texte) })),
      enveloppe: brut.length - compte,
      reste: systeme.filter(({ nom }) => nom === "reste").map(({ texte }) => texte.slice(0, 200)),
    },
  }
}

const ecrireLigne = (nom: string, valeur: unknown) =>
  process.stdout.write(`KUA_MESURE ${nom} ${process.platform} ${JSON.stringify(valeur)}\n`)

// --- Le moteur ----------------------------------------------------------------------------------

let tenu: Awaited<ReturnType<typeof monter>>
let vide: { brut: string; corps: Corps }

beforeAll(async () => {
  tenu = await monter()
}, DELAI)

afterAll(toutFermer, 30_000)

describe("kua premiere demande", () => {
  test("l'environnement joué est celui que l'extension pose", () => {
    const source = lire("packages/kilo-vscode/src/services/cli-backend/server-manager.ts")
    const posees = [...source.matchAll(/\b(KILO[A-Z_]*)(?=:| =)/g)].map(([, nom]) => nom!)
    expect(posees).toContain("KILO_CLIENT")
    const connues = new Set([...Object.keys(ENV_DE_L_EXTENSION), ...SANS_EFFET])
    expect(posees.filter((nom) => !connues.has(nom))).toEqual([])
  })

  test(
    "nominal : projet vide, chaque partie pesée, sous le plafond, identique d'une demande à l'autre",
    async () => {
      const dossier = tenu.projet("vide")
      const session = await tenu.session(dossier)
      const brut = await tenu.envoyer(dossier, session)
      const { corps, rapport } = mesure(brut)
      vide = { brut, corps }
      ecrireLigne("parties", rapport)
      ecrireLigne("doublons", doublons(corps))
      expect(doublons(corps)).toEqual([])
      if (process.platform !== "darwin") ecrireLigne("ajout_du_bac_sur_mac", ajoutDuBac(corps))

      // Le début de la demande (outils et texte système) sert au cache du fournisseur : il ne doit pas bouger.
      const suite = Corps.parse(JSON.parse(await tenu.envoyer(dossier, session, "Encore")))
      const autre = Corps.parse(JSON.parse(await tenu.envoyer(dossier, await tenu.session(dossier))))
      for (const demande of [suite, autre]) {
        expect(demande.tools).toEqual(corps.tools)
        expect(texteSysteme(demande)).toBe(texteSysteme(corps))
      }
      expect(suite.messages[0]).toEqual(corps.messages[0])
      expect(corps.tools.map(({ name }) => name)).toEqual(corps.tools.map(({ name }) => name).toSorted((a, b) => a.localeCompare(b)))

      const eteinte = await monter({ reglages: { sandbox: { enabled: false } } })
      const ailleurs = eteinte.projet("vide")
      const sansProtection = Corps.parse(JSON.parse(await eteinte.envoyer(ailleurs, await eteinte.session(ailleurs))))
      ecrireLigne("protection_eteinte", {
        outils_identiques: JSON.stringify(sansProtection.tools) === JSON.stringify(corps.tools),
        car_outils: JSON.stringify(sansProtection.tools).length - JSON.stringify(corps.tools).length,
        car_systeme: texteSysteme(sansProtection).length - texteSysteme(corps).length,
      })

      expect(brut.length).toBeLessThanOrEqual(PLAFOND)
    },
    DELAI,
  )

  test(
    "limite : un AGENTS.md s'ajoute au texte système pour son poids",
    async () => {
      const consigne = "CONSIGNE-quetzal : répondre en français.\n".repeat(20)
      const dossier = tenu.projet("consigne", { "AGENTS.md": consigne })
      const brut = await tenu.envoyer(dossier, await tenu.session(dossier))
      const { corps, rapport } = mesure(brut)
      ecrireLigne("avec_consigne", { total: rapport.total, systeme: rapport.systeme })
      expect(texteSysteme(corps)).toContain(consigne)
      expect(rapport.systeme.filter(({ nom }) => nom === "consignes du projet")).toHaveLength(1)
      expect(corps.tools).toEqual(vide.corps.tools)
      expect(brut.length).toBeLessThanOrEqual(PLAFOND + consigne.length + 300)
    },
    DELAI,
  )

  test(
    "échec : une consigne illisible : la demande part quand même, sans elle",
    async () => {
      const dossier = tenu.projet("illisible", { "AGENTS.md": "CONSIGNE-ornithorynque\n" })
      chmodSync(path.join(dossier, "AGENTS.md"), 0o000)
      // Sous un compte qui lit tout, l'essai ne prouverait rien.
      expect(() => readFileSync(path.join(dossier, "AGENTS.md"))).toThrow()
      const brut = await tenu.envoyer(dossier, await tenu.session(dossier))
      expect(brut).not.toContain("CONSIGNE-ornithorynque")
      expect(brut).not.toContain("Instructions from:")
      expect(brut.length).toBeLessThanOrEqual(PLAFOND)
    },
    DELAI,
  )
})
