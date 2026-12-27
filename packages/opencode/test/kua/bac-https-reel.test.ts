// kua_change: https depuis une commande de l'agent, dans le vrai bac de macOS. Ne tourne que sur le Mac de GitHub.
//
// La couture : le vrai outil `bash`, dans le bac d'une commande acceptée d'un clic et dans celui, fermé, d'une commande que
// personne n'a acceptée.
// Les programmes de macOS (curl, python3, git) demandent au système si un certificat est bon quand leur propre liste ne
// le connaît pas. Aucun site n'est joint : `kua/autorite-mac.sh` pose une autorité d'essai, que seul le système connaît,
// et chaque commande est d'abord jouée hors du bac. Si même là elle ne rend pas l'attendu, l'essai n'a rien pu vérifier.
import { afterAll, beforeAll, describe, expect, test } from "bun:test"
import { execFileSync, spawnSync } from "node:child_process"
import { mkdirSync, readFileSync } from "node:fs"
import os from "node:os"
import path from "node:path"
import { Effect } from "effect"
import { run } from "@kilocode/sandbox"
import { InstanceState } from "@/effect/instance-state"
import { profile } from "@/kilocode/sandbox/policy"
import { LieuxCourants, type Lieux } from "@/kua/bac"
import { Accords } from "@/kua/bac-clic"
import { MessageID, SessionID } from "@/session/schema"
import { ShellTool } from "@/tool/shell"
import { disposeAllInstances, provideInstance } from "../fixture/fixture"
import { creerMonde, detruireMondes, FAUSSE_CLE, type Monde } from "./decor-bac"
import { couche } from "./decor-outils"

const DELAI = 120_000
const BACS = ["ordinaire", "ferme"] as const
type Bac = (typeof BACS)[number]
const CERTIFICATS = ["bon", "autre-nom", "perime", "inconnu"] as const
type Certificat = (typeof CERTIFICATS)[number]
const HOME_REEL = process.env.HOME
const REGLAGE = "com.kua.essai-https"

const serveurs = new Map<Certificat, Bun.Server<undefined>>()

beforeAll(() => {
  const dossier = process.env.KUA_ESSAI_AUTORITE
  if (process.platform !== "darwin" || !dossier)
    throw new Error("pas pu vérifier : il faut un Mac et l'autorité d'essai de kua/autorite-mac.sh")
  const lire = (nom: string) => readFileSync(path.join(dossier, nom), "utf8")
  for (const nom of CERTIFICATS)
    serveurs.set(
      nom,
      Bun.serve({
        port: 0,
        hostname: "127.0.0.1",
        tls: { key: lire(`${nom}.key`), cert: lire(`${nom}.crt`) },
        // Un dépôt git réduit à la liste de ses branches ; « bonjour » partout ailleurs.
        fetch: ({ url }) => new Response(url.includes("/info/refs") ? `${"a".repeat(40)}\trefs/heads/bonjour\n` : "bonjour"),
      }),
    )
})

afterAll(async () => {
  process.env.HOME = HOME_REEL
  await Promise.all([...serveurs.values()].map((serveur) => serveur.stop(true)))
  await disposeAllInstances()
  detruireMondes()
})

function adresse(nom: Certificat) {
  const serveur = serveurs.get(nom)
  if (!serveur) throw new Error(`aucun serveur « ${nom} »`)
  return `https://localhost:${serveur.port}/`
}

/** Le code de sortie de curl, seul sur sa ligne ; 60 : le certificat n'est pas bon. */
const curl = (nom: Certificat) => `/usr/bin/curl -sS -m 30 --noproxy '*' ${adresse(nom)}; echo "code=$?"`
const python = (nom: Certificat) =>
  `/usr/bin/python3 -c 'import urllib.request as u; print(u.build_opener(u.ProxyHandler({})).open("${adresse(nom)}", timeout=30).read())'`

/** Lancé par `sh`, sinon Kua demanderait à sortir du bac pour joindre un serveur git. */
const git = (nom: Certificat) => `/bin/sh -c "GIT_TERMINAL_PROMPT=0 /usr/bin/git -c http.proxy= ls-remote ${adresse(nom)}depot.git"`

/** La commande par le vrai outil de l'agent, dans l'un de ses deux bacs. */
async function dansLeBac(monde: Monde, bac: Bac, command: string, lieux: Lieux = monde.lieux) {
  process.env.HOME = monde.maison
  const accords = new Accords()
  accords.clic = bac === "ordinaire"
  const rendu = await Effect.runPromise(
    provideInstance(monde.projet)(
      Effect.gen(function* () {
        const outil = yield* (yield* ShellTool).init()
        return yield* run(
          profile(yield* InstanceState.context, "allow", [], [], lieux),
          outil.execute(
            { command, description: "essai" },
            {
              sessionID: SessionID.make("ses_kua_bac_https"),
              messageID: MessageID.make("msg_kua_bac_https"),
              callID: "appel",
              agent: "code",
              abort: new AbortController().signal,
              messages: [],
              metadata: () => Effect.void,
              extra: { sandboxed: true, sandboxEscalation: false, accords },
              ask: () => Effect.void,
            },
          ),
        )
      }),
    ).pipe(Effect.provideService(LieuxCourants, lieux), Effect.provide(couche)),
  )
  return rendu.output
}

