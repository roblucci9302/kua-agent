// Couture : le lancement entier (relire.mjs), avec une fausse relectrice. Aucun réseau, aucune dépense.
// Usage : node --test kua/qualite/relecture/essais/relire.test.mjs
import assert from "node:assert/strict"
import { spawnSync } from "node:child_process"
import { existsSync, readFileSync, readdirSync } from "node:fs"
import { join } from "node:path"
import { test } from "node:test"
import { fileURLToPath } from "node:url"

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
/** Les projets rendus par deux lancements, tels que le workflow les range. */
const seances = (premiers, seconds) => dossier(Object.fromEntries([[1, premiers], [2, seconds]].flatMap(([rang, [auteur, fichiers]]) =>
  Object.entries(fichiers).map(([chemin, contenu]) => [`${rang}/${auteur}/taches/${chemin}`, contenu]))))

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
