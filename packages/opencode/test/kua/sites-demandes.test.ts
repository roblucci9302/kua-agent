// kua_change: une commande arrêtée par le réseau filtré demande des sites nommés (`network_hosts`, M12c-2) : un clic n'ouvre
// que ces sites, à cette commande seule.
//
// La couture : `bash` dans la chaîne entière du moteur (decor-session.ts), avec un faux système : chaque départ est noté avec
// son bac et ses variables, puis lancé sans bac. Les relais sont vrais, mais ne joignent aucun site : la recherche de chaque
// nom échoue. Le vrai bac : sites-demandes-reel.test.ts.
import { afterAll, afterEach, beforeAll, describe, expect, spyOn, test } from "bun:test"
import { existsSync, mkdirSync, realpathSync, writeFileSync } from "node:fs"
import path from "node:path"
import type { Tool as AITool } from "ai"
import { Effect, Exit, Layer } from "effect"
import { ChildProcess } from "effect/unstable/process"
import { ChildProcessSpawner, make as faireUnLanceur } from "effect/unstable/process/ChildProcessSpawner"
import { AppNodeBuilder } from "@opencode-ai/core/effect/app-node-builder"
import { CrossSpawnSpawner } from "@opencode-ai/core/cross-spawn-spawner"
import * as Bac from "@kilocode/sandbox"
import { current, illisible, startProxy, unrestricted, type Profile, type ProxyFactory } from "@kilocode/sandbox"
import { assertProcessNetwork, networkEnvironment } from "../../../kilo-sandbox/src/network"
import { currentProxy } from "../../../kilo-sandbox/src/proxy"
import { Params as ChampsDuFond } from "@/kilocode/tool/background-process"
import { Handler } from "@/acp/permission"
import { ADRESSES } from "@/kua/adresses"
import { Accords, selonLeClic } from "@/kua/bac-clic"
import { consignesDeLArrierePlan, consignesDuShell } from "@/kua/bac-consignes"
import { parametresDuFond } from "@/kua/bac-sortie"
import { ouvrirLaPorte } from "@/kua/secrets-projet"
import { Permission } from "@/permission"
import { disposeAllInstances } from "../fixture/fixture"
import { creerMonde, detruireMondes, ecrit, type Monde } from "./decor-bac"
import { CLIC, dialoguer, scene, type Demande, type Options, type Reponse, type Services } from "./decor-session"

const DELAI = 60_000
const HOME_REEL = process.env.HOME
const JETON = "ESSAI_JETON_SITES"
const SITE = "un.example"
const AUTRE = "deux.example"
const COMMANDE = "echo bonjour"
const TEMOIN = "echo x > temoin"
const PAS_LANCE = "This command was not run"
const REFUS: Reponse = { reply: "reject", interactive: true }
const OUVERT = { sandbox: { enabled: true, network: "allow" } } as const
const joindre = (...adresses: string[]) => `${adresses.map((une) => `curl -sS -m 20 https://${une}/`).join("; ")}; true`

interface Depart {
  readonly bac: Profile
  readonly env: Readonly<Record<string, string>>
}
const departs: Depart[] = []
/** Le prochain relais ne démarre pas. */
let enPanne = false
let systeme: { mockRestore(): void }

const relais: ProxyFactory = async (adresses) => {
  if (enPanne) throw new Error("essai : le relais ne démarre pas")
  return startProxy(adresses, "darwin", async () => {
    throw new Error("essai : aucun réseau")
  })
}

const lanceur = Layer.effect(
  ChildProcessSpawner,
  Effect.gen(function* () {
    const vrai = yield* ChildProcessSpawner
    return faireUnLanceur((commande) =>
      Effect.gen(function* () {
        const bac = yield* current
        if (!bac || commande._tag !== "StandardCommand") return yield* unrestricted(vrai.spawn(commande))
        yield* assertProcessNetwork(bac, commande.command)
        const donnees = Object.entries({ ...commande.options.env, ...bac.environment.set })
        const ecrites = Object.fromEntries(donnees.filter((une): une is [string, string] => une[1] !== undefined))
        const env = networkEnvironment(bac, ecrites, yield* currentProxy)
        departs.push({ bac, env })
        return yield* unrestricted(
          vrai.spawn(ChildProcess.make(commande.command, commande.args, { ...commande.options, env, extendEnv: false })),
        )
      }),
    )
  }),
).pipe(Layer.provide(AppNodeBuilder.build(CrossSpawnSpawner.node)))

