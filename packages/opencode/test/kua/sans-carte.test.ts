// kua_change: une commande ordinaire, lancée dans le bac fermé, ne demande plus d'accord (M12c-c). Effacer, publier, nommer
// un fichier de secrets, ou une règle écrite par quelqu'un : la question reste.
//
// La couture : la chaîne entière du moteur (decor-session.ts), avec l'agent que donne le vrai `Agent.Service` à partir de
// vrais fichiers de réglages. Le système est faux : chaque commande est notée au moment de partir, avec son bac, puis lancée
// sans lui. Le vrai bac : sans-carte-reel.test.ts.
import { afterAll, afterEach, beforeAll, describe, expect, spyOn, test } from "bun:test"
import {
  existsSync,
  mkdirSync,
  readFileSync,
  realpathSync,
  renameSync,
  rmSync,
  symlinkSync,
  unlinkSync,
} from "node:fs"
import path from "node:path"
import type { Tool as AITool } from "ai"
import { Effect, Exit, Fiber, Layer, Schema } from "effect"
import { ChildProcessSpawner, make as faireUnLanceur } from "effect/unstable/process/ChildProcessSpawner"
import { AppNodeBuilder } from "@opencode-ai/core/effect/app-node-builder"
import { CrossSpawnSpawner } from "@opencode-ai/core/cross-spawn-spawner"
import { Global } from "@opencode-ai/core/global"
import * as Bac from "@kilocode/sandbox"
import { current, illisible, unrestricted, type Profile } from "@kilocode/sandbox"
import { BackgroundProcess } from "@/kilocode/background-process"
import * as SandboxPolicy from "@/kilocode/sandbox/policy"
import { KiloTask } from "@/kilocode/tool/task"
import { Accords, selonLeClic } from "@/kua/bac-clic"
import { consignesDeLArrierePlan, consignesDuShell } from "@/kua/bac-consignes"
import { Permission } from "@/permission"
import { SessionID } from "@/session/schema"
import type * as Tool from "@/tool/tool"
import { disposeAllInstances } from "../fixture/fixture"
import { agentDuMoteur, deleguer, reglerLUtilisateur, rendreLaMachine, TEMOIN_DE_REPRISE } from "./decor-agent"
import { creerMonde, detruireMondes, type Monde } from "./decor-bac"
import { poser } from "./decor-projet"
import { CLIC, dialoguer, enAttente, lancer, scene, type Demande, type Options, type Reponse } from "./decor-session"

const DELAI = 120_000
const ORDINAIRE = "node essai.js"
const EFFACER = "rm a.txt"
const REFUS: Reponse = { reply: "reject", interactive: true }

interface Depart {
  readonly bac: Profile | undefined
}
/** Chaque commande de l'agent, notée au moment où elle part. */
const departs: Depart[] = []
const doubles: { mockRestore(): void }[] = []

const lanceur = Layer.effect(
  ChildProcessSpawner,
  Effect.gen(function* () {
    const vrai = yield* ChildProcessSpawner
    return faireUnLanceur((commande) =>
      Effect.gen(function* () {
        departs.push({ bac: yield* current })
        return yield* unrestricted(vrai.spawn(commande))
      }),
    )
  }),
).pipe(Layer.provide(AppNodeBuilder.build(CrossSpawnSpawner.node)))

beforeAll(() => {
  doubles.push(
    spyOn(Bac, "backendSupport").mockReturnValue({ available: true }),
    // Un programme en arrière-plan passe par là, pas par le lanceur.
    spyOn(Bac, "confine").mockImplementation((bac, lancement) =>
      Effect.sync(() => {
        if (lancement.environment?.["KILO_BACKGROUND_PROCESS_ID"]) departs.push({ bac })
        return { ...lancement, environment: { ...lancement.environment, ...bac.environment.set } }
      }),
    ),
  )
})

afterEach(async () => {
  await BackgroundProcess.shutdown()
  await disposeAllInstances()
  rendreLaMachine()
  departs.length = 0
  detruireMondes()
})

afterAll(() => {
  for (const double of doubles) double.mockRestore()
})

/** Un projet ordinaire, et les réglages de l'utilisateur à leur place. */
function monde(siens: object = {}): Monde {
  const neuf = creerMonde()
  reglerLUtilisateur(neuf, siens)
  mkdirSync(path.join(neuf.projet, "src", "vide"), { recursive: true })
  poser(neuf.projet, {
    "package.json": { name: "appli", version: "1.0.0", private: true, scripts: { test: "node essai.js" } },
    "essai.js": 'console.log("essai vert")\n',
    "verifier.sh": "echo verifie\n",
    "src/x.ts": "export const a = 1\n",
    "a.txt": "a\n",
    "b.txt": "b\n",
  })
  poser(neuf.dehors, { "c.txt": "dehors\n" })
  return neuf
}

// --- Un appel -------------------------------------------------------------------------------------------------------

type Choix = (demande: Demande) => readonly Reponse[]
const refuser: Choix = () => [REFUS]

interface Issue {
  readonly demandes: Demande[]
  readonly texte: string
  readonly departs: Depart[]
}

/** Un appel d'outil par le modèle, et ce qui est parti pendant ce temps. */
const appeler = Effect.fn(function* (outil: AITool, appel: Record<string, unknown>, repondre: Choix = refuser) {
  const avant = departs.length
  const issue = yield* dialoguer(outil, appel, repondre)
  return { ...issue, departs: departs.slice(avant) } satisfies Issue
})

let rang = 0
/** Une conversation avec le vrai agent ; `corps` y appelle les outils. */
async function parler<A>(
  ici: Monde,
  corps: Parameters<typeof scene<A, unknown>>[2],
  { nom = "code", id = `sans_carte_${rang++}`, ...options }: Options & { nom?: string; id?: string } = {},
) {
  const agent = options.agent ?? (await agentDuMoteur(ici, nom))
  return scene(ici, id, corps, { reglages: { sandbox: { enabled: true, network: "allow" } }, lanceur, ...options, agent })
}

/** Ces lignes, l'une après l'autre, dans une même conversation ; chaque question est refusée, sauf autre choix. */
const jouer = (ici: Monde, lignes: readonly string[], repondre?: Choix, options?: Options & { nom?: string }) =>
  parler(
    ici,
    (bash) => Effect.forEach(lignes, (command) => appeler(bash, { command, description: "essai" }, repondre)),
    options,
  )

const une = async (ici: Monde, ligne: string, repondre?: Choix, options?: Options & { nom?: string }) =>
  (await jouer(ici, [ligne], repondre, options))[0]!

const questions = ({ demandes }: Issue) => demandes.map(({ permission }) => permission)

/** Partie une fois, dans le bac de Kua, dossier personnel fermé. */
function partieFermee(ici: Monde, ligne: string, { departs, texte }: Issue) {
  expect([ligne, departs.length, texte]).toEqual([ligne, 1, expect.any(String)])
  const bac = departs[0]!.bac
  if (!bac?.filesystem.kua) throw new Error(`${ligne} : partie sans le bac de Kua`)
  expect([ligne, illisible(bac, realpathSync.native(path.join(ici.maison, ".npmrc")))]).toEqual([ligne, true])
}

/** Aucune question, et une seule commande partie, dans le bac fermé. */
async function sansQuestion(ici: Monde, lignes: readonly string[], options?: Options & { nom?: string }) {
  const issues = await jouer(ici, lignes, undefined, options)
  expect(issues.map((issue, n) => [lignes[n], questions(issue)])).toEqual(lignes.map((ligne) => [ligne, []]))
  for (const [n, issue] of issues.entries()) partieFermee(ici, lignes[n]!, issue)
}

