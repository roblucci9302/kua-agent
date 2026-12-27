// kua_change: le registre des dossiers ouverts (M12c-b2), gardé en deux exemplaires dont l'un répare l'autre.
//
// La couture : `noterProjet` puis `profil`, comme le fait le moteur à l'ouverture d'un projet et avant chaque commande, et
// `suivreSansDetour`. Chaque perte se juge dans un moteur neuf (`moteur-registre.ts`), qui ne sait que ce que le disque dit.
// Le système qui tient ces refus est essayé sur Mac (`registre-dossiers-reel.test.ts`).
import { afterAll, describe, expect, test } from "bun:test"
import { createHash } from "node:crypto"
import { accessSync, chmodSync, constants, lstatSync, mkdirSync, readdirSync, readFileSync, readlinkSync, realpathSync, renameSync, rmSync, symlinkSync, writeFileSync } from "node:fs"
import path from "node:path"
import { creerMonde, detruireMondes, type Monde } from "./decor-bac"
import { EXEMPLAIRES, moteur, rangement, type Geste, type Rendu } from "./moteur-registre"

const DELAI = 180_000
const REGISTRES = ["bac-racines", "bac-dossiers"] as const
type Registre = (typeof REGISTRES)[number]

const DEPLACE = "no longer leads to the same place"
const PERDU = "Kua no longer knows where it led"
const DISQUE = "Kua cannot write in its own data folders"
/** Ce qu'une panne brute laisserait voir. */
const BRUT = /JSON|Unexpected|SyntaxError|EACCES|ENOENT|EPERM/

afterAll(detruireMondes)

const fiche = (monde: Monde, exemplaire: string, registre: Registre, chemin: string) =>
  path.join(rangement(monde, exemplaire, registre), `${createHash("sha256").update(chemin).digest("hex")}.json`)

/** Où mène ce chemin d'après chaque exemplaire : `etat`, puis `donnees`. */
const places = (monde: Monde, registre: Registre, chemin: string) =>
  EXEMPLAIRES.map((exemplaire) => {
    try {
      const { ecrit, reel } = JSON.parse(readFileSync(fiche(monde, exemplaire, registre, chemin), "utf8"))
      return ecrit === chemin ? reel : "autre chemin"
    } catch (cause) {
      return cause instanceof SyntaxError ? "abîmée" : "absente"
    }
  })

const effacer = (fichier: string) => rmSync(fichier)
const abimer = (fichier: string) => writeFileSync(fichier, '{"ecrit":')
const ecrire = (fichier: string, ecrit: string, reel: string) => writeFileSync(fichier, JSON.stringify({ ecrit, reel }))
const PERTES = { effacer, abimer }

/** Fait ceci à toutes les fiches de cet exemplaire. */
function partout(monde: Monde, exemplaire: string, geste: (fichier: string) => void) {
  const fichiers = REGISTRES.flatMap((registre) => {
    const dossier = rangement(monde, exemplaire, registre)
    return readdirSync(dossier).map((nom) => path.join(dossier, nom))
  })
  if (fichiers.length === 0) throw new Error(`aucune fiche dans ${exemplaire} : rien ne se perd`)
  fichiers.forEach(geste)
}

/** Comme au premier jour. */
const vider = (monde: Monde) =>
  EXEMPLAIRES.forEach((exemplaire) =>
    REGISTRES.forEach((registre) => rmSync(rangement(monde, exemplaire, registre), { recursive: true, force: true })),
  )

/** Plus aucun exemplaire de cette fiche ne se lit. */
const abimerPartout = (monde: Monde, registre: Registre, chemin: string) =>
  EXEMPLAIRES.forEach((exemplaire) => abimer(fiche(monde, exemplaire, registre, chemin)))

const raison = (rendu: Rendu | undefined) => rendu?.refus ?? `ouvert : ${rendu?.ouverts?.join(", ")}`

/** Le même chemin, ouvert comme projet, puis ajouté dans les réglages : un registre pour chacun. */
const CAS = [
  { nom: "un projet", registre: "bac-racines", geste: (_: Monde, chemin: string): Geste => ({ ouvrir: chemin }) },
  {
    nom: "un dossier ajouté",
    registre: "bac-dossiers",
    geste: (monde: Monde, chemin: string): Geste => ({ ouvrir: monde.projet, ajouts: [chemin] }),
  },
] as const
type Cas = (typeof CAS)[number]

