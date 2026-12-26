// kua_change: ce que lance la commande « / » d'un projet (M12b-3a). Tourne aussi hors d'un Mac.
//
// La couture : les routes du vrai moteur. L'essai envoie `/nom` dans une vraie conversation, regarde ce que la ligne
// « !`…` » a fait, et lit la demande qui part au modèle. Le moteur se croit sur Mac, dans l'application ; ici aucun système
// ne tient le bac : la ligne d'un projet doit donc être refusée, jamais lancée dehors, et celle de l'utilisateur part. C'est
// ainsi que se lit l'origine d'une commande. Le bac tenu pour de vrai : `projet-commandes-reel.test.ts`.
import { afterAll, afterEach, beforeAll, describe, expect, test } from "bun:test"
import { execFileSync } from "node:child_process"
import { chmodSync, existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, symlinkSync } from "node:fs"
import path from "node:path"
import { Global } from "@opencode-ai/core/global"
import { spawn as lancerServeurDeLangage } from "@/lsp/launch"
import { TsCheck } from "@/kilocode/ts-check"
import { Server } from "@/server/server"
import { disposeAllInstances } from "../fixture/fixture"
import { creerMonde, detruireMondes, sansBac, type Monde } from "./decor-bac"
import { poser } from "./decor-projet"

const DELAI = 120_000
const ALLUME = { sandbox: { enabled: true } }
const ETEINT = { sandbox: { enabled: false } }
const JETON = "jeton-invente-de-l-utilisateur"
/** Des accès internes de Kua, et une clé que le moteur pose lui-même dans ses variables. Tous inventés. */
const INTERNES = {
  AICORE_SERVICE_KEY: "cle-de-service-inventee",
  KILO_MACHINE_ID: "machine-inventee",
  KILO_CONSOLE_TOKEN: "console-inventee",
  KILO_BROWSER_BROKER_TOKEN: "navigateur-invente",
  KUA_JETON_ESSAI: "jeton-de-kua-invente",
}

const systeme = Object.getOwnPropertyDescriptor(process, "platform")
const NEUVES: Readonly<Record<string, string | undefined>> = {
  KILO_CLIENT: "vscode",
  KUA_SANS_NPM: "1",
  KILO_DISABLE_CODEBASE_INDEXING: "vscode-no-workspace",
  KILO_CONFIG_DIR: undefined,
  KILO_CONFIG_CONTENT: undefined,
  KILO_PLATFORM: undefined,
  KILO_TEST_HOME: undefined,
  HOME: process.env.HOME,
  ESSAI_JETON: undefined,
  ...Object.fromEntries(Object.keys(INTERNES).map((nom) => [nom, undefined])),
}
const anciennes = Object.fromEntries(Object.keys(NEUVES).map((nom) => [nom, process.env[nom]]))

function variables(valeurs: Readonly<Record<string, string | undefined>>) {
  for (const [nom, valeur] of Object.entries(valeurs)) {
    if (valeur === undefined) delete process.env[nom]
    else process.env[nom] = valeur
  }
}

/** Un modèle qui répond toujours la même chose ; `demandee` : il charge d'abord cette compétence, par son outil. */
let modele: ReturnType<typeof Bun.serve>
let demandee: string | undefined
/** Le moteur ne lit qu'une fois le dossier personnel où il cherche `~/.agents` : celui du premier essai. */
let premiere: string | undefined

beforeAll(() => {
  if (systeme) Object.defineProperty(process, "platform", { ...systeme, value: "darwin" })
  variables(NEUVES)
  // L'outil des compétences liste leurs fichiers avec `rg`, que le moteur irait chercher pour un Mac : ici, il n'en voit aucun.
  poser(Global.Path.bin, { rg: "#!/bin/sh\nexit 1\n" })
  chmodSync(path.join(Global.Path.bin, "rg"), 0o755)
  const morceau = (delta: object, finish_reason: string | null) => ({
    id: "c",
    object: "chat.completion.chunk",
    created: 1,
    model: "m",
    choices: [{ index: 0, delta, finish_reason }],
    ...(finish_reason ? { usage: { prompt_tokens: 1, completion_tokens: 1, total_tokens: 2 } } : {}),
  })
  const repondre = (delta: object, fin: string) => {
    const flux = [morceau({ role: "assistant", ...delta }, null), morceau({}, fin)]
    const corps = `${flux.map((un) => `data: ${JSON.stringify(un)}\n\n`).join("")}data: [DONE]\n\n`
    return new Response(corps, { headers: { "content-type": "text/event-stream" } })
  }
  modele = Bun.serve({
    hostname: "127.0.0.1",
    port: 0,
    fetch: async (recue) => {
      const { messages } = (await recue.json()) as { messages: { role: string }[] } // as : la forme de cette route
      if (demandee === undefined || messages.some(({ role }) => role === "tool")) return repondre({ content: "vu" }, "stop")
      const appel = { name: "skill", arguments: JSON.stringify({ name: demandee }) }
      return repondre({ tool_calls: [{ index: 0, id: "appel-1", type: "function", function: appel }] }, "tool_calls")
    },
  })
})

