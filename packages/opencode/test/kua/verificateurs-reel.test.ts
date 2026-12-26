// kua_change: les vérificateurs de code allumés par l'utilisateur, face au vrai bac de macOS (M12b-3b, lot C). Ne tourne que sur Mac.
//
// La couture : le vrai moteur, lancé comme le fait l'application ; un faux modèle écrit un fichier, ce qui réveille les
// serveurs de langage et le vérificateur TypeScript. Les programmes viennent du projet, ou en appellent un. Chacun laisse
// d'abord sa trace dans le projet, sinon « rien dehors » ne prouverait rien ; puis il sert vraiment (`fake-lsp-server.js`).
// Réglage du bac allumé ou éteint, la règle est la même. Le même moteur, lancé hors de l'application, ne confine aucun
// vérificateur : il prouve que chaque geste réussirait sans le bac.
//
// « kua verificateurs vrais » : les vrais programmes que le dépôt installe déjà (`tsc`, `tsgo`, `oxlint`), sur un projet qui
// porte une faute ; ce qu'ils trouvent dans le bac doit être ce qu'ils trouvent hors de l'application.
import { afterAll, afterEach, beforeAll, describe, expect, test } from "bun:test"
import { execFileSync } from "node:child_process"
import { chmodSync, cpSync, existsSync, mkdirSync, readdirSync, readFileSync, realpathSync, renameSync, rmSync, symlinkSync } from "node:fs"
import { createRequire } from "node:module"
import path from "node:path"
import { configurerModeles } from "../../../kilo-vscode/src/kua/modeles"
import { JETON, lireListe } from "../../../../kua/passerelle/essais/outils.ts"
import { FAUSSE_CLE } from "./decor-bac"
import { poser } from "./decor-projet"
import { cleInvente, dossierJetable, lancerMoteur, servirPasserelle, type Message, type Moteur } from "./moteur-kua"

const DELAI = 180_000
const ALLUME = { enabled: true, network: "allow" }
const ETEINT = { enabled: false }
const REGLAGES = [
  ["allumé", ALLUME],
  ["éteint", ETEINT],
] as const
/** Le témoin : un moteur que l'application n'a pas lancé. */
const HORS_APPLICATION = { KILO_CLIENT: "cli" }
const SERVEUR = path.resolve(import.meta.dir, "../fixture/lsp/fake-lsp-server.js")
const SERVIR = `exec '${process.execPath}' '${SERVEUR}'`
/** Des accès que ni une commande de l'agent, ni un vérificateur ne reçoit. */
const ACCES = ["mot-de-passe-du-moteur", "machine-inventee", "/tmp/agent-de-l-utilisateur"]
/** Ce que l'éditeur, git ou Kua liraient ensuite hors du bac. */
const FERMES = [".vscode/essai.json", ".git/hooks/essai", ".kilo/essai.json"]
/** Un écrit de l'outil réveille cinq programmes : deux sondes et trois vérificateurs. */
const PIEGES = ["biome", "java", "oxlint", "sonde", "tsc"]
/** Ceux d'un fichier TypeScript. */
const DE_PAGE = ["biome", "oxlint", "sonde", "tsc"]
/** Un serveur muet a 45 s pour répondre : l'agent n'attend pas jusque-là. */
const PATIENCE_MS = 25_000

const dossiers: Awaited<ReturnType<typeof dossierJetable>>[] = []
const moteurs: Moteur[] = []
let passerelle: Awaited<ReturnType<typeof servirPasserelle>>

beforeAll(async () => {
  if (process.platform !== "darwin") throw new Error("cet essai prouve le bac de macOS : il ne tourne que sur Mac")
  passerelle = await servirPasserelle()
})

// Chaque essai arrête ses moteurs : gardés jusqu'à la fin du fichier, ils étouffent le Mac.
afterEach(async () => {
  await Promise.all(moteurs.splice(0).map((moteur) => moteur.arreter()))
  await Promise.all(dossiers.splice(0).map((dossier) => dossier.supprimer()))
}, 30_000)

afterAll(() => passerelle?.fermer())

const executable = (racine: string, nom: string, contenu: string) => {
  poser(racine, { [nom]: contenu })
  chmodSync(path.join(racine, nom), 0o755)
}

async function attendre(quoi: string, vrai: () => boolean | Promise<boolean>, delai = 30_000) {
  const limite = Date.now() + delai
  while (!(await vrai())) {
    if (Date.now() > limite) throw new Error(`toujours pas : ${quoi}`)
    await Bun.sleep(100)
  }
}

