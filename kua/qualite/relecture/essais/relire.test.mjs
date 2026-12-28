// Couture : le lancement entier (relire.mjs), avec une fausse relectrice. Aucun réseau, aucune dépense.
// Usage : node --test kua/qualite/relecture/essais/relire.test.mjs
import assert from "node:assert/strict"
import { spawnSync } from "node:child_process"
import { existsSync, readFileSync, readdirSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import { test } from "node:test"
import { fileURLToPath } from "node:url"

import { TACHES } from "../../../vrai-modele/taches.mjs"
import { choisirPartout, creerFaux, prefererLePlusDecoupe, repondreATout } from "../faux.mjs"
import { relire } from "../relire.mjs"
import { CLE_OPENROUTER, dossier } from "./outils.mjs"

const PROGRAMME = fileURLToPath(new URL("../relire.mjs", import.meta.url))

async function lancer(repondre, options = {}) {
  const { appeler, recus } = creerFaux(repondre)
  const sortie = join(dossier(), "relecture")
  const rendu = await relire({ nom: "gemini", plafond: "0.25", taches: "application", seances: "", sortie, lireCle: () => CLE_OPENROUTER, appeler, ...options })
  const lire = (nom) => readFileSync(join(sortie, nom), "utf8")
  return { ...rendu, recus, sortie, lire }
}
const preferer = (choisir) => (recu) => {
  const [a, b] = ["A", "B"].map((nom) => recu.fichiers.filter(({ projet }) => projet === nom).length)
  return choisirPartout(recu, choisir(a, b))
}
/** Le bien construit gagne les `gagnees` premières questions, perd les `perdues` suivantes ; le reste est égal. */
const departager = (gagnees, perdues) => (recu) => {
  const nombre = (nom) => recu.fichiers.filter(({ projet }) => projet === nom).length
  const [bon, mal] = nombre("A") > nombre("B") ? ["A", "B"] : ["B", "A"]
  let rang = 0
  return { texte: repondreATout(() => {
    const projet = rang < gagnees ? bon : mal
    const choix = rang < gagnees + perdues ? projet : "egal"
    rang += 1
    return { choix, projet, fichier: recu.fichiers.find((un) => un.projet === projet).fichier, ligne: 1, raison: "x" }
  }) }
}
/** Ce que le banc écrit d'une tâche menée à son terme. */
const mesures = (id, reste = {}) => {
  const { demandes } = TACHES.find((tache) => tache.id === id)
  return JSON.stringify({ id, fin: "repos", ...(demandes ? { etapes: demandes.map(() => ({ fin: "repos" })) } : {}), ...reste })
}
/** Les projets rendus par deux lancements, tels que le workflow les range. Des mesures à `null` sont absentes. */
const seances = (premiers, seconds) => dossier(Object.fromEntries([[1, premiers], [2, seconds]].flatMap(([rang, [auteur, fichiers]]) => {
  const finies = Object.fromEntries(Object.keys(fichiers).map((chemin) => chemin.split("/")[0]).map((id) => [`${id}/mesures.json`, mesures(id)]))
  return Object.entries({ ...finies, ...fichiers }).filter(([, contenu]) => contenu !== null).map(([chemin, contenu]) => [`${rang}/${auteur}/taches/${chemin}`, contenu])
})))
/** La première séance est entière ; la seconde a laissé ces mesures. Rend la raison de ne pas juger. */
async function raisonAvec(id, laissees) {
  const projet = { [`${id}/projet/src/a.ts`]: "x" }
  const { code, recus, lire } = await lancer(prefererLePlusDecoupe, { taches: id, seances: seances(["haiku", projet], ["glm", { ...projet, [`${id}/mesures.json`]: laissees }]) })
  const { paires: [paire] } = JSON.parse(lire("resultat.json"))
  assert.deepEqual([code, recus.length, paire.issue], [3, 0, "pas-juge"])
  assert.ok(lire("resume.md").includes(paire.raison))
  return paire.raison
}

test("témoins : le bien construit gagne dans les deux ordres, et le compte rendu ne porte pas la clé", async () => {
  const { code, recus, sortie, lire } = await lancer()
  assert.equal(code, 0)
  assert.equal(recus.length, 2)
  // Le cahier des charges part avec la demande, et rien ne dit lequel est mal construit.
  for (const { message } of recus) {
    assert.match(message, /Cahier des charges/)
    assert.doesNotMatch(message, /evolution|temoin|\bmal\b construit|package\.json/)
  }
  assert.deepEqual(readdirSync(sortie).sort(), ["passerelle.jsonl", "resultat.json", "resume.md"])
  const { paires: [paire], depenseDollars } = JSON.parse(lire("resultat.json"))
  assert.deepEqual([paire.issue, paire.gagnant, depenseDollars > 0], ["juge", 1, true])
  assert.ok(readdirSync(sortie).every((nom) => !lire(nom).includes(CLE_OPENROUTER)))
})

test("témoins : une relectrice qui préfère le mal construit, ou qui hésite, rend le lancement rouge", async () => {
  assert.equal((await lancer(preferer((a, b) => (a < b ? "A" : "B")))).code, 1)
  assert.equal((await lancer(preferer(() => "A"))).code, 1)
  assert.equal((await lancer(preferer(() => "egal"))).code, 1)
})

test("témoins : trois questions gagnées et aucune perdue dans chaque ordre, sinon rouge", async () => {
  for (const [gagnees, perdues, attendu] of [[3, 0, 0], [5, 0, 0], [2, 0, 1], [3, 1, 1], [4, 1, 1], [3, 2, 1]]) {
    const { code, resume } = await lancer(departager(gagnees, perdues))
    assert.equal(code, attendu, `${gagnees} gagnées, ${perdues} perdues`)
    assert.equal(/le bien construit gagne/.test(resume), attendu === 0, resume)
  }
  // Un seul ordre assez net ne suffit pas.
  let rang = 0
  assert.equal((await lancer((recu) => departager((rang += 1) === 1 ? 5 : 2, 0)(recu))).code, 1)
})

test("témoins : une réponse coupée n'est ni un succès ni un défaut", async () => {
  const { code, lire } = await lancer((recu) => ({ ...prefererLePlusDecoupe(recu), arret: "coupee" }))
  assert.equal(code, 3)
  assert.match(lire("resume.md"), /pas pu juger/)
})

test("fuite : une clé recopiée dans une réponse détruit les résultats", async () => {
  const bavarde = (recu) => {
    const { projet, fichier } = recu.fichiers[0]
    return { texte: repondreATout(() => ({ choix: projet, projet, fichier, ligne: 1, raison: recu.headers.authorization })) }
  }
  const { code, resume, sortie } = await lancer(bavarde)
  assert.equal(code, 1)
  assert.match(resume, /détruits/)
  assert.ok(!resume.includes(CLE_OPENROUTER) && !existsSync(sortie) && !existsSync(`${sortie}.brouillon`))
})

test("même famille : refusée avant de lire la clé, sans aucun appel", async () => {
  const { appeler, recus } = creerFaux()
  let lue = false
  const demande = { nom: "luna", plafond: "", taches: "suite", seances: seances(["luna", { "suite/projet/src/a.ts": "x" }], ["glm", { "suite/projet/src/a.ts": "y" }]), sortie: join(dossier(), "r"), appeler, lireCle: () => { lue = true; return CLE_OPENROUTER } }
  await assert.rejects(relire(demande), /même famille/)
  assert.deepEqual([lue, recus.length], [false, 0])
})

test("séances : une paire par tâche ; un projet absent n'est pas jugé, sans appel, et l'autre paire l'est", async () => {
  const deux = { "suite/projet/src/a.ts": "un", "suite/projet/tests/a.test.ts": "deux" }
  const { code, recus, lire } = await lancer(prefererLePlusDecoupe, {
    taches: "application,suite",
    seances: seances(["haiku", { ...deux, "application/projet/src/a.ts": "x" }], ["glm", { "suite/projet/src/a.ts": "un" }]),
  })
  const { paires } = JSON.parse(lire("resultat.json"))
  assert.deepEqual(paires.map(({ nom, issue }) => [nom, issue]), [["application", "pas-juge"], ["suite", "juge"]])
  assert.deepEqual([paires[1].auteurs, paires[1].gagnant], [["haiku", "glm"], 1])
  assert.deepEqual([code, recus.length], [3, 2])
})

test("séance coupée : son projet inachevé n'est pas jugé, et le compte rendu dit lequel et pourquoi", async () => {
  for (const [fin, attendu] of [["delai", /pas finie à temps/], ["erreur", /erreur/], ["question", /réponse/], ["panne", /panne/], ["autre", /inconnue/], [undefined, /inconnue/]]) {
    const raison = await raisonAvec("application", mesures("application", { fin, panne: "texte libre\n::error::du banc" }))
    assert.match(raison, /^projet 2 : séance coupée/, fin)
    assert.match(raison, attendu, fin)
    // Rien de ce que porte le compte rendu lu n'est recopié dans le journal.
    assert.doesNotMatch(raison, /texte libre|::/)
  }
  // L'écran peut s'arrêter sans montrer d'erreur quand le fournisseur ne sert plus.
  assert.match(await raisonAvec("application", mesures("application", { refusees: [{ code: "kua_fournisseur", statut: 402 }] })), /^projet 2 : séance coupée.*fournisseur/)
  // Une dernière réponse coupée laisse l'écran au repos. D'anciennes mesures ne disent pas si la coupure était la dernière.
  for (const reste of [{ finCoupee: true, arretsRares: ["length"] }, { arretsRares: ["max_tokens"] }]) assert.match(await raisonAvec("application", mesures("application", reste)), /^projet 2 : séance coupée.*réponse/)
  const { etapes } = JSON.parse(mesures("suite"))
  assert.match(await raisonAvec("suite", mesures("suite", { finCoupee: false, etapes: [{ ...etapes[0], finCoupee: true }, ...etapes.slice(1)] })), /^projet 2 : séance coupée.*réponse/)
})

test("séance reprise après une réponse coupée, puis finie : jugée", async () => {
  const projet = { "application/projet/src/a.ts": "x" }
  const reprise = mesures("application", { finCoupee: false, arretsRares: ["length"] })
  const { lire } = await lancer(prefererLePlusDecoupe, { taches: "application", seances: seances(["haiku", projet], ["glm", { ...projet, "application/mesures.json": reprise }]) })
  assert.notEqual(JSON.parse(lire("resultat.json")).paires[0].issue, "pas-juge")
})

test("séance coupée : des mesures absentes ou illisibles ne valent pas une séance finie", async () => {
  assert.match(await raisonAvec("application", null), /^projet 2 : mesures.*absentes/)
  for (const laissees of ["", "{", "null"]) assert.match(await raisonAvec("application", laissees), /^projet 2 : mesures.*illisibles/, laissees)
})

test("séance coupée : « suite » n'est finie que si chacune de ses demandes l'est", async () => {
  const { etapes } = JSON.parse(mesures("suite"))
  assert.ok(etapes.length > 1)
  for (const laissees of [etapes.slice(1), [...etapes.slice(1), { fin: "delai" }], [], undefined]) assert.match(await raisonAvec("suite", mesures("suite", { etapes: laissees })), /^projet 2 : séance coupée.*demandes/)
})

test("panne après les appels : ce n'est pas un refus, la dépense est dite et le chemin ne l'est pas", async () => {
  const fichier = join(dossier(), "pas-un-dossier")
  writeFileSync(fichier, "")
  const { code, resume, recus } = await lancer(prefererLePlusDecoupe, { sortie: join(fichier, "relecture") })
  assert.deepEqual([code, recus.length], [3, 2])
  assert.match(resume, /pas pu.*ENOTDIR.*\$/)
  assert.ok(!resume.includes(fichier) && !resume.includes(CLE_OPENROUTER))
})

test("programme : le faux joue les témoins sans clé ni réseau ; une clé laissée dans l'environnement est refusée", () => {
  const sortie = join(dossier(), "relecture")
  const jouer = (env) => spawnSync(process.execPath, [PROGRAMME, "faux", "", "application", "", sortie], { encoding: "utf8", input: "", env: { PATH: process.env.PATH, ...env } })
  const refusee = jouer({ CLE: CLE_OPENROUTER })
  assert.deepEqual([refusee.status, existsSync(sortie)], [2, false])
  assert.ok(!`${refusee.stdout}${refusee.stderr}`.includes(CLE_OPENROUTER))
  const { status, stdout, stderr } = jouer({})
  assert.equal(status, 0, stderr)
  assert.match(stdout, /le bien construit gagne/)
  assert.ok(existsSync(join(sortie, "resultat.json")))
})