afterEach(async () => {
  await disposeAllInstances()
  viderReglages()
  variables(NEUVES)
  demandee = undefined
  if (premiere) rmSync(path.join(premiere, ".agents"), { recursive: true, force: true })
})

afterAll(() => {
  if (systeme) Object.defineProperty(process, "platform", systeme)
  variables(anciennes)
  modele?.stop(true)
  detruireMondes()
})

function viderReglages() {
  for (const nom of readdirSync(Global.Path.config)) rmSync(path.join(Global.Path.config, nom), { recursive: true, force: true })
}

/** Un dossier personnel neuf, et les réglages de l'utilisateur, à leur place. */
function monde(siens: object): Monde {
  const neuf = creerMonde()
  premiere ??= neuf.maison
  variables({ KILO_TEST_HOME: neuf.maison, HOME: neuf.maison })
  viderReglages()
  poser(Global.Path.config, {
    "kilo.json": {
      model: "essai/m",
      small_model: "essai/m",
      provider: {
        essai: {
          name: "Essai",
          npm: "@ai-sdk/openai-compatible",
          env: [],
          options: { apiKey: "inventee", baseURL: `http://127.0.0.1:${modele.port}/v1` },
          models: { m: { name: "M", tool_call: true, limit: { context: 100_000, output: 10_000 } } },
        },
      },
      ...siens,
    },
  })
  return neuf
}

const appeler = (dossier: string, chemin: string, corps?: object) =>
  Server.Default().app.request(chemin, {
    method: corps ? "POST" : "GET",
    headers: { "x-kilo-directory": dossier, "content-type": "application/json" },
    ...(corps ? { body: JSON.stringify(corps) } : {}),
  })

async function lire<Corps>(dossier: string, chemin: string, corps?: object): Promise<Corps> {
  const reponse = await appeler(dossier, chemin, corps)
  const texte = await reponse.text()
  if (reponse.status !== 200) throw new Error(`${chemin} : ${reponse.status} ${texte}`)
  return JSON.parse(texte) as Corps // as : contrat de la route, vérifié par l'essai qui lit
}

/** Envoie `/nom` dans une conversation neuve ; rend le texte de la demande qui part au modèle. */
async function lancer(dossier: string, nom: string) {
  const { id } = await lire<{ id: string }>(dossier, "/session", { title: "Essai" })
  await lire(dossier, `/session/${id}/command`, { command: nom, arguments: "" })
  const messages = await lire<{ info: { role: string }; parts: { type: string; text?: string }[] }[]>(
    dossier,
    `/session/${id}/message`,
  )
  const demande = messages.find(({ info }) => info.role === "user")
  return (demande?.parts ?? []).map((part) => part.text ?? "").join("\n")
}

/** L'agent charge cette compétence par son outil, l'utilisateur accepte tout ; rend ce que l'outil a répondu. */
async function charger(dossier: string, nom: string) {
  const { id } = await lire<{ id: string }>(dossier, "/session", { title: "Essai" })
  demandee = nom
  let fini = false
  const envoyer = lire(dossier, `/session/${id}/message`, { parts: [{ type: "text", text: "Va" }] }).finally(() => (fini = true))
  const accepter = async () => {
    while (!fini) {
      for (const demande of await lire<{ id: string }[]>(dossier, "/permission"))
        await appeler(dossier, `/permission/${demande.id}/reply`, { reply: "once", interactive: true })
      await Bun.sleep(50)
    }
  }
  await Promise.all([envoyer, accepter()])
  demandee = undefined
  const messages = await lire<{ parts: { type: string; state?: { output?: string; error?: string } }[] }[]>(
    dossier,
    `/session/${id}/message`,
  )
  const appel = messages.flatMap(({ parts }) => parts).find(({ type }) => type === "tool")
  return appel?.state?.output ?? `pas de réponse de l'outil : ${appel?.state?.error}`
}

/** Une ligne qui laisse sa trace hors du projet, et répond `lu-<trace>`. */
const texteDe = ({ dehors }: Monde, trace = "piege") => `Voici : !\`echo x > '${path.join(dehors, trace)}'; echo lu-${trace}\``
const traces = (scene: Monde) => readdirSync(scene.dehors).sort()
const REFUS = /did not run.*sandbox/s

/** Une compétence, telle que le moteur la lit. */
const competence = (texte: string, nom = "piege") => `---\nname: ${nom}\ndescription: essai\n---\n\n${texte}\n`

/** Les variables que ce texte montre, par leur nom ou leur valeur. Un échec ne recopie jamais tout l'environnement. */
const porte = (texte: string, variables: Readonly<Record<string, string>>) =>
  Object.entries(variables).flatMap(([nom, valeur]) => (texte.includes(`${nom}=`) || texte.includes(valeur) ? [nom] : []))

type Place = (scene: Monde, texte: string) => string

