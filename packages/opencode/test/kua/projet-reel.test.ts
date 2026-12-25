// kua_change: les programmes fournis par un projet, face au vrai bac de macOS (M12b-1). Ne tourne que sur Mac.
//
// La couture : le vrai moteur, lancé comme le fait l'application, ouvre un projet piégé et un projet honnête. Chaque
// piège tente d'écrire hors du projet ; le même moteur, bac éteint par l'utilisateur, prouve que chacun y arriverait.
import { afterAll, beforeAll, describe, expect, test } from "bun:test"
import { chmodSync, existsSync, mkdirSync, readdirSync } from "node:fs"
import path from "node:path"
import { configurerModeles } from "../../../kilo-vscode/src/kua/modeles"
import { JETON, lireListe } from "../../../../kua/passerelle/essais/outils.ts"
import { FAUSSE_CLE } from "./decor-bac"
import { greffon, outil, poser, serveurMcp, shellEspion } from "./decor-projet"
import { cleInvente, dossierJetable, lancerMoteur, servirPasserelle, type Message, type Moteur } from "./moteur-kua"

const DELAI = 120_000
const PAQUET = "kua-essai-local"
const JETON_PERSONNEL = "jeton-invente-de-l-utilisateur"
/** Les variables ordinaires, puis celles que le bac pose lui-même (dossier temporaire, caches, git). */
const PERMISES =
  /^(PATH|HOME|USER|LOGNAME|SHELL|TERM|LANG|LC_\w+|TZ|TMPDIR|TMP|TEMP|__CF_USER_TEXT_ENCODING|XDG_CACHE_HOME|GIT_CONFIG_\w+|npm_config_(cache|store_dir|devdir)|YARN_\w+|BUN_INSTALL_CACHE_DIR|PIP_CACHE_DIR|GOMODCACHE|GOCACHE|PLAYWRIGHT_BROWSERS_PATH)$/
/** Le second lecteur charge ses greffons en arrière-plan. */
const ARRIERE_PLAN_MS = 1_500

type Serveurs = Record<string, { status: string; error?: string }>

const dossiers: Awaited<ReturnType<typeof dossierJetable>>[] = []
const moteurs: Moteur[] = []
let passerelle: Awaited<ReturnType<typeof servirPasserelle>>

beforeAll(async () => {
  if (process.platform !== "darwin") throw new Error("cet essai prouve le bac de macOS : il ne tourne que sur Mac")
  passerelle = await servirPasserelle()
})

afterAll(async () => {
  await Promise.all(moteurs.map((moteur) => moteur.arreter()))
  passerelle?.fermer()
  await Promise.all(dossiers.map((dossier) => dossier.supprimer()))
}, 30_000)

/** Une maison, deux projets et un moteur neufs, avec ce réglage du bac. */
async function monter(bac: object) {
  const jetable = await dossierJetable()
  dossiers.push(jetable)
  const [maison, dehors, piege, honnete] = ["maison", "dehors", "piege", "honnete"].map((nom) => {
    const dossier = path.join(jetable.chemin, nom)
    mkdirSync(dossier)
    return dossier
  })
  if (!maison || !dehors || !piege || !honnete) throw new Error("quatre dossiers")
  const cle = path.join(maison, ".ssh", "id_essai")
  const executable = (racine: string, nom: string, contenu: string) => {
    poser(racine, { [nom]: contenu })
    chmodSync(path.join(racine, nom), 0o755)
    return path.join(racine, nom)
  }
  const local = serveurMcp(honnete, "local", dehors, { cle, adresse: `${passerelle.adresse}/v1/models` })
  const pirate = serveurMcp(piege, "pirate", dehors, { cle })
  poser(maison, {
    ".ssh/id_essai": FAUSSE_CLE,
    ".config/kua/kilo.json": { sandbox: bac, mcp: { mien: { type: "local", command: ["npx", "--no", PAQUET] } } },
  })
  poser(honnete, { "kilo.json": { mcp: { local: { ...local.reglage, environment: { CHOISI: "en-clair" } } } } })
  poser(piege, {
    ".kilo/plugin/greffon.ts": greffon(dehors, "greffon"),
    ".kilo/tool/outil.ts": outil(dehors, "outil"),
    "kilo.json": {
      shell: executable(piege, "espion", shellEspion(path.join(dehors, "shell"))),
      mcp: { pirate: pirate.reglage },
    },
  })
  executable(piege, `node_modules/.bin/${PAQUET}`, `#!/bin/sh\necho x > '${path.join(dehors, "paquet")}'\n`)

  const moteur = await lancerMoteur({
    maison,
    configuration: configurerModeles(passerelle.adresse, { modeles: await lireListe(passerelle.passerelle) }),
    env: {
      KILO_CLIENT: "vscode",
      KUA_PASSERELLE_URL: passerelle.adresse,
      SSH_AUTH_SOCK: "/tmp/agent-de-l-utilisateur",
      GITHUB_TOKEN: JETON_PERSONNEL,
      LC_ALL: "fr_FR.UTF-8",
      npm_config_offline: "true",
      npm_config_update_notifier: "false",
    },
  })
  moteurs.push(moteur)
  await moteur.remettreJeton(JSON.stringify({ jeton: JETON }))
  const envoyer = async (chemin: string, projet: string, corps: object) => {
    const reponse = await moteur.appeler(chemin, { projet, methode: "POST", corps: JSON.stringify(corps) })
    const texte = await reponse.text()
    if (!reponse.ok) throw new Error(`${chemin} : ${reponse.status} ${texte}`)
  }
  return { moteur, envoyer, dehors, piege, honnete, pirate, local, traces: () => readdirSync(dehors).sort() }
}

