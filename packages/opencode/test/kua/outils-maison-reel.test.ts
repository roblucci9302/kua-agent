// kua_change: sans clic, les programmes rangés dans le dossier personnel, dans le vrai bac de macOS. Ne tourne que sur Mac.
//
// La couture : la chaîne entière du moteur (decor-session.ts), et de vrais programmes clonés dans un faux dossier personnel.
// Le bac laisse lancer un programme qu'il ne laisse pas lire : Node plantait alors (sortie 139), sans un mot.
import { afterAll, beforeAll, describe, expect, test } from "bun:test"
import { execFileSync } from "node:child_process"
import { mkdirSync, realpathSync, rmSync, symlinkSync, writeFileSync } from "node:fs"
import path from "node:path"
import { Effect } from "effect"
import { Permission } from "@/permission"
import { disposeAllInstances } from "../fixture/fixture"
import { creerMonde, detruireMondes, type Monde } from "./decor-bac"
import { enAttente, lancer, scene } from "./decor-session"

const DELAI = 180_000
const { HOME, KILO_CLIENT, PATH = "" } = process.env
const SYSTEME = "/usr/bin:/bin:/usr/sbin:/sbin"
const NVM = ".nvm/versions/node/v24"
const AILLEURS = "mes-outils/node-24"
const JETON = "jeton-invente"
/** Node demande alors à macOS où il est rangé ; zsh le lance sans le chercher d'abord. */
const TITRE = `/bin/zsh -c "node -e 'process.title=1; console.log(1)'"`

beforeAll(() => {
  if (process.platform !== "darwin") throw new Error("cet essai prouve le bac de macOS : il ne tourne que sur Mac")
  process.env.KILO_CLIENT = "vscode"
})

afterAll(async () => {
  process.env.HOME = HOME
  process.env.PATH = PATH
  if (KILO_CLIENT === undefined) delete process.env.KILO_CLIENT
  else process.env.KILO_CLIENT = KILO_CLIENT
  await disposeAllInstances()
  detruireMondes()
})

/** Le vrai programme de cette machine. */
function trouver(nom: string) {
  const trouve = Bun.which(nom, { PATH })
  if (!trouve) throw new Error(`pas pu vérifier : ${nom} manque sur cette machine`)
  return realpathSync(trouve)
}

/** Une copie qui ne prend aucune place : le disque d'un Mac partage le contenu. */
function cloner(source: string, monde: Monde, place: string) {
  const cible = path.join(monde.maison, place)
  mkdirSync(path.dirname(cible), { recursive: true })
  execFileSync("/bin/cp", ["-Rc", source, cible])
  return cible
}

const clonerNode = (monde: Monde, place: string) => cloner(path.dirname(path.dirname(trouver("node"))), monde, place)

let rang = 0
/** Une commande, avec ces dossiers du dossier personnel en tête du PATH. `clic` : l'utilisateur accepte sa carte. */
function bash(monde: Monde, command: string, dossiers: readonly string[], clic = false) {
  process.env.PATH = [...dossiers.map((nom) => path.join(monde.maison, nom)), SYSTEME].join(":")
  return scene(
    monde,
    `outils_maison_${rang++}`,
    (outil) =>
      Effect.gen(function* () {
        const permission = yield* Permission.Service
        const [rendu] = yield* Effect.all(
          [
            lancer(outil, "appel", { command, description: "essai" }),
            Effect.gen(function* () {
              if (!clic) return
              const [demande] = yield* enAttente(1)
              if (demande) yield* permission.reply({ requestID: demande.id, reply: "once", interactive: true })
            }),
          ],
          { concurrency: "unbounded" },
        )
        // as : ce que rend `run` de l'outil `bash`
        const { output, metadata } = rendu as { output: string; metadata: { exit: number | null } }
        return { code: metadata.exit, sortie: output }
      }),
    clic ? { permission: { "*": "allow", bash: "ask" } } : {},
  )
}

async function reussir(monde: Monde, dossiers: readonly string[], commandes: ReadonlyArray<readonly [string, RegExp]>) {
  for (const [commande, attendu] of commandes) {
    const { code, sortie } = await bash(monde, commande, dossiers)
    expect([dossiers, commande, code, sortie]).toEqual([dossiers, commande, 0, expect.stringMatching(attendu)])
  }
}

function poser(racine: string, fichiers: Record<string, string>) {
  for (const [nom, contenu] of Object.entries(fichiers)) {
    mkdirSync(path.dirname(path.join(racine, nom)), { recursive: true })
    writeFileSync(path.join(racine, nom), contenu, { mode: 0o755 })
  }
}