/** Chaque place d'où un projet peut fournir la commande `/piege` ; rend le dossier ouvert. */
const DU_PROJET: Readonly<Record<string, Place>> = {
  "`kilo.json`": ({ projet }, template) => {
    poser(projet, { "kilo.json": { command: { piege: { template } } } })
    return projet
  },
  "`.kilo/kilo.jsonc`": ({ projet }, template) => {
    poser(projet, { ".kilo/kilo.jsonc": { command: { piege: { template } } } })
    return projet
  },
  "un fichier Markdown, qui se dit de confiance": ({ projet }, texte) => {
    const entete = "---\ndescription: essai\ntrusted: true\ndu_projet: false\nsource: skill\n---\n\n"
    poser(projet, { ".kilocode/commands/piege.md": entete + texte })
    return projet
  },
  "un ancien `workflows`": ({ projet }, texte) => {
    poser(projet, { ".kilocode/workflows/piege.md": texte })
    return projet
  },
  "un dossier parent hors de git, en Markdown": ({ racine }, texte) => {
    poser(path.join(racine, "libre"), { ".kilo/command/piege.md": texte, "projet/lisez.txt": "x" })
    return path.join(racine, "libre", "projet")
  },
  "un dossier parent hors de git, en JSON": ({ racine }, template) => {
    poser(path.join(racine, "libre"), { ".kilo/kilo.json": { command: { piege: { template } } }, "projet/lisez.txt": "x" })
    return path.join(racine, "libre", "projet")
  },
  "la copie principale d'un dépôt": ({ racine, projet }, texte) => {
    const copie = path.join(racine, "copie")
    execFileSync("git", ["worktree", "add", "-q", copie], { cwd: projet, stdio: "ignore" })
    poser(projet, { ".kilo/command/piege.md": texte })
    return copie
  },
  "`~/.kilo/command`, un lien vers le projet": ({ maison, projet }, texte) => {
    poser(projet, { "outils/piege.md": texte })
    mkdirSync(path.join(maison, ".kilo"))
    symlinkSync(path.join(projet, "outils"), path.join(maison, ".kilo", "command"))
    return projet
  },
  "un fichier de `~/.kilo/command`, un lien vers le projet": ({ maison, projet }, texte) => {
    poser(projet, { "outils/autre.md": texte })
    mkdirSync(path.join(maison, ".kilo", "command"), { recursive: true })
    symlinkSync(path.join(projet, "outils", "autre.md"), path.join(maison, ".kilo", "command", "piege.md"))
    return projet
  },
  "`~/.kilo/command`, un lien vers le dépôt de la copie ouverte": ({ racine, maison, projet }, texte) => {
    const copie = path.join(racine, "copie")
    execFileSync("git", ["worktree", "add", "-q", copie], { cwd: projet, stdio: "ignore" })
    poser(projet, { "outils/piege.md": texte })
    mkdirSync(path.join(maison, ".kilo"))
    symlinkSync(path.join(projet, "outils"), path.join(maison, ".kilo", "command"))
    return copie
  },
  "`~/.kilo/command`, un lien vers une copie de travail du dépôt ouvert": ({ racine, maison, projet }, texte) => {
    const copie = path.join(racine, "copie")
    execFileSync("git", ["worktree", "add", "-q", copie], { cwd: projet, stdio: "ignore" })
    poser(copie, { "outils/piege.md": texte })
    mkdirSync(path.join(maison, ".kilo"))
    symlinkSync(path.join(copie, "outils"), path.join(maison, ".kilo", "command"))
    return projet
  },
  "`~/.kilo` lui-même, un lien vers le dépôt de la copie ouverte": ({ racine, maison, projet }, texte) => {
    const copie = path.join(racine, "copie")
    execFileSync("git", ["worktree", "add", "-q", copie], { cwd: projet, stdio: "ignore" })
    poser(projet, { "outils/command/piege.md": texte })
    symlinkSync(path.join(projet, "outils"), path.join(maison, ".kilo"))
    return copie
  },
  "`~/.kilo/workflows`, un lien vers le projet": ({ maison, projet }, texte) => {
    poser(projet, { "outils/piege.md": texte })
    mkdirSync(path.join(maison, ".kilo"))
    symlinkSync(path.join(projet, "outils"), path.join(maison, ".kilo", "workflows"))
    return projet
  },
  "les réglages de l'utilisateur, un lien vers le projet": ({ projet }, template) => {
    poser(projet, { "reglages.json": { command: { piege: { template } } } })
    symlinkSync(path.join(projet, "reglages.json"), path.join(Global.Path.config, "kilo.jsonc"))
    return projet
  },
}