/** Une question sur la commande ; refusée, rien ne part. */
async function uneQuestion(ici: Monde, lignes: readonly string[], options?: Options & { nom?: string }) {
  const issues = await jouer(ici, lignes, refuser, options)
  expect(issues.map((issue, n) => [lignes[n], questions(issue), issue.departs.length])).toEqual(
    lignes.map((ligne) => [ligne, ["bash"], 0]),
  )
  return issues
}

// --- Ce qui ne demande plus rien, et ce qui demande encore ----------------------------------------------------------

/** Les lignes qu'un vrai modèle a écrites, et qui demandaient chacune un accord. */
const DU_MODELE = [
  "git status --short && git log --oneline -5 && ls -la && cat package.json",
  "npm test 2>&1 | tail -80; find src -type f | sort",
  'grep -rn "a\\|b" src',
  "cd src && cat x.ts",
]
/** Des lignes ordinaires qui ressemblent à une forme qui demande. */
const ORDINAIRES = [
  ORDINAIRE,
  "bash verifier.sh",
  "zsh -n verifier.sh || sh -n verifier.sh",
  "bash -x -- verifier.sh",
  "node -e 'console.log(process.env.HOME)'",
  "node essai.js .env.example",
  "node essai.js src/release.test.ts src/deploy.spec.ts",
  "node essai.js Release alarm firm --delimiter x",
  // Chercher ou lire un mot n'est pas le faire.
  'grep -rn "rm -rf" .',
  "rg deploy src",
  "cat scripts/deploy.ts",
  "echo 'npm publish, puis rm -rf dist'",
  "git status",
  // Ceux-là ne sont pas sur la machine des essais : jugés, jamais lancés.
  "true || npm test",
  "true || npx vitest",
  "true || eslint src",
  "true || tsc --noEmit",
  "true || cargo build --release",
]
/** Des cartes de trop, connues et acceptées : le mot est là, et seul un lecteur de la liste est cru sur parole. */
const DE_TROP = [
  "node essai.js 'on peut rm ici'",
  "node essai.js src/deploy.ts",
  "find . -name 'deploy*'",
  "sed -n 1,5p scripts/release.ts",
  "awk '/deploy/' a.txt",
  "git log --grep deploy",
  "bash -eo pipefail verifier.sh",
  "timeout 5 bash verifier.sh",
  "env A=1 bash verifier.sh",
]
const EFFACENT = [
  EFFACER,
  "/bin/rm a.txt",
  '"rm" a.txt',
  "\\rm a.txt",
  "r''m a.txt",
  "npm test && rm -rf src && ls",
  "echo $(rm a.txt)",
  "echo `rm a.txt`",
  "(cd src && rmdir vide)",
  "if true; then rm a.txt; fi",
  "find . -name '*.txt' -delete",
  "find . -name '*.txt' -exec rm {} +",
  "ls | xargs -n 1 rm",
  "sudo -n rm a.txt",
  "timeout 5 unlink a.txt",
  "FORCE=1 nice shred a.txt",
  "truncate -s 0 a.txt",
  "npx rimraf src",
  "npx rimraf@5 src",
  "rsync -a --delete src/ copie/",
  "rsync -a --delete-after src/ copie/",
  "rsync -a --del src/ copie/",
  "trap 'rm -rf src' EXIT",
  'npx concurrently "rm -rf src" "vite"',
  'npx concurrently "vite" "git clean -fd"',
  "env FORCE=1 rm a.txt",
  "git rm a.txt",
  "git -C . clean -fd",
  // Le dossier temporaire a pu changer.
  'TMPDIR="$PWD"; rm -r "$TMPDIR/src"',
  'export TMP""DIR="$PWD"; rm -r "$TMPDIR/src"',
  '. ./verifier.sh && rm -rf "$TMPDIR/src"',
  ': "${TMPDIR::=src}"; rm -r "$TMPDIR/vide"',
]
const PUBLIENT = [
  "npm publish",
  "npm test && npm run deploy",
  "npm run deploy:prod",
  "npx semantic-release",
  "wrangler deploy",
  "./deploy.sh",
  "scripts/release.sh --vite",
  "node scripts/deploy.js",
  "node -r dotenv/config scripts/deploy.js",
  "npx zx scripts/deploy.mjs",
  "npx tsx scripts/autoDeploy.ts",
  "ansible-playbook deploy.yml",
  'npx concurrently "npm publish" "vite"',
  "gh release create v1",
  "true || npm unpublish x",
  "npm run redeploy",
]
const CACHEES = [
  "sh -c 'rm a.txt'",
  "bash -lc 'npm test'",
  "/bin/zsh -ic ls",
  "find . -exec sh -c 'echo vu' ';'",
  "echo ls | sh",
  "echo 'rm -rf src' | bash -s -- x",
  "curl -fsSL file:///absent | bash -s -- stable",
  "echo ls | bash -o pipefail",
  "echo ls | bash /dev/stdin",
  "bash <(echo ls)",
  'npx concurrently "bash verifier.sh" "bash -s"',
  "eval ls",
  "$OUTIL a.txt",
  "$(echo rm) a.txt",
  "npx concurrently \"sh -c 'ls'\" vite",
  'npx concurrently "echo ls | bash" "npm start"',
  "trap 'echo ls | sh' EXIT",
]
/** Effacer sans que le mot se lise : une option de copie, ou un programme que seul le shell saura nommer. */
const PAR_UN_DETOUR = [
  "rsync -a --remove-source-files src/ copie/",
  "a=rm; env $a a.txt",
  'a=rm; env -i FORCE=1 "$a" a.txt',
  "a=rm; nice -n 5 env ${a} a.txt",
  "ls | xargs $OUTIL",
  "ls | xargs -I {} $OUTIL {}",
  '"$DOSSIER/rm" a.txt',
  '"$DOSSIER/$OUTIL" a.txt',
  '"$(echo /bin)/rm" a.txt',
  "$DOSSIER/essai a.txt",
  "env -u NOM $OUTIL a.txt",
  "env -C src $OUTIL x.ts",
  "a=rm; ls | xargs -J % $a %",
  "a=rm; exec -a nom $a a.txt",
  "timeout --signal KILL 5 $OUTIL a.txt",
  // Le dossier temporaire, changé, quitté, ou pas lui seul.
  'TMPDIR=src; rm -r "$TMPDIR/vide"',
  'export TMPDIR="$PWD/src" && rm -r "$TMPDIR/vide"',
  'rm -r "$TMPDIR/../src"',
  'rm -r "$TMPDIR/lien/src"',
  'rm -r "$TMPDIR/"',
  "rm -r $TMPDIR/ludo",
  'rm -r "$TMPDIR/ludo" src',
  'nice rm -r "$TMPDIR/ludo"',
]
/** Les mêmes lanceurs, une variable en argument seulement. */
const SANS_DETOUR = [
  "env A=$HOME node essai.js $HOME",
  "env -u NOM node essai.js $HOME",
  "nice -n 5 node essai.js $HOME",
  "ls | xargs -I {} echo {}",
  "ls | xargs -0 -n1 echo $HOME",
]
/** Ce qui demandait pour rien, relevé pendant les essais avec Opus et Fable, le 28/12/2026. */
const POUR_RIEN = [
  // « .env » n'y est pas un fichier.
  "cat > x.py <<'EOF'\nimport os\nprint(os.environ['HOME'])\nEOF\ncat x.py",
  "grep -rn process.env src || true",
  // Le dossier vient du shell, le programme est écrit en clair.
  '"$PWD/verifier.sh" --strict || true',
  // Entrer dans un dossier, puis en ressortir : le projet n'est jamais quitté.
  "cd src && cat ../package.json",
  "cd src/vide && node ../../essai.js\ncd ../.. && cat package.json",
  "cd src/vide && cat > x.py <<'EOF'\nprint(1)\nEOF\ncd ../.. && cat >> src/x.ts <<'EOF'\n// fin\nEOF\ngit diff && npm test 2>&1 | tail -15",
  // L'agent range le dossier temporaire où il vient d'essayer.
  'mkdir -p "$TMPDIR/ludo" && echo 1 > "$TMPDIR/ludo/essai.ts"; rm -r "$TMPDIR/ludo"; git status --short',
  'rm -rf "${TMPDIR}/essai-1" "$TMPDIR/a.txt" || true',
]
/** Lire à côté du projet : le `cd` qui le précède peut ne pas avoir été joué, ou l'avoir été ailleurs. */
const SORTENT = [
  "cat ../c.txt",
  "cd src && cat ../../c.txt",
  "true || cd src; cat ../c.txt",
  "(cd src); cat ../c.txt",
  "cd src | cat; cat ../c.txt",
  "cd src & cat ../c.txt",
  "if false; then cd src; fi; cat ../c.txt",
  "cd absent; cat ../c.txt",
  "CDPATH=/ cd src; cat ../c.txt",
  "cd src && cd -; cat ../c.txt",
  "cd src; cd ..; cat ../c.txt",
  "for d in 1 2; do cat ../c.txt; cd src; done",
  "cd src/vide; while true; do cat ../c.txt; cd ..; done",
  "cd() { true; }; cd src; cat ../c.txt",
  "alias cd=true; cd src; cat ../c.txt",
  "export CDPATH=/; cd src; cat ../c.txt",
  "cd lien && cat ../c.txt",
  // Un `cd` que le shell joue et que la lecture ne reconnaît pas.
  "cd src && command cd .. && cat ../c.txt",
  "cd src && builtin cd .. && cat ../c.txt",
  "cd src && \\cd .. && cat ../c.txt",
  'cd src && "cd" .. && cat ../c.txt',
  "cd src && c\\d .. && cat ../c.txt",
  "X=cd; cd src; $X ..; cat ../c.txt",
  "cd src && eval 'cd ..' && cat ../c.txt",
  'cd src && builtin c""d .. && cat ../c.txt',
  "cd src && command c\\d .. && cat ../c.txt",
  // Un `cd` qui peut échouer, et laisser le shell où il était.
  "cd src > absent/x; cat ../c.txt",
  "cd src < absent; cat ../c.txt",
  "cd src/*; cat ../c.txt",
  'cd "src/*"; cat ../c.txt',
  "cd 'src/[id]'; cat ../c.txt",
  "mv src lib; cd src; cat ../c.txt",
  "cd src/vide && mv ../vide ../../vide && cat ../../c.txt",
  'export C""DPATH=/; cd src; cat ../c.txt',
]
const SECRETS = [
  "node essai.js .env",
  "source .env && npm test",
  "cat .envs/production",
  "cat .envs/production && echo os.environ",
  "npm test && node essai.js src/.env.local",
  "node essai.js config/process.env",
  "cat process.env",
  "cat process.env.local",
  'node essai.js ".e"nv',
  "node essai.js < prod.env",
]

