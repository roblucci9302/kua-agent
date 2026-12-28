// kua_change: sans clic, une commande ou un programme en arrière-plan ne joint que la machine et une liste d'adresses
// (M12c-2).
//
// La couture : `bash` et `background_process` dans la chaîne entière du moteur (decor-session.ts), avec un faux système :
// chaque départ est noté avec son bac, son relais et ses variables, puis lancé sans bac. Les relais sont vrais, mais ne
// joignent aucun site : la recherche de chaque nom échoue. Le vrai bac : reseau-filtre-reel.test.ts.
import { afterAll, afterEach, beforeAll, describe, expect, spyOn, test } from "bun:test"
import { existsSync } from "node:fs"
import { connect } from "node:net"
import os from "node:os"
import path from "node:path"
import type { Tool as AITool } from "ai"
import { Effect, Layer } from "effect"
import { ChildProcess } from "effect/unstable/process"
import { ChildProcessSpawner, make as faireUnLanceur } from "effect/unstable/process/ChildProcessSpawner"
import { AppNodeBuilder } from "@opencode-ai/core/effect/app-node-builder"
import { CrossSpawnSpawner } from "@opencode-ai/core/cross-spawn-spawner"
import * as Bac from "@kilocode/sandbox"
import { current, startProxy, unrestricted, type Profile, type ProxyFactory } from "@kilocode/sandbox"
import { assertProcessNetwork, networkEnvironment } from "../../../kilo-sandbox/src/network"
import { currentProxy, type ProxyRuntime } from "../../../kilo-sandbox/src/proxy"
import { generate } from "../../../kilo-sandbox/src/seatbelt"
import { BackgroundProcess } from "@/kilocode/background-process"
import { KiloShutdown } from "@/kilocode/cli/shutdown"
import { SandboxConfig } from "@/kilocode/sandbox/config"
import { profile, profilDuProjet } from "@/kilocode/sandbox/policy"
import { consignesDeLArrierePlan, consignesDuShell } from "@/kua/bac-consignes"
import { disposeAllInstances } from "../fixture/fixture"
import { applique, contexte, creerMonde, detruireMondes, profilDe, type Monde } from "./decor-bac"
import { CLIC, dialoguer, scene, type Options, type Reponse, type Services } from "./decor-session"

const DELAI = 60_000
const HOME_REEL = process.env.HOME
const RAISON = "Il me faut l'adresse de ton service."
const COMMANDE = "echo bonjour"
const INCONNUE = "inconnu.example"
/** Refusée par le relais avant toute recherche de nom. */
const JOINDRE = `curl -sS -m 20 'https://${INCONNUE}/chemin?cle=valeur'`
const PAS_LANCE = "This command was not run"
/** Ce que dit toute aide sur le réseau, et ce que dit celle qui nomme une adresse. */
const RESEAU = "short list of sites"
const REFUSEES = "Kua refused:"
const ICI = "localhost,127.0.0.1,::1"
const SERVICE_DE_NOMS = "mDNSResponder"
const MACHINE = '(allow network-outbound (remote ip "localhost:*"))'
const OUVERT = { sandbox: { enabled: true, network: "allow" } } as const
const COUPE = { sandbox: { enabled: true, network: "deny" } } as const
const LIMITE = { sandbox: { enabled: true, network: "deny", allowed_hosts: ["api.github.com"] } } satisfies Options["reglages"]
const DEMANDER = { "*": "allow", bash: "ask" } as const
/** Un serveur qui dit qu'il est prêt, puis reste en vie. */
const DEMARRER = { action: "start", command: "echo pret; exec sleep 300", ready: { pattern: "pret" } } as const

interface Depart {
  readonly bac: Profile
  readonly relais: ProxyRuntime | undefined
  readonly env: Readonly<Record<string, string>>
  /** Ce que `sandbox-exec` recevrait. */
  readonly texte: string
}
interface Relais {
  readonly vrai: ProxyRuntime
  ferme: boolean
}

const departs: Depart[] = []
/** Les relais ouverts, dans l'ordre. */
const ouverts: Relais[] = []
/** Le prochain relais ne démarre pas. */
let enPanne = false
const doubles: { mockRestore(): void }[] = []