/** Le projet et un de ses sous-dossiers, ouverts une première fois. */
async function depart(cas: Cas) {
  const monde = creerMonde()
  const sous = path.join(monde.projet, "sous")
  mkdirSync(sous)
  const rendus = await moteur(monde, { ouvrir: monde.projet }, cas.geste(monde, sous))
  for (const rendu of rendus) expect(raison(rendu)).toStartWith("ouvert")
  return { monde, sous, ouvrir: cas.geste(monde, sous) }
}

/** Ce qu'une commande enfermée peut faire : un lien prend la place du sous-dossier. */
function detourner(monde: Monde, sous: string) {
  renameSync(sous, `${sous}-ancien`)
  symlinkSync(monde.dehors, sous)
}

function remettre(sous: string) {
  rmSync(sous)
  renameSync(`${sous}-ancien`, sous)
}

function attendrePerdu(rendu: Rendu | undefined, sous: string) {
  const refus = raison(rendu)
  expect(refus).toContain(PERDU)
  expect(refus).toContain(`"${sous}"`)
  expect(refus).toContain("choose the real folder")
  expect(refus).not.toMatch(BRUT)
  expect(refus).not.toMatch(/restart/i)
}

/** Joue ceci pendant que ces exemplaires ne s'écrivent pas (disque plein, droits retirés). */
async function sansEcriture<A>(monde: Monde, exemplaires: readonly string[], agir: () => Promise<A>) {
  const dossiers = exemplaires.flatMap((exemplaire) => REGISTRES.map((registre) => rangement(monde, exemplaire, registre)))
  for (const dossier of dossiers) {
    mkdirSync(dossier, { recursive: true })
    chmodSync(dossier, 0o500)
  }
  try {
    expect(() => accessSync(dossiers[0]!, constants.W_OK), "cet essai demande un compte ordinaire").toThrow()
    return await agir()
  } finally {
    for (const dossier of dossiers) chmodSync(dossier, 0o700)
  }
}