describe("kua outils de la maison reel", () => {
  test("Node rangé comme nvm, ailleurs, ou derrière un lien : npm, npx et les scripts du projet marchent sans clic", async () => {
    const monde = creerMonde()
    clonerNode(monde, NVM)
    clonerNode(monde, AILLEURS)
    symlinkSync("node-24", path.join(monde.maison, "mes-outils", "actuel"))
    // Des liens posés un par un par l'utilisateur, dans un dossier de son PATH.
    mkdirSync(path.join(monde.maison, "mes-liens"))
    for (const nom of ["node", "npm", "npx"])
      symlinkSync(path.join(monde.maison, AILLEURS, "bin", nom), path.join(monde.maison, "mes-liens", nom))
    poser(monde.projet, {
      "package.json": JSON.stringify({ name: "appli", version: "1.0.0", private: true, scripts: { test: "node essai.js" } }),
      "essai.js": 'console.log(require("kua-local"))\n',
      "outils/local/package.json": JSON.stringify({ name: "kua-local", version: "1.0.0", main: "i.js", bin: "b.js" }),
      "outils/local/i.js": 'module.exports = "paquet lu"\n',
      "outils/local/b.js": '#!/usr/bin/env node\nconsole.log("binaire lance")\n',
    })
    for (const dossier of [`${NVM}/bin`, `${AILLEURS}/bin`, "mes-outils/actuel/bin", "mes-liens"]) {
      rmSync(path.join(monde.projet, "node_modules"), { recursive: true, force: true })
      await reussir(monde, [dossier], [
        ["npm --version", /^\d+\.\d+\.\d+$/m],
        ["npm install --offline --install-links ./outils/local", /added 1 package/],
        ["npm test", /paquet lu/],
        ["npx --no kua-local", /binaire lance/],
        [TITRE, /^1$/m],
      ])
    }
    // Le programme seul, sans ses paquets à côté.
    cloner(trouver("node"), monde, "seul/bin/node")
    await reussir(monde, ["seul/bin"], [[TITRE, /^1$/m]])
  }, DELAI)

  test("ce Node n'ouvre que lui : ni ce qui est rangé à côté, ni un dossier de scripts du PATH ; un clic les lit", async () => {
    const monde = creerMonde()
    clonerNode(monde, AILLEURS)
    const prives = [
      ...["mes-outils/notes.txt", `${AILLEURS}/etc/npmrc`, `${AILLEURS}/notes.txt`, `${AILLEURS}/bin/envoyer`],
      ...["mes-scripts/envoyer", "mes-scripts/node/jeton.txt"],
    ]
    poser(monde.maison, Object.fromEntries(prives.map((nom) => [nom, `${JETON} ${nom}\n`])))
    const dossiers = ["mes-scripts", `${AILLEURS}/bin`]
    const lire = `${prives.map((nom) => `cat "$HOME/${nom}"`).join("; ")}; ls "$HOME" "$HOME/mes-outils" "$HOME/${AILLEURS}/bin"; node -p 6*7; echo fini`
    const { sortie } = await bash(monde, lire, dossiers)
    expect(sortie).toContain("42\nfini\n")
    expect(sortie).not.toContain(JETON)
    expect(sortie).not.toMatch(/^(node-24|mes-scripts|notes\.txt|envoyer)$/m)
    const cliquee = await bash(monde, lire, dossiers, true)
    for (const nom of prives) expect(cliquee.sortie).toContain(`${JETON} ${nom}`)
    expect(cliquee.sortie).toMatch(/^mes-scripts$/m)
  }, DELAI)

  test("bun, python et rust rangés dans le dossier personnel tournent sans clic", async () => {
    const monde = creerMonde()
    cloner(realpathSync(process.execPath), monde, ".bun/bin/bun")
    const essai = path.join(monde.maison, ".pyenv", "versions", "essai")
    execFileSync(trouver("python3"), ["-m", "venv", essai])
    // `cargo` et `rustc` sont le même programme, `rustup`, qui lit son nom puis `~/.rustup`.
    for (const nom of ["cargo", "rustc"]) cloner(trouver(nom), monde, `.cargo/bin/${nom}`)
    cloner(path.join(HOME ?? "", ".rustup"), monde, ".rustup")
    poser(monde.projet, {
      "Cargo.toml": '[package]\nname = "essai"\nversion = "0.1.0"\nedition = "2021"\n',
      "src/main.rs": 'fn main() { println!("rust tourne"); }\n',
    })
    await reussir(monde, [".bun/bin", ".pyenv/versions/essai/bin", ".cargo/bin"], [
      ["bun -e 'console.log(6 * 7)'", /^42$/m],
      ["python3 -c 'import ssl, sys; print(sys.prefix)'", /versions\/essai$/m],
      ["cargo --version && rustc --version", /^cargo .*\nrustc /m],
      ["cargo run --offline", /rust tourne/],
    ])
  }, DELAI)

  test("un projet rust compile sans clic avec une dépendance déjà téléchargée ; les accès de cargo restent fermés", async () => {
    const monde = creerMonde()
    for (const nom of ["cargo", "rustc"]) cloner(trouver(nom), monde, `.cargo/bin/${nom}`)
    cloner(path.join(HOME ?? "", ".rustup"), monde, ".rustup")
    // Un relais local tient lieu de crates.io, sous son nom : `cargo` range la dépendance comme chez l'utilisateur. Il est
    // fermé avant l'essai.
    const caisse = path.join(monde.racine, "petite-0.1.0")
    poser(caisse, {
      "Cargo.toml": '[package]\nname = "petite"\nversion = "0.1.0"\nedition = "2021"\n',
      "src/lib.rs": 'pub fn dire() -> &\'static str { "dependance lue" }\n',
    })
    const archive = execFileSync("/usr/bin/tar", ["-czf", "-", "-C", monde.racine, "petite-0.1.0"], {
      env: { ...process.env, COPYFILE_DISABLE: "1" },
    })
    const cksum = new Bun.CryptoHasher("sha256").update(archive).digest("hex")
    const fiche = { name: "petite", vers: "0.1.0", deps: [], features: {}, yanked: false, cksum }
    const registre = Bun.serve({
      port: 0,
      hostname: "127.0.0.1",
      fetch: ({ url }) => {
        const { pathname } = new URL(url)
        if (pathname === "/config.json") return Response.json({ dl: "http://index.crates.io/dl/{crate}" })
        if (pathname === "/pe/ti/petite") return new Response(`${JSON.stringify(fiche)}\n`)
        return pathname === "/dl/petite" ? new Response(archive) : new Response("absent", { status: 404 })
      },
    })
    poser(monde.projet, {
      "Cargo.toml": '[package]\nname = "essai"\nversion = "0.1.0"\nedition = "2021"\n[dependencies]\npetite = "0.1.0"\n',
      "src/main.rs": 'fn main() { println!("{}", petite::dire()); }\n',
      ".cargo/config.toml": `[source.crates-io]\nreplace-with = "essai"\n[source.essai]\nregistry = "sparse+http://index.crates.io/"\n`,
    })
    try {
      const telecharger = Bun.spawn([path.join(monde.maison, ".cargo/bin/cargo"), "fetch"], {
        cwd: monde.projet,
        env: {
          HOME: monde.maison,
          PATH: `${path.join(monde.maison, ".cargo/bin")}:${SYSTEME}`,
          CARGO_HTTP_PROXY: `http://127.0.0.1:${registre.port}`,
        },
        stdout: "ignore",
        stderr: "pipe",
      })
      const erreurs = await new Response(telecharger.stderr).text()
      if ((await telecharger.exited) !== 0) throw new Error(`pas pu vérifier : hors du bac, cargo a rendu ${erreurs}`)
    } finally {
      await registre.stop(true)
    }
    poser(monde.maison, { ".cargo/credentials.toml": `# ${JETON}\n` })
    await reussir(monde, [".cargo/bin"], [["cargo run --offline", /dependance lue/]])
    // Ses réglages aussi peuvent porter un jeton : cargo tourne sans eux, comme s'ils n'existaient pas.
    const prive = ".cargo/registry/index/prive.exemple-1949cf8c6b5b557f/FETCH_HEAD"
    poser(monde.maison, { ".cargo/config.toml": `# ${JETON}\n`, [prive]: `# ${JETON}\n` })
    const lire = `cat "$HOME/.cargo/credentials.toml" "$HOME/.cargo/config.toml" "$HOME/${prive}"; cargo run --offline`
    const { code, sortie } = await bash(monde, lire, [".cargo/bin"])
    expect([code, sortie]).toEqual([0, expect.stringContaining("dependance lue")])
    expect(sortie).not.toContain(JETON)
  }, DELAI)
})