/** Hors du bac, sans arrêter les serveurs de l'essai, qui vivent dans ce processus. */
async function dehors(monde: Monde, command: string) {
  const processus = Bun.spawn(["/bin/sh", "-c", command], {
    cwd: monde.projet,
    env: { ...process.env, HOME: monde.maison },
    stdin: "ignore",
    stdout: "pipe",
    stderr: "pipe",
  })
  const [sortie, erreurs] = await Promise.all([new Response(processus.stdout).text(), new Response(processus.stderr).text()])
  return sortie + erreurs
}

async function temoin(monde: Monde, command: string, attendu: string) {
  const sortie = await dehors(monde, command)
  if (!sortie.includes(attendu)) throw new Error(`pas pu vérifier : même hors du bac, ${command} a rendu ${sortie}`)
}

describe("kua bac reel : https", () => {
  test("un certificat que le Mac reconnaît est accepté dans les deux bacs, vérifié par le système", async () => {
    const monde = creerMonde()
    for (const commande of [curl("bon"), python("bon"), git("bon")]) {
      await temoin(monde, commande, "bonjour")
      // Sans le système, le même programme ne connaît pas cette autorité : c'est bien lui que l'essai interroge.
      await temoin(monde, `export OPENSSL_X509_TEA_DISABLE=1; ${commande}`, "unable to get local issuer certificate")
      for (const bac of BACS) expect([bac, commande, await dansLeBac(monde, bac, commande)]).toEqual([bac, commande, expect.stringContaining("bonjour")])
    }
  }, DELAI)

  test("un mauvais certificat reste refusé dans les deux bacs : autorité inconnue, autre nom, périmé", async () => {
    const monde = creerMonde()
    for (const nom of ["inconnu", "autre-nom", "perime"] as const) {
      await temoin(monde, curl(nom), "code=60")
      for (const bac of BACS) {
        const sortie = await dansLeBac(monde, bac, curl(nom))
        expect([bac, nom, sortie]).toEqual([bac, nom, expect.stringContaining("code=60")])
        expect([bac, nom, sortie.includes("bonjour")]).toEqual([bac, nom, false])
      }
    }
  }, DELAI)

  test("ni les mots de passe du trousseau dans les deux bacs, ni les réglages du Mac dans le bac fermé", async () => {
    const monde = creerMonde()
    // Un trousseau comme celui de l'utilisateur, à sa place, ouvert, et lisible par tout programme : seul le bac le garde.
    const trousseau = path.join(monde.maison, "Library", "Keychains", "essai.keychain-db")
    mkdirSync(path.dirname(trousseau), { recursive: true })
    const security = (...args: string[]) => execFileSync("/usr/bin/security", args, { env: { ...process.env, HOME: monde.maison } })
    security("create-keychain", "-p", "essai", trousseau)
    security("unlock-keychain", "-p", "essai", trousseau)
    security("add-generic-password", "-a", "essai", "-s", "kua-essai", "-w", FAUSSE_CLE, "-A", trousseau)
    const reelle = HOME_REEL ?? os.homedir()
    execFileSync("/usr/bin/defaults", ["write", REGLAGE, "cle", "reglage-invente"], { env: { ...process.env, HOME: reelle } })
    try {
      const lectures = [
        [`/usr/bin/security find-generic-password -s kua-essai -w '${trousseau}'`, FAUSSE_CLE],
        [`/usr/bin/security dump-keychain '${trousseau}'`, "kua-essai"],
      ] as const
      for (const [commande, secret] of lectures) {
        await temoin(monde, commande, secret)
        for (const bac of BACS) {
          const sortie = await dansLeBac(monde, bac, `${commande}; echo fini`)
          expect([bac, commande, sortie.includes("fini")]).toEqual([bac, commande, true])
          // La commande elle-même porte le nom cherché : seul le contenu du trousseau l'écrit entre guillemets.
          expect([bac, commande, sortie.includes(secret === FAUSSE_CLE ? secret : `"${secret}"`)]).toEqual([bac, commande, false])
        }
      }
      const reglages = `/usr/bin/defaults read ${REGLAGE} cle`
      await temoin(monde, reglages, "reglage-invente")
      const lieux = { ...monde.lieux, maisons: [monde.maison, reelle] }
      // Le bac d'une commande acceptée les lit : les deux bacs joués ici sont bien différents.
      expect(await dansLeBac(monde, "ordinaire", reglages, lieux)).toContain("reglage-invente")
      const sortie = await dansLeBac(monde, "ferme", `${reglages}; echo fini`, lieux)
      expect([sortie.includes("fini"), sortie.includes("reglage-invente")]).toEqual([true, false])
    } finally {
      spawnSync("/usr/bin/defaults", ["delete", REGLAGE], { env: { ...process.env, HOME: reelle } })
      security("delete-keychain", trousseau)
    }
  }, DELAI)
})