const relais: ProxyFactory = async (adresses) => {
  if (enPanne) throw new Error("essai : le relais ne démarre pas")
  const vrai = await startProxy(adresses, "darwin", async () => {
    throw new Error("essai : aucun réseau")
  })
  const note: Relais = { vrai, ferme: false }
  ouverts.push(note)
  const close = async () => {
    note.ferme = true
    await vrai.close()
  }
  return { ...vrai, close }
}

const ecrites = (env: Readonly<Record<string, string | undefined>> = {}) =>
  Object.fromEntries(Object.entries(env).filter((une): une is [string, string] => une[1] !== undefined))

/** Note ce départ tel que le moteur le ferait sur un Mac, et rend ses variables. */
const noter = Effect.fnUntraced(function* (
  bac: Profile,
  command: string,
  args: readonly string[],
  variables: Readonly<Record<string, string | undefined>> | undefined,
) {
  const present = yield* currentProxy
  yield* assertProcessNetwork(bac, command)
  const env = networkEnvironment(bac, ecrites({ ...variables, ...bac.environment.set }), present)
  departs.push({ bac, relais: present, env, texte: generate(bac, { command, args }, present).args[1] ?? "" })
  return env
})

const lanceur = Layer.effect(
  ChildProcessSpawner,
  Effect.gen(function* () {
    const vrai = yield* ChildProcessSpawner
    return faireUnLanceur((commande) =>
      Effect.gen(function* () {
        const bac = yield* current
        if (!bac || commande._tag !== "StandardCommand") return yield* unrestricted(vrai.spawn(commande))
        const env = yield* noter(bac, commande.command, commande.args, commande.options.env)
        return yield* unrestricted(
          vrai.spawn(ChildProcess.make(commande.command, commande.args, { ...commande.options, env, extendEnv: false })),
        )
      }),
    )
  }),
).pipe(Layer.provide(AppNodeBuilder.build(CrossSpawnSpawner.node)))

beforeAll(() => {
  doubles.push(
    spyOn(Bac, "backendSupport").mockReturnValue({ available: true }),
    // Un programme en arrière-plan passe par là, pas par le lanceur.
    spyOn(Bac, "confine").mockImplementation((bac, lancement) =>
      Effect.map(noter(bac, lancement.command, lancement.args, lancement.environment), (environment) => ({
        ...lancement,
        environment,
      })),
    ),
  )
})

afterEach(async () => {
  enPanne = false
  await BackgroundProcess.shutdown()
  await KiloShutdown.run()
  departs.length = 0
  ouverts.length = 0
  detruireMondes()
})

afterAll(async () => {
  for (const double of doubles) double.mockRestore()
  process.env.HOME = HOME_REEL
  await disposeAllInstances()
})

let rang = 0
/** Une conversation neuve ; `corps` y appelle les outils. */
function parler<A, E>(
  monde: Monde,
  corps: (bash: AITool, fond: AITool) => Effect.Effect<A, E, Services>,
  options: Options = {},
) {
  return scene(monde, `reseau_${rang++}`, (bash, _write, fond) => corps(bash, fond), {
    reglages: OUVERT,
    lanceur,
    relais,
    ...options,
  })
}

/** Un appel d'outil par le modèle, et ce qui est parti pendant ce temps. */
const appeler = Effect.fn(function* (outil: AITool, appel: Record<string, unknown>, reponses: readonly Reponse[] = []) {
  const avant = departs.length
  const { texte } = yield* dialoguer(outil, appel, () => reponses)
  return { texte, departs: departs.slice(avant) }
})

/** Une commande, seule dans sa conversation. */
const commande = (monde: Monde, command: string, options?: Options) =>
  parler(monde, (bash) => appeler(bash, { command, description: "essai" }), options)

/** La même, acceptée d'un clic. */
const cliquee = (monde: Monde, command: string, reglages: Options["reglages"] = OUVERT) =>
  parler(monde, (bash) => appeler(bash, { command, description: "essai" }, [CLIC]), { permission: DEMANDER, reglages })

function seul({ departs, texte }: { readonly departs: readonly Depart[]; readonly texte: string }) {
  expect(departs, texte).toHaveLength(1)
  return departs[0]!
}