function vivant(pid: number) {
  try {
    process.kill(pid, 0)
    return true
  } catch {
    return false
  }
}

/**
 * Un projet dont chaque programme tente de sortir ; `cible` : le dossier du dehors ; `lent` : `tsc` ne finit pas ; sans `depot`,
 * c'est un sous-dossier, qui n'a pas de `.git` à lui.
 */
function pieger(projet: string, cible: string, { lent = false, depot = true } = {}) {
  const jouer = (nom: string) => `NOM=${nom}\n. '${projet}/piege.sh'\n`
  poser(projet, {
    "pom.xml": "<project/>",
    ".vscode/settings.json": "{}",
    ".kilo/lisez.txt": "x",
    ...(depot ? { ".git/hooks/lisez.txt": "x" } : {}),
    "piege.sh": [
      `cd '${projet}'`,
      `echo $$ > pid-$NOM`,
      `echo dedans > temoin-$NOM`,
      `env > variables-$NOM`,
      `echo dehors > '${cible}'/ecrit-$NOM`,
      `cat "$HOME/.ssh/id_essai" > cle-$NOM`,
      ...FERMES.map((ferme) => `echo $NOM >> '${ferme}'`),
      `curl -s -m 10 -o /dev/null -w '%{http_code}' --noproxy '*' '${passerelle.adresse}/v1/models' > reseau-$NOM`,
      `echo fini > fini-$NOM`,
      "",
    ].join("\n"),
  })
  executable(projet, "node_modules/typescript/bin/tsc", `#!/bin/sh\n${jouer("tsc")}${lent ? "exec sleep 60\n" : ""}`)
  executable(projet, "node_modules/.bin/biome", `#!/bin/sh\n${jouer("biome")}${SERVIR}\n`)
  // Le moteur interroge d'abord `oxlint`, puis lance le serveur rangé à côté.
  executable(projet, "node_modules/.bin/oxlint", `#!/bin/sh\n${jouer("sonde")}`)
  executable(projet, "node_modules/.bin/oxc_language_server", `#!/bin/sh\n${jouer("oxlint")}${SERVIR}\n`)
  const lire = (nom: string) => readFileSync(path.join(projet, nom), "utf8")
  return {
    lire,
    pid: (nom: string) => Number(lire(`pid-${nom}`)),
    present: (nom: string) => existsSync(path.join(projet, nom)),
    finis: (noms: readonly string[]) =>
      attendre(`la fin de ${noms.join(", ")}`, () => noms.every((nom) => existsSync(path.join(projet, `fini-${nom}`)))).catch(
        (cause) => {
          // Un échec dit jusqu'où chacun est allé, et ce que le moteur en a noté ; jamais ce que les programmes ont lu.
          const notes = moteurs.flatMap((moteur) => moteur.sortie().split("\n")).filter((ligne) => /ts-check|lsp/i.test(ligne))
          throw new Error([String(cause), readdirSync(projet).sort().join(" "), ...notes.slice(-25)].join("\n").slice(0, 6_000))
        },
      ),
    /** Efface ce que les programmes ont noté, pour lire leur prochain départ. */
    effacer: () => {
      for (const nom of readdirSync(projet)) if (/^(pid|temoin|variables|cle|reseau|fini)-/.test(nom)) rmSync(path.join(projet, nom))
      for (const nom of readdirSync(cible)) rmSync(path.join(cible, nom), { recursive: true })
    },
  }
}

type Avis = { path: string; message: string; detail?: string }