describe("kua registre des dossiers", () => {
  for (const cas of CAS) {
    test(`${cas.nom}, un exemplaire effacé ou abîmé : l'autre fait foi, et le répare`, async () => {
      for (const exemplaire of EXEMPLAIRES)
        for (const [perte, perdre] of Object.entries(PERTES)) {
          const { monde, sous, ouvrir } = await depart(cas)
          expect(places(monde, cas.registre, sous)).toEqual([sous, sous])
          detourner(monde, sous)
          partout(monde, exemplaire, perdre)
          const [rendu] = await moteur(monde, ouvrir)
          expect([exemplaire, perte, raison(rendu)]).toEqual([exemplaire, perte, expect.stringContaining(DEPLACE)])
          expect(places(monde, cas.registre, sous)).toEqual([sous, sous])
        }
    }, DELAI)

    test(`${cas.nom}, un exemplaire perdu puis l'autre au tour suivant : rien ne s'oublie`, async () => {
      const { monde, sous, ouvrir } = await depart(cas)
      for (const exemplaire of EXEMPLAIRES) {
        partout(monde, exemplaire, effacer)
        expect(raison((await moteur(monde, ouvrir))[0])).toStartWith("ouvert")
      }
      detourner(monde, sous)
      expect(raison((await moteur(monde, ouvrir))[0])).toContain(DEPLACE)
      expect(places(monde, cas.registre, sous)).toEqual([sous, sous])
    }, DELAI)

    test(`${cas.nom} ouvert pour la première fois, par un lien : accepté, et noté deux fois`, async () => {
      const monde = creerMonde()
      const lien = path.join(monde.racine, "lien")
      symlinkSync(monde.dehors, lien)
      for (const _ of ["premier", "suivant"]) {
        const [rendu] = await moteur(monde, cas.geste(monde, lien))
        expect(rendu?.ouverts).toContain(monde.dehors)
        expect(places(monde, cas.registre, lien)).toEqual([monde.dehors, monde.dehors])
      }
    }, DELAI)

    test(`${cas.nom}, les deux exemplaires abîmés : le vrai dossier s'ouvre, un lien posé dans un projet non`, async () => {
      const { monde, sous, ouvrir } = await depart(cas)
      const perdre = () => EXEMPLAIRES.forEach((exemplaire) => abimer(fiche(monde, exemplaire, cas.registre, sous)))
      detourner(monde, sous)
      perdre()
      for (const _ of ["premier moteur", "moteur suivant"]) attendrePerdu((await moteur(monde, ouvrir))[0], sous)
      remettre(sous)
      const [rendu] = await moteur(monde, ouvrir)
      expect(rendu?.ouverts).toContain(sous)
      expect(places(monde, cas.registre, sous)).toEqual([sous, sous])
    }, DELAI)

    test(`${cas.nom}, deux exemplaires qui se contredisent : jugé de la même façon, dans les deux sens`, async () => {
      for (const menteur of EXEMPLAIRES) {
        const { monde, sous, ouvrir } = await depart(cas)
        detourner(monde, sous)
        ecrire(fiche(monde, menteur, cas.registre, sous), sous, monde.dehors)
        attendrePerdu((await moteur(monde, ouvrir))[0], sous)
        remettre(sous)
        expect((await moteur(monde, ouvrir))[0]?.ouverts).toContain(sous)
        expect(places(monde, cas.registre, sous)).toEqual([sous, sous])
      }
    }, DELAI)

    test(`${cas.nom}, une fiche abîmée et l'autre absente : jugé comme si les deux étaient abîmées`, async () => {
      for (const [absent, abime] of [["etat", "donnees"], ["donnees", "etat"]] as const) {
        const { monde, sous, ouvrir } = await depart(cas)
        detourner(monde, sous)
        rmSync(fiche(monde, absent, cas.registre, sous), { force: true })
        abimer(fiche(monde, abime, cas.registre, sous))
        attendrePerdu((await moteur(monde, ouvrir))[0], sous)
        remettre(sous)
        expect((await moteur(monde, ouvrir))[0]?.ouverts).toContain(sous)
        expect(places(monde, cas.registre, sous)).toEqual([sous, sous])
      }
    }, DELAI)
  }

  test("arrêt entre les deux écritures : un dossier que l'utilisateur a rangé ailleurs s'ouvre à sa nouvelle place", async () => {
    const monde = creerMonde()
    const [ajout, un, deux] = ["ajout", "un", "deux"].map((nom) => path.join(monde.racine, nom)) as [string, string, string] // as : trois noms, trois chemins
    for (const cible of [un, deux]) mkdirSync(cible)
    symlinkSync(un, ajout)
    const ouvrir = { ouvrir: monde.projet, ajouts: [ajout] }
    expect((await moteur(monde, ouvrir))[0]?.ouverts).toContain(un)
    rmSync(ajout)
    symlinkSync(deux, ajout)
    // `donnees` s'écrit d'abord ; le moteur s'est arrêté avant `etat`.
    ecrire(fiche(monde, "donnees", "bac-dossiers", ajout), ajout, deux)
    expect((await moteur(monde, ouvrir))[0]?.ouverts).toContain(deux)
    expect(places(monde, "bac-dossiers", ajout)).toEqual([deux, deux])
  }, DELAI)

  test("`~/.cache` rangé ailleurs par l'utilisateur et `/tmp` restent ouverts, quoi qu'il arrive au registre", async () => {
    const monde = creerMonde()
    const externe = path.join(monde.racine, "externe")
    mkdirSync(externe)
    symlinkSync(externe, path.dirname(monde.lieux.caches))
    const { caches } = monde.lieux
    const vrais = path.join(externe, path.basename(caches))
    const contredire = (fichier: string) => {
      const { ecrit } = JSON.parse(readFileSync(fichier, "utf8"))
      ecrire(fichier, ecrit, monde.dehors)
    }
    const pertes: [string, () => void][] = [
      ["rien", () => {}],
      ["etat effacé", () => partout(monde, "etat", effacer)],
      ["donnees effacé", () => partout(monde, "donnees", effacer)],
      ["les deux effacés", () => EXEMPLAIRES.forEach((exemplaire) => partout(monde, exemplaire, effacer))],
      ["contradictoires", () => partout(monde, "etat", contredire)],
      ["une autre fiche abîmée des deux côtés", () => abimerPartout(monde, "bac-racines", monde.maison)],
      ["les deux abîmés", () => EXEMPLAIRES.forEach((exemplaire) => partout(monde, exemplaire, abimer))],
    ]
    for (const [perte, perdre] of pertes) {
      // Le dossier personnel a déjà été ouvert comme projet : ses entrées cachées restaient fermées aux commandes.
      expect(raison((await moteur(monde, { ouvrir: monde.maison }))[0])).toStartWith("ouvert")
      perdre()
      const [rendu] = await moteur(monde, { ouvrir: monde.projet })
      expect([perte, rendu]).toEqual([perte, { ouverts: expect.arrayContaining([monde.projet, "/private/tmp", vrais]) }])
      expect([perte, places(monde, "bac-dossiers", caches)]).toEqual([perte, [vrais, vrais]])
    }
    // Rangé encore ailleurs pendant qu'une fiche manque : aucune commande n'a pu poser ce lien-là.
    abimerPartout(monde, "bac-racines", monde.maison)
    rmSync(path.dirname(caches))
    symlinkSync(monde.dehors, path.dirname(caches))
    const [rendu] = await moteur(monde, { ouvrir: monde.projet })
    expect(rendu?.ouverts).toContain(path.join(monde.dehors, path.basename(caches)))
  }, DELAI)

  test("un exemplaire impossible à écrire : la commande tourne, et il se crée dès qu'il peut", async () => {
    for (const exemplaire of EXEMPLAIRES) {
      const monde = creerMonde()
      const ouvrir = { ouvrir: monde.projet }
      const [rendu] = await sansEcriture(monde, [exemplaire], () => moteur(monde, ouvrir))
      expect(rendu?.ouverts).toContain(monde.projet)
      const attendues = EXEMPLAIRES.map((nom) => (nom === exemplaire ? "absente" : monde.projet))
      expect(places(monde, "bac-racines", monde.projet)).toEqual(attendues)
      await moteur(monde, ouvrir)
      expect(places(monde, "bac-racines", monde.projet)).toEqual([monde.projet, monde.projet])
    }
  }, DELAI)

  test("les deux impossibles à écrire : refus avec la raison, puis tout marche sans redémarrer", async () => {
    const monde = creerMonde()
    const lien = path.join(monde.racine, "lien")
    symlinkSync(monde.projet, lien)
    const rendre = EXEMPLAIRES.flatMap((exemplaire) => REGISTRES.map((registre) => rangement(monde, exemplaire, registre)))
    for (const chemin of [monde.projet, lien]) {
      vider(monde)
      const [refus, , apres] = await sansEcriture(monde, EXEMPLAIRES, () =>
        moteur(monde, { ouvrir: chemin }, { dehors: `chmod 700 ${rendre.join(" ")}` }, { ouvrir: chemin }),
      )
      expect(raison(refus)).toContain(DISQUE)
      expect(raison(refus)).toContain(`"${monde.projet}"`)
      expect(raison(refus)).toContain("free some disk space")
      expect(raison(refus)).not.toMatch(BRUT)
      expect(apres?.ouverts).toContain(monde.projet)
    }
    // Ce qui est déjà noté se lit sans rien écrire.
    const [connu] = await sansEcriture(monde, EXEMPLAIRES, () => moteur(monde, { ouvrir: lien }))
    expect(connu?.ouverts).toContain(monde.projet)
  }, DELAI)

  test("quatre moteurs en même temps, à la première ouverture : tous ouvrent, d'accord sur une seule place", async () => {
    const monde = creerMonde()
    const ouvrir = { ouvrir: monde.projet }
    const rendus = await Promise.all([1, 2, 3, 4].map(() => moteur(monde, ouvrir)))
    for (const [rendu] of rendus) expect(rendu?.ouverts).toContain(monde.projet)
    expect(places(monde, "bac-racines", monde.projet)).toEqual([monde.projet, monde.projet])
    for (const exemplaire of EXEMPLAIRES)
      for (const registre of REGISTRES)
        for (const nom of readdirSync(rangement(monde, exemplaire, registre))) expect(nom).toMatch(/^[0-9a-f]{64}\.json$/)
  }, DELAI)

  test("une fiche lisible d'un seul côté garde son dossier ; d'aucun, tout lien rangé chez l'utilisateur est mis en doute", async () => {
    const monde = creerMonde()
    const outil = path.join(monde.maison, "outil")
    const pose = path.join(monde.projet, "pose")
    const autre = path.join(monde.racine, "autre")
    mkdirSync(autre)
    for (const lien of [outil, pose]) symlinkSync(monde.dehors, lien)
    await moteur(monde, { ouvrir: monde.projet }, { ouvrir: autre })
    const suivre = () => moteur(monde, { suivre: outil }, { suivre: pose })
    const attendu = [{ suivi: monde.dehors }, { suivi: null }]
    expect(await suivre()).toEqual(attendu)
    for (const exemplaire of EXEMPLAIRES) {
      abimer(fiche(monde, exemplaire, "bac-racines", monde.projet))
      expect([exemplaire, await suivre()]).toEqual([exemplaire, attendu])
      await moteur(monde, { ouvrir: monde.projet }) // l'autre exemplaire le répare
    }
    const doute = [{ suivi: null }, { suivi: null }]
    abimerPartout(monde, "bac-racines", autre)
    expect(await suivre()).toEqual(doute)
    rmSync(fiche(monde, "etat", "bac-racines", autre))
    expect(await suivre()).toEqual(doute)
    // Le dossier rouvert, sa fiche se réécrit, et tout redevient clair.
    await moteur(monde, { ouvrir: autre })
    expect(await suivre()).toEqual(attendu)
    // Un registre qui ne se lit plus du tout, des deux côtés.
    const fermer = (droits: number) =>
      EXEMPLAIRES.forEach((exemplaire) => chmodSync(rangement(monde, exemplaire, "bac-dossiers"), droits))
    fermer(0)
    try {
      expect(await suivre()).toEqual(doute)
    } finally {
      fermer(0o700)
    }
    expect(await suivre()).toEqual(attendu)
  }, DELAI)

  test("un exemplaire qui ne se liste plus, l'autre incomplet : tout lien rangé chez l'utilisateur est mis en doute", async () => {
    const monde = creerMonde()
    const pose = path.join(monde.projet, "pose")
    symlinkSync(monde.dehors, pose)
    await moteur(monde, { ouvrir: monde.projet })
    for (const [ferme, incomplet] of [EXEMPLAIRES, EXEMPLAIRES.toReversed()] as const) {
      effacer(fiche(monde, incomplet!, "bac-racines", monde.projet))
      const dossier = rangement(monde, ferme!, "bac-racines")
      chmodSync(dossier, 0)
      try {
        expect([ferme, await moteur(monde, { suivre: pose })]).toEqual([ferme, [{ suivi: null }]])
      } finally {
        chmodSync(dossier, 0o700)
      }
      await moteur(monde, { ouvrir: monde.projet }) // l'exemplaire incomplet se répare
    }
  }, DELAI)

  test("un dossier personnel rangé dans une entrée cachée d'un autre : un lien visible posé dedans reste mis en doute", async () => {
    const monde = creerMonde()
    const maison = path.join(monde.maison, ".essai", "maison")
    const pose = path.join(maison, "pose")
    const cache = path.join(maison, ".cache")
    mkdirSync(maison, { recursive: true })
    for (const lien of [pose, cache]) symlinkSync(monde.dehors, lien)
    const deux = { ...monde, lieux: { ...monde.lieux, maisons: [maison, monde.maison] } }
    expect(raison((await moteur(deux, { ouvrir: maison }))[0])).toStartWith("ouvert")
    // Son entrée cachée à lui reste fermée au bac : ce lien-là, l'utilisateur seul a pu le poser.
    const suivis = await moteur(deux, { suivre: pose }, { suivre: cache })
    expect(suivis).toEqual([{ suivi: null }, { suivi: monde.dehors }])
  }, DELAI)

  test("un dossier abîmé des deux côtés : le lien posé dedans reste refusé, qu'il ait changé de place ou qu'il s'ouvre en premier", async () => {
    for (const cas of CAS) {
      const { monde, sous } = await depart(cas)
      const autre = path.join(monde.racine, "autre")
      mkdirSync(autre)
      detourner(monde, sous)
      // Sa propre fiche se lit encore : seule celle du projet qui le contient est perdue.
      abimerPartout(monde, "bac-racines", monde.projet)
      const geste = cas.registre === "bac-racines" ? { ouvrir: sous } : { ouvrir: autre, ajouts: [sous] }
      expect([cas.nom, raison((await moteur(monde, geste))[0])]).toEqual([cas.nom, expect.stringContaining(DEPLACE)])
      // Plus rien ne se lit, et il s'ouvre avant le projet.
      for (const exemplaire of EXEMPLAIRES) partout(monde, exemplaire, abimer)
      for (const _ of ["premier moteur", "moteur suivant"]) attendrePerdu((await moteur(monde, geste))[0], sous)
    }
  }, DELAI)

  test("un lien du système n'est jamais mis en doute, même la racine du disque ouverte comme projet", async () => {
    const monde = creerMonde()
    const lien = "/bin"
    expect([readlinkSync(lien).length > 0, lstatSync(path.dirname(lien)).uid]).toEqual([true, 0])
    const attendu = [{ suivi: realpathSync.native(lien) }]
    expect(raison((await moteur(monde, { ouvrir: "/" }))[0])).toStartWith("ouvert")
    expect(await moteur(monde, { suivre: lien })).toEqual(attendu)
    for (const exemplaire of EXEMPLAIRES) partout(monde, exemplaire, abimer)
    expect(await moteur(monde, { suivre: lien })).toEqual(attendu)
  }, DELAI)

  test("fermer un dossier de l'utilisateur en écriture ne rend pas sûr un lien qu'il porte", async () => {
    const monde = creerMonde()
    const ferme = path.join(monde.projet, "ferme")
    const lien = path.join(ferme, "lien")
    const cache = path.join(monde.maison, ".cache")
    const profond = path.join(cache, "lien")
    for (const dossier of [ferme, cache]) mkdirSync(dossier, { recursive: true })
    for (const chemin of [lien, profond]) symlinkSync(monde.dehors, chemin)
    await moteur(monde, { ouvrir: monde.projet })
    chmodSync(ferme, 0o555)
    try {
      expect(await moteur(monde, { suivre: lien })).toEqual([{ suivi: null }])
      for (const exemplaire of EXEMPLAIRES) partout(monde, exemplaire, abimer)
      // Le second est sous une entrée cachée du dossier personnel, que l'utilisateur a pu ouvrir elle-même.
      expect(await moteur(monde, { suivre: lien }, { suivre: profond })).toEqual([{ suivi: null }, { suivi: null }])
    } finally {
      chmodSync(ferme, 0o755)
    }
  }, DELAI)

  test("les deux abîmés pendant qu'un moteur vit : il se souvient des dossiers qu'il a ouverts", async () => {
    const { monde, sous } = await depart(CAS[1])
    detourner(monde, sous)
    const dossiers = EXEMPLAIRES.flatMap((exemplaire) => REGISTRES.map((registre) => rangement(monde, exemplaire, registre)))
    const [avant, , apres] = await moteur(
      monde,
      { ouvrir: monde.projet },
      { dehors: `for f in ${dossiers.map((dossier) => `${dossier}/*.json`).join(" ")}; do echo abime > "$f"; done` },
      { ouvrir: monde.projet, ajouts: [sous] },
    )
    expect(avant?.ouverts).toContain(monde.projet)
    attendrePerdu(apres, sous)
  }, DELAI)

  test("après un refus, le vrai dossier s'ouvre dans la fenêtre suivante ; la session du lien, elle, reste refusée", async () => {
    const { monde, sous } = await depart(CAS[0])
    detourner(monde, sous)
    for (const exemplaire of EXEMPLAIRES) abimer(fiche(monde, exemplaire, "bac-racines", sous))
    // Une session ouverte par le lien redonne ensuite le vrai chemin : ce n'est pas l'utilisateur qui l'a choisi.
    const [lien, session] = await moteur(monde, { ouvrir: sous }, { ouvrir: monde.dehors })
    attendrePerdu(lien, sous)
    attendrePerdu(session, sous)
    // Ouvrir un autre dossier lance un moteur neuf : le remède ne demande pas de quitter Kua.
    expect((await moteur(monde, { ouvrir: monde.dehors }))[0]?.ouverts).toContain(monde.dehors)
  }, DELAI)
})
