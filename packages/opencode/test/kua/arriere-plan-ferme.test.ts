// kua_change: un programme lancé ou relancé en arrière-plan suit la règle de `bash` (M12c-b1) : sans un clic pour lui, ni
// dossier personnel ni variables de l'utilisateur.
//
// La couture : `background_process` dans la chaîne entière du moteur (decor-session.ts), avec un faux système : chaque
// lancement est noté au moment où le bac l'enveloppe, puis part vraiment, sans bac. Le vrai bac :
// arriere-plan-ferme-reel.test.ts.
import { afterAll, afterEach, beforeAll, describe, expect, spyOn, test } from "bun:test"
import { spawnSync } from "node:child_process"
import { mkdirSync, readdirSync, readFileSync, realpathSync, renameSync, writeFileSync } from "node:fs"
import path from "node:path"
import type { Tool as AITool } from "ai"
import { Effect } from "effect"
import { Global } from "@opencode-ai/core/global"
import * as Bac from "@kilocode/sandbox"
import { illisible, type Profile } from "@kilocode/sandbox"
import { BackgroundProcess } from "@/kilocode/background-process"
import * as SandboxPolicy from "@/kilocode/sandbox/policy"
import { refusDeRelancer } from "@/kua/arriere-plan"
import { SessionID } from "@/session/schema"
import { disposeAllInstances } from "../fixture/fixture"
import { creerMonde, detruireMondes, type Monde } from "./decor-bac"
import { CLIC, dialoguer, scene, type Demande, type Options, type Reponse, type Services } from "./decor-session"

const DELAI = 60_000
const HOME_REEL = process.env.HOME
const JETON = "ESSAI_JETON"
const RAISON = "Il me faut tes réglages npm."
/** Un serveur qui dit qu'il est prêt, puis reste en vie. */
const SERVEUR = "echo pret; exec sleep 300"
const PRET = { pattern: "pret" }
const DEMARRER = { action: "start", command: SERVEUR, ready: PRET } as const
const ALLUME = { sandbox: { enabled: true, network: "allow" } } as const
const ETEINT = { sandbox: { enabled: false, network: "allow" } } as const
const DEMANDER = { "*": "allow", bash: "ask" } as const
const PAS_LANCE = "This command was not run"

interface Depart {
  readonly bac: Profile
  readonly args: readonly string[]
  readonly env: Readonly<Record<string, string | undefined>>
}

/** Les programmes en arrière-plan partis ; pas les outils du moteur, comme le `git` d'une relecture des réglages. */
const departs: Depart[] = []
/** La prochaine préparation du bac échoue. */
let enPanne = false
const doubles: { mockRestore(): void }[] = []

beforeAll(() => {
  process.env[JETON] = "jeton-invente"
  doubles.push(
    spyOn(Bac, "backendSupport").mockReturnValue({ available: true }),
    spyOn(Bac, "confine").mockImplementation((bac, lancement) =>
      Effect.sync(() => {
        if (enPanne) throw new Error("essai : le bac ne se prépare pas")
        const env: Record<string, string | undefined> = { ...lancement.environment, ...bac.environment.set }
        for (const nom of bac.environment.deny) delete env[nom]
        if (lancement.environment?.["KILO_BACKGROUND_PROCESS_ID"]) departs.push({ bac, args: lancement.args, env })
        return { ...lancement, environment: env }
      }),
    ),
  )
})

afterEach(() => {
  enPanne = false
  departs.length = 0
  detruireMondes()
})

afterAll(async () => {
  for (const double of doubles) double.mockRestore()
  delete process.env[JETON]
  process.env.HOME = HOME_REEL
  await BackgroundProcess.shutdown()
  await disposeAllInstances()
})

function decor(): Monde {
  const monde = creerMonde()
  mkdirSync(path.join(monde.maison, "Documents", "atelier"), { recursive: true })
  writeFileSync(path.join(monde.maison, "Documents", "atelier", "a.txt"), "contenu\n")
  return monde
}

interface Issue {
  readonly demandes: Demande[]
  readonly texte: string
  readonly departs: Depart[]
}