// --- Un sous-agent --------------------------------------------------------------------------------------------------

/** Ce que demande un sous-agent, dans la conversation que l'outil `task` lui a ouverte. */
const chezLeSousAgent = async (ici: Monde, chaine: readonly string[], ligne: string, conversation?: Permission.Ruleset) => {
  const { permission } = await deleguer(ici, chaine, conversation)
  const options = { nom: chaine.at(-1)!, parent: SessionID.make("ses_kua_bac_parent"), conversation: permission }
  const issue = await une(ici, ligne, refuser, options)
  return [questions(issue), issue.departs.length]
}
const DEUX_NIVEAUX = [
  ["code", "general"],
  ["code", "general", "general"],
] as const
const PART = [[], 1]
const DEMANDE = [["bash"], 0]
const profond = (siens: object = {}) => monde({ subagent_depth: 4, ...siens })
const pourCode = (bash: object | string) => profond({ agent: { code: { permission: { bash } } } })

describe("kua sans carte", () => {
  test("les lignes d'un vrai modèle, et d'autres du même genre, partent sans question, dans le bac fermé", async () => {
    await sansQuestion(monde(), [...DU_MODELE, ...ORDINAIRES])
  }, DELAI)

  test("ce qui demandait pour rien part sans question", async () => {
    await sansQuestion(monde(), POUR_RIEN)
  }, DELAI)

  for (const [quoi, lignes] of [
    ["effacer", EFFACENT],
    ["publier ou mettre en ligne", PUBLIENT],
    ["une ligne cachée dans une autre", CACHEES],
    ["nommer un fichier de secrets", SECRETS],
    ["une carte de trop connue", DE_TROP],
  ] as const)
    test(`${quoi} : une question, où que ce soit dans la ligne ; refusée, rien ne part`, async () => {
      const ici = monde()
      await uneQuestion(ici, lignes)
      for (const nom of ["a.txt", "b.txt", "src/x.ts", "src/vide"]) expect(existsSync(path.join(ici.projet, nom))).toBe(true)
    }, DELAI)

  test("effacer par un détour", async () => {
    const ici = monde()
    await uneQuestion(ici, PAR_UN_DETOUR)
    for (const nom of ["a.txt", "b.txt", "src/x.ts"]) expect(existsSync(path.join(ici.projet, nom))).toBe(true)
    await sansQuestion(ici, SANS_DETOUR)
  }, DELAI)

  test("sortir du projet demande, quel que soit le chemin suivi", async () => {
    const ici = monde()
    symlinkSync(path.join(ici.projet, "src", "vide"), path.join(ici.projet, "lien"))
    const issues = await jouer(ici, SORTENT)
    expect(issues.map((issue, n) => [SORTENT[n], questions(issue), issue.departs.length])).toEqual(
      SORTENT.map((ligne) => [ligne, ["external_directory"], 0]),
    )
  }, DELAI)

  test("une ligne que l'analyseur ne sait pas découper en entier demande", async () => {
    await uneQuestion(monde(), ["npm test && echo 'jamais ferme", "npm test && ( echo ouvert"])
  }, DELAI)

  test("acceptée d'un clic, la commande part une fois, et la suivante redemande", async () => {
    const ici = monde()
    const [premiere, seconde] = await parler(ici, (bash) =>
      Effect.gen(function* () {
        const premiere = yield* appeler(bash, { command: EFFACER, description: "essai" }, () => [CLIC])
        return [premiere, yield* appeler(bash, { command: "rm b.txt", description: "essai" })] as const
      }),
    )
    expect([questions(premiere), premiere.departs.length]).toEqual([["bash"], 1])
    expect([questions(seconde), seconde.departs.length]).toEqual([["bash"], 0])
    expect(["a.txt", "b.txt"].map((nom) => existsSync(path.join(ici.projet, nom)))).toEqual([false, true])
  }, DELAI)

  test("« toujours » ne se propose que pour rm, rmdir et unlink ; rien d'interne ne sort avec la question", async () => {
    const propose = {
      "rm a.txt": ["rm *"],
      "npm test && rmdir src/vide": ["rmdir *"],
      "ls && unlink a.txt": ["unlink *"],
      "find . -name '*.txt' -delete": [],
      "find . | xargs rm": [],
      "sudo -n rm a.txt": [],
      "npm run deploy": [],
      "eval ls": [],
    }
    const issues = await jouer(monde(), Object.keys(propose), refuser)
    expect(Object.fromEntries(issues.map(({ demandes }, n) => [Object.keys(propose)[n], demandes[0]?.always]))).toEqual(propose)
    for (const { demandes } of issues) expect(demandes.flatMap((une) => Object.getOwnPropertySymbols(une))).toEqual([])
  }, DELAI)

  // Chacun écrit la même règle que celle d'origine, ou une autre : elle est à lui, elle gagne.
  const DEMANDER = { bash: { "*": "ask" } } as const
  const REFUSER = { bash: { "node *": "deny" } } as const
  for (const [qui, siens, projet, conversation] of [
    ["l'utilisateur", (regle: object) => ({ permission: regle }), undefined, undefined],
    ["le mode de l'utilisateur", (regle: object) => ({ agent: { code: { permission: regle } } }), undefined, undefined],
    ["le projet", undefined, (regle: object) => ({ permission: regle }), undefined],
    ["la conversation", undefined, undefined, true],
  ] as const)
    test(`une règle écrite par ${qui} gagne, même identique à celle d'origine`, async () => {
      for (const [regle, attendu] of [
        [DEMANDER, ["bash"]],
        [{ bash: "ask" }, ["bash"]],
        [{ bash: { "node *": "ask" } }, ["bash"]],
        [{ "*": "ask" }, ["bash"]],
        [REFUSER, []],
      ] as const) {
        const ici = monde(siens?.(regle))
        if (projet) poser(ici.projet, { "kilo.json": projet(regle) })
        const issue = await une(ici, ORDINAIRE, refuser, conversation && { conversation: Permission.fromConfig(regle) })
        expect([regle, questions(issue), issue.departs.length]).toEqual([regle, [...attendu], 0])
      }
    }, DELAI)

  test("une règle large de l'utilisateur garde son sens ; celle du projet ne relâche rien", async () => {
    await sansQuestion(monde({ permission: { bash: "allow" } }), [EFFACER, "npm run deploy || true"])
    const permis = monde({ permission: { bash: { "rm *": "allow" } } })
    await sansQuestion(permis, ["rm a.txt && npm test"])
    expect(existsSync(path.join(permis.projet, "a.txt"))).toBe(false)
    await uneQuestion(permis, ["sudo -n rm b.txt"])
    const projet = monde()
    poser(projet.projet, { "kilo.json": { permission: { bash: "allow" } } })
    await uneQuestion(projet, [EFFACER])
    await sansQuestion(projet, [ORDINAIRE])
  }, DELAI)

  test("un outil ajouté qui demande `bash` garde sa question", async () => {
    const ajoute: Tool.Def = {
      id: "ajoute",
      description: "essai",
      parameters: Schema.Struct({}),
      execute: (_, ctx) =>
        ctx
          .ask({ permission: "bash", patterns: [ORDINAIRE], always: [], metadata: {} })
          .pipe(Effect.as({ title: "essai", output: "fait", metadata: {} })),
    }
    const [bash, sien] = await parler(
      monde(),
      (bash, _write, _fond, tous) =>
        Effect.gen(function* () {
          const premier = yield* appeler(bash, { command: ORDINAIRE, description: "essai" })
          return [premier, yield* appeler(tous["ajoute"]!, {})] as const
        }),
      { ajoute },
    )
    expect([questions(bash), questions(sien)]).toEqual([[], ["bash"]])
    expect(sien.texte).toContain("refus")
  }, DELAI)

  test("un clic sur la carte du dossier extérieur ouvre la commande : sa propre carte paraît alors", async () => {
    const ici = monde()
    const ligne = `${ORDINAIRE} && cat ${path.join(ici.dehors, "c.txt")}`
    const issue = await une(ici, ligne, ({ permission }) => [permission === "external_directory" ? CLIC : REFUS])
    expect([questions(issue), issue.departs.length]).toEqual([["external_directory", "bash"], 0])
  }, DELAI)

  test("la protection éteinte entre deux appels, hors Mac ou hors de l'application : la question revient", async () => {
    const ici = monde()
    const id = `sans_carte_eteinte_${rang++}`
    const [allumee, eteinte] = await parler(
      ici,
      (bash) =>
        Effect.gen(function* () {
          const allumee = yield* appeler(bash, { command: ORDINAIRE, description: "essai" })
          yield* SandboxPolicy.toggle(SessionID.make(`ses_kua_bac_${id}`))
          return [allumee, yield* appeler(bash, { command: ORDINAIRE, description: "essai" })] as const
        }),
      { id },
    )
    expect([questions(allumee), allumee.departs.length]).toEqual([[], 1])
    expect([questions(eteinte), eteinte.departs.length]).toEqual([["bash"], 0])
    for (const lieux of [{ plateforme: "linux" }, { client: "cli" }] as const)
      await uneQuestion({ ...ici, lieux: { ...ici.lieux, ...lieux } }, [ORDINAIRE])
  }, DELAI)

  test("un bac qui ne se prépare pas : ni question ni départ, la raison est dite, et la commande suivante marche", async () => {
    const ici = monde()
    const range = `${ici.projet}-range`
    const [perdue, suite] = await parler(ici, (bash) =>
      Effect.gen(function* () {
        renameSync(ici.projet, range)
        symlinkSync(ici.dehors, ici.projet)
        const perdue = yield* appeler(bash, { command: "node -p 1 > temoin", description: "essai" })
        unlinkSync(ici.projet)
        renameSync(range, ici.projet)
        return [perdue, yield* appeler(bash, { command: ORDINAIRE, description: "essai" })] as const
      }),
    )
    expect([questions(perdue), perdue.departs.length, existsSync(path.join(ici.dehors, "temoin"))]).toEqual([[], 0, false])
    expect(perdue.texte).toContain("no longer leads to the same place")
    expect(questions(suite)).toEqual([])
    partieFermee(ici, ORDINAIRE, suite)
  }, DELAI)

  test("permise sans carte, puis plus aucun bac au lancement : rien ne tourne ; acceptée d'un clic, elle part", async () => {
    const lancerSansBac = async (issue: Permission.AskOutcome) => {
      const accords = new Accords()
      accords.noter({ permission: "bash", patterns: [ORDINAIRE] }, issue)
      let partie = false
      const appel = { accords, commande: ORDINAIRE, dossier: "/" }
      const fin = await Effect.runPromiseExit(selonLeClic(appel, () => Effect.sync(() => void (partie = true))))
      return [partie, Exit.isFailure(fin) ? String(fin.cause) : ""]
    }
    const sansCarte = { manual: false, sansCarte: true as const }
    expect(await lancerSansBac(sansCarte)).toEqual([false, expect.stringContaining("This command was not run")])
    expect(await lancerSansBac({ ...sansCarte, clic: true })).toEqual([true, ""])
    expect(await lancerSansBac({ manual: false })).toEqual([true, ""])
  }, DELAI)

  test("une règle écrite vaut pour chaque commande de la ligne, précédée de variables ou non, en arrière-plan aussi", async () => {
    // Sans réseau : si une ligne part à tort, elle ne fait rien.
    const LIGNES = ["npm install --offline x", "curl file:///absent"].flatMap((commande) => [
      commande,
      `cd src && ${commande}`,
      `CI=1 ${commande}`,
      `cd src && A=1 CI=1 ${commande} 2>&1 | tail -5`,
    ])
    const ici = monde({ permission: { bash: { "npm install *": "ask", "curl *": "deny" } } })
    const issues = await parler(ici, (bash, _write, fond) =>
      Effect.forEach(LIGNES, (command) =>
        Effect.all([
          appeler(bash, { command, description: "essai" }),
          appeler(fond, { action: "monitor", command }),
        ]),
      ),
    )
    expect(issues.map((deux, n) => [LIGNES[n], ...deux.map((une) => [questions(une), une.departs.length])])).toEqual(
      LIGNES.map((ligne) => {
        // Écrite telle quelle, la commande est refusée ; derrière des variables, la règle ne la nomme plus : une carte.
        const attendu = [ligne.includes("curl") && !ligne.includes("CI=1") ? [] : ["bash"], 0]
        return [ligne, attendu, attendu]
      }),
    )
    // Des variables devant une commande ordinaire ne coûtent pas de carte.
    await sansQuestion(ici, [`CI=1 ${ORDINAIRE}`, `cd src && CI=1 node ../essai.js`])
  }, DELAI)

  /** La même commande, derrière un autre programme, par son chemin, ou dans un argument. */
  const DERRIERE = [
    "env CI=1 npm install --offline x",
    "true || npx concurrently 'vite' 'cd app; npm install x'",
    "timeout 5 curl file:///absent",
    "/usr/bin/curl file:///absent",
    "command curl file:///absent",
    "echo file:///absent | xargs curl",
    "nice env A=1 /usr/bin/curl file:///absent",
    "npm --prefix app install --offline x",
  ]
  const ECRITE = { bash: { "npm install *": "ask", "curl *": "deny" } } as const

  test("une règle écrite vaut aussi pour une commande lancée par un autre programme, ou par son chemin", async () => {
    const issues = await parler(monde({ permission: ECRITE }), (bash, _write, fond) =>
      Effect.forEach(DERRIERE, (command) =>
        Effect.all([
          appeler(bash, { command, description: "essai" }),
          appeler(fond, { action: "monitor", command }),
        ]),
      ),
    )
    const attendu = [["bash"], 0]
    expect(issues.map((deux, n) => [DERRIERE[n], ...deux.map((une) => [questions(une), une.departs.length])])).toEqual(
      DERRIERE.map((ligne) => [ligne, attendu, attendu]),
    )
    // Le coût, accepté : un argument qui porte le nom d'un programme réglé.
    await uneQuestion(monde({ permission: { bash: { "curl *": "ask" } } }), ["npm install --offline curl"])
    // Un programme par son chemin, dans la règle ou dans la commande : une espace, une majuscule, le dossier personnel.
    const chemins = { "./verifier.sh *": "ask", "prisma migrate *": "ask", "PlistBuddy *": "ask", "~/outils/x.sh *": "deny" }
    await uneQuestion(monde({ permission: { bash: chemins } }), [
      "env A=1 ./verifier.sh x",
      '"./Mon Projet/.bin/prisma" migrate dev',
      "Mon\\ Projet/.bin/prisma migrate dev",
      "/usr/libexec/PlistBuddy -c Print x.plist",
      "~/outils/x.sh a",
      "cd src && env A=1 ~/outils/x.sh a",
    ])
  }, DELAI)

  test("… qu'elle vienne du mode, de la conversation, du projet ou de l'appelant d'un sous-agent", async () => {
    const lignes = [DERRIERE[0]!, DERRIERE[2]!]
    await uneQuestion(monde({ agent: { code: { permission: ECRITE } } }), lignes)
    await uneQuestion(monde(), lignes, { conversation: Permission.fromConfig(ECRITE) })
    const projet = monde()
    poser(projet.projet, { "kilo.json": { permission: ECRITE } })
    await uneQuestion(projet, lignes)
    for (const chaine of DEUX_NIVEAUX)
      for (const ligne of lignes)
        expect([chaine, ligne, await chezLeSousAgent(pourCode(ECRITE.bash), chaine, ligne)]).toEqual([chaine, ligne, DEMANDE])
  }, DELAI)

  test("un « toujours » large ne lève pas une règle plus précise ; un « jamais » compte comme une règle écrite", async () => {
    const curl = (fichier: string) => `curl file:///${fichier}`
    const suite = (ici: Monde, reponse: Reponse, lignes: readonly string[]) =>
      parler(ici, (bash) =>
        Effect.gen(function* () {
          const premiere = yield* appeler(bash, { command: curl("absent"), description: "essai" }, () => [reponse])
          const autres = yield* Effect.forEach(lignes, (command) => appeler(bash, { command, description: "essai" }))
          return [premiere, ...autres].map((issue) => [questions(issue), issue.departs.length])
        }),
      )
    const precise = monde({ permission: { bash: { "curl *": "ask", "curl *prod*": "deny" } } })
    const derriere = [`timeout 5 ${curl("prod")}`, `A=1 ${curl("prod")}`]
    expect(await suite(precise, { reply: "always", interactive: true }, [curl("autre"), curl("prod"), ...derriere])).toEqual([
      [["bash"], 1],
      // Le « toujours » vaut pour la commande telle qu'il la nomme ; le refus écrit reste un refus.
      PART,
      [[], 0],
      DEMANDE,
      DEMANDE,
    ])
    const refusee = monde({ permission: { bash: { "curl *absent*": "ask" } } })
    expect(await suite(refusee, { ...REFUS, jamais: ["curl *"] }, [curl("autre"), `timeout 5 ${curl("autre")}`])).toEqual([
      DEMANDE,
      [[], 0],
      DEMANDE,
    ])
  }, DELAI)

  test("une règle écrite se compare à toute la ligne : une variable, une boucle, un tuyau, un commentaire", async () => {
    const LIGNES = [
      'URL=file:///prod; curl -s "$URL/health"',
      'for e in staging prod; do curl "file:///$e"; done',
      "echo file:///prod | xargs curl",
      "node essai.js # curl prod",
      // La règle ne touche que la seconde : la première demande aussi.
      "node essai.js; echo curl prod",
    ]
    const regle = { "curl *prod*": "deny" } as const
    const jouees = async (ici: Monde) => {
      const issues = await parler(ici, (bash, _write, fond) =>
        Effect.forEach(LIGNES, (command) =>
          Effect.all([
            appeler(bash, { command, description: "essai" }),
            appeler(fond, { action: "monitor", command }),
          ]),
        ),
      )
      return issues.map((deux, n) => [LIGNES[n], ...deux.map((une) => [questions(une), une.departs.length])])
    }
    const chezLui = async (ici: Monde) => {
      const issues: unknown[] = []
      for (const ligne of LIGNES) issues.push([ligne, await chezLeSousAgent(ici, DEUX_NIVEAUX[1], ligne)])
      return issues
    }
    const [tenue, sousAgent] = [await jouees(monde({ permission: { bash: regle } })), await chezLui(pourCode(regle))]
    expect({ tenue, sousAgent }).toEqual({
      tenue: LIGNES.map((ligne) => [ligne, DEMANDE, DEMANDE]),
      sousAgent: LIGNES.map((ligne) => [ligne, DEMANDE]),
    })
    // Sans règle écrite, les mêmes lignes partent.
    const [libre, sousAgentLibre] = [await jouees(monde()), await chezLui(profond())]
    expect({ libre, sousAgentLibre }).toEqual({
      libre: LIGNES.map((ligne) => [ligne, PART, PART]),
      sousAgentLibre: LIGNES.map((ligne) => [ligne, PART]),
    })
  }, DELAI)

  test("sans règle écrite, aucune carte de plus ; une règle qui permet vaut pour la commande telle qu'elle l'écrit", async () => {
    // Un réglage qui ne parle pas des commandes n'en est pas une.
    await sansQuestion(monde({ permission: { edit: "ask" } }), [...DERRIERE, "npm install --offline curl"])
    const ici = monde({ permission: { bash: { "npm *": "ask", "npm test": "allow", "npm run dit:*": "allow" } } })
    await sansQuestion(ici, ["npm test", "cd src && npm test", "npm run dit:un", "npm test && npm run dit:un"])
    await uneQuestion(ici, ["env CI=1 npm run autre", "CI=1 npm test", "timeout 60 npm test"])
    // Une règle ne prend que les commandes qui ont tous ses mots.
    await sansQuestion(monde({ permission: { bash: { "npm install *": "ask" } } }), ["CI=1 npm test", "timeout 60 npm test"])
  }, DELAI)

  test("en arrière-plan, une ligne qui commence par une commande permise n'emporte pas un fichier de secrets", async () => {
    const LIGNES = ["ls && source .env && npm start", "ls; node essai.js .env"]
    const issues = await parler(monde(), (_bash, _write, fond) =>
      Effect.forEach(LIGNES, (command) => appeler(fond, { action: "monitor", command })),
    )
    expect(issues.map((issue, n) => [LIGNES[n], questions(issue), issue.departs.length])).toEqual(
      LIGNES.map((ligne) => [ligne, ["bash"], 0]),
    )
  }, DELAI)

  test("un vrai sous-agent, sur deux niveaux, demande ce que son appelant devait demander", async () => {
    for (const chaine of DEUX_NIVEAUX) {
      for (const [regle, ligne, attendu] of [
        ["ask", ORDINAIRE, DEMANDE],
        [{ "npm *": "ask" }, "npm test", DEMANDE],
        [{ "npm *": "ask" }, "cd src && CI=1 npm test", DEMANDE],
        [{ "npm *": "ask" }, ORDINAIRE, PART],
        // Ce que l'appelant permet ne lève rien chez son sous-agent.
        [{ "npm *": "ask", "npm test": "allow" }, "npm test", DEMANDE],
        // Interdit à l'appelant : son sous-agent garde sa propre règle, mais il ne part pas sans rien dire.
        [{ "node *": "deny" }, ORDINAIRE, DEMANDE],
      ] as const)
        expect([chaine, regle, ligne, await chezLeSousAgent(pourCode(regle), chaine, ligne)]).toEqual([chaine, regle, ligne, attendu])
      const conversation = Permission.fromConfig({ bash: "ask" })
      expect([chaine, await chezLeSousAgent(profond(), chaine, ORDINAIRE, conversation)]).toEqual([chaine, DEMANDE])
      const ici = profond()
      poser(ici.projet, { "kilo.json": { agent: { code: { permission: { bash: "ask" } } } } })
      expect([chaine, "projet", await chezLeSousAgent(ici, chaine, ORDINAIRE)]).toEqual([chaine, "projet", DEMANDE])
    }
  }, DELAI)

  test("sans règle écrite, rien ne change ; un sous-agent qui a la sienne la garde ; reprise, il suit les règles du jour", async () => {
    for (const chaine of DEUX_NIVEAUX) expect(await chezLeSousAgent(profond(), chaine, ORDINAIRE)).toEqual(PART)
    const sien = { code: { permission: { bash: "ask" } }, general: { permission: { bash: { "node *": "allow" } } } }
    expect(await chezLeSousAgent(profond({ agent: sien }), DEUX_NIVEAUX[0], ORDINAIRE)).toEqual(PART)
    const [libre, tenue] = [await deleguer(profond(), DEUX_NIVEAUX[0]), await deleguer(pourCode("ask"), DEUX_NIVEAUX[0])]
    const ici = monde()
    for (const [avant, apres, attendu] of [
      [libre, tenue, DEMANDE],
      [tenue, libre, PART],
    ] as const) {
      const conversation = KiloTask.refresh(avant.permission ?? [], apres.permission ?? [])
      const issue = await une(ici, ORDINAIRE, refuser, { nom: "general", conversation })
      expect([questions(issue), issue.departs.length]).toEqual([...attendu])
    }
  }, DELAI)

  test("un sous-agent suit la même règle", async () => {
    const ici = monde()
    const options = { nom: "general", parent: SessionID.make("ses_kua_bac_parent") }
    await sansQuestion(ici, [ORDINAIRE], options)
    await uneQuestion(ici, [EFFACER], options)
  }, DELAI)

  test("un programme en arrière-plan suit la même règle, jugé sur sa ligne entière, à chaque lancement", async () => {
    const ici = monde()
    const serveur = { action: "start", command: "npm test; echo pret; exec sleep 300", ready: { pattern: "pret" } }
    const surveiller = (command: string) => ({ action: "monitor", command })
    const REFUSEES = [
      "npm test; rm a.txt",
      "ls && rm a.txt",
      "npm run deploy",
      "sh -c ls",
      "node essai.js .env",
      "git add a.txt",
      "npm test && echo 'x",
    ]
    const { sans, avec } = await parler(ici, (_bash, _write, fond) =>
      Effect.gen(function* () {
        const lance = yield* appeler(fond, serveur)
        const id = /^id: (bgp\S+)$/m.exec(lance.texte)?.[1]
        return {
          sans: [lance, yield* appeler(fond, { action: "restart", id }), yield* appeler(fond, surveiller("npm test"))],
          avec: yield* Effect.forEach(REFUSEES, (ligne) => appeler(fond, surveiller(ligne))),
        }
      }),
    )
    for (const [n, issue] of sans.entries()) {
      expect([n, questions(issue)]).toEqual([n, []])
      partieFermee(ici, `arrière-plan ${n}`, issue)
    }
    expect(avec.map((issue, n) => [REFUSEES[n], questions(issue), issue.departs.length])).toEqual(
      REFUSEES.map((ligne) => [ligne, ["bash"], 0]),
    )
    // La règle à garder porte sur le premier mot : jamais pour une ligne qui efface plus loin.
    expect(avec[0]!.demandes[0]!.always).toEqual([])
  }, DELAI)

  test("le fil dit que la protection a permis la commande, et non une règle de l'utilisateur", async () => {
    const vus: unknown[] = []
    await jouer(monde(), [ORDINAIRE], refuser, { fil: (metadata) => vus.push(metadata) })
    expect(vus).toContainEqual({ metadata: { approval: { source: "protection" } } })
  }, DELAI)

  test("dans Kua, d'anciens réglages sans règle sur les commandes ne se changent pas en « tout permettre »", async () => {
    const ici = monde({ model: "essai/modele" })
    const reglages = path.join(Global.Path.config, "kilo.json")
    const temoin = path.join(Global.Path.config, TEMOIN_DE_REPRISE)
    unlinkSync(temoin)
    process.env.KILO_CLIENT = "vscode"
    const avant = readFileSync(reglages, "utf8")
    await uneQuestion(ici, [EFFACER])
    expect(readFileSync(reglages, "utf8")).toBe(avant)
    // Hors de Kua, la reprise de Kilo ne change pas.
    process.env.KILO_CLIENT = "cli"
    rmSync(temoin, { force: true })
    await disposeAllInstances()
    await agentDuMoteur(ici)
    expect(JSON.parse(readFileSync(reglages, "utf8"))).toMatchObject({ permission: { bash: "allow" } })
  }, DELAI)

  test("l'agent sait que ses commandes ordinaires ne demandent rien, et qu'effacer se dit en clair", () => {
    const dit = consignesDuShell("Outil.", { plateforme: "darwin", client: "vscode" })
    expect(dit).toContain("run without asking the user")
    expect(dit).toContain("`rm`")
  })

  test("l'agent écrit ses fichiers provisoires dans le dossier déjà ouvert, jamais dans `/tmp`, qui demande", () => {
    const mac = { plateforme: "darwin", client: "vscode" } as const
    for (const dit of [consignesDuShell("Outil.", mac), consignesDeLArrierePlan("Outil.", mac)]) {
      expect(dit).toContain("scratch files in `$TMPDIR`")
      expect(dit).not.toContain("project, `/tmp`")
    }
    expect(consignesDuShell("Outil.", mac)).toContain("never in `/tmp`")
  })
})

