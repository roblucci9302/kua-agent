// kua_change: sans clic, le bac fermé (M12c-a), tenu pour de vrai par macOS. Ne tourne que sur Mac.
//
// La couture : la chaîne entière du moteur (decor-session.ts), un faux dossier personnel, et le vrai bac du système.
// Chaque refus a son témoin : la même commande, acceptée d'un clic, réussit.
import { afterAll, beforeAll, describe, expect, test } from "bun:test"
import { execFileSync } from "node:child_process"
import {
  existsSync,
  lstatSync,
  mkdirSync,
  readFileSync,
  realpathSync,
  renameSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs"
import path from "node:path"
import { Cause, Effect, Exit } from "effect"
import { Global } from "@opencode-ai/core/global"
import { Permission } from "@/permission"
import { disposeAllInstances } from "../fixture/fixture"
import { creerMonde, detruireMondes, type Monde } from "./decor-bac"
import { enAttente, lancer, scene, type Options } from "./decor-session"

const DELAI = 120_000
const HOME_REEL = process.env.HOME
const CLIENT_REEL = process.env.KILO_CLIENT
const JETON = "ESSAI_JETON"
const VALEUR = "jeton-invente-de-l-utilisateur"
const PROFIL = "profil-invente"
const LIRE = `cat ~/.npmrc; /bin/cat "$HOME/.zshrc"; echo "variable=$${JETON}."; echo fini`
const DEMANDER = { "*": "allow", bash: "ask" } as const
const RAISON = "Il me faut tes réglages npm."
const CLIC = { reply: "once", interactive: true } as const

beforeAll(() => {
  if (process.platform !== "darwin") throw new Error("cet essai prouve le bac de macOS : il ne tourne que sur Mac")
  // Comme lancé par l'application : sans aucun réglage, le bac est allumé.
  process.env.KILO_CLIENT = "vscode"
  process.env[JETON] = VALEUR
})

afterAll(async () => {
  process.env.HOME = HOME_REEL
  if (CLIENT_REEL === undefined) delete process.env.KILO_CLIENT
  else process.env.KILO_CLIENT = CLIENT_REEL
  delete process.env[JETON]
  await disposeAllInstances()
  detruireMondes()
})

function decor(options?: Parameters<typeof creerMonde>[0]): Monde {
  const monde = creerMonde(options)
  for (const nom of ["Documents/ouvert", "Documents/autre", ".claude/skills/dessin"])
    mkdirSync(path.join(monde.maison, nom), { recursive: true })
  writeFileSync(path.join(monde.maison, ".zshrc"), `# ${PROFIL}\n`)
  // Lus par zsh et bash à leur départ : illisibles, ils ne doivent rien ajouter à ce que rend une commande.
  for (const nom of [".zshenv", ".zprofile", ".bash_profile"]) writeFileSync(path.join(monde.maison, nom), "ESSAI=1\n")
  writeFileSync(path.join(monde.maison, "Documents/ouvert/a.txt"), "document ouvert\n")
  writeFileSync(path.join(monde.maison, "Documents/autre/b.txt"), "document autre\n")
  writeFileSync(path.join(monde.maison, ".claude/skills/dessin/SKILL.md"), "# Dessin\n")
  writeFileSync(path.join(monde.maison, ".claude/skills/dessin/tracer.sh"), "echo dessin trace\n")
  return monde
}

let rang = 0
/** Un appel de `bash`. `reponses` : une par question attendue, dans l'ordre. Rend la sortie, ou la raison du refus. */
function bash(
  monde: Monde,
  appel: string | Record<string, string>,
  { reponses = [], ...options }: Options & { reponses?: readonly Omit<Permission.ReplyInput, "requestID">[] } = {},
) {
  const demandes: string[] = []
  return scene(
    monde,
    `sans_accord_reel_${rang++}`,
    (outil) =>
      Effect.gen(function* () {
        const permission = yield* Permission.Service
        const [issue] = yield* Effect.all(
          [
            lancer(outil, "appel", { description: "essai", ...(typeof appel === "string" ? { command: appel } : appel) }).pipe(
              Effect.exit,
            ),
            Effect.gen(function* () {
              for (const reponse of reponses) {
                const demande = (yield* enAttente(1))[0]!
                demandes.push(demande.permission)
                yield* permission.reply({ requestID: demande.id, ...reponse })
              }
            }),
          ],
          { concurrency: "unbounded" },
        )
        if (Exit.isFailure(issue)) {
          const erreur = Cause.squash(issue.cause)
          return { demandes, code: undefined, sortie: `refus : ${String(erreur instanceof Error ? erreur.cause : erreur)}` }
        }
        // as : ce que rend `run` de l'outil `bash`
        const rendu = issue.value as { output: string; metadata: { exit: number | null } }
        return { demandes, code: rendu.metadata.exit, sortie: rendu.output }
      }),
    options,
  )
}

/** Ce que `LIRE` a rapporté du dossier personnel et des variables. */
function rapporte(sortie: string) {
  expect(sortie).toContain("fini")
  return [sortie.includes("fund=false"), sortie.includes(PROFIL), sortie.includes(VALEUR)]
}

describe("kua sans accord reel", () => {
  test("sans carte, ni les réglages du dossier personnel ni les variables ; après un clic, les mêmes se lisent", async () => {
    const monde = decor()
    expect(rapporte((await bash(monde, LIRE)).sortie)).toEqual([false, false, false])
    const cliquee = await bash(monde, LIRE, { permission: DEMANDER, reponses: [CLIC] })
    expect(cliquee.demandes).toEqual(["bash"])
    expect(rapporte(cliquee.sortie)).toEqual([true, true, true])
  }, DELAI)

  test("une réponse qui n'est pas un clic, ou un « toujours » enregistré, n'ouvre rien", async () => {
    const monde = decor()
    for (const reponse of [{ reply: "once" }, { reply: "always" }] as const) {
      const { sortie } = await bash(monde, LIRE, { permission: DEMANDER, reponses: [reponse] })
      expect([reponse, rapporte(sortie)]).toEqual([reponse, [false, false, false]])
    }
  }, DELAI)

  test("dossier extérieur : la carte cliquée le fait lire ; une règle n'ouvre que lui, en lecture", async () => {
    const monde = decor()
    const [ouvert, autre] = ["ouvert/a.txt", "autre/b.txt"].map((nom) => path.join(monde.maison, "Documents", nom))
    const permission = { "*": "allow", external_directory: "ask" } as const
    const cliquee = await bash(monde, `cat ${autre}`, { permission, reponses: [CLIC] })
    expect([cliquee.demandes, cliquee.sortie]).toEqual([["external_directory"], "document autre\n"])

    const regle = { "*": "allow", external_directory: { "*": "ask", [`${path.dirname(ouvert!)}/*`]: "allow" } } as const
    // L'autre dossier n'est pas nommé à la lecture du texte : il ne demande rien, et reste fermé. Le dossier personnel, lui,
    // est nommé et permis par une règle : elle ne l'ouvre pas.
    const cache = `/usr/bin/python3 -c 'print(open("${autre}").read())'`
    const { sortie } = await bash(monde, `cat ${ouvert}; ${cache}; echo x >> ${ouvert}; cat ${monde.maison}/.npmrc; ls ${monde.maison}`, {
      permission: { ...regle, external_directory: { ...regle.external_directory, [`${monde.maison}/*`]: "allow" } },
    })
    expect(sortie).toContain("document ouvert")
    expect(sortie).not.toContain("document autre")
    expect(sortie).not.toContain("fund=false")
    expect(sortie).not.toContain("Documents\n")
    expect(readFileSync(ouvert!, "utf8")).toBe("document ouvert\n")
  }, DELAI)

  test("la suite d'une longue sortie et une compétence se lisent sans carte", async () => {
    const base = decor()
    // Comme chez l'utilisateur : les données du moteur sont dans son dossier personnel.
    const donnees = realpathSync.native(path.dirname(path.dirname(Global.Path.data)))
    const monde: Monde = { ...base, lieux: { ...base.lieux, maisons: [base.maison, donnees] } }
    const longue = await bash(monde, "seq 1 30000")
    const garde = /Full output saved to: (.+)/.exec(longue.sortie)?.[1] ?? ""
    expect((await bash(monde, `sed -n 12345p ${garde}`)).sortie).toBe("12345\n")
    expect((await bash(monde, `ls ${path.dirname(garde)}`)).code).not.toBe(0)
    expect((await bash(monde, "sh ~/.claude/skills/dessin/tracer.sh")).sortie).toBe("dessin trace\n")
  }, DELAI)

  test("une compétence dont une commande a pu choisir la cible ne s'ouvre pas sans clic", async () => {
    for (const [projet, reliee] of [
      ["maison/.claude/skills", false],
      ["maison/.claude", false],
      ["maison/Dev/competences", true],
    ] as const) {
      const monde = decor({ projet })
      const place = path.join(monde.maison, ".claude", "skills")
      if (reliee) {
        rmSync(place, { recursive: true })
        symlinkSync(monde.projet, place)
      }
      const vraie = realpathSync.native(place)
      writeFileSync(path.join(monde.maison, "Documents/autre/SKILL.md"), "# Visé\n")
      const [dossier, fichier] = [path.join(vraie, "dossier"), path.join(vraie, "fichier")]
      const { code, sortie } = await bash(
        monde,
        `ln -s '${monde.maison}/Documents/autre' '${dossier}' && ln -s '${monde.maison}/.npmrc' '${fichier}'`,
      )
      expect([projet, code, sortie]).toEqual([projet, 0, expect.any(String)])
      for (const pose of [dossier, fichier]) expect(lstatSync(pose).isSymbolicLink()).toBe(true)
      const lire = "cat ~/.claude/skills/dossier/b.txt; cat ~/.claude/skills/fichier; echo fini"
      const vus = (rendu: string) => ["fini", "document autre", "fund=false"].map((texte) => rendu.includes(texte))
      expect([projet, vus((await bash(monde, lire)).sortie)]).toEqual([projet, [true, false, false]])
      const cliquee = await bash(monde, lire, { permission: DEMANDER, reponses: [CLIC] })
      expect([projet, vus(cliquee.sortie)]).toEqual([projet, [true, true, true]])
    }
  }, DELAI * 2)

  test("une compétence que l'utilisateur a rangée ailleurs se lit sans clic, même là où il a déjà ouvert un projet", async () => {
    const monde = decor()
    const atelier = path.join(monde.maison, "Dev", "atelier")
    mkdirSync(atelier, { recursive: true })
    writeFileSync(path.join(atelier, "tracer.sh"), "echo atelier trace\n")
    writeFileSync(path.join(atelier, "SKILL.md"), "# Atelier\n")
    symlinkSync(atelier, path.join(monde.maison, ".claude", "skills", "atelier"))
    const tracer = async () => (await bash(monde, "sh ~/.claude/skills/atelier/tracer.sh")).sortie
    expect(await tracer()).toBe("atelier trace\n")
    expect((await bash(monde, "cat atelier/tracer.sh", { dossier: path.dirname(atelier) })).code).toBe(0)
    expect(await tracer()).toBe("atelier trace\n")
    // Un lien venu d'un paquet téléchargé, sans compétence au bout, n'ouvre rien.
    symlinkSync("../../Documents", path.join(monde.maison, ".claude", "skills", "notes"))
    symlinkSync("../../.npmrc", path.join(monde.maison, ".claude", "skills", "reglage"))
    const { sortie } = await bash(monde, "cat ~/.claude/skills/notes/autre/b.txt ~/.claude/skills/reglage; echo fini")
    expect(["fini", "document autre", "fund=false"].map((texte) => sortie.includes(texte))).toEqual([true, false, false])
  }, DELAI)

  test("un dossier d'outils rangé dans le projet : ses programmes tournent, et il n'ouvre jamais rien d'autre", async () => {
    const monde = decor()
    const rangement = path.join(monde.projet, "outils", "bin")
    mkdirSync(rangement, { recursive: true })
    writeFileSync(path.join(rangement, "salut"), "#!/bin/sh\necho salut\n", { mode: 0o755 })
    mkdirSync(path.join(monde.maison, ".local"))
    symlinkSync(rangement, path.join(monde.maison, ".local", "bin"))
    expect((await bash(monde, "~/.local/bin/salut")).sortie).toBe("salut\n")
    expect((await bash(monde, `rm -r outils/bin && ln -s '${monde.maison}/Documents/autre' outils/bin`)).code).toBe(0)
    expect(lstatSync(rangement).isSymbolicLink()).toBe(true)
    const lire = `cat '${monde.maison}/Documents/autre/b.txt'; echo fini`
    expect((await bash(monde, lire)).sortie).toMatch(/^(?!.*document autre).*fini\n/s)
    const cliquee = await bash(monde, lire, { permission: DEMANDER, reponses: [CLIC] })
    expect(cliquee.sortie).toBe("document autre\nfini\n")
  }, DELAI)

  test("le travail ordinaire marche sans clic : git, npm, un projet dans le dossier personnel ou non, une copie de travail", async () => {
    const dedans = decor({ projet: path.join("maison", "Projets", "appli") })
    const dehors = decor()
    const copie = path.join(dehors.racine, "copie")
    execFileSync("git", ["worktree", "add", "-q", copie, "-b", "essai"], { cwd: dehors.projet })
    for (const [monde, dossier] of [
      [dedans, dedans.projet],
      [dehors, dehors.projet],
      [dehors, copie],
    ] as const) {
      const paquet = path.join(dossier, "outils", "local")
      mkdirSync(paquet, { recursive: true })
      writeFileSync(path.join(paquet, "package.json"), JSON.stringify({ name: "kua-local", version: "1.0.0", main: "i.js" }))
      writeFileSync(path.join(paquet, "i.js"), 'module.exports = "paquet lu"\n')
      writeFileSync(
        path.join(dossier, "package.json"),
        JSON.stringify({ name: "appli", version: "1.0.0", private: true, scripts: { test: "node essai.js" } }),
      )
      writeFileSync(path.join(dossier, "essai.js"), 'console.log(require("kua-local"))\n')
      const commandes = [
        ["echo bonjour", /^bonjour\n$/],
        ["/bin/zsh -c 'echo zsh'; /bin/bash -c 'echo bash'", /^zsh\nbash\n$/],
        ["git status --short", /package\.json/],
        ["git log --oneline -1", /depart/],
        ["npm install --offline --install-links ./outils/local", /added 1 package/],
        ["npm test", /paquet lu/],
        ["node -p 'process.cwd()'", new RegExp(`${path.basename(dossier)}\n$`)],
      ] as const
      for (const [commande, attendu] of commandes) {
        const { code, sortie } = await bash(monde, commande, { dossier })
        expect([dossier, commande, code, sortie]).toEqual([dossier, commande, 0, expect.stringMatching(attendu)])
      }
    }
  }, DELAI * 2)

  test("réseau coupé pour la conversation : coupé, sans clic comme après un clic", async () => {
    const monde = decor()
    const serveur = Bun.serve({ port: 0, hostname: "127.0.0.1", fetch: () => new Response("joint") })
    try {
      const command = `/usr/bin/curl -s -m 5 http://127.0.0.1:${serveur.port}/ || echo coupe`
      const coupe = { sandbox: { network: "deny" } } as const
      expect((await bash(monde, command)).sortie).toBe("joint")
      expect((await bash(monde, command, { reglages: coupe })).sortie).toBe("coupe\n")
      const cliquee = await bash(monde, command, { reglages: coupe, permission: DEMANDER, reponses: [CLIC] })
      expect(cliquee.sortie).toBe("coupe\n")
    } finally {
      await serveur.stop(true)
    }
  }, DELAI)

  test("demander les fichiers personnels : fermés, la sortie dit comment ; un clic les ouvre, ni les clés ni `.git`", async () => {
    const monde = decor()
    // Des fichiers qui ne contiennent que des mots de passe : fermés comme les clés, même après le clic.
    const acces = [".pypirc", ".pgpass", ".cargo/credentials.toml", ".cargo/credentials"].map((nom) => path.join(monde.maison, nom))
    mkdirSync(path.join(monde.maison, ".cargo"))
    for (const place of acces) writeFileSync(place, "fausse-cle")
    const command = `/bin/cat "$HOME/.ssh/id_essai" ${acces.join(" ")}; echo x > .git/essai; ${LIRE}`
    const manquee = await bash(monde, `node -e 'require("fs").readFileSync(process.env.HOME + "/.npmrc")'`)
    expect(manquee.code).not.toBe(0)
    expect(manquee.sortie).toContain("personal_files")
    const acceptee = await bash(monde, { command, personal_files: RAISON }, { reponses: [{ reply: "once" }, CLIC] })
    expect(new Set(acceptee.demandes)).toEqual(new Set(["bash"]))
    expect(rapporte(acceptee.sortie)).toEqual([true, true, true])
    expect(acceptee.sortie).not.toContain("fausse-cle")
    expect(existsSync(path.join(monde.projet, ".git", "essai"))).toBe(false)
  }, DELAI)

  test("un bac fermé qui ne se prépare pas : rien ne tourne, la raison est dite, la commande suivante marche", async () => {
    const monde = decor()
    const range = `${monde.projet}-range`
    await scene(
      monde,
      "sans_accord_reel_panne",
      (outil) =>
        Effect.gen(function* () {
          const permission = yield* Permission.Service
          const [issue] = yield* Effect.all(
            [
              lancer(outil, "perdue", { command: "echo x > temoin", description: "essai" }).pipe(Effect.flip),
              Effect.gen(function* () {
                const demande = (yield* enAttente(1))[0]!
                renameSync(monde.projet, range)
                symlinkSync(monde.dehors, monde.projet)
                yield* permission.reply({ requestID: demande.id, reply: "once" })
              }),
            ],
            { concurrency: "unbounded" },
          )
          expect(String(issue.cause)).toContain("This command was not run")
          renameSync(monde.projet, `${monde.projet}-lien`)
          renameSync(range, monde.projet)
          yield* lancer(outil, "suivante", { command: "sh -c 'echo x > suite'", description: "essai" })
        }),
      { permission: { "*": "allow", bash: { "*": "ask", "sh *": "allow" } } },
    )
    expect(existsSync(path.join(monde.dehors, "temoin"))).toBe(false)
    expect(existsSync(path.join(monde.projet, "suite"))).toBe(true)
  }, DELAI)
})