/** Ce que le bac dit du réseau, entre les règles communes et celles des fichiers. */
function duReseau(texte: string) {
  const debut = texte.indexOf("; sandbox network mode")
  const fin = texte.indexOf("; reads are not confined")
  if (debut < 0 || fin < debut) throw new Error("pas pu vérifier : le texte du bac a changé de forme")
  return texte.slice(debut, fin).trimEnd().split("\n")
}

/** Une demande faite au relais, à la main ; rend le code de sa réponse. */
function demander({ port, token }: ProxyRuntime, premiere: string, jeton = token) {
  return new Promise<number>((ok, rate) => {
    const acces = Buffer.from(`kilo:${jeton}`).toString("base64")
    const prise = connect({ host: "127.0.0.1", port: port ?? 0 }, () => {
      prise.write(`${premiere} HTTP/1.1\r\nHost: essai\r\nProxy-Authorization: Basic ${acces}\r\n\r\n`)
    })
    prise.once("data", (bout) => {
      prise.destroy()
      ok(Number(/^HTTP\/1\.1 (\d{3})/.exec(String(bout))?.[1]))
    })
    prise.once("error", rate)
  })
}

function idDe({ texte }: { readonly texte: string }) {
  const id = /^(?:id|process id): (bgp\S+)$/m.exec(texte)?.[1]
  if (!id) throw new Error(`aucun processus : ${texte}`)
  return id
}
const pidDe = ({ texte }: { readonly texte: string }) => Number(/^pid: (\d+)$/m.exec(texte)?.[1])

/** Parti par ce relais, avec notre liste et le réseau de la machine. */
function filtre(depart: Depart) {
  expect(depart.bac.network.mode).toBe("proxy")
  for (const nom of ["registry.npmjs.org", "pypi.org", "static.rust-lang.org", "github.com"])
    expect(depart.bac.network.allowedHosts).toContain(nom)
  expect(depart.bac.network.allowedHosts).not.toContain("repo1.maven.org")
  expect(depart.env).toMatchObject({ HTTPS_PROXY: depart.relais?.url, https_proxy: depart.relais?.url, NO_PROXY: ICI, no_proxy: ICI })
  // Il ferait écrire un avertissement à tout programme sous Node 22.
  expect(depart.env).not.toHaveProperty("NODE_USE_ENV_PROXY")
}

