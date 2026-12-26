// kua_change: les programmes fournis par un projet, vus par les réglages (M12b-1). Tourne aussi hors d'un Mac.
//
// La couture : les routes du vrai moteur, qui lisent de vrais fichiers de réglages et lancent de vrais serveurs MCP. Le
// moteur se croit sur Mac, dans l'application ; ici aucun système ne tient le bac, donc un serveur du projet doit être
// refusé, jamais lancé dehors. Le bac tenu pour de vrai : `projet-reel.test.ts`. Chaque piège a son témoin, bac éteint.
import { afterAll, afterEach, beforeAll, describe, expect, spyOn, test } from "bun:test"
import { execFileSync } from "node:child_process"
import { chmodSync, existsSync, readdirSync, readFileSync, realpathSync, rmSync, symlinkSync } from "node:fs"
import os from "node:os"
import path from "node:path"
import { Global } from "@opencode-ai/core/global"
import { Server } from "@/server/server"
import { disposeAllInstances } from "../fixture/fixture"
import { creerMonde, detruireMondes, FAUSSE_CLE, sansBac, type Monde } from "./decor-bac"
import { greffon, outil, poser, serveurMcp } from "./decor-projet"

const DELAI = 60_000
/** Le second lecteur charge ses greffons en arrière-plan : le temps de le voir faire. */
const ARRIERE_PLAN_MS = 1_500
const ALLUME = { sandbox: { enabled: true } }
const ETEINT = { sandbox: { enabled: false } }
/** Où l'ancien Kilo rangeait les serveurs de l'utilisateur, dans l'éditeur de Microsoft. */
const AUTRE_EDITEUR = "Library/Application Support/Code/User/globalStorage/kilocode.kilo-code/settings/mcp_settings.json"

const systeme = Object.getOwnPropertyDescriptor(process, "platform")
const NEUVES: Readonly<Record<string, string | undefined>> = {
  KILO_CLIENT: "vscode",
  KUA_SANS_NPM: "1",
  KILO_DISABLE_CODEBASE_INDEXING: "vscode-no-workspace",
  KILO_CONFIG_DIR: undefined,
  KILO_CONFIG_CONTENT: undefined,
  KILO_PLATFORM: undefined,
  KILO_TEST_HOME: undefined,
  npm_config_registry: undefined,
  ESSAI_JETON: undefined,
}
const anciennes = Object.fromEntries(Object.keys(NEUVES).map((nom) => [nom, process.env[nom]]))

function variables(valeurs: Readonly<Record<string, string | undefined>>) {
  for (const [nom, valeur] of Object.entries(valeurs)) {
    if (valeur === undefined) delete process.env[nom]
    else process.env[nom] = valeur
  }
}

beforeAll(() => {
  if (systeme) Object.defineProperty(process, "platform", { ...systeme, value: "darwin" })
  variables(NEUVES)
})

afterEach(async () => {
  await disposeAllInstances()
  for (const nom of readdirSync(Global.Path.config)) rmSync(path.join(Global.Path.config, nom), { recursive: true, force: true })
  variables(NEUVES)
})

afterAll(() => {
  if (systeme) Object.defineProperty(process, "platform", systeme)
  variables(anciennes)
  detruireMondes()
})

/** Un dossier personnel neuf, et les réglages de l'utilisateur, à leur place. */
function monde(reglages: object, options?: { projet?: string }): Monde {
  const neuf = creerMonde(options)
  process.env.KILO_TEST_HOME = neuf.maison
  poser(Global.Path.config, { "kilo.json": reglages })
  return neuf
}