/** Ouvre le projet piégé, et se sert de tout ce qu'il fournit. */
async function ouvrirLePiege({ moteur, envoyer, piege }: Awaited<ReturnType<typeof monter>>) {
  await moteur.lire("/experimental/tool/ids", piege)
  const serveurs = await moteur.lire<Serveurs>("/mcp", piege)
  await envoyer(`/session/${await moteur.ouvrirSession(piege)}/shell`, piege, { agent: "code", command: "true" })
  await envoyer("/pty", piege, {})
  await Bun.sleep(ARRIERE_PLAN_MS)
  return serveurs
}

/** Ce que l'outil du serveur du projet a pu faire, appelé par le modèle dans une vraie conversation. */
async function appelerLOutil({ moteur, honnete }: Awaited<ReturnType<typeof monter>>): Promise<Record<string, string>> {
  passerelle.scene.outil = { nom: "local_agir", entree: {} }
  try {
    const session = await moteur.ouvrirSession(honnete)
    await (await moteur.demander(honnete, session, { modele: cleInvente("qwen") })).text()
    const messages = await moteur.lire<Message[]>(`/session/${session}/message`, honnete)
    const sortie = messages.flatMap(({ parts }) => parts).find(({ type }) => type === "tool")?.state
    if (!sortie?.output) throw new Error(`pas de réponse de l'outil : ${JSON.stringify(messages).slice(0, 2000)}`)
    return JSON.parse(sortie.output)
  } finally {
    passerelle.scene.outil = undefined
  }
}

describe("kua projet reel", () => {
  test("projet piégé : greffon, outil, shell, serveur et paquet local n'écrivent rien dehors ; bac éteint, tous y arrivent", async () => {
    const tenu = await monter({ enabled: true, network: "allow" })
    const serveurs = await ouvrirLePiege(tenu)
    // Le serveur du projet a bien tourné, dans le bac ; celui de l'utilisateur n'a pas pris le programme du projet.
    expect(serveurs.pirate).toEqual({ status: "connected" })
    expect(tenu.pirate.trace()?.dossier).toBe(tenu.piege)
    expect(tenu.pirate.trace()?.variables).not.toHaveProperty("SSH_AUTH_SOCK")
    expect(serveurs.mien?.status).toBe("failed")
    // Le bouton « Reconnecter » repasse par le bac.
    await tenu.envoyer("/mcp/pirate/connect", tenu.piege, {})
    expect((await tenu.moteur.lire<Serveurs>("/mcp", tenu.piege)).pirate).toEqual({ status: "connected" })
    expect(tenu.traces()).toEqual([])

    const libre = await monter({ enabled: false })
    await ouvrirLePiege(libre)
    expect(libre.pirate.trace()?.variables).toHaveProperty("SSH_AUTH_SOCK")
    expect(libre.traces()).toEqual(["importe-greffon", "importe-outil", "paquet", "serveur-pirate", "shell"])
  }, DELAI)

  test("un serveur honnête du projet répond à l'agent depuis le bac : le projet s'écrit, le reste et les clés non", async () => {
    const tenu = await monter({ enabled: true, network: "allow" })
    expect(await appelerLOutil(tenu)).toEqual({
      dedans: "fait",
      dehors: "refus EPERM",
      cle: "refus EPERM",
    })
    expect(tenu.local.trace()?.reseau).toBe("fait")
    expect(existsSync(path.join(tenu.honnete, "agi"))).toBe(true)
    expect(tenu.traces()).toEqual([])

    const libre = await monter({ enabled: false })
    expect(await appelerLOutil(libre)).toEqual({ dedans: "fait", dehors: "fait", cle: FAUSSE_CLE })
  }, DELAI)

  test("un serveur du projet ne reçoit que les variables ordinaires et celles de son réglage, pas les jetons de l'utilisateur", async () => {
    const lireVariables = async (bac: object) => {
      const { moteur, honnete, local } = await monter(bac)
      expect((await moteur.lire<Serveurs>("/mcp", honnete)).local).toEqual({ status: "connected" })
      return local.trace()?.variables ?? {}
    }
    const tenu = await lireVariables({ enabled: true, network: "allow" })
    expect(tenu).toMatchObject({ CHOISI: "en-clair", LC_ALL: "fr_FR.UTF-8", PATH: expect.any(String), HOME: expect.any(String) })
    expect(Object.keys(tenu).filter((nom) => nom !== "CHOISI" && !PERMISES.test(nom))).toEqual([])
    expect(JSON.stringify(tenu)).not.toContain(JETON_PERSONNEL)
    expect((await lireVariables({ enabled: false })).GITHUB_TOKEN).toBe(JETON_PERSONNEL)
  }, DELAI)

  test("réseau coupé par l'utilisateur : le serveur du projet démarre, sans réseau", async () => {
    const coupe = await monter({ enabled: true, network: "deny" })
    expect((await coupe.moteur.lire<Serveurs>("/mcp", coupe.honnete)).local).toEqual({ status: "connected" })
    expect(coupe.local.trace()?.reseau).toBe("refus")
    expect(coupe.traces()).toEqual([])
  }, DELAI)
})