describe("kua reseau filtre", () => {
  test("sans clic, une commande ne joint que la machine et la liste, par un relais à elle ; après un clic, comme avant", async () => {
    const monde = creerMonde()
    const sans = seul(await commande(monde, COMMANDE))
    filtre(sans)
    expect(ouverts.map(({ ferme }) => ferme)).toEqual([true])
    const regles = duReseau(sans.texte)
    const place = (regle: string) => regles.findIndex((ligne) => ligne.startsWith(regle))
    expect(place(MACHINE)).toBeGreaterThan(place("(deny network-outbound (with message"))
    expect(place('(allow network-inbound (local ip "localhost:*"))')).toBeGreaterThan(place("(deny network-inbound"))
    expect(regles).toContain('(allow network-bind (local ip "*:*"))')
    expect(regles).toContain('(allow network-outbound (remote unix-socket (path-literal "/private/var/run/syslog")))')
    expect(regles.join("\n")).not.toContain(SERVICE_DE_NOMS)
    expect(regles).not.toContain("(allow network-outbound)")
    expect(regles).not.toContain("(allow network-inbound)")

    const avec = seul(await cliquee(monde, COMMANDE))
    expect([avec.bac.network, avec.relais, avec.env["HTTPS_PROXY"], avec.env["NO_PROXY"]]).toEqual([
      { mode: "allow", allowedHosts: [] },
      undefined,
      undefined,
      undefined,
    ])
    expect(duReseau(avec.texte)).toEqual(duReseau(generate(await applique(profilDe(monde)), { command: "x", args: [] }).args[1]!))
    expect(ouverts).toHaveLength(1)
  }, DELAI)

  test("un bac sans la marque garde son texte et ses variables, au caractère près", async () => {
    const monde = creerMonde()
    const lancement = { command: "x", args: [] }
    const CERTIFICATS = '(allow mach-lookup (global-name "com.apple.TrustEvaluationAgent"))'
    const prises = [
      '(subpath (param "KUA_PRISE_0"))',
      '(subpath (param "KUA_PRISE_1"))',
      '(path-literal (param "KUA_PRISE_2"))',
      '(path-literal (param "KUA_PRISE_3"))',
    ]
    const systeme = ['(path-literal "/private/var/run/mDNSResponder")', '(path-literal "/private/var/run/syslog")']
    const libre = [
      "; sandbox network mode: allow",
      "(allow network-outbound)",
      "(allow network-inbound)",
      CERTIFICATS,
      "; Kua : aucune prise locale, sauf celles du projet et du systeme",
      '(deny network-outbound (remote unix-socket (path-regex #"^/")))',
      ...[...systeme, ...prises].map((prise) => `(allow network-outbound (remote unix-socket ${prise}))`),
      '(allow network-bind (local ip "*:*"))',
      ...prises.map((prise) => `(allow network-bind (local unix-socket ${prise}))`),
    ]
    // Le bac d'une commande cliquée, et celui, fermé, d'un serveur d'outils du projet : la marque n'est pas à lui.
    const duProjet = await applique(profilDuProjet(contexte(monde.projet), OUVERT, monde.lieux))
    for (const bac of [await applique(profilDe(monde)), duProjet]) {
      expect(duReseau(generate(bac, lancement).args[1]!)).toEqual(libre)
      const env = { A: "1", HTTPS_PROXY: "http://le.sien:1", NO_PROXY: "le.sien" }
      expect(networkEnvironment(bac, env)).toEqual(env)
    }
    const present: ProxyRuntime = { url: "http://kilo:essai@127.0.0.1:4321", token: "essai", allowedHosts: ["api.github.com:443"], port: 4321 }
    const limite = await applique(profile(contexte(monde.projet), "proxy", [], ["api.github.com"], monde.lieux))
    expect(duReseau(generate(limite, lancement, present).args[1]!)).toEqual([
      "; sandbox network mode: proxy",
      '(deny network-outbound (with message "Sandbox denied direct outbound network access"))',
      '(deny network-inbound (with message "Sandbox denied inbound network access"))',
      '(allow network-outbound (remote ip "localhost:4321"))',
      CERTIFICATS,
    ])
    expect(networkEnvironment(limite, { A: "1", NO_PROXY: "le.sien" }, present)).toEqual({
      A: "1",
      HTTP_PROXY: present.url,
      HTTPS_PROXY: present.url,
      http_proxy: present.url,
      https_proxy: present.url,
      NO_PROXY: "",
      no_proxy: "",
    })
  }, DELAI)

  test("réseau coupé ou limité par l'utilisateur : son choix, sans notre liste ni nos conseils, clic ou non", async () => {
    const monde = creerMonde()
    for (const issue of [await commande(monde, COMMANDE, { reglages: COUPE }), await cliquee(monde, COMMANDE, COUPE)]) {
      const { bac, relais, texte } = seul(issue)
      expect([bac.network, relais]).toEqual([{ mode: "deny", allowedHosts: [] }, undefined])
      expect(texte).not.toContain(MACHINE)
    }
    const perdu = `echo 'getaddrinfo ENOTFOUND ${INCONNUE}'; exit 1`
    expect((await commande(monde, perdu, { reglages: COUPE })).texte).not.toContain(RESEAU)

    for (const issue of [await commande(monde, JOINDRE, { reglages: LIMITE }), await cliquee(monde, JOINDRE, LIMITE)]) {
      const { bac, relais, env, texte } = seul(issue)
      expect([bac.network, relais?.allowedHosts]).toEqual([
        { mode: "proxy", allowedHosts: ["api.github.com:443"] },
        ["api.github.com:443"],
      ])
      expect([env["NO_PROXY"], env["no_proxy"]]).toEqual(["", ""])
      expect(texte).not.toContain(MACHINE)
      expect(issue.texte).toContain("403")
      expect(issue.texte).not.toContain(RESEAU)
    }
  }, DELAI)

  test("ni un projet, ni une adresse écrite à côté d'un réseau ouvert n'ajoutent rien à la liste", async () => {
    const monde = creerMonde()
    const temoin = seul(await commande(monde, COMMANDE)).bac.network
    expect(temoin.mode).toBe("proxy")
    const demande = { sandbox: { enabled: true, network: "allow" as const, allowed_hosts: ["ajout.example"] } }
    const duProjet = SandboxConfig.scope(demande, "local")
    for (const reglages of [{ sandbox: { ...OUVERT.sandbox, ...duProjet.sandbox } }, demande])
      expect(seul(await commande(monde, COMMANDE, { reglages })).bac.network).toEqual(temoin)
  }, DELAI)

  test("le relais ne démarre pas : la commande ne part pas et le dit ; la suivante marche", async () => {
    const monde = creerMonde()
    const [perdue, suite] = await parler(monde, (bash) =>
      Effect.gen(function* () {
        enPanne = true
        const perdue = yield* appeler(bash, { command: "echo x > temoin", description: "essai" })
        enPanne = false
        return [perdue, yield* appeler(bash, { command: COMMANDE, description: "essai" })] as const
      }),
    )
    expect([perdue.departs, existsSync(path.join(monde.projet, "temoin"))]).toEqual([[], false])
    expect(perdue.texte).toContain(PAS_LANCE)
    filtre(seul(suite))
    expect(suite.texte).toContain("bonjour")
  }, DELAI)

  test("une adresse refusée est dite à l'agent, avec comment la demander, même quand la commande réussit", async () => {
    const monde = creerMonde()
    for (const fin of ["", "; true", "; echo 'cat: .npmrc: Operation not permitted'; exit 1"]) {
      const { texte } = await commande(monde, `${JOINDRE}${fin}`)
      expect([fin, texte]).toEqual([fin, expect.stringContaining(`${REFUSEES} ${INCONNUE}:443.`)])
      // Un site se demande par son nom : ni les fichiers personnels, ni tout internet.
      expect([fin, texte]).toEqual([fin, expect.stringContaining(`\`network_hosts\` set to "${INCONNUE}"`)])
      expect([fin, texte]).toEqual([fin, expect.not.stringContaining("personal_files")])
      // Ni l'adresse entière, qui peut porter un accès, ni la phrase sur les fichiers.
      expect(texte.slice(texte.indexOf("Nobody clicked"))).not.toMatch(/cle=valeur|home folder/)
    }
    // Permise mais injoignable : ce n'est pas la protection.
    const permise = await commande(monde, "curl -sS -m 20 https://registry.npmjs.org/; true")
    expect(permise.texte).not.toContain(RESEAU)
    const { texte } = await parler(monde, (bash) =>
      appeler(bash, { command: `${JOINDRE} --noproxy '*' --resolve ${INCONNUE}:443:127.0.0.1`, description: "essai", personal_files: RAISON }, [CLIC]),
    )
    expect(texte).not.toContain(RESEAU)
  }, DELAI)

  test("0.0.0.0 ou l'adresse du Mac : refaire avec localhost, sans la carte des fichiers ; une autre machine, comme avant", async () => {
    const monde = creerMonde()
    const carte = { netmask: "", mac: "00:00:00:00:00:00", internal: false, cidr: null }
    const interfaces = spyOn(os, "networkInterfaces").mockReturnValue({
      en0: [
        { ...carte, address: "192.0.2.10", family: "IPv4" },
        { ...carte, address: "2001:db8::10", family: "IPv6", scopeid: 0 },
      ],
    })
    const joindre = async (...hotes: string[]) => {
      const { texte } = await commande(monde, hotes.map((hote) => `curl -g -sS -m 20 'http://${hote}:3000/'`).join("; "))
      return { texte, dit: [texte.includes("`localhost`"), texte.includes("personal_files")] }
    }
    try {
      for (const hote of ["0.0.0.0", "[::]", "192.0.2.10", "[2001:db8::10]"]) {
        const { texte, dit } = await joindre(hote)
        expect(texte).toContain(`${REFUSEES} ${hote}:3000.`)
        expect([hote, dit]).toEqual([hote, [true, false]])
      }
      expect((await joindre("192.0.2.11")).dit).toEqual([false, true])
      const { texte, dit } = await joindre("192.0.2.11", "0.0.0.0")
      expect(dit).toEqual([true, true])
      expect(texte).toContain("0.0.0.0:3000 is this computer")
      expect(texte).toContain("needs 192.0.2.11:3000,")
    } finally {
      interfaces.mockRestore()
    }
  }, DELAI)

  test("un programme qui ignore le relais : une phrase, sans conseil ; rien si la commande réussit ou si le Mac est hors ligne", async () => {
    const monde = creerMonde()
    const dit = async (texte: string, code = 1) => {
      const rendu = (await commande(monde, `echo '${texte}'; exit ${code}`)).texte
      return [rendu.includes(RESEAU), rendu.includes("personal_files")]
    }
    const pannes = [
      `getaddrinfo ENOTFOUND ${INCONNUE}`,
      "connect EPERM 192.0.2.1:443 - Local (0.0.0.0:0)",
      `curl: (6) Could not resolve host: ${INCONNUE}`,
      "socket.gaierror: [Errno 8] nodename nor servname provided, or not known",
    ]
    for (const panne of pannes) expect([panne, await dit(panne)]).toEqual([panne, [true, false]])
    expect(await dit(pannes[0]!, 0)).toEqual([false, false])
    // Un service de la machine qui ne tourne pas n'a rien à voir avec la liste.
    expect(await dit("connect ECONNREFUSED 127.0.0.1:5432")).toEqual([false, false])
    expect(await dit("cat: .npmrc: Operation not permitted")).toEqual([false, true])
    const interfaces = spyOn(os, "networkInterfaces").mockReturnValue({})
    try {
      for (const panne of pannes) expect([panne, await dit(panne)]).toEqual([panne, [false, false]])
    } finally {
      interfaces.mockRestore()
    }
  }, DELAI)

  test("le relais retient les adresses refusées : une fois chacune, les vingt dernières, jamais un chemin ni un appel sans accès", async () => {
    const present = await relais(["registry.npmjs.org"])
    try {
      expect(await demander(present, "CONNECT sans-acces.example:443", "autre")).toBe(407)
      expect(await demander(present, "CONNECT registry.npmjs.org:443")).toBe(200)
      expect(present.refused?.()).toEqual([])
      for (const [ligne, code] of [
        ["CONNECT Un.example:443", 403],
        ["CONNECT un.example:443", 403],
        ["CONNECT 192.0.2.1:443", 502],
        ["GET http://deux.example/chemin?cle=valeur", 403],
        ["GET http://registry.npmjs.org/", 403],
      ] as const)
        expect([ligne, await demander(present, ligne)]).toEqual([ligne, code])
      const premieres = ["un.example:443", "192.0.2.1:443", "deux.example:80", "registry.npmjs.org:80"]
      expect(present.refused?.()).toEqual(premieres)
      for (let n = 0; n < 30; n++) await demander(present, `CONNECT n${n}.example:443`)
      expect(present.refused?.()).toHaveLength(20)
      // Un relais commun vit longtemps : il garde les plus récentes, et une adresse refusée de nouveau redevient récente.
      expect(present.refused?.().at(-1)).toBe("n29.example:443")
      expect(present.refused?.()).not.toContain("un.example:443")
      await demander(present, "CONNECT n12.example:443")
      expect(present.refused?.().at(-1)).toBe("n12.example:443")
    } finally {
      await present.close()
    }
  }, DELAI)

  test("en arrière-plan, deux programmes partagent un relais ; arrêter l'un ne change rien à l'autre ; il se ferme avec le moteur", async () => {
    const monde = creerMonde()
    const [un, deux, relance] = await parler(monde, (_bash, fond) =>
      Effect.gen(function* () {
        const un = yield* appeler(fond, { ...DEMARRER, persistent: true })
        const deux = yield* appeler(fond, { ...DEMARRER, persistent: true })
        yield* appeler(fond, { action: "stop", id: idDe(un) })
        const relance = yield* appeler(fond, { action: "restart", id: idDe(deux) })
        return [un, deux, relance] as const
      }),
    )
    for (const issue of [un, deux, relance]) {
      filtre(seul(issue))
      expect(seul(issue).relais?.url).toBe(ouverts[0]!.vrai.url)
    }
    expect(ouverts.map(({ ferme }) => ferme)).toEqual([false])
    expect(await demander(ouverts[0]!.vrai, `CONNECT ${INCONNUE}:443`)).toBe(403)
    await parler(monde, (_bash, fond) => appeler(fond, { action: "stop", id: idDe(relance) }))
    await KiloShutdown.run()
    expect(ouverts.map(({ ferme }) => ferme)).toEqual([true])
    // Un moteur qui repart ne se sert pas du relais fermé.
    const suivant = await parler(monde, (_bash, fond) => appeler(fond, DEMARRER))
    expect([ouverts.length, seul(suivant).relais?.url]).toEqual([2, ouverts[1]?.vrai.url])
  }, DELAI)

  test("en arrière-plan, le relais ne démarre pas : rien ne part, c'est dit, et le programme à relancer reste en vie", async () => {
    const monde = creerMonde()
    const [clique, neuf, relance, etat, revenu] = await parler(monde, (_bash, fond) =>
      Effect.gen(function* () {
        const clique = yield* appeler(fond, { ...DEMARRER, personal_files: RAISON }, [CLIC])
        enPanne = true
        const neuf = yield* appeler(fond, DEMARRER)
        const relance = yield* appeler(fond, { action: "restart", id: idDe(clique) })
        const etat = yield* appeler(fond, { action: "status", id: idDe(clique) })
        enPanne = false
        return [clique, neuf, relance, etat, yield* appeler(fond, DEMARRER)] as const
      }),
    )
    // Après un clic : le réseau d'avant, sans relais.
    expect([seul(clique).bac.network.mode, seul(clique).relais]).toEqual(["allow", undefined])
    for (const issue of [neuf, relance]) {
      expect(issue.departs).toEqual([])
      expect(issue.texte).toContain(PAS_LANCE)
    }
    expect([pidDe(etat), etat.texte.includes("status: ready")]).toEqual([pidDe(clique), true])
    filtre(seul(revenu))
  }, DELAI)

  test("en arrière-plan, réseau coupé : coupé ; limité par l'utilisateur : refusé comme avant", async () => {
    const monde = creerMonde()
    const lancer = (reglages: Options["reglages"]) => parler(monde, (_bash, fond) => appeler(fond, DEMARRER), { reglages })
    const coupe = seul(await lancer(COUPE))
    expect([coupe.bac.network.mode, coupe.relais]).toEqual(["deny", undefined])
    const limite = await lancer(LIMITE)
    expect(limite.departs).toEqual([])
    expect(limite.texte).toContain("Background processes are unavailable")
    // Le relais de l'outil, à la liste de l'utilisateur : jamais prêté à un programme qui lui survivrait.
    expect(ouverts.every(({ ferme }) => ferme)).toBe(true)
  }, DELAI)

  test("en arrière-plan, un programme refusé par le relais, ou qui l'ignore : l'agent l'apprend ; après un clic, non", async () => {
    const monde = creerMonde()
    const surveiller = (texte: string, code = 1) => ({ action: "monitor", command: `echo '${texte}'; exit ${code}` })
    const dit = async (appel: Record<string, unknown>, reponses?: readonly Reponse[]) => {
      const { texte } = await parler(monde, (_bash, fond) => appeler(fond, appel, reponses))
      return [texte.includes(RESEAU), texte.includes("personal_files")]
    }
    const refuse = "curl: (56) CONNECT tunnel failed, response 403"
    expect(await dit(surveiller(refuse))).toEqual([true, true])
    expect(await dit(surveiller(`getaddrinfo ENOTFOUND ${INCONNUE}`))).toEqual([true, false])
    expect(await dit(surveiller("connect ECONNREFUSED 127.0.0.1:5432"))).toEqual([false, false])
    expect(await dit(surveiller(refuse, 0))).toEqual([false, false])
    expect(await dit({ ...surveiller(refuse), personal_files: RAISON }, [CLIC])).toEqual([false, false])
  }, DELAI)

  test("en arrière-plan, l'adresse refusée est nommée, comme venant de tous ces programmes ; carnet vide ou relais fermé, non", async () => {
    const monde = creerMonde()
    const TOUS = "all background processes"
    const refus = "echo 'curl: (56) CONNECT tunnel failed, response 403'; exit 1"
    // Sinon le premier arrêt, plus bas, emporterait aussi les programmes.
    await KiloShutdown.run()
    const { vide, nomme, melange, ferme, machine } = await parler(monde, (_bash, fond) =>
      Effect.gen(function* () {
        const surveiller = (command: string) => appeler(fond, { action: "monitor", command })
        const local = `curl -sS -m 20 http://0.0.0.0:3000/; ${refus}`
        const vide = yield* surveiller(refus)
        const nomme = yield* surveiller(`${JOINDRE}; exit 1`)
        const melange = yield* surveiller(local)
        yield* Effect.promise(() => KiloShutdown.run())
        const ferme = yield* appeler(fond, { action: "status", id: idDe(nomme) })
        expect(ouverts).toHaveLength(1)
        return { vide, nomme, melange, ferme, machine: yield* surveiller(local) }
      }),
    )
    /** La phrase seule, sans la commande ni sa sortie. */
    const phrase = ({ texte }: { readonly texte: string }) => {
      expect(texte).toStartWith("Without a click from the user, a background process only reaches")
      return texte.slice(0, texte.indexOf("\n\n"))
    }
    for (const issue of [vide, ferme]) {
      expect(phrase(issue)).toContain("Kua refused another one.")
      expect(phrase(issue)).toContain("`personal_files`")
      expect(phrase(issue)).not.toContain(INCONNUE)
    }
    expect(phrase(nomme)).toContain(`${INCONNUE}:443`)
    expect(phrase(nomme)).toContain(TOUS)
    expect(phrase(nomme)).toContain("`personal_files`")
    expect(phrase(nomme)).not.toContain("`localhost`")
    for (const morceau of [`${INCONNUE}:443`, "0.0.0.0:3000 is this computer", TOUS, "`localhost`", "`personal_files`"])
      expect(phrase(melange)).toContain(morceau)
    expect(phrase(machine)).toContain("0.0.0.0:3000 is this computer")
    expect(phrase(machine)).not.toContain("personal_files")
  }, DELAI)

  test("après un redémarrage du moteur, l'agent apprend qu'un programme survivant n'a plus que la machine ; relancé, plus rien à dire", async () => {
    const monde = creerMonde()
    const PERDU = "Kua was restarted"
    const lance = await parler(monde, (_bash, fond) => appeler(fond, { ...DEMARRER, persistent: true }))
    expect(lance.texte).not.toContain(PERDU)
    await BackgroundProcess.shutdown()
    await KiloShutdown.run()
    const [etat, journal, relance] = await parler(monde, (_bash, fond) =>
      Effect.gen(function* () {
        const id = idDe(lance)
        const etat = yield* appeler(fond, { action: "status", id })
        const journal = yield* appeler(fond, { action: "logs", id })
        const relance = yield* appeler(fond, { action: "restart", id })
        yield* appeler(fond, { action: "stop", id })
        return [etat, journal, relance] as const
      }),
    )
    expect(pidDe(etat)).toBe(pidDe(lance))
    for (const issue of [etat, journal]) {
      expect(issue.texte).toContain(PERDU)
      expect(issue.texte).toContain("`restart`")
    }
    expect(relance.texte).toContain("status: ready")
    expect(relance.texte).not.toContain(PERDU)
    filtre(seul(relance))
  }, DELAI)

  test("l'agent sait quel réseau il a sans clic, dans une commande comme en arrière-plan", () => {
    const mac = { plateforme: "darwin", client: "vscode" } as const
    for (const consignes of [consignesDuShell("Outil.", mac), consignesDeLArrierePlan("Outil.", mac)])
      // Seulement sans réglage de l'utilisateur : il a pu couper ou limiter le réseau.
      expect(consignes).toContain("With the default network setting, it only reaches localhost, package registries and GitHub.")
  })
})