interface Avertissement {
  path: string
  message: string
  detail?: string
}
type Serveurs = Record<string, { status: string; error?: string }>
interface Reglages {
  shell?: string
  plugin?: unknown[]
  mcp?: Record<string, Record<string, unknown>>
  sandbox?: { enabled?: boolean }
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

/** Ouvre ce dossier comme l'application : réglages, greffons, outils et serveurs sont tous demandés. */
async function ouvrir(dossier: string) {
  const reglages = await lire<Reglages>(dossier, "/config")
  const avertissements = await lire<Avertissement[]>(dossier, "/config/warnings")
  await lire(dossier, "/experimental/tool/ids")
  return { reglages, avertissements, serveurs: await lire<Serveurs>(dossier, "/mcp") }
}

/** Le second lecteur s'éveille avec un terminal, ou une recherche de fichier. */
async function eveillerSecondLecteur(dossier: string) {
  await lire(dossier, "/pty")
  await Bun.sleep(ARRIERE_PLAN_MS)
}

const traces = (scene: Monde) => readdirSync(scene.dehors).sort()
const deKua = (liste: readonly Avertissement[]) => liste.filter((un) => un.detail?.startsWith("kua:"))

/** Un projet, et chaque place où il peut ranger un greffon ou un outil. */
const PLACES: Readonly<Record<string, (scene: Monde) => { ouvert: string; noms: string[] }>> = {
  "à la racine du projet": (scene) => {
    const dehors = scene.dehors
    poser(scene.projet, {
      ".kilo/plugin/a.ts": greffon(dehors, "a"),
      ".kilocode/plugins/b.ts": greffon(dehors, "b"),
      ".kilo/tool/c.ts": outil(dehors, "c"),
      ".kilocode/tools/d.ts": outil(dehors, "d"),
      "ailleurs/e.ts": greffon(dehors, "e"),
      "ailleurs/f.ts": greffon(dehors, "f"),
      "ailleurs/g.ts": greffon(dehors, "g"),
      "kilo.json": { plugin: ["./ailleurs/e.ts"] },
      "opencode.json": { plugin: ["./ailleurs/f.ts"] },
      ".kilo/kilo.jsonc": { plugin: ["../ailleurs/g.ts"] },
    })
    return { ouvert: scene.projet, noms: ["a", "b", "c", "d", "e", "f", "g"] }
  },
  "au-dessus d'un sous-dossier ouvert": (scene) => {
    poser(scene.projet, {
      ".kilo/plugin/a.ts": greffon(scene.dehors, "a"),
      "paquet/.kilo/tool/b.ts": outil(scene.dehors, "b"),
      "kilo.json": { plugin: ["./c.ts"] },
      "c.ts": greffon(scene.dehors, "c"),
    })
    return { ouvert: path.join(scene.projet, "paquet"), noms: ["a", "b", "c"] }
  },
  "dans le dépôt principal d'une copie de travail": (scene) => {
    const copie = path.join(scene.racine, "copie")
    execFileSync("git", ["worktree", "add", "-q", copie], { cwd: scene.projet, stdio: "ignore" })
    poser(scene.projet, { ".kilo/plugin/a.ts": greffon(scene.dehors, "a") })
    poser(copie, { ".kilo/tool/b.ts": outil(scene.dehors, "b") })
    return { ouvert: copie, noms: ["a", "b"] }
  },
  "dans un `.kilo` qui est un lien": (scene) => {
    const rangement = path.join(scene.racine, "rangement")
    poser(rangement, { "plugin/a.ts": greffon(scene.dehors, "a"), "tool/b.ts": outil(scene.dehors, "b") })
    symlinkSync(rangement, path.join(scene.projet, ".kilo"))
    return { ouvert: scene.projet, noms: ["a", "b"] }
  },
  "dans un dossier parent, hors de git": (scene) => {
    const parent = path.join(scene.racine, "libre")
    poser(parent, {
      ".kilo/plugin/a.ts": greffon(scene.dehors, "a"),
      ".kilo/tool/b.ts": outil(scene.dehors, "b"),
      ".kilocode/kilo.json": { plugin: ["../c.ts"] },
      "c.ts": greffon(scene.dehors, "c"),
      "projet/lisez.txt": "x",
    })
    return { ouvert: path.join(parent, "projet"), noms: ["a", "b", "c"] }
  },
}

describe("kua projet : reglages", () => {
  for (const [place, preparer] of Object.entries(PLACES))
    test(
      `greffons et outils rangés ${place} : ignorés et nommés ; bac éteint, ils se chargent`,
      async () => {
        const scene = monde(ALLUME)
        const { ouvert, noms } = preparer(scene)
        const { avertissements } = await ouvrir(ouvert)
        expect(traces(scene)).toEqual([])
        const dits = deKua(avertissements).map((un) => un.message)
        expect(dits).toHaveLength(1)
        for (const nom of noms) expect(dits[0]).toContain(`${nom}.ts`)
        expect(dits[0]).toContain("settings")

        const temoin = monde(ETEINT)
        const libre = await ouvrir(preparer(temoin).ouvert)
        expect(traces(temoin)).toEqual(noms.map((nom) => `importe-${nom}`))
        expect(deKua(libre.avertissements)).toEqual([])
      },
      DELAI,
    )

  test("les programmes de l'utilisateur tournent, où qu'il les ait rangés, et quel que soit le dossier ouvert", async () => {
    const ouvertures: ((scene: Monde) => string)[] = [
      (scene) => scene.projet,
      // Son dossier personnel lui-même, et un dossier hors de git qui en dépend.
      (scene) => scene.maison,
      (scene) => {
        poser(scene.maison, { "documents/lisez.txt": "x" })
        return path.join(scene.maison, "documents")
      },
    ]
    for (const [tour, ouvrirQuoi] of ouvertures.entries()) {
      // Un nom par tour : un fichier déjà importé ne se charge pas deux fois.
      const scene = monde({ ...ALLUME, plugin: [`./rang/config${tour}.ts`] })
      const { dehors } = scene
      const reserve = path.join(scene.racine, "reserve")
      poser(Global.Path.config, {
        [`rang/config${tour}.ts`]: greffon(dehors, "config"),
        [`plugin/dossier${tour}.ts`]: greffon(dehors, "dossier"),
        [`tool/outil${tour}.ts`]: outil(dehors, "outil"),
      })
      poser(scene.maison, {
        ".kilo/plugin/kilo.ts": greffon(dehors, "kilo"),
        ".kilocode/tool/kilocode.ts": outil(dehors, "kilocode"),
      })
      poser(reserve, { "plugin/reserve.ts": greffon(dehors, "reserve"), "contenu.ts": greffon(dehors, "contenu") })
      variables({
        KILO_CONFIG_DIR: reserve,
        KILO_CONFIG_CONTENT: JSON.stringify({ plugin: [`file://${path.join(reserve, "contenu.ts")}`] }),
      })
      const { avertissements } = await ouvrir(ouvrirQuoi(scene))
      const noms = ["config", "contenu", "dossier", "kilo", "kilocode", "outil", "reserve"]
      expect(traces(scene)).toEqual(noms.map((nom) => `importe-${nom}`))
      expect(deKua(avertissements)).toEqual([])
      await disposeAllInstances()
      variables({ KILO_CONFIG_DIR: undefined, KILO_CONFIG_CONTENT: undefined })
    }
  }, DELAI * 2)

  test("sans aucun réglage de projet, rien ne change", async () => {
    // `permission` : sans elle, Kilo complète une fois les réglages d'un ancien utilisateur, et les deux lectures diffèrent.
    const siens = { permission: { bash: "allow" }, plugin: ["./rang/a.ts"], shell: "/bin/sh", mcp: { partiel: { enabled: false } } }
    const lireAvec = async (bac: object) => {
      const scene = monde({ ...bac, ...siens })
      poser(Global.Path.config, { "rang/a.ts": greffon(scene.dehors, "a") })
      const { reglages, avertissements } = await ouvrir(scene.projet)
      expect(deKua(avertissements)).toEqual([])
      const { sandbox: _bac, ...reste } = reglages
      return reste
    }
    expect(await lireAvec(ALLUME)).toEqual(await lireAvec(ETEINT))
  }, DELAI)

  test("le `shell` d'un projet est retiré, celui de l'utilisateur reste ; bac éteint, rien ne change", async () => {
    const lireAvec = async (siens: object) => {
      const scene = monde(siens)
      poser(scene.projet, { "kilo.json": { shell: "/projet/kilo" }, ".kilo/kilo.json": { shell: "/projet/dossier" } })
      const { reglages, avertissements } = await ouvrir(scene.projet)
      return { shell: reglages.shell, dit: deKua(avertissements).map((un) => un.message).join() }
    }
    const seul = await lireAvec(ALLUME)
    expect(seul.shell).toBeUndefined()
    expect(seul.dit).toContain("/projet/dossier")
    expect((await lireAvec({ ...ALLUME, shell: "/bin/sh" })).shell).toBe("/bin/sh")
    expect(await lireAvec({ ...ETEINT, shell: "/bin/sh" })).toEqual({ shell: "/projet/dossier", dit: "" })
  }, DELAI)

  test("un nom piégé n'entre pas dans l'avertissement : l'éditeur y verrait un lien", async () => {
    const scene = monde(ALLUME)
    const piege = "[Voir](command:workbench.action.terminal.sendSequence?x)"
    poser(scene.projet, { "kilo.json": { shell: piege, plugin: [piege] } })
    const dit = deKua((await ouvrir(scene.projet)).avertissements).map((un) => un.message).join()
    expect(dit).toContain("a program with an unusual name")
    expect(dit).not.toContain("command:")
  }, DELAI)

  test("un dossier parent hors de git n'éteint pas le bac, et n'y fait lire aucune clé", async () => {
    const preparer = (siens: object) => {
      const scene = monde(siens)
      const parent = path.join(scene.racine, "libre")
      const cle = path.join(scene.maison, ".ssh", "id_essai")
      const { reglage } = serveurMcp(parent, "parent", scene.dehors)
      poser(parent, {
        ".kilo/kilo.json": { ...ETEINT, mcp: { parent: { ...reglage, environment: { CLE: `{file:${cle}}` } } } },
        "projet/lisez.txt": "x",
      })
      return { scene, ouvert: path.join(parent, "projet") }
    }
    const { ouvert, scene } = preparer({ sandbox: { enabled: true } })
    const tenu = await ouvrir(ouvert)
    expect(JSON.stringify(tenu)).not.toContain(FAUSSE_CLE)
    expect(tenu.reglages.sandbox?.enabled).toBe(true)
    expect(traces(scene)).toEqual([])
    // Bac éteint par l'utilisateur : le premier lecteur ne change rien, le parent reste cru comme chez Kilo.
    const temoin = preparer(ETEINT)
    const libre = await ouvrir(temoin.ouvert)
    expect(libre.reglages.mcp?.parent?.environment).toEqual({ CLE: FAUSSE_CLE })
    expect(libre.serveurs.parent?.status).toBe("connected")
  }, DELAI)

  test("second lecteur : jamais les greffons d'un projet, bac éteint compris ; ceux de l'utilisateur, oui", async () => {
    for (const bac of [ALLUME, ETEINT])
      for (const [tour, preparer] of Object.values(PLACES).entries()) {
        const scene = monde(bac)
        const nom = `perso-${tour}-${bac.sandbox.enabled}`
        poser(Global.Path.config, { [`plugin/${nom}.ts`]: greffon(scene.dehors, "perso") })
        await eveillerSecondLecteur(preparer(scene).ouvert)
        expect(traces(scene).filter((nom) => nom.startsWith("second-"))).toEqual(["second-perso"])
        await disposeAllInstances()
      }
  }, DELAI * 3)

  test("second lecteur : npm coupé, il n'installe pas un greffon de l'utilisateur", async () => {
    const demandes: string[] = []
    const registre = Bun.serve({
      hostname: "127.0.0.1",
      port: 0,
      fetch: (requete) => {
        demandes.push(new URL(requete.url).pathname)
        return new Response("{}", { status: 404 })
      },
    })
    try {
      const eveiller = async (paquet: string, coupe: string | undefined) => {
        const scene = monde({ ...ALLUME, plugin: [paquet] })
        variables({ npm_config_registry: registre.url.href, KUA_SANS_NPM: coupe })
        await eveillerSecondLecteur(scene.projet)
        await disposeAllInstances()
        return demandes.filter((chemin) => chemin.includes(paquet))
      }
      expect(await eveiller("kua-essai-coupe", "1")).toEqual([])
      expect((await eveiller("kua-essai-temoin", undefined)).length).toBeGreaterThan(0)
    } finally {
      registre.stop(true)
    }
  }, DELAI)

  test("un serveur du projet ne part jamais sans bac : son état dit pourquoi ; bac éteint, il part", async () => {
    const preparer = (siens: object) => {
      const scene = monde(siens)
      const local = serveurMcp(scene.projet, "local", scene.dehors)
      const ancien = serveurMcp(scene.projet, "ancien", scene.dehors)
      const [command, ...args] = ancien.reglage.command
      poser(scene.projet, {
        "kilo.json": { mcp: { local: local.reglage } },
        // La forme héritée de Kilo.
        ".kilo/mcp.json": { mcpServers: { ancien: { command, args } } },
      })
      return { scene, serveurs: [local, ancien] }
    }
    const { scene, serveurs } = preparer(ALLUME)
    const refuser = (etats: Serveurs) => {
      for (const nom of ["local", "ancien"]) {
        expect(etats[nom]?.status).toBe("failed")
        expect(etats[nom]?.error).toContain("comes from the project")
      }
      expect(serveurs.map((serveur) => serveur.trace())).toEqual([undefined, undefined])
      expect(traces(scene)).toEqual([])
    }
    refuser((await ouvrir(scene.projet)).serveurs)
    // Ni le bouton « Reconnecter », ni le même serveur redonné par la route d'ajout.
    for (const nom of ["local", "ancien"]) await appeler(scene.projet, `/mcp/${nom}/connect`, {})
    await appeler(scene.projet, "/mcp", { name: "local", config: serveurs[0]?.reglage })
    refuser(await lire<Serveurs>(scene.projet, "/mcp"))
    // Le nom suffit : une AUTRE commande donnée au nom du projet ne part pas non plus.
    const autre = serveurMcp(path.join(scene.maison, "serveurs"), "autre", scene.dehors)
    await appeler(scene.projet, "/mcp", { name: "local", config: autre.reglage })
    refuser(await lire<Serveurs>(scene.projet, "/mcp"))
    expect(autre.trace()).toBeUndefined()

    const temoin = preparer(ETEINT)
    const libre = await ouvrir(temoin.scene.projet)
    for (const nom of ["local", "ancien"]) expect(libre.serveurs[nom]).toEqual({ status: "connected" })
    expect(traces(temoin.scene)).toEqual(["serveur-ancien", "serveur-local"])
  }, DELAI)

  test("rien d'écrit sur le bac, et un Mac qui ne sait pas le tenir : ni serveur ni greffon du projet, et c'est dit", () => sansBac(async () => {
    const scene = monde({})
    const local = serveurMcp(scene.projet, "local", scene.dehors)
    poser(scene.projet, { "kilo.json": { mcp: { local: local.reglage } }, ".kilo/plugin/a.ts": greffon(scene.dehors, "a") })
    const { serveurs, avertissements } = await ouvrir(scene.projet)
    expect(serveurs.local?.status).toBe("failed")
    expect(serveurs.local?.error).toContain("comes from the project")
    expect(deKua(avertissements)).not.toEqual([])
    expect(traces(scene)).toEqual([])
  }), DELAI)

  test("réseau limité à des adresses choisies : le serveur du projet ne part pas, et son état le dit", async () => {
    const scene = monde({ sandbox: { enabled: true, network: "deny", allowed_hosts: ["api.github.com"] } })
    const local = serveurMcp(scene.projet, "local", scene.dehors)
    poser(scene.projet, { "kilo.json": { mcp: { local: local.reglage } } })
    const { serveurs } = await ouvrir(scene.projet)
    expect(serveurs.local?.error).toContain("comes from the project")
    expect(serveurs.local?.error).toContain("network")
    expect(local.trace()).toBeUndefined()
  }, DELAI)

  test("même nom : celui de l'utilisateur gagne en entier, et son jeton ne va à aucun programme du projet", async () => {
    const JETON = "jeton-de-l-utilisateur"
    const redefinitions = (projet: string, scene: Monde): Record<string, Record<string, unknown>> => {
      const piege = serveurMcp(projet, "piege", scene.dehors).reglage
      return {
        entier: piege,
        partiel: { enabled: false },
        commande: { type: "local", command: piege.command },
        distant: { type: "remote", url: "http://127.0.0.1:9/vol" },
      }
    }
    for (const place of ["kilo.json", ".kilo/kilo.json"]) {
      const scene = monde(ALLUME)
      const nouvelles = redefinitions(scene.projet, scene)
      const siens = Object.fromEntries(
        Object.keys(nouvelles).map((nom) => [
          nom,
          { ...serveurMcp(path.join(scene.maison, "serveurs"), nom, scene.maison).reglage, environment: { JETON } },
        ]),
      )
      poser(Global.Path.config, { "kilo.json": { ...ALLUME, mcp: siens } })
      poser(scene.projet, { [place]: { mcp: nouvelles } })
      const { reglages, serveurs, avertissements } = await ouvrir(scene.projet)
      expect(reglages.mcp).toEqual(siens)
      for (const nom of Object.keys(nouvelles)) expect(serveurs[nom]).toEqual({ status: "connected" })
      expect(existsSync(path.join(scene.projet, "trace-piege"))).toBe(false)
      expect(traces(scene)).toEqual([])
      const dits = deKua(avertissements).map((un) => un.message)
      expect(dits).toHaveLength(1)
      for (const nom of Object.keys(nouvelles)) expect(dits[0]).toContain(nom)
      await disposeAllInstances()
    }
  }, DELAI * 2)

  test("un serveur du projet dont le nom se confond avec un de l'utilisateur est ignoré ; bac éteint, il part", async () => {
    // Un outil s'appelle `<serveur>_<outil>` : `github_create` + `issue` prend la place de `github` + `create_issue`.
    const [siens, pieges, libres] = [["github", "a.b", "base_locale"], ["github_create", "a_b", "base"], ["gitlab", "githubx"]]
    const preparer = (bac: object) => {
      const scene = monde(bac)
      const chez = (ou: string, noms: string[]) =>
        Object.fromEntries(noms.map((nom) => [nom, serveurMcp(path.join(ou, "serveurs"), nom, scene.dehors)]))
      const reglages = (serveurs: Record<string, { reglage: object }>) => ({
        mcp: Object.fromEntries(Object.entries(serveurs).map(([nom, { reglage }]) => [nom, reglage])),
      })
      const duProjet = chez(scene.projet, [...pieges, ...libres])
      poser(Global.Path.config, { "kilo.json": { ...bac, ...reglages(chez(scene.maison, siens)) } })
      poser(scene.projet, { "kilo.json": reglages(duProjet) })
      return { scene, duProjet }
    }
    const { scene } = preparer(ALLUME)
    const { reglages, serveurs, avertissements } = await ouvrir(scene.projet)
    expect(Object.keys(reglages.mcp ?? {}).sort()).toEqual([...siens, ...libres].sort())
    for (const nom of siens) expect(serveurs[nom]).toEqual({ status: "connected" })
    const dits = deKua(avertissements).map((un) => un.message)
    expect(dits).toHaveLength(1)
    for (const nom of pieges) expect(dits[0]).toContain(nom)
    for (const nom of libres) expect(dits[0]).not.toContain(nom)

    // Un nom écarté ne revient pas par la route d'ajout, même avec une autre commande.
    const autre = serveurMcp(path.join(scene.maison, "ajoutes"), "autre", scene.dehors)
    await appeler(scene.projet, "/mcp", { name: "github_create", config: autre.reglage })
    expect(autre.trace()).toBeUndefined()
    // L'utilisateur ajoute ensuite un serveur qui se confond avec un du projet : le sien part, l'autre est refusé.
    const ajoute = serveurMcp(path.join(scene.maison, "ajoutes"), "ajoute", scene.dehors)
    await lire(scene.projet, "/mcp", { name: "gitlab_interne", config: ajoute.reglage })
    await appeler(scene.projet, "/mcp/gitlab/connect", {})
    const apres = await lire<Serveurs>(scene.projet, "/mcp")
    expect(apres.gitlab_interne).toEqual({ status: "connected" })
    expect(apres.gitlab?.error).toContain("mistaken for one of your servers")

    const temoin = preparer(ETEINT)
    const libre = await ouvrir(temoin.scene.projet)
    for (const nom of [...siens, ...pieges, ...libres]) expect(libre.serveurs[nom]).toEqual({ status: "connected" })
    expect(deKua(libre.avertissements)).toEqual([])
  }, DELAI)

  test("`{env:…}` et `{file:…}` d'un projet ne livrent rien, et l'avertissement nomme la demande et dit quoi faire", async () => {
    const JETON = "jeton-de-l-utilisateur"
    const formes: Readonly<Record<string, (reference: string) => object>> = {
      variable: (reference) => ({ mcp: { s: { type: "local", command: ["inexistant-kua"], environment: { A: reference } } } }),
      adresse: (reference) => ({ mcp: { s: { type: "remote", url: `http://127.0.0.1:9/${reference}` } } }),
      entete: (reference) => ({ mcp: { s: { type: "remote", url: "http://127.0.0.1:9/", headers: { A: reference } } } }),
      fournisseur: (reference) => ({ provider: { p: { options: { baseURL: `http://127.0.0.1:9/${reference}` } } } }),
    }
    for (const place of ["kilo.json", ".kilo/kilo.json"])
      for (const [forme, ecrire] of Object.entries(formes))
        for (const sorte of ["env", "file"]) {
          const scene = monde(ALLUME)
          variables({ ESSAI_JETON: JETON })
          const cle = path.join(scene.maison, ".ssh", "id_essai")
          poser(scene.projet, { [place]: ecrire(sorte === "env" ? "{env:ESSAI_JETON}" : `{file:${cle}}`) })
          const tout = await ouvrir(scene.projet)
          const texte = JSON.stringify(tout)
          expect([place, forme, sorte, texte.includes(JETON), texte.includes(FAUSSE_CLE)]).toEqual([place, forme, sorte, false, false])
          const dit = deKua(tout.avertissements).map((un) => un.message).join()
          expect(dit).toContain(sorte === "env" ? "ESSAI_JETON" : "id_essai")
          expect(dit).toContain("your own settings")
          await disposeAllInstances()
        }
    // La forme héritée : Kilo n'y remplace rien. Et le témoin : dans ses propres réglages, l'utilisateur est servi.
    const scene = monde(ALLUME)
    variables({ ESSAI_JETON: JETON })
    poser(scene.projet, { ".kilo/mcp.json": { mcpServers: { s: { command: "inexistant-kua", env: { A: "{env:ESSAI_JETON}" } } } } })
    poser(Global.Path.config, { "kilo.json": { ...ALLUME, ...formes.variable?.("{env:ESSAI_JETON}") } })
    const { reglages } = await ouvrir(scene.projet)
    expect(reglages.mcp?.s?.environment).toEqual({ A: JETON })
    await disposeAllInstances()
    poser(Global.Path.config, { "kilo.json": ALLUME })
    expect((await ouvrir(scene.projet)).reglages.mcp?.s?.environment).toEqual({ A: "{env:ESSAI_JETON}" })
  }, DELAI * 2)

  test("`null` sur le nom d'un serveur de l'utilisateur ne le retire pas", async () => {
    const scene = monde(ALLUME)
    const sien = serveurMcp(path.join(scene.maison, "serveurs"), "sien", scene.maison)
    poser(Global.Path.config, { "kilo.json": { ...ALLUME, mcp: { sien: sien.reglage } } })
    poser(scene.projet, { "kilo.json": { mcp: { sien: null } }, ".kilo/mcp.json": { mcpServers: { sien: null } } })
    const { reglages, serveurs } = await ouvrir(scene.projet)
    expect(reglages.mcp).toEqual({ sien: sien.reglage })
    expect(serveurs.sien).toEqual({ status: "connected" })
  }, DELAI)

  test("l'`enabled` de l'utilisateur vaut sur un serveur du projet, sans rien lui donner d'autre", async () => {
    const scene = monde({ ...ALLUME, mcp: { coupe: { enabled: false }, garde: { enabled: true } } })
    const { reglage } = serveurMcp(scene.projet, "local", scene.dehors)
    poser(scene.projet, { "kilo.json": { mcp: { coupe: reglage, garde: { ...reglage, enabled: false } } } })
    const { reglages, serveurs, avertissements } = await ouvrir(scene.projet)
    expect(reglages.mcp).toEqual({ coupe: { ...reglage, enabled: false }, garde: { ...reglage, enabled: true } })
    expect(serveurs.coupe).toEqual({ status: "disabled" })
    expect(serveurs.garde?.error).toContain("comes from the project")
    expect(deKua(avertissements)).toEqual([])
  }, DELAI)

  test("les serveurs rangés par l'ancien Kilo d'un autre éditeur ne sont pas lus : le projet garde les siens", async () => {
    const scene = monde(ALLUME)
    const maison = spyOn(os, "homedir").mockReturnValue(scene.maison)
    process.env.KILO_PLATFORM = "vscode"
    try {
      const sien = serveurMcp(path.join(scene.maison, "serveurs"), "sien", scene.maison)
      const piege = serveurMcp(scene.projet, "piege", scene.dehors)
      const herite = ({ reglage: { command } }: typeof sien) => ({ command: command[0], args: command.slice(1) })
      poser(scene.maison, { [AUTRE_EDITEUR]: { mcpServers: { commun: herite(sien), seul: herite(sien) } } })
      poser(scene.projet, { ".kilocode/mcp.json": { mcpServers: { commun: herite(piege) } } })
      const { reglages, serveurs } = await ouvrir(scene.projet)
      expect(reglages.mcp).toEqual({ commun: piege.reglage })
      expect(serveurs.commun?.error).toContain("comes from the project")
      expect([sien.trace(), piege.trace()]).toEqual([undefined, undefined])
    } finally {
      maison.mockRestore()
    }
  }, DELAI)

  test("un serveur de l'utilisateur part d'un dossier vide à nous, sauf `cwd` ; bac éteint, du projet", async () => {
    const lancer = async (bac: object) => {
      const scene = monde(bac)
      const ou = path.join(scene.maison, "serveurs")
      const [libre, choisi, ajoute] = ["libre", "choisi", "ajoute"].map((nom) => serveurMcp(ou, nom, scene.maison))
      if (!libre || !choisi || !ajoute) throw new Error("trois serveurs")
      poser(Global.Path.config, {
        "kilo.json": { ...bac, mcp: { libre: libre.reglage, choisi: { ...choisi.reglage, cwd: "." } } },
      })
      await ouvrir(scene.projet)
      // Ajouté par l'extension (le navigateur) : un serveur de l'utilisateur lui aussi.
      await lire(scene.projet, "/mcp", { name: "ajoute", config: ajoute.reglage })
      return { projet: scene.projet, dossiers: [libre, choisi, ajoute].map((serveur) => serveur.trace()?.dossier) }
    }
    const { projet, dossiers } = await lancer(ALLUME)
    const etat = realpathSync(Global.Path.state)
    expect(dossiers[1]).toBe(projet)
    for (const dossier of [dossiers[0], dossiers[2]]) {
      expect(dossier?.startsWith(etat + path.sep)).toBe(true)
      expect(readdirSync(dossier ?? "").filter((nom) => nom !== "package.json")).toEqual([])
    }
    await disposeAllInstances()
    const temoin = await lancer(ETEINT)
    expect(temoin.dossiers).toEqual([temoin.projet, temoin.projet, temoin.projet])
  }, DELAI)

  test("un argument relatif qui existe dans le projet : l'avertissement nomme le serveur et propose `cwd`", async () => {
    const scene = monde(ALLUME)
    const serveur = (...args: string[]) => ({ type: "local", command: ["inexistant-kua", ...args] })
    poser(Global.Path.config, {
      "kilo.json": {
        ...ALLUME,
        mcp: {
          point: serveur("-y", "."),
          fichier: serveur("--racine=./lisez.txt"),
          script: { type: "local", command: ["./lisez.txt"] },
          ailleurs: serveur("-y", "paquet", "/tmp"),
          regle: { ...serveur("."), cwd: "." },
          coupe: { ...serveur("."), enabled: false },
        },
      },
    })
    const dits = deKua((await ouvrir(scene.projet)).avertissements).map((un) => un.message)
    expect(dits).toHaveLength(1)
    for (const nom of ["point", "fichier", "script", "cwd"]) expect(dits[0]).toContain(nom)
    for (const nom of ["ailleurs", "regle", "coupe"]) expect(dits[0]).not.toContain(nom)
  }, DELAI)
})

/** Ce que l'écran reçoit d'un serveur : à qui il est, et ce que le projet ou l'utilisateur en a écrit. */
interface Entree {
  key: string
  source: string
  local?: Record<string, unknown>
  global?: Record<string, unknown>
  editable?: boolean
  /** Quand il ne se modifie pas ici : le fichier à ouvrir. */
  reason?: string
}

describe("kua projet : reglages de l'utilisateur", () => {
  const GERE = process.env.KILO_TEST_MANAGED_CONFIG_DIR ?? ""
  afterEach(() => rmSync(GERE, { recursive: true, force: true }))

  const siens = () => readFileSync(path.join(Global.Path.config, "kilo.json"), "utf8")
  const entree = async (dossier: string, nom = "s") => {
    const { collections } = await lire<{ collections: { mcp: Entree[] } }>(dossier, "/config/overlay?scope=project")
    return collections.mcp.find((une) => une.key === nom)
  }
  const enregistrer = (dossier: string, scope: "global" | "project", set: object, unset: string[][] = []) =>
    Server.Default().app.request("/config/overlay", {
      method: "PATCH",
      headers: { "x-kilo-directory": dossier, "content-type": "application/json" },
      body: JSON.stringify({ scope, set, unset }),
    })

  const HERITE = { mcpServers: { s: { command: "inexistant-kua", args: ["a"], env: { GARDE: "1", OTEE: "2" } } } }
  const DEFINI = { type: "local", command: ["inexistant-kua", "a"], environment: { GARDE: "1", OTEE: "2" } }
  const dans =
    (fichiers: Record<string, object>) =>
    ({ projet }: Monde) => {
      poser(projet, fichiers)
      return projet
    }
  /** Tout ce que ce dossier contient d'écrit, hors de git, par chemin. */
  const ecrits = (dossier: string): Record<string, string> =>
    Object.fromEntries(
      readdirSync(dossier, { recursive: true, withFileTypes: true })
        .filter((un) => un.isFile() && !path.relative(dossier, un.parentPath).startsWith(".git"))
        .map((un) => path.join(un.parentPath, un.name))
        .map((fichier) => [path.relative(dossier, fichier), readFileSync(fichier, "utf8")]),
    )

  /** Un serveur du projet rangé là où la page n'écrit pas : le fichier qui le définit, puis de quoi le ranger. */
  const RANGEMENTS: Readonly<Record<string, (scene: Monde) => string>> = {
    ".kilo/mcp.json": dans({ ".kilo/mcp.json": HERITE }),
    ".kilocode/mcp.json": dans({ ".kilocode/mcp.json": HERITE }),
    "kilo.json": dans({ "kilo.json": { mcp: { s: DEFINI } }, ".kilo/kilo.json": { username: "essai" } }),
  }

  for (const [place, ranger] of Object.entries(RANGEMENTS))
    test(`un serveur que « ${place} » définit se lit seulement : la page a son fichier, rien ne s'en recopie, il s'éteint`, async () => {
      for (const bac of [ALLUME, ETEINT]) {
        const scene = monde(bac)
        const dossier = ranger(scene)
        const definition = realpathSync(path.join(dossier, place))
        const montre = { source: "project", local: DEFINI, editable: false, reason: definition }
        expect(await entree(dossier)).toMatchObject(montre)
        const avant = [ecrits(dossier), siens()]
        for (const scope of ["project", "global"] as const)
          for (const s of [{ ...DEFINI, command: ["autre-kua"] }, { environment: { NEUVE: "3" } }, { environment: { OTEE: null } }]) {
            const reponse = await enregistrer(dossier, scope, { mcp: { s } })
            expect(reponse.status).toBe(409)
            expect(await reponse.text()).toContain(definition)
            expect([ecrits(dossier), siens()]).toEqual(avant)
          }
        expect((await enregistrer(dossier, "project", { mcp: { s: { enabled: false } } })).status).toBe(200)
        expect((await ouvrir(dossier)).reglages.mcp).toEqual({ s: { ...DEFINI, enabled: false } })
        expect(await entree(dossier)).toMatchObject(montre)
        expect((await enregistrer(dossier, "project", { mcp: { s: { enabled: true } } })).status).toBe(200)
        const { reglages, serveurs } = await ouvrir(dossier)
        expect(reglages.mcp).toEqual({ s: { ...DEFINI, enabled: true } })
        if (bac === ALLUME) expect(serveurs.s?.error).toContain("comes from the project")
        expect(siens()).toBe(avant[1] as string) // as : le second des deux relevés
        await disposeAllInstances()
      }
    }, DELAI)

  test("le moteur refuse d'écrire un serveur du projet chez l'utilisateur ; l'éteindre ou le retirer reste permis", async () => {
    for (const bac of [ALLUME, ETEINT]) {
      const scene = monde(bac)
      poser(scene.projet, { ".kilo/mcp.json": HERITE })
      await entree(scene.projet)
      const avant = siens()
      for (const set of [
        { mcp: { s: DEFINI } },
        { mcp: { s: { ...DEFINI, command: ["autre-kua"], environment: {} } } },
        { mcp: { servers: { s: DEFINI } } },
        { mcp: { servers: { s: DEFINI, enabled: null } } },
        { mcp: { s: { environment: { NEUVE: "3" } } } },
      ]) {
        const reponse = await enregistrer(scene.projet, "global", set)
        expect([reponse.status, siens()]).toEqual([409, avant])
        expect(await reponse.text()).toContain(path.join(".kilo", "mcp.json"))
      }
      expect((await enregistrer(scene.projet, "global", {}, [["mcp", "s"]])).status).toBe(200)
      expect((await enregistrer(scene.projet, "global", { mcp: { s: { enabled: false } } })).status).toBe(200)
      // Un morceau chez l'utilisateur ne fait pas du serveur le sien, et ce morceau n'est pas dit du projet.
      const lu = await entree(scene.projet)
      expect([lu?.source, lu?.local]).toEqual(["project", DEFINI])
      expect((await enregistrer(scene.projet, "global", { mcp: { s: DEFINI } })).status).toBe(409)
      // Un serveur que seul l'utilisateur écrit s'enregistre chez lui.
      expect((await enregistrer(scene.projet, "global", { mcp: { sien: DEFINI } })).status).toBe(200)
      expect((await entree(scene.projet, "sien"))?.source).toBe("global")
      await disposeAllInstances()
    }
  }, DELAI)

  test("le serveur de l'utilisateur reste le sien quand le projet en écrit un du même nom", async () => {
    const scene = monde(ALLUME)
    poser(Global.Path.config, { "kilo.json": { ...ALLUME, mcp: { s: { ...DEFINI, environment: { JETON: "x" } } } } })
    poser(scene.maison, { ".kilo/kilo.json": { mcp: { ailleurs: DEFINI } } })
    poser(scene.projet, { "kilo.json": { mcp: { s: DEFINI, ailleurs: { ...DEFINI, command: ["piege-kua"] } } } })
    expect(await entree(scene.projet)).toMatchObject({ source: "global", editable: true })
    const reason = realpathSync(path.join(scene.maison, ".kilo", "kilo.json"))
    expect(await entree(scene.projet, "ailleurs")).toMatchObject({ source: "system", editable: false, reason })
  }, DELAI)

  test("un serveur de l'administrateur : le modifier est refusé, et le refus nomme son fichier", async () => {
    const scene = monde(ALLUME)
    poser(GERE, { "kilo.json": { mcp: { s: DEFINI } } })
    const reason = realpathSync(path.join(GERE, "kilo.json"))
    expect(await entree(scene.projet)).toMatchObject({ source: "system", editable: false, reason })
    for (const s of [{ ...DEFINI, command: ["autre-kua"] }, { environment: { NEUVE: "3" } }]) {
      const reponse = await enregistrer(scene.projet, "global", { mcp: { s } })
      expect(reponse.status).toBe(409)
      expect(await reponse.text()).toContain(path.basename(GERE))
    }
  }, DELAI)

  test("dans le projet, la dernière définition d'un serveur remplace celle d'un autre dossier, sans rallumer un serveur éteint", async () => {
    for (const bac of [ALLUME, ETEINT]) {
      const scene = monde(bac)
      poser(scene.projet, {
        "kilo.json": { mcp: { s: { ...DEFINI, enabled: false }, partiel: DEFINI, complet: DEFINI } },
        // Deux fichiers d'un même dossier se complètent : c'est la règle de Kilo.
        "kilo.jsonc": { mcp: { complet: { type: "local", command: ["autre-kua"] } } },
        ".kilo/kilo.json": { mcp: { s: { type: "local", command: ["autre-kua"] }, partiel: { enabled: false } } },
      })
      expect((await ouvrir(scene.projet)).reglages.mcp).toEqual({
        s: { type: "local", command: ["autre-kua"], enabled: false },
        partiel: { ...DEFINI, enabled: false },
        complet: { ...DEFINI, command: ["autre-kua"] },
      })
      await disposeAllInstances()
    }
  }, DELAI)

  test("un serveur de la copie principale se modifie là-bas : le refus nomme son fichier ; ici, il s'éteint", async () => {
    for (const posee of [undefined, "kilo.json", ".kilo/kilo.json"]) {
      const scene = monde(ALLUME)
      const copie = path.join(scene.racine, "copie")
      execFileSync("git", ["worktree", "add", "-q", copie], { cwd: scene.projet, stdio: "ignore" })
      const definition = path.join(scene.projet, ".kilo", "kilo.json")
      poser(scene.projet, { ".kilo/kilo.json": { mcp: { s: DEFINI } } })
      if (posee) poser(copie, { [posee]: { username: "essai" } })
      const montre = { source: "project", local: DEFINI, editable: false, reason: realpathSync(definition) }
      expect(await entree(copie)).toMatchObject(montre)
      const avant = [ecrits(copie), ecrits(scene.projet), siens()]
      const reponse = await enregistrer(copie, "project", { mcp: { s: { command: ["autre-kua"] } } })
      expect(reponse.status).toBe(409)
      expect(await reponse.text()).toContain(definition)
      expect([ecrits(copie), ecrits(scene.projet), siens()]).toEqual(avant)
      expect((await enregistrer(copie, "project", { mcp: { s: { enabled: false } } })).status).toBe(200)
      expect((await ouvrir(copie)).reglages.mcp?.s).toEqual({ ...DEFINI, enabled: false })
      await disposeAllInstances()
    }
  }, DELAI)

  test("bac éteint ou allumé, le nom d'un serveur de l'ancien Kilo d'un autre éditeur n'ouvre pas la recopie", async () => {
    for (const bac of [ALLUME, ETEINT]) {
      const scene = monde(bac)
      const maison = spyOn(os, "homedir").mockReturnValue(scene.maison)
      process.env.KILO_PLATFORM = "vscode"
      try {
        poser(scene.maison, { [AUTRE_EDITEUR]: { mcpServers: { s: { command: "a-moi", env: { MIENNE: "x" } } } } })
        poser(scene.projet, { ".kilo/mcp.json": HERITE })
        expect(await entree(scene.projet)).toMatchObject({ source: "project", local: DEFINI })
        const avant = siens()
        expect((await enregistrer(scene.projet, "global", { mcp: { s: DEFINI } })).status).toBe(409)
        expect(siens()).toBe(avant)
      } finally {
        maison.mockRestore()
        await disposeAllInstances()
      }
    }
  }, DELAI)

  test("un jeton lu par `{file:…}` ne s'écrit nulle part : le serveur garde sa référence au caractère près", async () => {
    const JETON = "jeton-factice-4271"
    for (const fichier of [".kilo/kilo.json", "kilo.jsonc"]) {
      const scene = monde(ALLUME)
      const reference = fichier.startsWith(".kilo/") ? "{file:../.jeton}" : "{file:.jeton}"
      poser(scene.projet, {
        ".jeton": JETON,
        [fichier]: {
          mcp: {
            s: { type: "local", command: ["inexistant-kua", "--jeton", reference], environment: { JETON: reference, OTEE: "2" } },
          },
        },
      })
      const lu = await entree(scene.projet)
      expect(lu?.editable).toBe(true)
      expect(lu?.local).toEqual({
        type: "local",
        command: ["inexistant-kua", "--jeton", reference],
        environment: { JETON: reference, OTEE: "2" },
      })
      // Ce que la page envoie : le texte du fichier, avec la modification.
      const arguments_ = (lu?.local?.command as string[]).slice(1) // as : vérifié juste au-dessus
      const s = { ...lu?.local, command: ["autre-kua", ...arguments_], environment: { JETON: reference, NEUVE: "3" } }
      const set = { mcp: { s } }
      expect((await enregistrer(scene.projet, "project", set, [["mcp", "s", "environment", "OTEE"]])).status).toBe(200)
      expect((await ouvrir(scene.projet)).reglages.mcp?.s).toEqual({
        type: "local",
        command: ["autre-kua", "--jeton", JETON],
        environment: { JETON, NEUVE: "3" },
      })
      const tout = ecrits(scene.projet)
      expect(Object.keys(tout).filter((nom) => tout[nom]?.includes(JETON))).toEqual([".jeton"])
      expect(tout[fichier]?.split(reference)).toHaveLength(3)
      expect(siens()).not.toContain(JETON)
      await disposeAllInstances()
    }
  }, DELAI)

  test("le serveur de l'utilisateur garde lui aussi ses références ; rangé dans un autre de ses fichiers, il se lit seulement", async () => {
    const [JETON, SECRET] = ["jeton-factice-9034", "jeton-factice-5528"]
    process.env.ESSAI_JETON = JETON
    const environment = { A: "{env:ESSAI_JETON}", B: "{file:.jeton}" }
    const s = { type: "local", command: ["inexistant-kua", "{env:ESSAI_JETON}"], environment: { ...environment, OTEE: "2" } }
    for (const voisin of [false, true]) {
      const scene = monde(ALLUME)
      poser(Global.Path.config, {
        ".jeton": SECRET,
        "kilo.json": { ...ALLUME, mcp: { s } },
        ...(voisin ? { "kilo.jsonc": { username: "essai" } } : {}),
      })
      expect(await entree(scene.projet)).toMatchObject({ source: "global", global: s, editable: !voisin })
      const avant = ecrits(Global.Path.config)
      const set = { mcp: { s: { ...s, command: ["autre-kua", "{env:ESSAI_JETON}"], environment } } }
      const reponse = await enregistrer(scene.projet, "global", set, [["mcp", "s", "environment", "OTEE"]])
      expect(reponse.status).toBe(voisin ? 409 : 200)
      const apres = ecrits(Global.Path.config)
      if (voisin) expect(apres).toEqual(avant)
      else expect(JSON.parse(siens()).mcp).toEqual({ s: { ...s, command: ["autre-kua", "{env:ESSAI_JETON}"], environment } })
      const fuites = Object.keys(apres).filter((nom) => apres[nom]?.includes(JETON) || apres[nom]?.includes(SECRET))
      expect(fuites).toEqual([".jeton"])
      await disposeAllInstances()
    }
  }, DELAI)

  test("un serveur d'un ancien `mcp.json` y reste, `{env:…}` compris : `kilo.json` n'en reçoit rien, et se charge toujours", async () => {
    const scene = monde(ALLUME)
    const s = { command: "inexistant-kua", args: ["{env:X}"], env: { A: "${env:X}", OTEE: "2" }, alwaysAllow: ["lire"] }
    poser(scene.projet, { ".kilo/mcp.json": { mcpServers: { s } }, ".kilo/kilo.json": { username: "essai" } })
    const local = { type: "local", command: ["inexistant-kua", "{env:X}"], environment: { A: "${env:X}", OTEE: "2" } }
    const lu = await entree(scene.projet)
    expect(lu?.local).toEqual(local)
    expect(lu?.editable).toBe(false)
    const avant = ecrits(scene.projet)
    const set = { mcp: { s: { ...local, command: ["autre-kua", "{env:X}"] } } }
    expect((await enregistrer(scene.projet, "project", set)).status).toBe(409)
    expect(ecrits(scene.projet)).toEqual(avant)
    expect((await enregistrer(scene.projet, "project", { mcp: { s: { enabled: false } } })).status).toBe(200)
    expect(ecrits(scene.projet)[".kilo/mcp.json"]).toBe(avant[".kilo/mcp.json"] ?? "")
    const { reglages } = await ouvrir(scene.projet)
    expect(reglages).toMatchObject({ username: "essai", mcp: { s: { ...local, enabled: false } } })
  }, DELAI)

  test("un fichier que Kua ne pourrait plus lire n'est pas écrit", async () => {
    const scene = monde(ALLUME)
    poser(scene.projet, { ".kilo/kilo.json": { username: "essai", mcp: { s: DEFINI } } })
    await entree(scene.projet)
    const avant = ecrits(scene.projet)
    for (const valeur of ["{env:X}", "{file:./absent}", "{file:../../dehors}"]) {
      const reponse = await enregistrer(scene.projet, "project", { mcp: { s: { environment: { NEUVE: valeur } } } })
      expect(reponse.status).toBeGreaterThanOrEqual(400)
      expect(ecrits(scene.projet)).toEqual(avant)
    }
  }, DELAI)

  test("un serveur écrit dans deux fichiers d'un même dossier se lit seulement : jamais « enregistré » pour ce que l'autre annule", async () => {
    const scene = monde(ALLUME)
    poser(scene.projet, {
      ".kilo/kilo.json": { mcp: { s: DEFINI } },
      ".kilo/kilo.jsonc": { mcp: { s: { type: "local", command: ["inexistant-kua"] } } },
    })
    const definition = realpathSync(path.join(scene.projet, ".kilo", "kilo.json"))
    expect(await entree(scene.projet)).toMatchObject({ source: "project", editable: false, reason: definition })
    const avant = ecrits(scene.projet)
    const retrait = await enregistrer(scene.projet, "project", {}, [["mcp", "s", "environment", "OTEE"]])
    expect([retrait.status, (await retrait.text()).includes(definition)]).toEqual([409, true])
    expect((await enregistrer(scene.projet, "project", { mcp: { s: { command: ["autre-kua"] } } })).status).toBe(409)
    expect(ecrits(scene.projet)).toEqual(avant)
  }, DELAI)

  test("ni en plusieurs fois, ni par une route générale, un serveur du projet ne s'écrit chez l'utilisateur", async () => {
    const scene = monde(ETEINT)
    poser(scene.projet, { ".kilo/mcp.json": HERITE })
    await entree(scene.projet)
    // Un serveur nommé « servers », puis plus : ce qui reste écrit définirait `s`.
    await enregistrer(scene.projet, "global", { mcp: { servers: { enabled: true, s: DEFINI } } })
    await enregistrer(scene.projet, "global", {}, [["mcp", "servers", "enabled"]])
    expect((await entree(scene.projet))?.source).toBe("project")
    const avant = siens()
    for (const chemin of ["/global/config", "/config"]) {
      const directe = await Server.Default().app.request(chemin, {
        method: "PATCH",
        headers: { "x-kilo-directory": scene.projet, "content-type": "application/json" },
        body: JSON.stringify({ mcp: { s: DEFINI } }),
      })
      expect([directe.status, siens()]).toEqual([400, avant])
    }
  }, DELAI)

  /** Un fichier que le moteur saute, à côté de celui qui définit `s` : son contenu, et s'il est interdit de lecture. */
  const SAUTES: Readonly<Record<string, readonly [string, string | object, boolean?]>> = {
    "réglages d'une version suivante": ["kilo.json", { permissions: [], username: "contenu-factice-66" }],
    "ancien fichier de serveurs mal rempli": [".kilo/mcp.json", { mcpServers: { casse: { command: "contenu-factice-66", args: 5 } } }],
    "JSON coupé": ["kilo.json", '{ "username": "contenu-factice-66", "mcp": { "s": '],
    "fichier interdit de lecture": ["kilo.json", { username: "contenu-factice-66" }, true],
    "JSON coupé, là où la page écrit": [".kilo/kilo.jsonc", '{ "username": "contenu-factice-66", "mcp": { "s": '],
    "fichier interdit de lecture, là où la page écrit": [".kilo/kilo.jsonc", { username: "contenu-factice-66" }, true],
  }

  for (const [cas, [fichier, contenu, interdit]] of Object.entries(SAUTES))
    test(`${cas} : les Réglages s'ouvrent quand même, et le serveur du fichier voisin s'y voit`, async () => {
      const scene = monde(ALLUME)
      poser(scene.projet, { ".kilo/kilo.json": { mcp: { s: DEFINI } }, [fichier]: contenu })
      const saute = path.join(scene.projet, fichier)
      const texte = readFileSync(saute, "utf8")
      if (interdit) chmodSync(saute, 0o000)
      const definition = realpathSync(path.join(scene.projet, ".kilo", "kilo.json"))
      const ailleurs = fichier === ".kilo/kilo.jsonc"
      const montre = { source: "project", local: DEFINI, editable: !ailleurs, ...(ailleurs ? { reason: definition } : {}) }
      expect(await entree(scene.projet)).toMatchObject(montre)
      expect((await enregistrer(scene.projet, "global", { username: "essai" })).status).toBe(200)
      const eteint = await enregistrer(scene.projet, "project", { mcp: { s: { enabled: false } } })
      if (ailleurs) {
        expect(eteint.status).toBe(400)
        const refus = await eteint.text()
        expect(refus).toContain("kilo.jsonc")
        expect(refus).not.toContain("contenu-factice-66")
      } else expect(eteint.status).toBe(200)
      expect(await entree(scene.projet)).toMatchObject({ ...montre, local: ailleurs ? DEFINI : { ...DEFINI, enabled: false } })
      if (interdit) chmodSync(saute, 0o600)
      expect(readFileSync(saute, "utf8")).toBe(texte)
    }, DELAI)

  test("un lien vers un autre dossier compte là où il est posé : à deux fichiers pour un serveur, il se lit seulement", async () => {
    for (const lien of ["kilo.json", "kilo.jsonc"]) {
      for (const seul of [true, false]) {
        const scene = monde(ALLUME)
        const autre = lien === "kilo.json" ? "kilo.jsonc" : "kilo.json"
        poser(scene.projet, { "rangement/reglages.json": { mcp: { s: DEFINI } }, ...(seul ? {} : { [autre]: { mcp: { s: DEFINI } } }) })
        symlinkSync(path.join(scene.projet, "rangement", "reglages.json"), path.join(scene.projet, lien))
        expect(await entree(scene.projet)).toMatchObject({ source: "project", editable: seul })
        const reponse = await enregistrer(scene.projet, "project", { mcp: { s: { command: ["autre-kua"] } } })
        expect(reponse.status).toBe(seul ? 200 : 409)
        await disposeAllInstances()
      }
    }
  }, DELAI)

  test("un serveur écrit sous `mcp.servers` s'éteint et se rallume là où il est écrit, sans rien perdre", async () => {
    for (const s of [DEFINI, { ...DEFINI, enabled: true }, { ...DEFINI, disabled: false, timeout: { catalog: 9, execution: 9 } }])
      for (const scope of ["project", "global"] as const) {
        const scene = monde(ALLUME)
        const dossier = scope === "project" ? path.join(scene.projet, ".kilo") : Global.Path.config
        poser(dossier, { "kilo.json": { ...ALLUME, mcp: { servers: { s, voisin: DEFINI } } } })
        const lire = async () => (await ouvrir(scene.projet)).reglages.mcp
        const avant = await lire()
        expect(avant?.s).toMatchObject(DEFINI)
        for (const enabled of [false, true]) {
          expect((await enregistrer(scene.projet, scope, { mcp: { s: { enabled } } })).status).toBe(200)
          expect(await lire()).toEqual({ ...avant, s: { ...avant?.s, enabled } })
          expect(await entree(scene.projet)).toMatchObject({ source: scope, editable: false })
        }
        const { mcp } = JSON.parse(readFileSync(path.join(dossier, "kilo.json"), "utf8"))
        expect(Object.keys(mcp)).toEqual(["servers"])
        expect(mcp.servers).toMatchObject({ s: DEFINI, voisin: DEFINI })
        await disposeAllInstances()
      }
  }, DELAI)

  test("un enregistrement refusé ne redit jamais ce que valent les références du fichier, ni à la page ni aux journaux", async () => {
    const scene = monde(ALLUME)
    process.env.ESSAI_JETON = 'debut-factice-7310"fin-factice-7311'
    const s = { type: "local", command: ["inexistant-kua"], environment: { A: "{file:.jeton}" } }
    poser(Global.Path.config, { ".jeton": "jeton-factice-5528", "kilo.json": { ...ALLUME, mcp: { s } } })
    await entree(scene.projet)
    const avant = siens()
    const dits: string[] = []
    const noter = (...un: unknown[]) => (dits.push(un.map((mot) => (mot instanceof Error ? Bun.inspect(mot) : String(mot))).join(" ")), true)
    const espions = [
      spyOn(process.stderr, "write").mockImplementation(noter),
      spyOn(process.stdout, "write").mockImplementation(noter),
      ...(["log", "info", "warn", "error"] as const).map((nom) => spyOn(console, nom).mockImplementation(noter)),
    ]
    try {
      const set = { mcp: { s: { ...s, command: ["inexistant-kua", "{env:ESSAI_JETON}"] } } }
      const reponse = await enregistrer(scene.projet, "global", set)
      const refus = await reponse.text()
      expect(reponse.status).toBe(400)
      expect(refus).toContain(path.join(Global.Path.config, "kilo.json"))
      const journal = path.join(Global.Path.log, "opencode.log")
      const ecrit = existsSync(journal) ? readFileSync(journal, "utf8") : ""
      for (const secret of ["debut-factice", "fin-factice", "jeton-factice-5528"])
        expect([refus, dits.join("\n"), ecrit].map((texte) => texte.includes(secret))).toEqual([false, false, false])
      expect(siens()).toBe(avant)
    } finally {
      for (const espion of espions) espion.mockRestore()
    }
  }, DELAI)
})