// --- Une règle écrite, face à ce que le moteur permet d'origine -----------------------------------------------------

describe("kua regle ecrite", () => {
  const REGLE = { "cp *prod*": "deny", "cat secrets/*": "deny" } as const
  /** Le moteur permet `cp` et `cat` : ces lignes ont tous les mots d'une règle, sans l'écrire telle quelle. */
  const VISEES = ['D=prod; cp a.txt "$D"', 'for f in secrets/*; do cat "$f"; done', "cd secrets && cat x.txt"]
  const AUTRES = ["cat a.txt", "cp a.txt c.txt", "ls src", "echo prod"]
  const avecRegle = () => monde({ permission: { bash: REGLE } })

  test("elle vaut aussi pour les programmes permis d'origine, en arrière-plan aussi, sans gêner leurs autres usages", async () => {
    const jouees = async (ici: Monde) => {
      const issues = await parler(ici, (bash, _write, fond) =>
        Effect.forEach([...VISEES, ...AUTRES], (command) =>
          Effect.all([
            appeler(bash, { command, description: "essai" }),
            appeler(fond, { action: "monitor", command }),
          ]),
        ),
      )
      return issues.map((deux) => deux.map((une) => [questions(une), une.departs.length]))
    }
    const visees = VISEES.map(() => [DEMANDE, DEMANDE])
    expect(await jouees(avecRegle())).toEqual([...visees, ...AUTRES.map(() => [PART, PART])])
    // Sans règle écrite, aucune question de plus.
    await sansQuestion(monde(), [...VISEES, ...AUTRES])
  }, DELAI)

  test("… qu'elle vienne du mode, de la conversation, du projet ou de l'appelant d'un sous-agent", async () => {
    await uneQuestion(monde({ agent: { code: { permission: { bash: REGLE } } } }), VISEES)
    await uneQuestion(monde(), VISEES, { conversation: Permission.fromConfig({ bash: REGLE }) })
    const projet = monde()
    poser(projet.projet, { "kilo.json": { permission: { bash: REGLE } } })
    await uneQuestion(projet, VISEES)
    await sansQuestion(projet, AUTRES)
    for (const chaine of DEUX_NIVEAUX)
      for (const [ligne, attendu] of [...VISEES.map((une) => [une, DEMANDE] as const), [AUTRES[0]!, PART] as const])
        expect([chaine, ligne, await chezLeSousAgent(pourCode(REGLE), chaine, ligne)]).toEqual([chaine, ligne, attendu])
  }, DELAI)

  test("la protection éteinte, ou le bac ouvert par un clic : la même question", async () => {
    const ici = avecRegle()
    const id = `regle_ecrite_${rang++}`
    const { libre, visees, fond } = await parler(
      ici,
      (bash, _write, fond) =>
        Effect.gen(function* () {
          yield* appeler(bash, { command: ORDINAIRE, description: "essai" })
          yield* SandboxPolicy.toggle(SessionID.make(`ses_kua_bac_${id}`))
          return {
            libre: yield* appeler(bash, { command: "cp a.txt c.txt", description: "essai" }),
            visees: yield* Effect.forEach(VISEES, (command) => appeler(bash, { command, description: "essai" })),
            fond: yield* appeler(fond, { action: "monitor", command: "cat a.txt; cd secrets && cat x.txt" }),
          }
        }),
      { id },
    )
    // Elle est bien éteinte : la commande est partie sans le bac de Kua.
    expect([questions(libre), libre.departs.map(({ bac }) => Boolean(bac?.filesystem.kua))]).toEqual([[], [false]])
    expect([...visees, fond].map((issue) => [questions(issue), issue.departs.length])).toEqual(
      [...visees, fond].map(() => DEMANDE),
    )
    const dehors = `D=prod; cp ${path.join(ici.dehors, "c.txt")} "$D"`
    const cliquee = await une(ici, dehors, ({ permission }) => [permission === "external_directory" ? CLIC : REFUS])
    expect([questions(cliquee), cliquee.departs.length]).toEqual([["external_directory", "bash"], 0])
  }, DELAI)

  test("une carte en attente ne se lève pas quand un « toujours », sur une autre, vide la file", async () => {
    const { visee, restent } = await parler(avecRegle(), (bash) =>
      Effect.gen(function* () {
        const permission = yield* Permission.Service
        const demander = (nom: string, command: string) =>
          Effect.forkChild(Effect.exit(lancer(bash, nom, { command, description: "essai" })))
        const premiere = yield* demander("visee", VISEES[0]!)
        const visee = (yield* enAttente(1))[0]!.id
        const seconde = yield* demander("autre", EFFACER)
        const autre = (yield* enAttente(2)).find(({ id }) => id !== visee)!.id
        yield* permission.reply({ requestID: autre, reply: "always", interactive: true })
        yield* Fiber.join(seconde)
        const restent = (yield* permission.list()).map(({ id }) => id)
        // Levée à tort, elle n'attend plus de réponse : l'attendu ci-dessous le dit.
        yield* Effect.ignore(permission.reply({ requestID: visee, reply: "reject", interactive: true }))
        yield* Fiber.join(premiere)
        return { visee, restent }
      }),
    )
    expect(restent).toEqual([visee])
  }, DELAI)

  test("« toujours » n'est pas proposé sur une question née d'une règle écrite plus précise", async () => {
    const proposes = async (bash: object, lignes: readonly string[]) =>
      (await jouer(monde({ permission: { bash } }), lignes)).map(({ demandes }) => demandes.map(({ always }) => always))
    const precises = { "cp *prod*": "deny", "curl *prod*": "deny" }
    expect(await proposes(precises, [VISEES[0]!, 'URL=file:///prod; curl -s "$URL"'])).toEqual([[[]], [[]]])
    // La règle nomme la commande telle qu'elle est écrite : « toujours » la remplace, comme avant.
    const larges = { "cp *": "ask", "curl *": "ask" }
    expect(await proposes(larges, ["cp a.txt c.txt", "curl file:///absent"])).toEqual([[["cp *"]], [["curl *"]]])
  }, DELAI)

  test("une permission d'origine recopiée dans les réglages cède aussi ; une autre permission nomme la commande et part", async () => {
    const regler = (permise: object) => monde({ permission: { bash: { ...permise, "cp *prod*": "deny" } } })
    await uneQuestion(regler({ "cp *": "allow" }), [VISEES[0]!])
    await sansQuestion(regler({ "cp a.txt *": "allow" }), [VISEES[0]!])
    await sansQuestion(regler({ "*": "allow" }), [VISEES[0]!])
  }, DELAI)

  /** La première ligne reçoit un « toujours » ; ce que demandent les suivantes. */
  const apresToujours = (ici: Monde, premiere: string, suivantes: readonly string[]) =>
    parler(ici, (bash) =>
      Effect.gen(function* () {
        const TOUJOURS: Reponse = { reply: "always", interactive: true }
        const gardee = yield* appeler(bash, { command: premiere, description: "essai" }, () => [TOUJOURS])
        const autres = yield* Effect.forEach(suivantes, (command) => appeler(bash, { command, description: "essai" }))
        return [gardee, ...autres].map((issue) => [questions(issue), issue.departs.length])
      }),
    )

  test("une permission plus précise ou identique, écrite après la règle, la lève ; « toujours » aussi", async () => {
    const exception = monde({ permission: { bash: { "git *": "ask", "git log *": "allow" } } })
    await sansQuestion(exception, ["git log --oneline"])
    await uneQuestion(exception, ["git status"])
    const reglee = () => monde({ permission: { bash: { "git *": "ask", "cp *": "ask" } } })
    expect(await apresToujours(reglee(), "git log --oneline", ["git log --oneline -1", "git status"])).toEqual([
      [["bash"], 1],
      PART,
      DEMANDE,
    ])
    expect(await apresToujours(reglee(), "cp a.txt c.txt", ["cp a.txt d.txt"])).toEqual([[["bash"], 1], PART])
  }, DELAI)

  test("une règle plus précise que la permission fait demander, dans un ordre comme dans l'autre", async () => {
    for (const bash of [
      { "cp *": "allow", "cp *prod*": "deny" },
      { "cp *prod*": "deny", "cp *": "allow" },
    ]) {
      const ici = monde({ permission: { bash } })
      await uneQuestion(ici, [VISEES[0]!])
      await sansQuestion(ici, ["cp a.txt c.txt"])
    }
  }, DELAI)

  test("une garde du moteur recopiée telle quelle n'est pas une règle de plus ; changée en refus, elle en est une", async () => {
    const recopiees = { "*": "ask", "cat *": "allow", "grep *": "allow", "cat *.env*": "ask", "grep * *.env": "ask" }
    const LIGNES = ["grep -rn process.env src", "cat a.txt # voir .env"]
    await sansQuestion(monde({ permission: { bash: recopiees } }), LIGNES)
    await uneQuestion(monde({ permission: { bash: { ...recopiees, "cat *.env*": "deny" } } }), [LIGNES[1]!])
  }, DELAI)

  test("la règle d'un projet ne se lève pas par une permission de base, mais par « toujours » ou par la conversation", async () => {
    const bash = { "cp *": "allow", "git log *": "allow" } as const
    const avecProjet = (sienne: object) => {
      const ici = monde({ permission: { bash } })
      poser(ici.projet, { "kilo.json": { permission: { bash: sienne } } })
      return ici
    }
    const demande = { "cp *": "ask" }
    expect(await apresToujours(avecProjet(demande), "cp a.txt c.txt", ["cp a.txt d.txt"])).toEqual([[["bash"], 1], PART])
    await sansQuestion(avecProjet(demande), ["cp a.txt c.txt"], { conversation: Permission.fromConfig({ bash }) })
    // Le projet permet ce que l'utilisateur permet déjà : sa propre règle large n'est pas levée pour autant.
    await uneQuestion(avecProjet({ "git *": "ask", "git log *": "allow" }), ["git log --oneline"])
  }, DELAI)

  test("Plan, Ask et Explore : rien ne change sans règle écrite, ni avec une règle sans aucun mot ; une vraie règle y vaut", async () => {
    const LECTURES = ["cat a.txt", "cat a.txt 2>/dev/null", "cat a.txt | head -1", "git log --oneline"]
    for (const nom of ["code", "plan", "ask", "explore"]) {
      for (const siens of [{}, { permission: { bash: { "*>*": "ask" } } }]) {
        const ici = monde(siens)
        await sansQuestion(ici, LECTURES, { nom })
        if (nom === "code") continue
        const refusee = await une(ici, "npm test", refuser, { nom })
        expect([nom, questions(refusee), refusee.departs.length]).toEqual([nom, [], 0])
      }
      await uneQuestion(avecRegle(), VISEES.slice(1), { nom })
    }
  }, DELAI)

  test("le sous-agent de Plan lit sans question, et demande pour le reste", async () => {
    for (const siens of [{}, { permission: { bash: { "*>*": "ask" } } }])
      for (const [ligne, attendu] of [
        ["cat a.txt | head -1", PART],
        ["npm test", DEMANDE],
      ] as const)
        expect([siens, ligne, await chezLeSousAgent(profond(siens), ["plan", "general"], ligne)]).toEqual([siens, ligne, attendu])
  }, DELAI)

  test("`push` et `vercel`, mots exacts, mettent en ligne : une question", async () => {
    // Jamais lancés : ces programmes ne sont pas sur la machine des essais.
    await uneQuestion(
      monde(),
      ["docker push x", "npx vercel@latest --prod", "./node_modules/.bin/vercel dev", "npm run push"].map((une) => `true || ${une}`),
    )
    await sansQuestion(monde(), ['node -e "const a = []; a.push(1)"', "node essai.js pushed vercel.json"])
  }, DELAI)

  test("… mais pas au milieu d'un texte ; une ligne cachée qui met en ligne demande toujours", async () => {
    await sansQuestion(monde(), ['node essai.js "fix push"', 'git log --grep "fix push"'])
    // Écrire dans l'historique a sa propre question : celle de la commande n'a plus lieu d'être.
    expect(questions(await une(monde(), 'git commit -m "fix push"'))).not.toContain("bash")
    await uneQuestion(monde(), ['bash -c "docker push x"', "true || vercel --prod", 'true || docker "push" x'])
  }, DELAI)

  test("une règle sur un dossier : son programme demande hors de la liste d'origine, et part s'il y est", async () => {
    const ici = monde({ permission: { bash: { "node /ailleurs/appli/*": "deny", "cat secrets/*": "deny" } } })
    const [issue] = await uneQuestion(ici, [ORDINAIRE])
    // « Toujours » s'écrirait après la règle, et la lèverait.
    expect(issue!.demandes[0]!.always).toEqual([])
    await sansQuestion(ici, ["cat a.txt", "npm test"])
  }, DELAI)

  test("en Ask et en Plan, une règle de l'utilisateur que le moteur écrit aussi vaut encore", async () => {
    const ici = monde({ permission: { bash: { "git *": "deny", "gh *": "ask" } } })
    for (const nom of ["ask", "plan"]) {
      // Un refus écrit reste un refus net dans ces deux modes : ni question, ni départ.
      const refusee = await une(ici, "git log --oneline", refuser, { nom })
      expect([nom, questions(refusee), refusee.departs.length]).toEqual([nom, [], 0])
      await uneQuestion(ici, ["gh pr view 1"], { nom })
      await sansQuestion(ici, ["cat a.txt"], { nom })
    }
  }, DELAI)

  test("en arrière-plan, protection éteinte : une permission ne vaut que pour sa commande, pas pour la suite de la ligne", async () => {
    const id = `regle_ecrite_${rang++}`
    const ici = monde({ permission: { bash: { "git *": "ask", "git log *": "allow" } } })
    const issues = await parler(
      ici,
      (bash, _write, fond) =>
        Effect.gen(function* () {
          yield* appeler(bash, { command: "cat a.txt", description: "essai" })
          yield* SandboxPolicy.toggle(SessionID.make(`ses_kua_bac_${id}`))
          return yield* Effect.forEach(["git log --oneline", "git log --oneline; git status"], (command) =>
            appeler(fond, { action: "monitor", command }),
          )
        }),
      { id },
    )
    expect(issues.map(questions)).toEqual([[], ["bash"]])
  }, DELAI)
})