beforeAll(() => {
  process.env[JETON] = "jeton-invente"
  systeme = spyOn(Bac, "backendSupport").mockReturnValue({ available: true })
})
afterEach(() => {
  enPanne = false
  departs.length = 0
  detruireMondes()
})
afterAll(async () => {
  systeme.mockRestore()
  delete process.env[JETON]
  process.env.HOME = HOME_REEL
  await disposeAllInstances()
})

type Choix = (demande: Demande) => readonly Reponse[]
interface Issue {
  readonly demandes: readonly Demande[]
  readonly texte: string
  readonly departs: readonly Depart[]
}

const appeler = Effect.fn(function* (bash: AITool, appel: Record<string, string>, repondre?: Choix) {
  const avant = departs.length
  const issue = yield* dialoguer(bash, appel, repondre)
  return { ...issue, departs: departs.slice(avant) } satisfies Issue
})

let rang = 0
const parler = <A, E>(monde: Monde, corps: (bash: AITool) => Effect.Effect<A, E, Services>, options: Options = {}) =>
  scene(monde, `sites_${rang++}`, corps, { reglages: OUVERT, lanceur, relais, ...options })
const cliquer: Choix = () => [CLIC]
/** Un seul appel, dans une conversation neuve ; sans `repondre`, aucune question n'est attendue. */
const jouer = (monde: Monde, appel: Record<string, string>, repondre?: Choix, options?: Options) =>
  parler(monde, (bash) => appeler(bash, appel, repondre), options)

const questions = ({ demandes }: Issue) => demandes.map(({ permission }) => permission)

/** La commande est partie une fois, dans le bac fermé : ni dossier personnel, ni variable de l'utilisateur, ni `.git`. */
function fermee(monde: Monde, { departs, texte }: Issue): Depart {
  expect(departs, texte).toHaveLength(1)
  const depart = departs[0]!
  expect(illisible(depart.bac, realpathSync.native(path.join(monde.maison, ".npmrc")))).toBe(true)
  expect(ecrit(depart.bac, path.join(monde.projet, ".git", "description"))).toBe(false)
  expect(depart.env).not.toHaveProperty(JETON)
  return depart
}

/** Fermée, et ce qu'elle joint est la liste habituelle et ces sites, rien d'autre. */
function joint(monde: Monde, issue: Issue, sites: readonly string[]) {
  const { bac, env } = fermee(monde, issue)
  expect(bac.network).toEqual({ mode: "proxy", allowedHosts: [...ADRESSES, ...sites] })
  // Node ne suit le relais qu'avec elle ; ailleurs, elle ferait écrire un avertissement à Node 22.
  expect(env["NODE_USE_ENV_PROXY"]).toBe(sites.length > 0 ? "1" : undefined)
}

/** Rien n'est parti, aucune question, et l'agent sait pourquoi. */
function arretee({ demandes, departs, texte }: Issue, raison: string) {
  expect([demandes.length, departs.length]).toEqual([0, 0])
  expect(texte).toContain(PAS_LANCE)
  expect(texte).toContain(raison)
}