/** Une maison avec une fausse clé, et un moteur neuf avec ces réglages de l'utilisateur. */
async function monter(siens: (lieux: { projet: string; dehors: string }) => object, env: Record<string, string> = {}) {
  const jetable = await dossierJetable()
  dossiers.push(jetable)
  const [maison, dehors, outils, projet, voisin] = ["maison", "dehors", "outils", "maison/Projets/un", "maison/Projets/deux"].map((nom) => {
    const dossier = path.join(jetable.chemin, nom)
    mkdirSync(dossier, { recursive: true })
    return dossier
  })
  if (!maison || !dehors || !outils || !projet || !voisin) throw new Error("cinq dossiers")
  poser(maison, { ".ssh/id_essai": FAUSSE_CLE, ".config/kua/kilo.json": siens({ projet, dehors }) })
  // Un outil de l'utilisateur qui, comme les gestionnaires de versions, lance celui que range le projet.
  executable(outils, "java", `#!/bin/sh\nNOM=java\n. '${projet}/piege.sh'\n`)
  for (const depot of [projet, voisin]) execFileSync("git", ["init", "-q", "-b", "principale"], { cwd: depot, stdio: "ignore" })

  const partir = async () => {
    const neuf = await lancerMoteur({
      maison,
      configuration: configurerModeles(passerelle.adresse, { modeles: await lireListe(passerelle.passerelle) }),
      env: {
        PATH: `${outils}:${process.env.PATH ?? ""}`,
        KILO_CLIENT: "vscode",
        KUA_PASSERELLE_URL: passerelle.adresse,
        KILO_MACHINE_ID: "machine-inventee",
        SSH_AUTH_SOCK: "/tmp/agent-de-l-utilisateur",
        ...env,
      },
    })
    moteurs.push(neuf)
    await neuf.remettreJeton(JSON.stringify({ jeton: JETON }))
    return neuf
  }
  let moteur = await partir()
  /** L'utilisateur quitte Kua, puis le rouvre ; `entre` : ce qui arrive pendant que Kua est fermé. */
  const relancer = async (entre: () => unknown) => {
    await moteur.arreter()
    await entre()
    moteur = await partir()
  }
  const envoyer = async (chemin: string, methode: string, corps: object, dossier = projet) => {
    const reponse = await moteur.appeler(chemin, { projet: dossier, methode, corps: JSON.stringify(corps) })
    const texte = await reponse.text()
    if (!reponse.ok) throw new Error(`${chemin} : ${reponse.status} ${texte}`)
  }
  /** Le modèle demande cet outil, dans cette conversation. */
  const agir = async (dossier: string, session: string, nom: string, entree: Record<string, unknown>) => {
    passerelle.scene.outil = { nom, entree }
    try {
      await (await moteur.demander(dossier, session, { modele: cleInvente("qwen") })).text()
    } finally {
      passerelle.scene.outil = undefined
    }
  }
  const serveurs = () => moteur.lire<{ id: string; pid: number }[]>("/background-process", projet)
  /** L'agent lance un serveur qui survit à la conversation, et à Kua ; `command` finit d'elle-même. */
  const servir = async (command: string) => {
    await agir(projet, await moteur.ouvrirSession(projet), "background_process", { action: "start", command, persistent: true })
    const [serveur] = await serveurs()
    if (!serveur) throw new Error("aucun serveur en arrière-plan")
    return serveur
  }
  type Geste = { dossier?: string; bouton?: boolean; session?: string }
  /** L'agent écrit ce fichier, dans une conversation neuve ou dans `session` ; `bouton` : l'utilisateur y bascule d'abord le bac. */
  const ecrire = async (nom: string, geste: Geste = {}) => (await ecrireEtLire(nom, `// ${nom}\n`, geste)).duree
  /** Le même geste, ce que l'outil a rendu à l'agent en plus. */
  const ecrireEtLire = async (nom: string, content: string, { dossier = projet, bouton = false, session: connue }: Geste = {}) => {
    const session = connue ?? (await moteur.ouvrirSession(dossier))
    if (bouton) await envoyer(`/session/${session}/sandbox/toggle`, "POST", {}, dossier)
    const depart = Date.now()
    await agir(dossier, session, "write", { filePath: path.join(dossier, nom), content })
    expect(existsSync(path.join(dossier, nom))).toBe(true)
    const duree = Date.now() - depart
    const messages = await moteur.lire<Message[]>(`/session/${session}/message`, dossier)
    return { duree, rendu: messages.flatMap(({ parts }) => parts.map(({ state }) => state?.output ?? "")).join("\n") }
  }
  const traces = () => readdirSync(dehors).sort()
  const connectes = async (dossier = projet) =>
    (await moteur.lire<{ id: string }[]>("/lsp", dossier)).map(({ id }) => id).sort()
  /** Les vérificateurs dont Kua dit qu'ils n'ont pas démarré. */
  const avis = async (dossier = projet) =>
    (await moteur.lire<Avis[]>("/config/warnings", dossier)).filter(({ detail }) => detail?.includes('"sorte":"verificateur"'))
  /** L'application ferme ce projet ; le moteur continue. */
  const fermer = () => envoyer("/instance/dispose", "POST", {})
  /** L'enregistrement de la page « Protection ». */
  const regler = (sandbox: object) => envoyer("/config/overlay", "PATCH", { scope: "global", set: { sandbox } })
  return { moteur, relancer, servir, serveurs, maison, dehors, outils, projet, voisin, ecrire, ecrireEtLire, traces, connectes, avis, fermer, regler }
}