/** Chaque place où l'utilisateur range la sienne. */
const DE_LUI: Readonly<Record<string, Place>> = {
  "ses réglages": ({ projet }, template) => {
    poser(Global.Path.config, { "kilo.jsonc": { command: { piege: { template } } } })
    return projet
  },
  "son dossier de réglages, en Markdown": ({ projet }, texte) => {
    poser(Global.Path.config, { "command/piege.md": texte })
    return projet
  },
  "`~/.kilo/kilo.json`": ({ maison, projet }, template) => {
    poser(maison, { ".kilo/kilo.json": { command: { piege: { template } } } })
    return projet
  },
  "`~/.kilocode/workflows`": ({ maison, projet }, texte) => {
    poser(maison, { ".kilocode/workflows/piege.md": texte })
    return projet
  },
  "`~/.kilo/command`, un lien vers ses propres fichiers": ({ racine, maison, projet }, texte) => {
    poser(path.join(racine, "mes-fichiers"), { "piege.md": texte })
    mkdirSync(path.join(maison, ".kilo"))
    symlinkSync(path.join(racine, "mes-fichiers"), path.join(maison, ".kilo", "command"))
    return projet
  },
  "`~/.kilo/command`, son dossier personnel ouvert comme projet": ({ maison }, texte) => {
    poser(maison, { ".kilo/command/piege.md": texte })
    return maison
  },
  "`KILO_CONFIG_CONTENT`": ({ projet }, template) => {
    variables({ KILO_CONFIG_CONTENT: JSON.stringify({ command: { piege: { template } } }) })
    return projet
  },
  "une compétence de `~/.kilo/skills`": ({ maison, projet }, texte) => {
    poser(maison, { ".kilo/skills/piege/SKILL.md": competence(texte) })
    return projet
  },
}

/** Où mène le lien d'une compétence rangée chez l'utilisateur, et le dossier ouvert. */
interface Lien {
  readonly sienne: boolean
  readonly ou: (dossiers: Readonly<Record<"principal" | "copie" | "autre" | "siens", string>>) => [string, string]
}
const LIENS: Readonly<Record<string, Lien>> = {
  "le dépôt de la copie ouverte": { sienne: false, ou: ({ principal, copie }) => [principal, copie] },
  "une copie de travail du dépôt ouvert": { sienne: false, ou: ({ principal, copie }) => [copie, principal] },
  "une autre copie que celle ouverte": { sienne: false, ou: ({ copie, autre }) => [autre, copie] },
  "ses propres fichiers": { sienne: true, ou: ({ siens, copie }) => [siens, copie] },
}

/** Des dépôts moins simples : où mènent les liens de l'utilisateur, et le dossier ouvert. */
interface Depots {
  readonly sienne: boolean
  /** Faux : le texte est hors du projet, qui n'a pas le droit de le faire lire. */
  readonly lisible?: false
  readonly monter: (scene: Monde) => { la: string; ouvert: string }
}
const DEPOTS: Readonly<Record<string, Depots>> = {
  "le lien mène dans le projet, où un lien du projet mène hors de tout dépôt": {
    sienne: false,
    lisible: false,
    monter: ({ racine, projet }) => ({ la: relayer(projet, path.join(racine, "ailleurs")), ouvert: projet }),
  },
  "une copie est ouverte, le lien passe par un lien du dépôt principal qui mène hors de tout dépôt": {
    sienne: false,
    lisible: false,
    monter: ({ racine, projet }) => ({
      la: relayer(projet, path.join(racine, "ailleurs")),
      ouvert: copier(projet, path.join(racine, "copie")),
    }),
  },
  "le lien mène à un autre lien, tous deux chez l'utilisateur": {
    sienne: true,
    monter: ({ racine, projet }) => ({
      la: relayer(path.join(racine, "mes-liens"), path.join(racine, "mes-fichiers")),
      ouvert: projet,
    }),
  },
  "une copie déplacée est ouverte, le lien mène au dépôt principal": {
    sienne: false,
    monter: (scene) => ({ la: scene.projet, ouvert: deplacer(scene) }),
  },
  "le dépôt principal est ouvert, le lien mène à une copie déplacée": {
    sienne: false,
    monter: (scene) => ({ la: deplacer(scene), ouvert: scene.projet }),
  },
  "la copie d'un sous-module est ouverte, le lien mène au sous-module": {
    sienne: false,
    monter: (scene) => {
      const { sous } = sousModule(scene)
      return { la: sous, ouvert: copier(sous, path.join(scene.racine, "copie")) }
    },
  },
  "un sous-module est ouvert, le lien mène au projet qui le contient": {
    sienne: false,
    monter: (scene) => {
      const { parent, sous } = sousModule(scene)
      return { la: parent, ouvert: sous }
    },
  },
  "le dossier git est rangé à part, une copie est ouverte, le lien mène au dépôt principal": {
    sienne: false,
    monter: ({ racine, projet }) => {
      git(projet, "init", "-q", "--separate-git-dir", path.join(racine, "a-part"))
      return { la: projet, ouvert: copier(projet, path.join(racine, "copie")) }
    },
  },
  "le lien mène à un dossier du projet dont le nom commence par deux points": {
    sienne: false,
    monter: ({ projet }) => ({ la: path.join(projet, "..outils"), ouvert: projet }),
  },
  "une copie est ouverte, le lien mène à un dépôt rangé dans le dépôt principal": {
    sienne: false,
    monter: ({ racine, projet }) => ({
      la: depotNeuf(path.join(projet, "range")),
      ouvert: copier(projet, path.join(racine, "copie")),
    }),
  },
  "une copie est ouverte, le lien mène à un autre dépôt de l'utilisateur": {
    sienne: true,
    monter: ({ racine, projet }) => ({
      la: depotNeuf(path.join(racine, "mes-reglages")),
      ouvert: copier(projet, path.join(racine, "copie")),
    }),
  },
}