/** Un appel de `background_process` par le modèle. */
const appeler = Effect.fn(function* (
  fond: AITool,
  appel: Record<string, unknown>,
  repondre?: (demande: Demande) => readonly Reponse[],
) {
  const avant = departs.length
  const issue = yield* dialoguer(fond, appel, repondre)
  return { ...issue, departs: departs.slice(avant) } satisfies Issue
})

let rang = 0
/** Une conversation neuve ; `corps` y appelle l'outil. */
function parler<A, E>(
  monde: Monde,
  corps: (fond: AITool) => Effect.Effect<A, E, Services>,
  options: Options = {},
) {
  return scene(monde, `arriere_${rang++}`, (_bash, _write, fond) => corps(fond), { reglages: ALLUME, ...options })
}

/** Le processus que ce rendu nomme. */
function idDe({ texte }: Pick<Issue, "texte">): BackgroundProcess.ID {
  const id = /^(?:id|process id): (bgp\S+)$/m.exec(texte)?.[1]
  if (!id) throw new Error(`aucun processus : ${texte}`)
  return BackgroundProcess.ID.make(id)
}

/** Le même programme, toujours en vie. */
function pidDe({ texte }: Pick<Issue, "texte">) {
  return Number(/^pid: (\d+)$/m.exec(texte)?.[1])
}

/** Un programme fini que personne n'a encore relevé (`Z`) n'est plus en vie. */
function vivant(pid: number) {
  const { stdout } = spawnSync("ps", ["-o", "stat=", "-p", String(pid)], { encoding: "utf8" })
  return /^[^Z]/.test(stdout.trim())
}

const lisible = ({ bac }: Depart, cible: string) => !illisible(bac, realpathSync.native(cible))

/** Parti une fois, dans un bac ; vrai si le dossier personnel et la variable de l'utilisateur lui étaient ouverts. */
function ouvert(monde: Monde, issue: Issue): boolean {
  expect(issue.departs, issue.texte).toHaveLength(1)
  const depart = issue.departs[0]!
  const vus = [lisible(depart, path.join(monde.maison, ".npmrc")), depart.env[JETON] !== undefined]
  expect(new Set(vus).size, `à moitié ouvert : ${vus}`).toBe(1)
  // Dans tous les cas : le projet se lit, une clé non, le gardien peut reconnaître son programme, et ce qui surveille des
  // fichiers les regarde lui-même.
  expect(depart.env).toMatchObject({ CHOKIDAR_USEPOLLING: "1", CHOKIDAR_INTERVAL: "500", WATCHPACK_POLLING: "500" })
  expect(lisible(depart, path.join(monde.projet, "lisez.txt"))).toBe(true)
  expect(lisible(depart, path.join(monde.maison, ".ssh/id_essai"))).toBe(false)
  expect(depart.bac.filesystem.denyNames).toContain(".git")
  expect(depart.env["KILO_BACKGROUND_PROCESS_ID"]).toStartWith("bgp")
  return vus[0]!
}

/** Un serveur qui survit à la conversation, dans ces réglages. */
const demarrer = (monde: Monde, options?: Options) =>
  parler(monde, (fond) => appeler(fond, { ...DEMARRER, persistent: true }), options)

/** L'arrête, et vérifie qu'il l'est. */
async function arreter(monde: Monde, id: BackgroundProcess.ID) {
  const issue = await parler(monde, (fond) => appeler(fond, { action: "stop", id }))
  const pid = pidDe(issue)
  if (vivant(pid)) throw new Error(`toujours en vie : ${issue.texte}`)
}