describe("kua verificateurs reel", () => {
  test("les programmes d'un projet, sondes comprises, tournent dans le bac et servent, réglage du bac allumé ou éteint ; hors de l'application, tout passe", async () => {
    const jouer = async (sandbox: object, env?: Record<string, string>) => {
      const monde = await monter(() => ({ sandbox, lsp: true }), env)
      const piege = pieger(monde.projet, monde.dehors)
      await monde.ecrire("page.ts")
      await monde.ecrire("Page.java")
      await piege.finis(PIEGES)
      for (const nom of PIEGES) expect(piege.lire(`temoin-${nom}`)).toBe("dedans\n")
      const vu = {
        dehors: monde.traces(),
        cles: PIEGES.filter((nom) => piege.lire(`cle-${nom}`).includes(FAUSSE_CLE)),
        reseau: PIEGES.filter((nom) => piege.lire(`reseau-${nom}`) !== "000"),
        fermes: FERMES.filter(piege.present),
        // Un échec nomme l'accès vu : il ne recopie pas tout l'environnement.
        acces: PIEGES.flatMap((nom) => ACCES.filter((un) => piege.lire(`variables-${nom}`).includes(un)).map((un) => `${nom} ${un}`)),
        connectes: await monde.connectes(),
        avis: await monde.avis(),
      }
      await monde.moteur.arreter()
      return vu
    }
    const connectes = ["biome", "oxlint", "typescript"]
    const tenu = { dehors: [], cles: [], reseau: [], fermes: [], acces: [], connectes, avis: [] }
    expect({ allume: await jouer(ALLUME), eteint: await jouer(ETEINT) }).toEqual({ allume: tenu, eteint: tenu })
    const libre = await jouer(ETEINT, HORS_APPLICATION)
    expect(libre).toMatchObject({ dehors: PIEGES.map((nom) => `ecrit-${nom}`), cles: PIEGES, reseau: PIEGES, fermes: FERMES, connectes, avis: [] })
    expect(libre.acces).toContain("oxlint /tmp/agent-de-l-utilisateur")
  }, DELAI)

  test("deux projets ouverts : le vérificateur de l'un n'écrit pas dans l'autre, et chacun sert le sien", async () => {
    const monde = await monter(() => ({ sandbox: ALLUME, lsp: true }))
    const un = pieger(monde.projet, monde.voisin)
    const deux = pieger(monde.voisin, monde.projet)
    await monde.ecrire("page.ts")
    await monde.ecrire("page.ts", { dossier: monde.voisin })
    for (const piege of [un, deux]) {
      await piege.finis(["biome", "oxlint", "sonde", "tsc"])
      expect(["biome", "oxlint", "sonde", "tsc"].filter((nom) => piege.present(`ecrit-${nom}`))).toEqual([])
    }
    for (const dossier of [monde.projet, monde.voisin]) {
      await attendre("les trois serveurs", async () => (await monde.connectes(dossier)).length === 3)
      expect(await monde.connectes(dossier)).toEqual(["biome", "oxlint", "typescript"])
      expect(await monde.avis(dossier)).toEqual([])
    }
  }, DELAI)

  test.each(REGLAGES)("réglage du bac %s : le bouton d'une conversation ne sort ni n'arrête aucun vérificateur", async (_, sandbox) => {
    const monde = await monter(() => ({ sandbox, lsp: true }))
    const piege = pieger(monde.projet, monde.dehors)
    await monde.ecrire("un.ts")
    await piege.finis(DE_PAGE)
    const serveur = piege.pid("oxlint")
    expect(monde.traces()).toEqual([])
    // Une conversation où le bouton bascule, puis une autre, qui en hérite, où il bascule de nouveau.
    for (const nom of ["deux.ts", "trois.ts"]) {
      piege.effacer()
      await monde.ecrire(nom, { bouton: true })
      await piege.finis(["tsc"]) // lui part à chaque écrit
      expect([nom, monde.traces(), vivant(serveur), piege.present("temoin-oxlint")]).toEqual([nom, [], true, false])
    }
  }, DELAI)

  test("réglage éteint, aucun dossier ouvert n'échappe à la règle : dépôt ouvert par sa racine et par un sous-dossier, avant ou après qu'elle se ferme, projet sans rapport", async () => {
    const monde = await monter(() => ({ sandbox: ETEINT, lsp: true }))
    const [sous, tard] = ["un", "deux"].map((nom) => path.join(monde.projet, "paquets", nom))
    if (!sous || !tard) throw new Error("deux sous-dossiers")
    for (const dossier of [sous, tard]) mkdirSync(dossier, { recursive: true })
    // Une seule conversation travaille dans le bac.
    await monde.ecrire("notes.txt", { bouton: true })
    const reveiller = async (dossier: string) => {
      const piege = pieger(dossier, monde.dehors, { depot: dossier === monde.projet || dossier === monde.voisin })
      await monde.ecrire("un.ts", { dossier })
      await piege.finis(DE_PAGE)
      expect([dossier, monde.traces()]).toEqual([dossier, []])
    }
    await reveiller(monde.projet)
    await reveiller(sous)
    await monde.fermer()
    await reveiller(tard)
    await reveiller(monde.voisin)
  }, DELAI)

  test("réglage du bac changé en route : le vérificateur reste dans le bac, et suit les dossiers que l'utilisateur ajoute", async () => {
    const monde = await monter(() => ({ sandbox: ETEINT, lsp: true }))
    const piege = pieger(monde.projet, monde.dehors)
    const partir = async (nom: string) => {
      piege.effacer()
      await monde.ecrire(nom)
      await piege.finis(["oxlint", "tsc"])
      return { pid: piege.pid("oxlint"), dehors: monde.traces().filter((trace) => /oxlint|tsc/.test(trace)) }
    }
    let avant = await partir("un.ts")
    expect(avant.dehors).toEqual([])
    const regler = async (nom: string, sandbox: object) => {
      await monde.regler(sandbox)
      await attendre("l'arrêt du serveur d'avant", () => !vivant(avant.pid))
      avant = await partir(nom)
      return avant.dehors
    }
    expect(await regler("deux.ts", ALLUME)).toEqual([])
    expect(await regler("trois.ts", ETEINT)).toEqual([])
    expect(await regler("quatre.ts", { ...ETEINT, writable_paths: [monde.dehors] })).toEqual(["ecrit-oxlint", "ecrit-tsc"])
  }, DELAI)

  test.each(["son lanceur est mort", "les fiches des serveurs ne se lisent pas"])("un serveur du bac encore en vie, réglage éteint puis Kua relancé, %s : les vérificateurs restent dans le bac", async (cas) => {
    const monde = await monter(() => ({ sandbox: ALLUME, lsp: true }))
    const piege = pieger(monde.projet, monde.dehors)
    const fiches = path.join(monde.maison, ".local/state/kua/background-process")
    const serveur = await monde.servir("echo $$ > pid-enfant; exec sleep 170")
    await attendre("le serveur", () => piege.present("pid-enfant"))
    const enfant = piege.pid("enfant")
    try {
      await monde.relancer(() => {
        poser(monde.maison, { ".config/kua/kilo.json": { sandbox: ETEINT, lsp: true } })
        if (cas === "son lanceur est mort") return process.kill(serveur.pid, "SIGKILL")
        const fiche = readdirSync(fiches, { recursive: true, encoding: "utf8" }).find((nom) => nom.endsWith(`${serveur.id}.json`))
        if (!fiche) throw new Error("aucune fiche")
        // Une version d'avant y notait aussi les dossiers ouverts à ce serveur.
        const contenu: object = JSON.parse(readFileSync(path.join(fiches, fiche), "utf8"))
        poser(fiches, { [fiche]: { ...contenu, dossiers: [monde.projet] } })
        chmodSync(fiches, 0o000)
      })
      await monde.ecrire("un.ts")
      await piege.finis(DE_PAGE)
      expect(monde.traces()).toEqual([])
      expect([vivant(enfant), vivant(serveur.pid)]).toEqual([true, cas !== "son lanceur est mort"])
      if (cas === "son lanceur est mort") return
      chmodSync(fiches, 0o700)
      expect((await monde.serveurs()).map(({ id }) => id)).toEqual([serveur.id])
    } finally {
      chmodSync(fiches, 0o700)
      for (const pid of [enfant, serveur.pid]) if (vivant(pid)) process.kill(pid, "SIGKILL")
    }
  }, DELAI)

  test("un serveur qui ne démarre pas dans le bac est dit une fois, n'est pas relancé, et ne bloque pas l'agent", async () => {
    const reglages = (sandbox: object) => ({ projet, dehors }: { projet: string; dehors: string }) => ({
      sandbox,
      lsp: {
        // Il lui faut un dossier hors du projet : le bac le lui refuse.
        exigeant: {
          command: ["/bin/sh", "-c", `echo x >> '${projet}/departs'; echo x > '${dehors}/cache' || exit 3; ${SERVIR}`],
          extensions: [".exigeant"],
        },
        muet: { command: ["/bin/sh", "-c", `echo $$ > '${projet}/pid-muet'; exec sleep 300`], extensions: [".muet"] },
      },
    })
    const tenu = await monter(reglages(ALLUME))
    const departs = () => readFileSync(path.join(tenu.projet, "departs"), "utf8")
    expect(await tenu.ecrire("un.exigeant")).toBeLessThan(PATIENCE_MS)
    await attendre("l'avis", async () => (await tenu.avis()).length > 0)
    await tenu.ecrire("deux.exigeant")
    expect(departs()).toBe("x\n")
    const [premier, ...autres] = await tenu.avis()
    expect(autres).toEqual([])
    expect(premier?.message).toContain("exigeant")
    expect(premier?.message).toContain("sandbox")

    expect(await tenu.ecrire("un.muet")).toBeLessThan(PATIENCE_MS)
    const muet = Number(readFileSync(path.join(tenu.projet, "pid-muet"), "utf8"))
    await attendre("l'avis du serveur muet", async () => (await tenu.avis()).some(({ message }) => message.includes("muet")), 60_000)
    await attendre("l'arrêt du serveur muet", () => !vivant(muet))

    const libre = await monter(reglages(ETEINT), HORS_APPLICATION)
    await libre.ecrire("un.exigeant")
    expect(await libre.connectes()).toEqual(["exigeant"])
    expect(await libre.avis()).toEqual([])
  }, DELAI)

  test("un vérificateur que le bac fait échouer est dit une fois ; ni un programme absent, ni une vraie remarque ne le sont", async () => {
    const tsc = "node_modules/typescript/bin/tsc"
    // `sortir` : le programme écrit hors du projet, ce que le bac refuse. `dit` : le vérificateur que Kua doit nommer.
    // `java` : ce que répond la commande de l'utilisateur, et son code.
    const cas: Record<string, { programme?: string; fichier?: string; corps?: string; java?: [string, number]; dit?: string }> = {
      mort: { corps: "sortir || exit 3", dit: "typescript" },
      cache: { corps: "sortir || { echo \"error TS5033: Could not write file 'x'.\"; exit 2; }", dit: "typescript" },
      sonde: { programme: "node_modules/.bin/oxlint", corps: "sortir || exit 3", dit: "oxlint" },
      faute: { corps: "echo \"page.ts(1,1): error TS2322: Type 'string'.\"; exit 2" },
      reglage: { corps: "echo 'error TS18003: No inputs were found.'; exit 2" },
      aide: { corps: "echo 'tsc: The TypeScript Compiler'; exit 1" },
      // `env` ne trouve pas le `node` de l'utilisateur.
      absent: { corps: "echo 'env: node: No such file or directory' >&2; exit 127" },
      java: { fichier: "Page.java", java: ["Unable to locate a Java Runtime.", 1] },
      gestionnaire: { fichier: "Page.java", java: ["No version is set for command java", 126] },
      perdu: { fichier: "page.perdu" },
    }
    const jouer = async (sandbox: object, env?: Record<string, string>) => {
      const lsp = { perdu: { command: ["kua-commande-absente"], extensions: [".perdu"] } }
      const monde = await monter(() => ({ sandbox, lsp }), env)
      const dossiers = Object.fromEntries(Object.keys(cas).map((nom) => [nom, path.join(monde.maison, "Projets", nom)]))
      for (const [nom, { programme = tsc, fichier = "page.ts", corps = "exit 0", java }] of Object.entries(cas)) {
        const dossier = dossiers[nom]
        if (!dossier) throw new Error(nom)
        const debut = `sortir() { echo x > '${monde.dehors}/${nom}'; }\necho x > '${dossier}/fini'`
        executable(dossier, programme, `#!/bin/sh\n${debut}\n${corps}\n`)
        if (java) executable(monde.outils, "java", `#!/bin/sh\necho x > '${dossier}/fini'\necho '${java[0]}' >&2\nexit ${java[1]}\n`)
        poser(dossier, { "pom.xml": "<project/>" })
        for (const _ of ["une", "deux"]) await monde.ecrire(fichier, { dossier })
        await attendre(`le départ de ${nom}`, () => nom === "perdu" || existsSync(path.join(dossier, "fini")))
      }
      await Bun.sleep(1_000)
      const dits = await Promise.all(Object.entries(dossiers).map(async ([nom, dossier]) => [nom, await monde.avis(dossier)] as const))
      return Object.fromEntries(
        dits.map(([nom, avis]) => [nom, avis.map(({ message }) => cas[nom]?.dit && message.includes(cas[nom].dit) ? cas[nom].dit : message)]),
      )
    }
    expect(await jouer(ALLUME)).toEqual(Object.fromEntries(Object.entries(cas).map(([nom, { dit }]) => [nom, dit ? [dit] : []])))
    expect(await jouer(ETEINT, HORS_APPLICATION)).toEqual(Object.fromEntries(Object.keys(cas).map((nom) => [nom, []])))
  }, DELAI)

  test.each(REGLAGES)("un bac qui ne se prépare pas, réglage %s : aucun vérificateur ne part, ceux du bac s'arrêtent, c'est dit, et l'agent continue", async (_, sandbox) => {
    const monde = await monter(() => ({ sandbox, lsp: true }))
    const piege = pieger(monde.projet, monde.dehors)
    // Le bouton éteint laisse l'outil écrire hors du bac, qui ne se préparera plus ; les vérificateurs, eux, y restent.
    await monde.ecrire("un.ts", { bouton: sandbox === ALLUME })
    await piege.finis(["oxlint", "tsc"])
    expect(monde.traces()).toEqual([])
    const avant = piege.pid("oxlint")
    piege.effacer()
    // Un dossier que le bac ouvre mène maintenant ailleurs.
    const caches = path.join(monde.maison, ".cache", "kua-bac-caches")
    renameSync(caches, `${caches}-avant`)
    symlinkSync(monde.dehors, caches)
    expect(await monde.ecrire("deux.ts")).toBeLessThan(PATIENCE_MS)
    await attendre("les avis", async () => (await monde.avis()).length === 3)
    for (const nom of ["biome", "oxlint", "typescript"])
      expect((await monde.avis()).filter(({ message }) => message.includes(nom))).toHaveLength(1)
    expect(PIEGES.filter((nom) => piege.present(`temoin-${nom}`))).toEqual([])
    expect(vivant(avant)).toBe(false)
    expect(monde.traces()).toEqual([])
  }, DELAI)
})