describe("kua sites demandes", () => {
  test("un clic ouvre les sites nommés à cette commande seule ; fichiers, variables et `.git` restent fermés", async () => {
    const monde = creerMonde()
    const sous = path.join(monde.projet, "sous")
    mkdirSync(sous)
    const appel = { command: COMMANDE, description: "Lire la doc", network_hosts: `${SITE}, ${AUTRE}:80` }
    const [premiere, suivante, ailleurs] = await parler(monde, (bash) =>
      Effect.gen(function* () {
        const premiere = yield* appeler(bash, appel, cliquer)
        const suivante = yield* appeler(bash, { command: COMMANDE })
        return [premiere, suivante, yield* appeler(bash, { ...appel, workdir: sous }, cliquer)] as const
      }),
    )
    expect(questions(premiere)).toEqual(["bash"])
    const { always, metadata } = premiere.demandes[0]!
    const sites = [SITE, `${AUTRE}:80`]
    expect(always).toEqual([])
    expect(metadata).toEqual({
      command: COMMANDE,
      sandboxEscalation: true,
      sitesDemandes: { sites, raison: "Lire la doc" },
    })
    joint(monde, premiere, sites)
    joint(monde, suivante, [])
    expect(ailleurs.demandes[0]!.metadata["sitesDemandes"]).toEqual({ sites, raison: "Lire la doc", dossier: sous })
  }, DELAI)

  test("la carte montre les noms que le relais ouvrira, une fois chacun, sans ceux de la liste habituelle", async () => {
    const monde = creerMonde()
    for (const [ecrits, sites] of [
      [`${SITE} ${AUTRE}\n${SITE}:443,,`, [SITE, AUTRE]],
      ["UN.Example.", [SITE]],
      ["bücher.example", ["xn--bcher-kva.example"]],
      [`registry.npmjs.org, github.com, ${SITE}`, [SITE]],
      ["github.com:80", ["github.com:80"]],
      ["a.example b.example c.example d.example e.example pypi.org", ["a", "b", "c", "d", "e"].map((nom) => `${nom}.example`)],
    ] as const) {
      const issue = await jouer(monde, { command: COMMANDE, network_hosts: ecrits }, cliquer)
      expect([ecrits, issue.demandes[0]?.metadata["sitesDemandes"]]).toEqual([ecrits, { sites: [...sites] }])
      joint(monde, issue, sites)
    }
  }, DELAI)

  test("un nom mal écrit, une adresse par numéro, un nom privé, un autre port, plus de cinq : ni carte ni départ", async () => {
    const monde = creerMonde()
    for (const mauvais of [
      `https://${SITE}/`,
      `${SITE}/chemin`,
      `*.${SITE}`,
      `qui@${SITE}`,
      "192.0.2.1",
      "192.0.2.1:80",
      "0x7f.1",
      "１９２.0.2.1",
      "[2001:db8::1]:443",
      "localhost",
      "intranet",
      "imprimante.local",
      "base.internal",
      "essai.localhost",
      "boite.home.arpa",
      `${SITE}:8443`,
      `${SITE}:22`,
    ]) {
      const issue = await jouer(monde, { command: TEMOIN, network_hosts: `${AUTRE}, ${mauvais}` })
      arretee(issue, `${JSON.stringify(mauvais)} cannot be asked for`)
    }
    const six = ["a", "b", "c", "d", "e", "f"].map((nom) => `${nom}.example`).join(" ")
    arretee(await jouer(monde, { command: TEMOIN, network_hosts: six }), "6 sites are too many")
    expect(existsSync(path.join(monde.projet, "temoin"))).toBe(false)
  }, DELAI)

  test("le champ vide, ou qui ne nomme que la liste habituelle, ne demande rien et n'ouvre rien", async () => {
    const monde = creerMonde()
    for (const network_hosts of ["", " ", "none", "false", ",", "registry.npmjs.org github.com:443"]) {
      const issue = await jouer(monde, { command: COMMANDE, network_hosts })
      expect([network_hosts, questions(issue)]).toEqual([network_hosts, []])
      joint(monde, issue, [])
    }
    // Sans bac de Kua, il n'y a rien à ouvrir.
    const sansBac = [
      [monde, { reglages: { sandbox: { enabled: false } } }],
      [{ ...monde, lieux: { ...monde.lieux, client: "cli" } }, {}],
    ] as const
    for (const [ici, options] of sansBac)
      expect(questions(await jouer(ici, { command: COMMANDE, network_hosts: SITE }, undefined, options))).toEqual([])
  }, DELAI)

  test("une demande plus large la remplace : une seule carte, la sienne", async () => {
    const monde = creerMonde()
    const appel = { command: COMMANDE, network_hosts: SITE }
    const fichiers = await jouer(monde, { ...appel, personal_files: "Ton jeton npm." }, cliquer)
    expect(questions(fichiers)).toEqual(["bash"])
    expect(fichiers.demandes[0]!.metadata).toHaveProperty("fichiersPersonnels")
    expect(fichiers.demandes[0]!.metadata).not.toHaveProperty("sitesDemandes")
    const sortie = await jouer(monde, { ...appel, outside_sandbox: "Docker." }, () => [REFUS])
    expect([questions(sortie), sortie.departs.length]).toEqual([["sandbox_escalation"], 0])
  }, DELAI)

  test("`git commit` et `git push` ignorent le champ, même mal écrit : une seule question, celle de git", async () => {
    const monde = creerMonde()
    for (const command of ["git commit -q --allow-empty -m x", `git push ${path.join(monde.dehors, "nu")} principale`])
      for (const network_hosts of [SITE, "localhost"]) {
        const issue = await jouer(monde, { command, network_hosts }, () => [REFUS])
        expect([command, questions(issue), issue.departs.length]).toEqual([command, ["sandbox_escalation"], 0])
        expect(issue.demandes[0]!.metadata).not.toHaveProperty("sitesDemandes")
      }
  }, DELAI)

  test("ni une règle qui permet, ni « toujours », ni l'approbation automatique n'ouvrent un site ; chaque appel redemande", async () => {
    const monde = creerMonde()
    const appel = { command: TEMOIN, network_hosts: SITE }
    const permission = { "*": "allow", bash: { "*": "allow", [TEMOIN]: "allow" } } as const
    const [automatique, toujours, suivante] = await parler(
      monde,
      (bash) =>
        Effect.gen(function* () {
          yield* (yield* Permission.Service).allowEverything({ enable: true })
          // La réponse automatique est ignorée : la question attend encore quand le refus arrive.
          const automatique = yield* appeler(bash, appel, () => [{ reply: "always" }, { reply: "once" }, REFUS])
          const toujours = yield* appeler(bash, appel, () => [{ reply: "always", interactive: true }])
          return [automatique, toujours, yield* appeler(bash, appel, () => [REFUS])] as const
        }),
      { permission },
    )
    expect([questions(automatique), automatique.departs.length]).toEqual([["bash"], 0])
    expect(questions(toujours)).toEqual(["bash"])
    joint(monde, toujours, [SITE])
    expect([questions(suivante), suivante.departs.length]).toEqual([["bash"], 0])
  }, DELAI)

  test("refusée d'un clic, ou interdite par une règle, la commande ne part pas", async () => {
    const monde = creerMonde()
    const appel = { command: TEMOIN, network_hosts: SITE }
    const refusee = await jouer(monde, appel, () => [REFUS])
    expect([questions(refusee), refusee.departs.length]).toEqual([["bash"], 0])
    const interdite = await jouer(monde, appel, undefined, { permission: { "*": "allow", bash: "deny" } })
    expect([questions(interdite), interdite.departs.length]).toEqual([[], 0])
    expect(existsSync(path.join(monde.projet, "temoin"))).toBe(false)
  }, DELAI)

  test("réseau coupé ou limité par l'utilisateur : ni carte ni départ, et l'agent sait pourquoi", async () => {
    const monde = creerMonde()
    for (const sandbox of [
      { enabled: true, network: "deny" as const },
      { enabled: true, network: "deny" as const, allowed_hosts: ["api.github.com"] },
    ])
      for (const network_hosts of [SITE, "registry.npmjs.org"])
        arretee(
          await jouer(monde, { command: TEMOIN, network_hosts }, undefined, { reglages: { sandbox } }),
          "the user turned off or limited the network",
        )
    expect(existsSync(path.join(monde.projet, "temoin"))).toBe(false)
  }, DELAI)

  test("un clic sur la carte d'un dossier extérieur ouvre déjà tout ; une règle sur ce dossier, non", async () => {
    const monde = creerMonde()
    writeFileSync(path.join(monde.dehors, "c.txt"), "dehors\n")
    const appel = { command: `cat ${path.join(monde.dehors, "c.txt")}`, network_hosts: SITE }
    const permission = { "*": "allow", external_directory: "ask" } as const
    const cliquee = await jouer(monde, appel, cliquer, { permission })
    expect(questions(cliquee)).toEqual(["external_directory"])
    expect(cliquee.departs.map(({ bac }) => bac.network.mode)).toEqual(["allow"])
    const reglee = await jouer(monde, appel, cliquer)
    expect(questions(reglee)).toEqual(["bash"])
    joint(monde, reglee, [SITE])
  }, DELAI)

  test("le relais ne démarre pas : acceptée, la commande ne part pas et le dit ; la suivante marche", async () => {
    const monde = creerMonde()
    const [perdue, suite] = await parler(monde, (bash) =>
      Effect.gen(function* () {
        enPanne = true
        const perdue = yield* appeler(bash, { command: TEMOIN, network_hosts: SITE }, cliquer)
        enPanne = false
        return [perdue, yield* appeler(bash, { command: COMMANDE, network_hosts: SITE }, cliquer)] as const
      }),
    )
    expect([perdue.departs, existsSync(path.join(monde.projet, "temoin"))]).toEqual([[], false])
    expect(perdue.texte).toContain(PAS_LANCE)
    joint(monde, suite, [SITE])
  }, DELAI)

  test("plus aucun bac au lancement : rien ne part ; une carte mal formée n'ouvre rien, même d'un clic", async () => {
    const accorder = (sitesDemandes: unknown, issue: Permission.AskOutcome) => {
      const accords = new Accords()
      accords.noter({ permission: "bash", patterns: [COMMANDE], metadata: { sitesDemandes } }, issue)
      return accords
    }
    const clic = { manual: true, clic: true as const }
    const accords = accorder({ sites: [SITE] }, clic)
    expect([accords.clic, accords.sites]).toEqual([false, [SITE]])
    let partie = false
    const appel = { accords, commande: COMMANDE, dossier: "/" }
    const fin = await Effect.runPromiseExit(selonLeClic(appel, () => Effect.sync(() => void (partie = true))))
    expect([partie, Exit.isFailure(fin) ? String(fin.cause) : ""]).toEqual([false, expect.stringContaining(PAS_LANCE)])
    for (const [posee, issue] of [
      [{ sites: [SITE] }, { manual: true }],
      [{ sites: SITE }, clic],
      [{ sites: [3] }, clic],
      [null, clic],
      [true, clic],
    ] as const) {
      const lus = accorder(posee, issue)
      expect([posee, lus.clic, lus.sites]).toEqual([posee, false, []])
    }
  }, DELAI)

  test("l'aide nomme les sites à recopier, avec ceux déjà accordés ; ce qui ne se nomme pas garde `personal_files`", async () => {
    const monde = creerMonde()
    const accordee = await jouer(monde, { command: joindre(SITE), network_hosts: SITE }, cliquer)
    expect(accordee.texte).not.toContain("Kua refused:")
    const second = await jouer(monde, { command: joindre(SITE, AUTRE), network_hosts: SITE }, cliquer)
    expect(second.texte).toContain(`The user only accepted ${SITE} for this command`)
    expect(second.texte).toContain(`Kua refused: ${AUTRE}:443.`)
    expect(second.texte).toContain(`\`network_hosts\` set to "${SITE}, ${AUTRE}"`)
    expect(second.texte).not.toContain("Nobody clicked")
    const six = ["a", "b", "c", "d", "e", "f"].map((nom) => `${nom}.example`)
    for (const adresses of [[`${SITE}:8443`], [SITE, `${AUTRE}:8443`], ["base.internal"], six]) {
      const { texte } = await jouer(monde, { command: joindre(...adresses) })
      expect([adresses, texte]).toEqual([adresses, expect.stringContaining("with `personal_files`")])
      expect([adresses, texte]).toEqual([adresses, expect.not.stringContaining("network_hosts")])
    }
    const fichier = { command: "echo 'cat: .npmrc: Operation not permitted'; exit 1", network_hosts: SITE }
    const { texte } = await jouer(monde, fichier, cliquer)
    expect(texte).toContain(`The user only accepted ${SITE} for this command, so it could not read`)
  }, DELAI)

  test("la valeur d'un fichier de secrets reste masquée après ce clic, qui n'en disait rien", async () => {
    const monde = creerMonde()
    const cle = ["kq7Zt2Xw", "9LmP4sVb"].join("")
    writeFileSync(path.join(monde.projet, ".env"), `API_KEY=${cle}\n`)
    /** Ce que le modèle reçoit de cette commande, passée par la porte des secrets. */
    const recu = (appel: Record<string, string>) =>
      parler(monde, (bash) =>
        Effect.gen(function* () {
          const porte = yield* ouvrirLaPorte("msg_kua_bac")
          const { demandes, texte } = yield* appeler(bash, { command: "cat .env", ...appel }, cliquer)
          return yield* porte.finir("bash", demandes[0]?.tool?.callID ?? "aucun", texte)
        }),
      )
    const masque = await recu({ network_hosts: SITE })
    expect(masque).toContain("[valeur de API_KEY masquée par Kua]")
    expect(masque).not.toContain(cle)
    // Le même clic, sur la carte ordinaire de cette commande, la montre : c'est bien la carte du site qui ne suffit pas.
    expect(await recu({ personal_files: "Lire ta clé." })).toContain(cle)
  }, DELAI)

  test("un éditeur relié par ACP n'annonce pas une sortie du bac pour cette demande", async () => {
    type Entree = ConstructorParameters<typeof Handler>[0]
    /** Le titre que montre cet éditeur pour une question qui porte ces métadonnées. */
    const titre = (metadata: Record<string, unknown>) =>
      new Promise<string | null | undefined>((ok) => {
        const requestPermission: Entree["connection"]["requestPermission"] = async ({ toolCall }) => {
          ok(toolCall.title)
          return { outcome: { outcome: "cancelled" } }
        }
        const handler = new Handler({
          connection: { requestPermission },
          // as : le gestionnaire ne se sert que de ces deux appels.
          sdk: { permission: { reply: async () => ({ data: true }) } } as unknown as Entree["sdk"],
          session: { tryGet: () => Effect.succeed({ id: "ses_acp", cwd: "/projet" }) } as unknown as Entree["session"],
        })
        const properties = { id: "per_1", sessionID: "ses_acp", permission: "bash", patterns: [COMMANDE], always: [] }
        // as : les champs que lit le gestionnaire.
        handler.handle({ type: "permission.asked", properties: { ...properties, metadata } } as unknown as Parameters<
          Handler["handle"]
        >[0])
      })
    const SORTIE = "Run outside the sandbox"
    expect(await titre({ command: COMMANDE, sandboxEscalation: true })).toBe(SORTIE)
    expect(await titre({ command: COMMANDE, sandboxEscalation: true, sitesDemandes: { sites: [SITE] } })).not.toBe(SORTIE)
  }, DELAI)

  test("l'agent connaît ce champ pour une commande ; un programme en arrière-plan ne l'a pas", () => {
    const mac = { plateforme: "darwin", client: "vscode" } as const
    expect(consignesDuShell("Outil.", mac)).toContain("for a refused site, `network_hosts` and its name")
    expect(consignesDeLArrierePlan("Outil.", mac)).not.toContain("network_hosts")
    expect(Object.keys(parametresDuFond(ChampsDuFond, mac).fields)).not.toContain("network_hosts")
  })
})