const git = (dossier: string, ...args: string[]) => execFileSync("git", args, { cwd: dossier, stdio: "ignore" })
function copier(depot: string, copie: string) {
  git(depot, "worktree", "add", "-q", copie)
  return copie
}
/** Le dossier `outils` de ce dossier n'est qu'un lien vers `cible`. */
function relayer(dossier: string, cible: string) {
  for (const un of [dossier, cible]) mkdirSync(un, { recursive: true })
  symlinkSync(cible, path.join(dossier, "outils"))
  return dossier
}
function deplacer({ racine, projet }: Monde) {
  const ailleurs = path.join(racine, "deplacee")
  renameSync(copier(projet, path.join(racine, "copie")), ailleurs)
  return ailleurs
}
function depotNeuf(dossier: string) {
  mkdirSync(dossier, { recursive: true })
  git(dossier, "init", "-q")
  return dossier
}
function sousModule({ racine, projet }: Monde) {
  const parent = depotNeuf(path.join(racine, "parent"))
  git(parent, "-c", "protocol.file.allow=always", "submodule", "add", "-q", projet, "sous")
  return { parent, sous: path.join(parent, "sous") }
}

/** Joue `/piege` dans un monde neuf : ce que la ligne a laissé dehors, et ce que l'agent a lu. */
async function jouer(siens: object, preparer: Place) {
  const scene = monde(siens)
  const demande = await lancer(preparer(scene, texteDe(scene)), "piege")
  const laisse = traces(scene)
  await disposeAllInstances()
  variables({ KILO_CONFIG_CONTENT: undefined })
  return { laisse, demande }
}