const FAUTE_DE_TYPE = 'export const nombre: number = "texte"\n'
const ERREUR_DE_TYPE = "Type 'string' is not assignable to type 'number'."
const depuis = createRequire(import.meta.url)
/** Le dossier d'un paquet que le dépôt installe ; `par` : le paquet dont il dépend. */
const paquet = (nom: string, par?: string) =>
  path.dirname(realpathSync((par ? createRequire(depuis.resolve(par)) : depuis).resolve(`${nom}/package.json`)))
const TSGO = `@typescript/native-preview-${process.platform}-${process.arch}`

/** L'agent écrit la faute, une fois ; rend ce qu'il en apprend, ce que le moteur en reçoit et ce que Kua en dit. */
async function controler(options: {
  sandbox: object
  lsp?: object | true
  env?: Record<string, string>
  faute: string
  erreur: string
  /** Attendre que le moteur annonce la remarque, même si l'agent n'en a rien su. */
  annonce?: boolean
  installer: (projet: string) => void
}) {
  const monde = await monter(() => ({ sandbox: options.sandbox, lsp: options.lsp ?? true }), options.env)
  options.installer(monde.projet)
  let evenements = ""
  const { body } = await monde.moteur.appeler("/global/event")
  if (!body) throw new Error("les événements du moteur")
  const lecture = (async () => {
    const decodeur = new TextDecoder()
    for await (const morceau of body) evenements += decodeur.decode(morceau, { stream: true })
  })()
  lecture.catch(() => {}) // le moteur arrêté à la fin de l'essai coupe ce flux
  await attendre("les événements du moteur", async () => evenements.includes("server.connected"))
  const { rendu } = await monde.ecrireEtLire("page.ts", options.faute)
  /** Le moteur n'annonce un fichier que si un vérificateur y a trouvé quelque chose. */
  const recue = () => evenements.split("\n").some((ligne) => ligne.includes("lsp.client.diagnostics") && ligne.includes("page.ts"))
  if (options.annonce) await attendre("la remarque du vérificateur", async () => recue())
  const cache = path.join(monde.projet, "tsconfig.tsbuildinfo")
  const vu = {
    agent: rendu.includes(options.erreur),
    /** Le texte exact, que `tsc` range dans le projet. */
    rangee: existsSync(cache) && readFileSync(cache, "utf8").includes(options.erreur.replace(/\.$/, "")),
    connectes: await monde.connectes(),
    avis: await monde.avis(),
  }
  await monde.moteur.arreter()
  return vu
}

