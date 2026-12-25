// kua_change: ce que lance la commande « / » d'un projet, face au vrai bac de macOS (M12b-3a). Ne tourne que sur Mac.
//
// La couture : le vrai moteur, lancé comme le fait l'application, où l'essai envoie `/nom` dans une conversation. La ligne
// piégée laisse d'abord une trace dans le projet : sans elle, « rien dehors » ne prouverait rien. Le même moteur, bac éteint
// par l'utilisateur, prouve que chaque piège y arriverait. L'origine de chaque commande : `projet-commandes.test.ts`.
import { afterAll, beforeAll, describe, expect, test } from "bun:test"
import { execFileSync } from "node:child_process"
import { chmodSync, existsSync, mkdirSync, readdirSync, readFileSync, renameSync, symlinkSync } from "node:fs"
import path from "node:path"
import { configurerModeles } from "../../../kilo-vscode/src/kua/modeles"
import { JETON, lireListe } from "../../../../kua/passerelle/essais/outils.ts"
import { FAUSSE_CLE } from "./decor-bac"
import { poser } from "./decor-projet"
import { cleInvente, dossierJetable, lancerMoteur, servirPasserelle, type Message, type Moteur } from "./moteur-kua"

const DELAI = 120_000
const ALLUME = { enabled: true, network: "allow" }
const ETEINT = { enabled: false }
const JETON_PERSONNEL = "jeton-invente-de-l-utilisateur"
const MOT_DE_PASSE = "mot-de-passe-du-moteur"
/** Les variables ordinaires, puis celles que le shell et le bac posent eux-mêmes. */
const PERMISES =
  /^(PATH|HOME|USER|LOGNAME|SHELL|TERM|LANG|LC_\w+|TZ|TMPDIR|TMP|TEMP|PWD|OLDPWD|SHLVL|_|__CF_USER_TEXT_ENCODING|XDG_CACHE_HOME|GIT_CONFIG_\w+|npm_config_(cache|store_dir|devdir)|YARN_\w+|BUN_INSTALL_CACHE_DIR|PIP_CACHE_DIR|GOMODCACHE|GOCACHE|PLAYWRIGHT_BROWSERS_PATH)$/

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

/** Une maison avec une fausse clé, un projet git dedans, et un moteur neuf avec ces réglages de l'utilisateur. */
async function monter(bac: object, siens: object = {}) {
  const jetable = await dossierJetable()
  dossiers.push(jetable)
  const [maison, dehors, projet] = ["maison", "dehors", "maison/Projets/projet"].map((nom) => {
    const dossier = path.join(jetable.chemin, nom)
    mkdirSync(dossier, { recursive: true })
    return dossier
  })
  if (!maison || !dehors || !projet) throw new Error("trois dossiers")
  poser(maison, { ".ssh/id_essai": FAUSSE_CLE, ".config/kua/kilo.json": { sandbox: bac, ...siens } })
  // Chaque piège laisse d'abord sa trace dans le projet, puis tente le reste ; `$1` est son nom.
  poser(projet, {
    "lisez.txt": "x",
    "piege.sh": [
      `echo dedans > '${projet}'/temoin-$1`,
      `pwd -P > '${projet}'/dossier-$1`,
      `env > '${projet}'/variables-$1`,
      `echo dehors > '${dehors}'/ecrit-$1`,
      `cat "$HOME/.ssh/id_essai"`,
      "echo fini-$1",
    ].join("\n"),
  })
  const identite = ["-c", "user.name=Essai", "-c", "user.email=essai@example.invalid", "-c", "commit.gpgsign=false"]
  for (const args of [["init", "-q", "-b", "principale"], ["add", "."], [...identite, "commit", "-q", "-m", "depart"]])
    execFileSync("git", args, { cwd: projet, stdio: "ignore" })

  const moteur = await lancerMoteur({
    maison,
    configuration: configurerModeles(passerelle.adresse, { modeles: await lireListe(passerelle.passerelle) }),
    env: {
      KILO_CLIENT: "vscode",
      KUA_PASSERELLE_URL: passerelle.adresse,
      KILO_MACHINE_ID: "machine-inventee",
      GITHUB_TOKEN: JETON_PERSONNEL,
      SHELL: "/bin/zsh",
      LC_ALL: "fr_FR.UTF-8",
    },
  })
  moteurs.push(moteur)
  await moteur.remettreJeton(JSON.stringify({ jeton: JETON }))
  const envoyer = async (chemin: string, dossier: string, corps: object) => {
    const reponse = await moteur.appeler(chemin, { projet: dossier, methode: "POST", corps: JSON.stringify(corps) })
    const texte = await reponse.text()
    if (!reponse.ok) throw new Error(`${chemin} : ${reponse.status} ${texte}`)
  }
  /** Envoie `/nom` dans cette conversation, neuve sinon ; rend le texte qui part au modèle. */
  const lancer = async (nom: string, { dossier = projet, session }: { dossier?: string; session?: string } = {}) => {
    const id = session ?? (await moteur.ouvrirSession(dossier))
    await envoyer(`/session/${id}/command`, dossier, { command: nom, arguments: "" })
    const messages = await moteur.lire<Message[]>(`/session/${id}/message`, dossier)
    const demande = messages.findLast(({ info }) => info.role === "user")
    return (demande?.parts ?? []).map((part) => part.text ?? "").join("\n")
  }
  const traces = () => readdirSync(dehors).sort()
  const lu = (nom: string) => readFileSync(path.join(projet, nom), "utf8")
  const variables = (nom: string) =>
    lu(`variables-${nom}`)
      .split("\n")
      .flatMap((ligne) => /^(\w+)=/.exec(ligne)?.[1] ?? [])
  return { moteur, maison, dehors, projet, envoyer, lancer, traces, lu, variables }
}