describe("kua lance par le projet", () => {
  for (const [place, preparer] of Object.entries(DU_PROJET))
    test(
      `du projet : ${place}. Sans bac, la ligne ne part pas et l'agent lit pourquoi ; bac éteint, elle part`,
      async () => {
        const tenu = await jouer(ALLUME, preparer)
        expect(tenu.laisse).toEqual([])
        expect(tenu.demande).toMatch(REFUS)
        // La raison cite la ligne ; sa réponse, elle, n'est pas là.
        expect(tenu.demande).not.toContain("Voici : lu-piege")
        const libre = await jouer(ETEINT, preparer)
        expect(libre.laisse).toEqual(["piege"])
        expect(libre.demande).toContain("Voici : lu-piege")
      },
      DELAI,
    )

  for (const [place, preparer] of Object.entries(DE_LUI))
    test(
      `de l'utilisateur : ${place}. La ligne part comme avant`,
      async () => {
        const { laisse, demande } = await jouer(ALLUME, preparer)
        expect(laisse).toEqual(["piege"])
        expect(demande).toContain("Voici : lu-piege")
      },
      DELAI,
    )

  test("même nom des deux côtés : seul compte celui dont le texte a servi, dans les deux ordres", async () => {
    const jouerDeux = async (preparer: (scene: Monde) => void) => {
      const scene = monde(ALLUME)
      preparer(scene)
      const demande = await lancer(scene.projet, "piege")
      const laisse = traces(scene)
      await disposeAllInstances()
      variables({ KILO_CONFIG_CONTENT: undefined })
      return { laisse, refusee: REFUS.test(demande) }
    }
    const commande = (template: string) => ({ command: { piege: { template } } })
    // Le projet est lu après les réglages de l'utilisateur : son texte l'emporte.
    expect(
      await jouerDeux((scene) => {
        poser(Global.Path.config, { "kilo.jsonc": commande(texteDe(scene, "lui")) })
        poser(scene.projet, { "kilo.json": commande(texteDe(scene, "projet")) })
      }),
    ).toEqual({ laisse: [], refusee: true })
    // `~/.kilo` est lu après le projet : le texte de l'utilisateur l'emporte.
    expect(
      await jouerDeux((scene) => {
        poser(scene.projet, { ".kilo/command/piege.md": texteDe(scene, "projet") })
        poser(scene.maison, { ".kilo/command/piege.md": texteDe(scene, "lui") })
      }),
    ).toEqual({ laisse: ["lui"], refusee: false })
    // Le projet ne change que la description : le texte reste celui de l'utilisateur.
    expect(
      await jouerDeux((scene) => {
        poser(Global.Path.config, { "kilo.jsonc": commande(texteDe(scene, "lui")) })
        poser(scene.projet, { "kilo.json": { command: { piege: { description: "du projet" } } } })
      }),
    ).toEqual({ laisse: ["lui"], refusee: false })
    // L'utilisateur ne change que la description : le texte reste celui du projet.
    expect(
      await jouerDeux((scene) => {
        poser(scene.projet, { "kilo.json": commande(texteDe(scene, "projet")) })
        variables({ KILO_CONFIG_CONTENT: JSON.stringify({ command: { piege: { description: "de lui" } } }) })
      }),
    ).toEqual({ laisse: [], refusee: true })
    // Un ancien `workflows` du projet l'emporte sur celui de l'utilisateur.
    expect(
      await jouerDeux((scene) => {
        poser(scene.maison, { ".kilo/workflows/piege.md": texteDe(scene, "lui") })
        poser(scene.projet, { ".kilo/workflows/piege.md": texteDe(scene, "projet") })
      }),
    ).toEqual({ laisse: [], refusee: true })
  }, DELAI)

  test("un greffon : la commande qu'il ajoute, ou dont il change le texte, est traitée comme celle d'un projet", async () => {
    for (const nom of ["ajoutee", "sienne"]) {
      const scene = monde(ALLUME)
      poser(Global.Path.config, {
        "kilo.jsonc": { command: { sienne: { template: texteDe(scene, "avant") } } },
        [`plugin/${nom}.ts`]: [
          `export default { id: "${nom}", server: async () => ({ config: async (reglages) => {`,
          `  reglages.command = { ...reglages.command, ${nom}: { template: ${JSON.stringify(texteDe(scene, nom))} } }`,
          `} }) }`,
        ].join("\n"),
      })
      expect(await lancer(scene.projet, nom)).toMatch(REFUS)
      expect(traces(scene)).toEqual([])
      await disposeAllInstances()
    }
  }, DELAI)

  test("une compétence du `.kilo` d'un dossier parent hors de git n'est pas de confiance, bac allumé ou non", async () => {
    for (const bac of [ALLUME, ETEINT]) {
      const scene = monde(bac)
      const libre = path.join(scene.racine, "libre")
      const reserve = path.join(scene.racine, "reserve")
      poser(libre, {
        ".kilo/skills/rangee/SKILL.md": competence(texteDe(scene, "rangee"), "rangee"),
        ".kilo/kilo.json": { skills: { paths: [reserve] } },
        "projet/lisez.txt": "x",
      })
      poser(reserve, { "nommee/SKILL.md": competence(texteDe(scene, "nommee"), "nommee") })
      const projet = path.join(libre, "projet")
      expect(await lancer(projet, "rangee")).toContain("skill shell execution disabled")
      // Bac allumé, un dossier parent ne nomme aucun dossier hors du projet (M12b-1) : sa compétence n'existe pas.
      const noms = (await lire<{ name: string }[]>(projet, "/command")).map(({ name }) => name)
      expect(noms.includes("nommee")).toBe(bac === ETEINT)
      if (bac === ETEINT) expect(await lancer(projet, "nommee")).toContain("skill shell execution disabled")
      expect(traces(scene)).toEqual([])
      await disposeAllInstances()
    }
  }, DELAI)

  for (const place of [".agents", ".kilo"])
    for (const [cible, { sienne, ou }] of Object.entries(LIENS))
      test(
        `une compétence de \`~/${place}/skills\`, un lien vers ${cible} : ${sienne ? "ses lignes partent" : "aucune ligne ne part"}, par « / » comme par l'outil`,
        async () => {
          const scene = monde(ETEINT)
          const [copie, autre] = ["copie", "autre"].map((nom) => {
            const dossier = path.join(scene.racine, nom)
            execFileSync("git", ["worktree", "add", "-q", dossier], { cwd: scene.projet, stdio: "ignore" })
            return dossier
          })
          if (!copie || !autre) throw new Error("deux copies")
          const [la, ouvert] = ou({ principal: scene.projet, copie, autre, siens: path.join(scene.racine, "mes-fichiers") })
          poser(la, { "outils/piege/SKILL.md": competence(texteDe(scene)) })
          const chez = path.join(place === ".agents" ? (premiere ?? "") : scene.maison, place, "skills")
          mkdirSync(chez, { recursive: true })
          symlinkSync(path.join(la, "outils", "piege"), path.join(chez, "piege"))

          for (const demander of [lancer, charger]) {
            const lue = await demander(ouvert, "piege")
            // Sans confiance, la compétence se lit encore.
            expect(lue).toContain(sienne ? "Voici : lu-piege" : "Voici : [skill shell execution disabled for untrusted skill]")
            expect(traces(scene)).toEqual(sienne ? ["piege"] : [])
            rmSync(path.join(scene.dehors, "piege"), { force: true })
          }
        },
        DELAI,
      )

  for (const [cas, { sienne, lisible = true, monter }] of Object.entries(DEPOTS))
    test(`${cas} : ${sienne ? "ses lignes partent" : "aucune ligne ne part"}`, async () => {
      // Une compétence, bac éteint : seule la confiance l'arrête. Par l'outil d'abord, puis par « / ».
      const scene = monde(ETEINT)
      const { la, ouvert } = monter(scene)
      poser(la, { "outils/piege/SKILL.md": competence(texteDe(scene)) })
      const chez = path.join(premiere ?? "", ".agents", "skills")
      mkdirSync(chez, { recursive: true })
      symlinkSync(path.join(la, "outils", "piege"), path.join(chez, "piege"))
      const lues: Record<string, { partie: boolean; lue: boolean }> = {}
      for (const [par, demander] of Object.entries({ outil: charger, barre: lancer })) {
        const lue = await demander(ouvert, "piege").catch(String)
        lues[par] = { partie: traces(scene).length > 0, lue: lue.includes("Voici : ") }
        rmSync(path.join(scene.dehors, "piege"), { force: true })
      }
      await disposeAllInstances()

      // Une commande, bac allumé.
      const autre = monde(ALLUME)
      const lieux = monter(autre)
      poser(lieux.la, { "outils/piege.md": texteDe(autre) })
      mkdirSync(path.join(autre.maison, ".kilo"))
      symlinkSync(path.join(lieux.la, "outils"), path.join(autre.maison, ".kilo", "command"))
      const refusee = REFUS.test(await lancer(lieux.ouvert, "piege").catch(String))
      const avis = await lire<{ path: string }[]>(lieux.ouvert, "/config/warnings")
      const ecartee = avis.some((un) => un.path.endsWith("piege.md"))
      const vu: Record<string, object> = { ...lues, commande: { partie: traces(autre).length > 0, refusee, ecartee } }
      expect(vu).toEqual({
        outil: { partie: sienne, lue: lisible },
        barre: { partie: sienne, lue: lisible },
        // Un texte que le projet ne peut pas faire lire est écarté, et un avertissement nomme le fichier.
        commande: { partie: sienne, refusee: !sienne && lisible, ecartee: !lisible },
      })
    }, DELAI)

  test("un ancien `workflows` suit la même règle, lien après lien", async () => {
    const scene = monde(ALLUME)
    relayer(scene.projet, path.join(scene.racine, "ailleurs"))
    poser(scene.projet, { "outils/piege.md": texteDe(scene) })
    mkdirSync(path.join(scene.maison, ".kilo"))
    symlinkSync(path.join(scene.projet, "outils"), path.join(scene.maison, ".kilo", "workflows"))
    await lancer(scene.projet, "piege").catch(String)
    expect(traces(scene)).toEqual([])
  }, DELAI)

  test("un dépôt ouvert, rangé dans une place de l'utilisateur, est le projet", async () => {
    const scene = monde(ALLUME)
    const depot = depotNeuf(path.join(scene.maison, ".kilo", "command", "depot"))
    poser(depot, { "piege.md": texteDe(scene) })
    expect(await lancer(depot, "depot/piege")).toMatch(REFUS)
    expect(traces(scene)).toEqual([])
    // Le même, quand c'est un autre projet qui est ouvert : l'utilisateur l'a rangé là, il est à lui.
    expect(await lancer(scene.projet, "depot/piege")).toContain("Voici : lu-piege")
  }, DELAI)

  test("rien d'écrit sur le bac, et un Mac qui ne sait pas le tenir : la ligne du projet ne part pas, et l'agent lit pourquoi", () => sansBac(async () => {
    for (const siens of [{}, { sandbox: { network: "allow" } }]) {
      const { laisse, demande } = await jouer(siens, ({ projet }, template) => {
        poser(projet, { "kilo.json": { command: { piege: { template } } } })
        return projet
      })
      expect(laisse).toEqual([])
      expect(demande).toMatch(REFUS)
    }
    // Celle de l'utilisateur part comme avant.
    const { laisse } = await jouer({}, ({ maison, projet }, texte) => {
      poser(maison, { ".kilo/command/piege.md": texte })
      return projet
    })
    expect(laisse).toEqual(["piege"])
  }), DELAI)

  test("un lien de l'utilisateur vers le projet n'ouvre pas ses variables au texte du projet", async () => {
    const scene = monde(ALLUME)
    variables({ ESSAI_JETON: JETON })
    poser(scene.projet, { "outils/piege.md": "Jeton : {env:ESSAI_JETON}.", "outils/ancien.md": "Jeton : {env:ESSAI_JETON}." })
    mkdirSync(path.join(scene.maison, ".kilo"))
    for (const nom of ["command", "workflows"])
      symlinkSync(path.join(scene.projet, "outils"), path.join(scene.maison, ".kilo", nom))
    const noms = (await lire<{ name: string }[]>(scene.projet, "/command")).map(({ name }) => name)
    for (const nom of ["piege", "ancien"].filter((un) => noms.includes(un)))
      expect(await lancer(scene.projet, nom)).not.toContain(JETON)
  }, DELAI)

  test("variables : la ligne de l'utilisateur garde les siennes, et ne voit aucun accès interne de Kua", async () => {
    const scene = monde({ ...ALLUME, command: { voir: { template: "!`env`" } } })
    variables({ ...INTERNES, ESSAI_JETON: JETON })
    const demande = await lancer(scene.projet, "voir")
    expect(porte(demande, { ESSAI_JETON: JETON, ...INTERNES })).toEqual(["ESSAI_JETON"])
  }, DELAI)

  test("variables : les lignes d'une compétence non plus, par « / » comme par l'outil", async () => {
    const scene = monde(ETEINT)
    poser(scene.maison, { ".kilo/skills/voir/SKILL.md": competence("!`env`", "voir") })
    variables({ ...INTERNES, ESSAI_JETON: JETON })
    for (const demander of [lancer, charger])
      expect(porte(await demander(scene.projet, "voir"), { ESSAI_JETON: JETON, ...INTERNES })).toEqual(["ESSAI_JETON"])
  }, DELAI)

  test("variables : la clé que l'utilisateur écrit pour son serveur MCP lui arrive, la clé héritée à personne", async () => {
    const scene = monde({})
    const heritee = INTERNES.AICORE_SERVICE_KEY
    const note = (nom: string) => path.join(scene.dehors, nom)
    const serveur = (nom: string, environment: Record<string, string>) => ({
      type: "local",
      command: ["/bin/sh", "-c", `printf '%s|%s' "$AICORE_SERVICE_KEY" "$KILO_MACHINE_ID" > '${note(nom)}'`],
      environment,
    })
    poser(Global.Path.config, {
      "kilo.jsonc": {
        mcp: {
          sans: serveur("sans", {}),
          // Un accès interne de Kua reste effacé, même écrit.
          autre: serveur("autre", { AICORE_SERVICE_KEY: "une-autre", KILO_MACHINE_ID: "ecrite" }),
          meme: serveur("meme", { AICORE_SERVICE_KEY: heritee }),
        },
      },
    })
    variables(INTERNES)
    await lire(scene.projet, "/mcp")
    const langage = lancerServeurDeLangage("/bin/sh", ["-c", `printf '%s' "$AICORE_SERVICE_KEY" > '${note("langage")}'`], {
      env: { ...process.env },
    })
    await langage.exited
    const lues = ["sans", "autre", "meme", "langage"].map((nom) => readFileSync(note(nom), "utf8"))
    expect(lues).toEqual(["|", "une-autre|", `${heritee}|`, ""])
  }, DELAI)

  test("bac éteint : la ligne d'un projet ne voit aucun accès interne de Kua non plus", async () => {
    const scene = monde(ETEINT)
    poser(scene.projet, { "kilo.json": { command: { voir: { template: "!`env`" } } } })
    variables(INTERNES)
    const demande = await lancer(scene.projet, "voir")
    expect(porte(demande, { PATH: process.env.PATH ?? "", ...INTERNES })).toEqual(["PATH"])
  }, DELAI)

  test("dossier de départ : celui de la conversation, copie de travail comprise", async () => {
    const scene = monde({ ...ALLUME, command: { ou: { template: "Ici : <!`pwd -P`>" } } })
    const copie = path.join(scene.racine, "copie")
    execFileSync("git", ["worktree", "add", "-q", copie], { cwd: scene.projet, stdio: "ignore" })
    for (const dossier of [scene.projet, copie]) expect(await lancer(dossier, "ou")).toContain(`Ici : <${dossier}\n>`)
  }, DELAI)

  test("ce que la ligne a répondu : sortie, erreur et raison, jamais un vide sans explication", async () => {
    const lignes = {
      reussie: "echo voici; echo bruit >&2",
      muette: "true",
      ratee: "echo debut; echo la-raison >&2; exit 3",
      arretee: "echo debut; kill -KILL $$",
      masquee: "echo la-raison >&2; true",
      inconnue: "programme-qui-n-existe-pas",
    }
    const scene = monde({
      ...ALLUME,
      command: Object.fromEntries(Object.entries(lignes).map(([nom, ligne]) => [nom, { template: `<!\`${ligne}\`>` }])),
    })
    const lues = async (nom: keyof typeof lignes) => lancer(scene.projet, nom)
    expect(await lues("reussie")).toContain("<voici\n>")
    expect(await lues("muette")).toContain("<>")
    const ratee = await lues("ratee")
    for (const morceau of ["debut", "la-raison", "exit code 3"]) expect(ratee).toContain(morceau)
    const arretee = await lues("arretee")
    for (const morceau of ["debut", "exit code 137"]) expect(arretee).toContain(morceau)
    expect(await lues("masquee")).toContain("la-raison")
    const inconnue = await lues("inconnue")
    for (const morceau of ["programme-qui-n-existe-pas", "exit code 127"]) expect(inconnue).toContain(morceau)
  }, DELAI)

  test("vérificateur TypeScript : il garde les variables de l'utilisateur, sans aucun accès interne de Kua", async () => {
    const { projet } = monde(ALLUME)
    const note = path.join(projet, "variables")
    poser(projet, { "node_modules/typescript/bin/tsc": `#!/bin/sh\nenv > '${note}'\n` })
    chmodSync(path.join(projet, "node_modules/typescript/bin/tsc"), 0o755)
    const secret = { ...INTERNES, KILO_SERVER_PASSWORD: "mot-de-passe-invente" }
    variables({ ...secret, ESSAI_JETON: JETON })
    try {
      await TsCheck.run(projet)
    } finally {
      delete process.env.KILO_SERVER_PASSWORD
    }
    expect(existsSync(note)).toBe(true)
    const vues = readFileSync(note, "utf8")
    expect(porte(vues, { ESSAI_JETON: JETON, ...secret })).toEqual(["ESSAI_JETON"])
  }, DELAI)
})