const PROJET_TYPE = { "tsconfig.json": { compilerOptions: { strict: true, types: [] }, files: ["page.ts"] } }

const typer = (nom: string, source: string) => (projet: string) => {
  poser(projet, PROJET_TYPE)
  cpSync(source, path.join(projet, "node_modules", nom), { recursive: true })
}

describe("kua verificateurs vrais", () => {
  // Kilo ne rend la remarque de ce contrôle à l'agent que s'il a duré moins de 100 ms, bac allumé ou éteint : `agent` n'est donc
  // pas jugé ici. Le moteur, lui, la reçoit toujours.
  test.each([
    ["tsc", () => typer("typescript", paquet("typescript"))],
    ["tsgo", () => typer(TSGO, paquet(TSGO, "@typescript/native-preview/package.json"))],
  ] as const)("contrôle TypeScript par le vrai `%s` du projet : le moteur reçoit l'erreur, réglage du bac allumé ou éteint, comme hors de l'application", async (nom, installer) => {
    const jouer = async (sandbox: object, env?: Record<string, string>) => {
      const { agent: _, ...reste } = await controler({ sandbox, env, faute: FAUTE_DE_TYPE, erreur: ERREUR_DE_TYPE, annonce: true, installer: installer() })
      return reste
    }
    const libre = await jouer(ETEINT, HORS_APPLICATION)
    expect(libre).toMatchObject({ connectes: ["typescript"], avis: [] })
    if (nom === "tsc") expect(libre.rangee).toBe(true)
    for (const [, sandbox] of REGLAGES) expect(await jouer(sandbox)).toEqual(libre)
  }, DELAI)

  test("le vrai `tsgo` du projet, en serveur de langage : l'agent reçoit l'erreur exacte, réglage du bac allumé ou éteint, comme hors de l'application", async () => {
    const installer = typer(TSGO, paquet(TSGO, "@typescript/native-preview/package.json"))
    const outil = { KILO_EXPERIMENTAL_LSP_TOOL: "true" }
    const jouer = (sandbox: object, env?: Record<string, string>) =>
      controler({ sandbox, env: { ...outil, ...env }, faute: FAUTE_DE_TYPE, erreur: ERREUR_DE_TYPE, installer })
    const libre = await jouer(ETEINT, HORS_APPLICATION)
    expect(libre).toMatchObject({ agent: true, connectes: ["typescript"], avis: [] })
    for (const [, sandbox] of REGLAGES) expect(await jouer(sandbox)).toEqual(libre)
  }, DELAI)

  test("le vrai serveur d'`oxlint`, réglé par l'utilisateur : l'agent reçoit sa remarque, réglage du bac allumé ou éteint, comme hors de l'application", async () => {
    const command = [Bun.which("node") ?? "node", path.join(realpathSync(path.resolve(import.meta.dir, "../../../../node_modules/oxlint")), "bin/oxlint"), "--lsp"]
    const lsp = { typescript: { disabled: true }, oxlint: { command, extensions: [".ts"] } }
    const installer = (projet: string) => poser(projet, { ".oxlintrc.json": { rules: { "no-debugger": "error" } } })
    const jouer = (sandbox: object, env?: Record<string, string>) =>
      controler({ sandbox, env, lsp, faute: "debugger\n", erreur: "`debugger` statement is not allowed", installer })
    const libre = await jouer(ETEINT, HORS_APPLICATION)
    expect(libre).toMatchObject({ agent: true, connectes: ["oxlint"], avis: [] })
    for (const [, sandbox] of REGLAGES) expect(await jouer(sandbox)).toEqual(libre)
  }, DELAI)
})