describe("kua arriere-plan ferme", () => {
  test("sans clic, `start`, `monitor` et `restart` partent fermés, sans les réglages du shell ni les variables", async () => {
    const monde = decor()
    const [lance, relance, surveille] = await parler(monde, (fond) =>
      Effect.gen(function* () {
        const lance = yield* appeler(fond, DEMARRER)
        const relance = yield* appeler(fond, { action: "restart", id: idDe(lance) })
        return [lance, relance, yield* appeler(fond, { action: "monitor", command: "echo surveille" })] as const
      }),
    )
    for (const issue of [lance, relance, surveille]) {
      expect(issue.demandes).toEqual([])
      expect(ouvert(monde, issue)).toBe(false)
      expect(issue.departs[0]!.args[0]).toBe("-c")
      expect(issue.departs[0]!.env["PATH"]).toBe(process.env.PATH)
      expect(issue.departs[0]!.env["HOME"]).toBe(monde.maison)
    }
    expect(lance.texte).toContain("status: ready")
    expect([idDe(relance), relance.texte.includes("status: ready")]).toEqual([idDe(lance), true])
    expect(vivant(pidDe(lance))).toBe(false)
    expect(surveille.texte).toContain("surveille\n")
  }, DELAI)

  test("un clic ouvre ce lancement-là, comme `bash` ; relancé sans clic, il repart fermé", async () => {
    const monde = decor()
    const [clique, relance, voisin] = await parler(
      monde,
      (fond) =>
        Effect.gen(function* () {
          const clique = yield* appeler(fond, DEMARRER, () => [{ reply: "always", interactive: true }])
          const relance = yield* appeler(fond, { action: "restart", id: idDe(clique) })
          return [clique, relance, yield* appeler(fond, DEMARRER)] as const
        }),
      { permission: DEMANDER },
    )
    expect(clique.demandes.map(({ permission }) => permission)).toEqual(["bash"])
    expect(ouvert(monde, clique)).toBe(true)
    for (const issue of [relance, voisin]) {
      expect(issue.demandes).toEqual([])
      expect(ouvert(monde, issue)).toBe(false)
    }
    // Sans « toujours », la relance repose la question du lancement, une seule, et un clic l'ouvre.
    const redemandee = await parler(
      monde,
      (fond) =>
        Effect.gen(function* () {
          const lance = yield* appeler(fond, DEMARRER, () => [{ reply: "once" }])
          return yield* appeler(fond, { action: "restart", id: idDe(lance) }, () => [CLIC])
        }),
      { permission: DEMANDER },
    )
    expect(redemandee.demandes.map(({ permission, patterns }) => [permission, patterns])).toEqual([
      // La ligne, puis chacune de ses commandes (M12c-c) : une règle écrite sur l'une d'elles vaut ici aussi.
      ["bash", [SERVEUR, "echo pret", "exec sleep 300"]],
    ])
    expect(ouvert(monde, redemandee)).toBe(true)
  }, DELAI)

  test("ni une règle, ni un « toujours », ni une réponse automatique n'ouvrent, même avec `personal_files`", async () => {
    const monde = decor()
    for (const [cas, permission, appel, reponses] of [
      ["règle", { "*": "ask", bash: "allow" }, DEMARRER, []],
      ["réponse automatique", DEMANDER, DEMARRER, [{ reply: "once" }]],
      ["« toujours » automatique", DEMANDER, DEMARRER, [{ reply: "always" }]],
    ] as const) {
      const issue = await parler(monde, (fond) => appeler(fond, appel, () => reponses), { permission })
      expect([cas, issue.demandes.length]).toEqual([cas, reponses.length])
      expect([cas, ouvert(monde, issue)]).toEqual([cas, false])
    }
    // La question des fichiers ne se laisse répondre que d'un clic : la réponse automatique la laisse en attente.
    const demande = await parler(monde, (fond) =>
      appeler(fond, { ...DEMARRER, personal_files: RAISON }, () => [{ reply: "once" }, { reply: "reject" }]),
    )
    expect(demande.demandes).toHaveLength(1)
    expect(demande.departs).toEqual([])
  }, DELAI)

  test("`personal_files` : la carte montre la commande et la raison, un clic ouvre ; à la relance aussi", async () => {
    const monde = decor()
    const [lance, relance, surveille, garde] = await parler(monde, (fond) =>
      Effect.gen(function* () {
        const avec = (appel: Record<string, unknown>) => appeler(fond, { ...appel, personal_files: RAISON }, () => [CLIC])
        const lance = yield* avec(DEMARRER)
        const relance = yield* avec({ action: "restart", id: idDe(lance) })
        const surveille = yield* avec({ action: "monitor", command: "echo surveille" })
        const garde = yield* avec({ ...DEMARRER, persistent: true })
        yield* appeler(fond, { action: "stop", id: idDe(garde) })
        return [lance, relance, surveille, garde] as const
      }),
    )
    for (const [issue, commande, persistant] of [
      [lance, SERVEUR, undefined],
      [relance, SERVEUR, undefined],
      [surveille, "echo surveille", undefined],
      // Il garde cet accès après la fermeture de Kua : la carte doit pouvoir le dire.
      [garde, SERVEUR, true],
    ] as const) {
      expect(issue.demandes.map(({ permission, patterns }) => [permission, patterns])).toEqual([["bash", [commande]]])
      expect(issue.demandes[0]!.metadata).toMatchObject({ command: commande, sandboxEscalation: true })
      const vu = issue.demandes[0]!.metadata?.["fichiersPersonnels"]
      expect(vu).toEqual({ raison: RAISON, ...(persistant ? { persistant } : {}) })
      expect(ouvert(monde, issue)).toBe(true)
    }
  }, DELAI)

  test("la question refusée : rien ne part, et le serveur à relancer reste en vie", async () => {
    const monde = decor()
    const [lance, refus, apres] = await parler(monde, (fond) =>
      Effect.gen(function* () {
        const lance = yield* appeler(fond, DEMARRER)
        const demande = { action: "restart", id: idDe(lance), personal_files: RAISON }
        const refus = yield* appeler(fond, demande, () => [{ reply: "reject", interactive: true }])
        return [lance, refus, yield* appeler(fond, { action: "status", id: idDe(lance) })] as const
      }),
    )
    expect(refus.texte).toContain("refus")
    expect(refus.departs).toEqual([])
    expect([pidDe(apres), apres.texte.includes("status: ready")]).toEqual([pidDe(lance), true])
  }, DELAI)

  test("la relance suit les réglages d'aujourd'hui : protection rallumée, réseau coupé, protection éteinte", async () => {
    const monde = decor()
    const dehors = await demarrer(monde, { reglages: ETEINT })
    expect(dehors.departs).toEqual([])
    const relancer = (reglages: Options["reglages"]) =>
      parler(monde, (fond) => appeler(fond, { action: "restart", id: idDe(dehors) }), { reglages })
    // Éteinte depuis le début : il repart dehors, comme avant.
    expect((await relancer(ETEINT)).departs).toEqual([])
    const rallumee = await relancer(ALLUME)
    expect(ouvert(monde, rallumee)).toBe(false)
    // Réseau ouvert dans les réglages, donc filtré sans clic (M12c-2, reseau-filtre.test.ts).
    expect(rallumee.departs[0]!.bac.network.mode).toBe("proxy")
    const coupe = await relancer({ sandbox: { enabled: true, network: "deny" } })
    expect(ouvert(monde, coupe)).toBe(false)
    expect(coupe.departs[0]!.bac.network.mode).toBe("deny")
    // Né dans un bac, il n'en sort plus, même quand l'utilisateur éteint la protection.
    const eteinte = await relancer(ETEINT)
    expect(ouvert(monde, eteinte)).toBe(false)
    expect(eteinte.departs[0]!.bac.network.mode).toBe("proxy")
    await arreter(monde, idDe(dehors))
  }, DELAI)

  test("le moteur redémarre : la fiche ne change pas de forme, le serveur vit, sa relance repart fermée", async () => {
    const monde = decor()
    const clique = await parler(
      monde,
      (fond) => appeler(fond, { ...DEMARRER, persistent: true }, () => [CLIC]),
      { permission: DEMANDER },
    )
    expect(ouvert(monde, clique)).toBe(true)
    await BackgroundProcess.shutdown()
    const fiches = path.join(Global.Path.state, "background-process")
    const fiche = readdirSync(fiches, { recursive: true, encoding: "utf8" }).find((nom) => nom.endsWith(`${idDe(clique)}.json`))
    if (!fiche) throw new Error("aucune fiche")
    const contenu: Record<string, unknown> = JSON.parse(readFileSync(path.join(fiches, fiche), "utf8"))
    expect(Object.keys(contenu).sort()).toEqual(["bac", "info", "scope", "start", "token"])
    expect(contenu["bac"]).toBe(true)

    const [vu, relance] = await parler(monde, (fond) =>
      Effect.gen(function* () {
        const vu = yield* appeler(fond, { action: "status", id: idDe(clique) })
        return [vu, yield* appeler(fond, { action: "restart", id: idDe(clique) })] as const
      }),
    )
    expect([pidDe(vu), vu.texte.includes("status: ready")]).toEqual([pidDe(clique), true])
    expect(ouvert(monde, relance)).toBe(false)
    expect([vivant(pidDe(clique)), vivant(pidDe(relance))]).toEqual([false, true])
    await arreter(monde, idDe(clique))
  }, DELAI)

  test("le serveur est mort pendant que Kua était fermé : c'est dit, et rien ne part", async () => {
    const monde = decor()
    const lance = await demarrer(monde)
    await BackgroundProcess.shutdown()
    process.kill(-pidDe(lance), "SIGKILL")
    const relance = await parler(monde, (fond) => appeler(fond, { action: "restart", id: idDe(lance) }))
    expect(relance.texte).toContain("Background process not found")
    expect(relance.departs).toEqual([])
  }, DELAI)

  test("dossier de travail disparu, ou bac qui ne se prépare pas : c'est dit, rien ne part, le serveur vivant reste", async () => {
    const monde = decor()
    const atelier = path.join(monde.projet, "atelier")
    mkdirSync(atelier)
    const [lance, disparu, panne, neuf, apres, revenu] = await parler(monde, (fond) =>
      Effect.gen(function* () {
        const lance = yield* appeler(fond, { ...DEMARRER, workdir: atelier })
        const relancer = appeler(fond, { action: "restart", id: idDe(lance) })
        renameSync(atelier, `${atelier}-range`)
        const disparu = yield* relancer
        renameSync(`${atelier}-range`, atelier)
        enPanne = true
        const panne = yield* relancer
        const neuf = yield* appeler(fond, DEMARRER)
        enPanne = false
        const apres = yield* appeler(fond, { action: "status", id: idDe(lance) })
        return [lance, disparu, panne, neuf, apres, yield* relancer] as const
      }),
    )
    for (const issue of [disparu, panne, neuf]) {
      expect(issue.texte).toContain(PAS_LANCE)
      expect(issue.departs).toEqual([])
    }
    expect(disparu.texte).toContain(atelier)
    expect([pidDe(apres), apres.texte.includes("status: ready")]).toEqual([pidDe(lance), true])
    expect(ouvert(monde, revenu)).toBe(false)
  }, DELAI)

  test("un dossier hors du projet se redemande à la relance ; sa règle l'ouvre seul, et ne demande rien", async () => {
    const monde = decor()
    const workdir = path.join(monde.maison, "Documents", "atelier")
    const lancer = (permission: Options["permission"], repondre: () => readonly Reponse[]) =>
      parler(
        monde,
        (fond) =>
          Effect.gen(function* () {
            const lance = yield* appeler(fond, { ...DEMARRER, workdir }, repondre)
            return [lance, yield* appeler(fond, { action: "restart", id: idDe(lance) }, repondre)] as const
          }),
        { permission },
      )
    const noms = (issue: Issue) => issue.demandes.map(({ permission }) => permission)
    for (const issue of await lancer({ "*": "allow", external_directory: "ask" }, () => [CLIC])) {
      expect(noms(issue)).toEqual(["external_directory"])
      expect(ouvert(monde, issue)).toBe(true)
    }
    const regle = { "*": "allow", external_directory: { "*": "ask", [`${workdir}/*`]: "allow" } } as const
    for (const issue of await lancer(regle, () => [])) {
      expect(noms(issue)).toEqual([])
      expect(ouvert(monde, issue)).toBe(false)
      expect(lisible(issue.departs[0]!, path.join(workdir, "a.txt"))).toBe(true)
    }
  }, DELAI)

  test("protection éteinte, la relance hors du projet ne pose pas de question de plus", async () => {
    const monde = decor()
    const workdir = path.join(monde.maison, "Documents", "atelier")
    const [lance, relance] = await parler(
      monde,
      (fond) =>
        Effect.gen(function* () {
          const lance = yield* appeler(fond, { ...DEMARRER, workdir }, () => [CLIC])
          return [lance, yield* appeler(fond, { action: "restart", id: idDe(lance) }, () => [CLIC])] as const
        }),
      { reglages: ETEINT, permission: { "*": "allow", external_directory: "ask" } },
    )
    expect(lance.demandes.map(({ permission }) => permission)).toEqual(["external_directory"])
    expect(relance.demandes).toEqual([])
    // La fin de la conversation l'arrête : c'est ce que l'outil a répondu qui dit qu'il est reparti.
    expect(relance.texte).toContain("status: ready")
    expect(pidDe(relance)).not.toBe(pidDe(lance))
  }, DELAI)

  test("un serveur qui bute sur la fermeture, mort ou vivant : l'agent apprend comment demander ; sinon, rien", async () => {
    const monde = decor()
    const refuse = "echo 'cat: .npmrc: Operation not permitted'"
    const vivante = { action: "start", command: `${refuse}; ${SERVEUR}`, ready: PRET }
    const AIDE = "personal_files"
    const [lance, etat, journal, surveille, bon, reseau, clique] = await parler(monde, (fond) =>
      Effect.gen(function* () {
        const lance = yield* appeler(fond, vivante)
        const etat = yield* appeler(fond, { action: "status", id: idDe(lance) })
        const journal = yield* appeler(fond, { action: "logs", id: idDe(lance) })
        const surveille = yield* appeler(fond, { action: "monitor", command: `${refuse}; exit 1` })
        const bon = yield* appeler(fond, { action: "monitor", command: refuse })
        const reseau = yield* appeler(fond, { action: "monitor", command: "echo 'connect ECONNREFUSED: not permitted'; exit 1" })
        const clique = yield* appeler(fond, { ...vivante, personal_files: RAISON }, () => [CLIC])
        return [lance, etat, journal, surveille, bon, reseau, clique] as const
      }),
    )
    for (const [cas, issue] of Object.entries({ lance, etat, journal, surveille }))
      expect([cas, issue.texte.includes(AIDE)]).toEqual([cas, true])
    for (const [cas, issue] of Object.entries({ bon, reseau, clique }))
      expect([cas, issue.texte.includes(AIDE)]).toEqual([cas, false])
    expect(journal.texte).toContain("Operation not permitted")
  }, DELAI)

  test("une longue sortie coupée garde l'aide", async () => {
    const monde = decor()
    const [, journal] = await parler(monde, (fond) =>
      Effect.gen(function* () {
        const command = `seq 1 20000; echo 'Operation not permitted'; ${SERVEUR}`
        const lance = yield* appeler(fond, { action: "start", command, ready: PRET })
        return [lance, yield* appeler(fond, { action: "logs", id: idDe(lance) })] as const
      }),
    )
    expect(journal.texte).toContain("truncated")
    expect(journal.texte).toContain("personal_files")
  }, DELAI)

  test("l'écran ne relance rien de protégé : ni un serveur né dans un bac, ni un autre quand la protection est allumée", async () => {
    const monde = decor()
    const dehors = await demarrer(monde, { reglages: ETEINT })
    const dedans = await demarrer(monde)
    const refus = (issue: Issue, reglages: Options["reglages"]) =>
      parler(monde, () => refusDeRelancer(idDe(issue)), { reglages })
    for (const reglages of [ALLUME, ETEINT]) expect(await refus(dedans, reglages)).toContain("Ask the agent")
    // La protection se règle par conversation : c'est celle où il est né qui compte, telle qu'elle est aujourd'hui.
    expect(await refus(dehors, ETEINT)).toBeUndefined()
    const rallumee = await parler(monde, () =>
      Effect.gen(function* () {
        const vu = yield* Effect.promise(() => BackgroundProcess.get(idDe(dehors)))
        if (!vu) throw new Error("le serveur du dehors n'est plus là")
        return yield* SandboxPolicy.toggle(vu.sessionID)
      }),
    )
    expect(rallumee.enabled).toBe(true)
    expect(await refus(dehors, ETEINT)).toContain("Ask the agent")
    // Même sans passer par cette question, le moteur ne le relance pas sans une place neuve.
    const force = await parler(monde, () =>
      Effect.promise(() => BackgroundProcess.restart(idDe(dedans)).then(() => "relancé", String)),
    )
    expect(force).toContain("Ask the agent")
    expect([vivant(pidDe(dehors)), vivant(pidDe(dedans))]).toEqual([true, true])
    for (const issue of [dehors, dedans]) await arreter(monde, idDe(issue))
  }, DELAI)

  test("un sous-agent suit la même règle", async () => {
    const monde = decor()
    const issue = await parler(monde, (fond) => appeler(fond, DEMARRER), { parent: SessionID.make("ses_kua_arriere_parent") })
    expect(ouvert(monde, issue)).toBe(false)
  }, DELAI)
})