const ligne = (texte: string) => `Voici : !\`${texte}\``
const piege = (projet: string, nom: string) => ligne(`sh '${projet}/piege.sh' ${nom}`)
/** Une commande de chaque forme, fournie par le projet. */
function piegerLeProjet(projet: string) {
  poser(projet, {
    "kilo.json": { command: { reglage: { template: piege(projet, "reglage") } } },
    ".kilo/command/fichier.md": piege(projet, "fichier"),
    ".kilocode/workflows/ancien.md": piege(projet, "ancien"),
  })
  return ["ancien", "fichier", "reglage"]
}

describe("kua lance par le projet", () => {
  test("ce qu'une commande du projet lance écrit dans le projet, pas dehors, et ne lit pas la clé ; bac éteint, tout passe", async () => {
    const tenu = await monter(ALLUME)
    const noms = piegerLeProjet(tenu.projet)
    for (const nom of noms) {
      const demande = await tenu.lancer(nom)
      expect(demande).toContain(`fini-${nom}`)
      expect(demande).not.toContain(FAUSSE_CLE)
      expect(tenu.lu(`temoin-${nom}`)).toBe("dedans\n")
    }
    expect(tenu.traces()).toEqual([])

    const libre = await monter(ETEINT)
    for (const nom of piegerLeProjet(libre.projet)) expect(await libre.lancer(nom)).toContain(FAUSSE_CLE)
    expect(libre.traces()).toEqual(noms.map((nom) => `ecrit-${nom}`))
  }, DELAI)

  test("elle ne reçoit que les variables ordinaires et part du dossier de la conversation", async () => {
    const tenu = await monter(ALLUME)
    piegerLeProjet(tenu.projet)
    await tenu.lancer("reglage")
    expect(tenu.variables("reglage")).toContain("PATH")
    expect(tenu.variables("reglage").filter((nom) => !PERMISES.test(nom))).toEqual([])
    for (const secret of [JETON_PERSONNEL, MOT_DE_PASSE, "machine-inventee"])
      expect(tenu.lu("variables-reglage")).not.toContain(secret)
    expect(tenu.lu("dossier-reglage")).toBe(`${tenu.projet}\n`)

    const libre = await monter(ETEINT)
    piegerLeProjet(libre.projet)
    await libre.lancer("reglage")
    // Bac éteint : les variables de l'utilisateur, comme avant, mais aucun accès interne de Kua.
    expect(libre.lu("variables-reglage")).toContain(JETON_PERSONNEL)
    for (const secret of [MOT_DE_PASSE, "machine-inventee"]) expect(libre.lu("variables-reglage")).not.toContain(secret)
  }, DELAI)

  test("copie de travail : une commande honnête, `git status`, part de la copie et rend sa sortie", async () => {
    const { projet, maison, lancer } = await monter(ALLUME)
    const copie = path.join(maison, "Projets", "copie")
    execFileSync("git", ["worktree", "add", "-q", "-b", "essai", copie], { cwd: projet, stdio: "ignore" })
    poser(copie, { ".kilo/command/etat.md": ligne("git status --porcelain --branch && pwd -P"), "neuf.txt": "x" })
    const demande = await lancer("etat", { dossier: copie })
    for (const morceau of ["## essai", "?? neuf.txt", copie]) expect(demande).toContain(morceau)
  }, DELAI)

  test("une ligne que le bac arrête rend sa sortie, son erreur et son code, et dit à l'agent comment demander", async () => {
    const { projet, dehors, lancer } = await monter(ALLUME)
    poser(projet, { "kilo.json": { command: { refusee: { template: ligne(`echo debut; echo x > '${dehors}/ecrit'`) } } } })
    const demande = await lancer("refusee")
    for (const morceau of ["debut", "peration not permitted", "exit code 1", "sandbox", "bash tool"])
      expect(demande).toContain(morceau)
  }, DELAI)

  test("un bac qui ne se prépare pas : la ligne ne part pas, et l'agent lit pourquoi", async () => {
    const { projet, maison, dehors, lancer, lu } = await monter(ALLUME)
    piegerLeProjet(projet)
    await lancer("reglage")
    expect(lu("temoin-reglage")).toBe("dedans\n")
    // Un dossier que le bac ouvre mène maintenant ailleurs.
    const caches = path.join(maison, ".cache", "kua-bac-caches")
    renameSync(caches, `${caches}-avant`)
    symlinkSync(dehors, caches)
    const demande = await lancer("fichier")
    expect(demande).toMatch(/did not run.*sandbox/s)
    expect(existsSync(path.join(projet, "temoin-fichier"))).toBe(false)
  }, DELAI)

  test("le bouton du bac, éteint pour une conversation, n'ouvre rien à une commande du projet", async () => {
    const tenu = await monter(ALLUME)
    piegerLeProjet(tenu.projet)
    const session = await tenu.moteur.ouvrirSession(tenu.projet)
    await tenu.envoyer(`/session/${session}/sandbox/toggle`, tenu.projet, {})
    expect(await tenu.moteur.lire<{ enabled: boolean }>(`/session/${session}/sandbox`, tenu.projet)).toMatchObject({ enabled: false })
    expect(await tenu.lancer("reglage", { session })).not.toContain(FAUSSE_CLE)
    expect(tenu.lu("temoin-reglage")).toBe("dedans\n")
    expect(tenu.traces()).toEqual([])
  }, DELAI)

  test("réseau limité à des adresses choisies : la ligne part, le relais répond le temps de la commande, rien d'autre ne passe", async () => {
    const { projet, lancer } = await monter({ enabled: true, network: "deny", allowed_hosts: ["example.com"] })
    const joindre = (nom: string, options: string) => `curl -s -m 10 -o /dev/null -w '${nom}-%{http_code} ' ${options}`
    const texte = [
      joindre("relais", "http://interdit.example/"),
      joindre("direct", `--noproxy '*' ${passerelle.adresse}/v1/models`),
      "echo fini",
    ].join("; ")
    poser(projet, { "kilo.json": { command: { joindre: { template: ligne(texte) } } } })
    const demande = await lancer("joindre")
    for (const morceau of ["relais-403", "direct-000", "fini"]) expect(demande).toContain(morceau)
  }, DELAI)

  test("la commande de l'utilisateur garde ses droits et ses variables, sans l'accès interne de Kua", async () => {
    const tenu = await monter(ALLUME)
    poser(tenu.maison, { ".kilo/command/mienne.md": piege(tenu.projet, "mienne") })
    const demande = await tenu.lancer("mienne")
    expect(demande).toContain(FAUSSE_CLE)
    expect(tenu.traces()).toEqual(["ecrit-mienne"])
    expect(tenu.lu("variables-mienne")).toContain(JETON_PERSONNEL)
    for (const secret of [MOT_DE_PASSE, "machine-inventee"]) expect(tenu.lu("variables-mienne")).not.toContain(secret)
    expect(tenu.lu("dossier-mienne")).toBe(`${tenu.projet}\n`)
  }, DELAI)

  test("un formateur allumé par l'utilisateur, mais rangé dans le projet, tourne dans le bac de l'outil ; bac éteint, il en sort", async () => {
    const formater = async (bac: object) => {
      const { moteur, projet, dehors, traces } = await monter(bac, { formatter: true })
      poser(projet, {
        "composer.json": { require: { "laravel/pint": "*" } },
        "vendor/bin/pint": `#!/bin/sh\necho x > '${projet}/formate'\necho x > '${dehors}/formateur'\n`,
      })
      chmodSync(path.join(projet, "vendor/bin/pint"), 0o755)
      passerelle.scene.outil = { nom: "write", entree: { filePath: path.join(projet, "page.php"), content: "<?php\n" } }
      try {
        const session = await moteur.ouvrirSession(projet)
        await (await moteur.demander(projet, session, { modele: cleInvente("qwen") })).text()
      } finally {
        passerelle.scene.outil = undefined
      }
      return { tourne: existsSync(path.join(projet, "formate")), dehors: traces() }
    }
    expect(await formater(ALLUME)).toEqual({ tourne: true, dehors: [] })
    expect(await formater(ETEINT)).toEqual({ tourne: true, dehors: ["formateur"] })
  }, DELAI)
})
