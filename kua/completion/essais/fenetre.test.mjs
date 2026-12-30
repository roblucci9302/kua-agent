// kua_change: fichier propre à Kua (mesure de la complétion). Le banc des fenêtres. Coutures : juger (comparaison de texte), comparer (la
// règle, sur quatre passages inventés), creerFausseIA (sur un port de cette machine) et verifier (le compte rendu du faux).
// Aucune clé, aucun moteur ; rien n'exécute de code complété. Usage : node --test ./essais/fenetre.test.mjs, depuis kua/completion.
import assert from "node:assert/strict"
import { spawnSync } from "node:child_process"
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { test } from "node:test"
import { fileURLToPath } from "node:url"

import { creerFausseIA, sorteDe } from "../fausse-ia.mjs"
import { comparer } from "../fenetre/comparer.mjs"
import { TAILLES, choisirTrous, lireJeu, trousDe } from "../fenetre/jeu.mjs"
import { juger } from "../fenetre/juger.mjs"
import { reponsesDuFaux, verifier } from "../fenetre/verifier-faux.mjs"
import { empreinteDesTrous, lireTrous } from "../trous.mjs"

const NOMS = Object.keys(TAILLES)
const TROUS = trousDe("6000+2000")
const EMPREINTE = empreinteDesTrous(lireJeu().trous)

// --- Le juge --------------------------------------------------------------------------------------------------------

const trou = { id: "f-1", bonne: "lire(ici, encore)" }
const verdict = (texte, change = {}) => juger([{ id: "f-1", etat: "texte", texte, ...change }], [trou])[0].verdict

test("juge : la première ligne non vide est exactement la fin de la ligne, blancs de bord ignorés : juste", () => {
  for (const texte of ["lire(ici, encore)", "  lire(ici, encore)\t", "\n \n lire(ici, encore)\nautre(chose)", "lire(ici, encore)\r\nsuite"]) assert.equal(verdict(texte), "juste", JSON.stringify(texte))
})

test("juge : un signe de plus, de moins ou autre, la bonne ligne plus bas, ou rien : faux", () => {
  for (const texte of ["lire(ici, encore);", "lire(ici, encore", "lire(ici,encore)", "Lire(ici, encore)", "autre\nlire(ici, encore)", "", " \n\t"]) assert.equal(verdict(texte), "faux", JSON.stringify(texte))
})

test("juge : panne, réponse absente, double ou mal formée : pas pu vérifier, jamais faux", () => {
  assert.equal(verdict("", { etat: "panne" }), "pas-verifie")
  assert.equal(verdict(undefined), "pas-verifie")
  assert.equal(verdict("a", { id: "f-2" }), "pas-verifie")
  const une = { id: "f-1", etat: "texte", texte: trou.bonne }
  assert.deepEqual(juger([une, une], [trou]), [{ id: "f-1", verdict: "pas-verifie" }])
  assert.deepEqual(juger([null], [trou]), [{ id: "f-1", verdict: "pas-verifie" }])
})

// --- La règle -------------------------------------------------------------------------------------------------------

/** Un passage : ses premiers trous sont justes, les derniers en panne, les autres faux. */
function passage(taille, justes, { pannes = 0, run = `${taille}-${justes}`, ...change } = {}) {
  const demandes = TROUS.map(({ id, bonne }, rang) => {
    if (rang >= TROUS.length - pannes) return { id, etat: "panne", texte: "", nanodollars: null }
    return { id, etat: "texte", texte: rang < justes ? bonne : "non", nanodollars: 1_000 }
  })
  return { run, commit: "c", modele: "haiku", taille, genre: "vrai", moteur: "m", trous: EMPREINTE, comptesJustes: true, demandes, ...change }
}
const quatre = (a, b, moyenne, petite, change = {}) => [
  passage("6000+2000", a, { run: "1", ...change }), passage("6000+2000", b, { run: "2" }), passage("3000+1000", moyenne, { run: "3" }), passage("1500+500", petite, { run: "4" }),
]
const issue = (...justes) => {
  const { tranche, garde } = comparer(quatre(...justes))
  return tranche ? garde : "pas pu trancher"
}

test("règle : au plus quatre justes de moins que la moyenne des deux passages identiques", () => {
  assert.equal(issue(100, 100, 96, 90), "3000+1000")
  assert.equal(issue(100, 100, 95, 90), "6000+2000")
  // La moyenne est 100,5 : 97 en a 3,5 de moins, 96 en a 4,5.
  assert.equal(issue(100, 101, 97, 0), "3000+1000")
  assert.equal(issue(100, 101, 96, 0), "6000+2000")
  assert.equal(issue(100, 100, 96, 96), "1500+500")
  assert.equal(issue(100, 100, 120, 130), "1500+500")
})

test("règle : la plus petite n'est gardée que si la moyenne passe aussi", () => {
  assert.equal(issue(100, 100, 95, 100), "6000+2000")
})

test("règle : plus de huit justes d'écart entre les deux passages identiques, pas pu trancher", () => {
  assert.equal(issue(100, 108, 104, 104), "1500+500")
  assert.equal(issue(100, 109, 109, 109), "pas pu trancher")
  assert.equal(issue(109, 100, 109, 109), "pas pu trancher")
})

test("règle : moins de 190 trous jugés dans les quatre passages, pas de verdict", () => {
  assert.equal(comparer(quatre(100, 100, 100, 100, { pannes: 10 })).tranche, true)
  const { tranche, communs } = comparer(quatre(100, 100, 100, 100, { pannes: 11 }))
  assert.deepEqual([tranche, communs], [false, 189])
})

test("règle : seuls comptent les trous jugés partout", () => {
  // Les cinq premiers, justes ailleurs, sont en panne dans un seul passage : ils sortent des quatre comptes.
  const passages = quatre(100, 100, 98, 98)
  for (const une of passages[3].demandes.slice(0, 5)) Object.assign(une, { etat: "panne", texte: "" })
  const { communs, justes, garde } = comparer(passages)
  assert.deepEqual([communs, justes, garde], [195, { "6000+2000": [95, 95], "3000+1000": [93], "1500+500": [93] }, "1500+500"])
})

test("règle : l'ordre des quatre fichiers ne change rien", () => {
  const passages = quatre(100, 104, 98, 90)
  assert.deepEqual(comparer([...passages].reverse()).garde, comparer(passages).garde)
})

test("coût : le total de chaque passage, et combien de demandes le font", () => {
  const { couts } = comparer(quatre(100, 100, 100, 100, { pannes: 3 }))
  assert.deepEqual(couts.map(({ taille, nanodollars, connus }) => [taille, nanodollars, connus]), [
    ["6000+2000", 197_000, 197], ["6000+2000", 200_000, 200], ["3000+1000", 200_000, 200], ["1500+500", 200_000, 200],
  ])
})

test("comparateur : autre commit, autre jeu, autre moteur, autre IA, fausse IA, comptes faux, passage répété ou absent : refusé", () => {
  const refuse = (change, raison) => assert.throws(() => comparer(quatre(100, 100, 100, 100, change)), raison, JSON.stringify(change))
  refuse({ commit: "d" }, /commit/)
  refuse({ trous: "0".repeat(64) }, /jeu/)
  refuse({ moteur: "n" }, /moteur/)
  refuse({ modele: "luna" }, /haiku/)
  refuse({ genre: "faux" }, /vraie IA/)
  refuse({ genre: undefined }, /vraie IA/)
  refuse({ comptesJustes: false }, /comptes/)
  refuse({ run: "2" }, /même lancement/)
  refuse({ taille: "3000+1000" }, /passages/)
  refuse({ taille: "cinquante" }, /passages/)
  assert.throws(() => comparer(quatre(100, 100, 100, 100).slice(1)), /passages/)
  const sansCommit = quatre(100, 100, 100, 100).map((un) => ({ ...un, commit: undefined }))
  assert.throws(() => comparer(sansCommit), /commit/)
})

test("ligne de commande : 0 tranché, 1 pas pu trancher, 3 pas pu vérifier, et jamais le texte d'une IA", () => {
  const dossier = mkdtempSync(join(tmpdir(), "kua-fenetres-"))
  const lancer = (passages) => {
    const chemins = passages.map((un, rang) => {
      const chemin = join(dossier, `${rang}.json`)
      writeFileSync(chemin, typeof un === "string" ? un : JSON.stringify(un))
      return chemin
    })
    const { status, stdout, stderr } = spawnSync(process.execPath, [fileURLToPath(new URL("../fenetre/comparer.mjs", import.meta.url)), ...chemins], { encoding: "utf8" })
    assert.doesNotMatch(stdout + stderr, /RUSE/)
    return { status, stdout }
  }
  try {
    const ruse = quatre(100, 100, 100, 100)
    ruse[0].demandes[150].texte = "::error::RUSE"
    const bon = lancer(ruse)
    assert.deepEqual([bon.status, /VERDICT : garder 1500\+500/.test(bon.stdout)], [0, true])
    assert.match(lancer(quatre(100, 100, 90, 100)).stdout, /VERDICT : garder 6000\+2000/)
    const flou = lancer(quatre(100, 120, 100, 100))
    assert.deepEqual([flou.status, /VERDICT : pas pu trancher/.test(flou.stdout)], [1, true])
    assert.equal(lancer(quatre(100, 100, 100, 100, { commit: "d" })).status, 3)
    assert.equal(lancer(["::error::RUSE", ...ruse.slice(1)]).status, 3)
  } finally {
    rmSync(dossier, { recursive: true, force: true })
  }
})

// --- Le mode gratuit ------------------------------------------------------------------------------------------------

test("choix des trous : les cinquante, ou une taille ; le compte rendu dit laquelle", () => {
  assert.deepEqual(choisirTrous("cinquante"), { trous: lireTrous(), empreinte: empreinteDesTrous(), entete: {} })
  for (const taille of NOMS) assert.deepEqual(choisirTrous(taille), { trous: trousDe(taille), empreinte: EMPREINTE, entete: { taille } })
  assert.throws(() => choisirTrous("4000+1000"), /taille inconnue/)
  assert.throws(() => choisirTrous(undefined), /taille inconnue/)
})

/** Ce que la fausse IA qui attend `attendue` rend à ces trous, dans le format d'Anthropic. */
async function demander(attendue, trous) {
  const serveur = creerFausseIA(trousDe(attendue), { exacte: true })
  await new Promise((pret) => serveur.listen(0, "127.0.0.1", pret))
  try {
    const rendus = []
    for (const { chemin, langue, debut, fin } of trous) {
      const texte = `File: ${JSON.stringify(chemin)}\nLanguage: ${langue}\n\n${debut}<<curseur-0123456789abcdef>>${fin}`
      const corps = { model: "claude-haiku-5-5", max_tokens: 128, thinking: { type: "disabled" }, messages: [{ role: "user", content: [{ type: "text", text: texte }] }] }
      const reponse = await fetch(`http://127.0.0.1:${serveur.address().port}/messages`, { method: "POST", body: JSON.stringify(corps) })
      rendus.push(reponse.status === 200 ? (await reponse.json()).content[0].text : reponse.status)
    }
    return rendus
  } finally {
    serveur.closeAllConnections()
    serveur.close()
  }
}

test("fausse IA : à la fenêtre attendue, elle rend juste, faux, rien ou panne ; à toute autre, elle refuse", async () => {
  for (const attendue of NOMS)
    for (const recue of NOMS) {
      const trous = trousDe(recue).slice(0, 5)
      const attendu = attendue === recue ? [trous[0].bonne, trous[1].bonne, trous[2].mauvaise, "", 500] : [400, 400, 400, 400, 400]
      assert.deepEqual(await demander(attendue, trous), attendu, `${recue} chez celle qui attend ${attendue}`)
    }
})

test("fausse IA : un signe de plus ou de moins autour du curseur, elle refuse", async () => {
  const [un] = trousDe("1500+500")
  const [avant] = trousDe("3000+1000")
  for (const change of [
    { debut: avant.debut.slice(-1_501) }, { debut: un.debut.slice(1) }, { fin: avant.fin.slice(0, 501) }, { fin: un.fin.slice(0, -1) }, { debut: `${un.debut}<<curseur-0>>` },
  ])
    assert.deepEqual(await demander("1500+500", [{ ...un, ...change }]), [400], JSON.stringify(Object.keys(change)))
})

/** Le compte rendu exact du faux, comme le coureur puis le juge le rendraient. */
const rendre = (taille) => {
  const reponses = reponsesDuFaux(taille)
  return { reponses, verdicts: juger(reponses.demandes, trousDe(taille)) }
}

test("compte rendu du faux : exact aux trois tailles, il passe, et il porte les trois verdicts", () => {
  assert.deepEqual(verifier(rendre), [])
  const { verdicts } = rendre("3000+1000")
  const compte = (un) => verdicts.filter(({ verdict: sien }) => sien === un).length
  assert.deepEqual(["juste", "faux", "pas-verifie"].map(compte), [80, 80, 40])
  assert.equal(TROUS.filter((_, rang) => sorteDe(rang) === "panne").length, 40)
})

test("compte rendu du faux : une autre taille, une taille non reçue, un verdict changé ou une vraie IA annoncée : refusé", () => {
  const abime = (abimer) => verifier((taille) => {
    const copie = structuredClone(rendre(taille))
    if (taille === "1500+500") abimer(copie)
    return copie
  })
  const autre = rendre("3000+1000")
  for (const abimer of [
    (copie) => Object.assign(copie, autre),
    ({ reponses }) => (reponses.taille = "6000+2000"),
    ({ reponses }) => (reponses.genre = "vrai"),
    ({ reponses }) => (reponses.moteur = "?"),
    ({ verdicts }) => (verdicts[0].verdict = "faux"),
    // Ce que rend une fausse IA qui n'a pas reçu la taille attendue.
    ({ reponses, verdicts }) => {
      for (const une of reponses.demandes) Object.assign(une, { etat: "panne", texte: "", motif: "refus", statut: 502, fournisseur: 400 })
      for (const un of verdicts) un.verdict = "pas-verifie"
    },
  ])
    assert.notDeepEqual(abime(abimer), [], String(abimer))
})

test("juge, en ligne de commande : le compte rendu d'un autre jeu est refusé, et rien n'est écrit", () => {
  const dossier = mkdtempSync(join(tmpdir(), "kua-fenetres-"))
  const [entree, sortie] = ["reponses.json", "verdicts.json"].map((nom) => join(dossier, nom))
  const lancer = (contenu) => {
    writeFileSync(entree, contenu)
    rmSync(sortie, { force: true })
    return spawnSync(process.execPath, [fileURLToPath(new URL("../fenetre/juger.mjs", import.meta.url)), entree, sortie], { encoding: "utf8" })
  }
  try {
    const { reponses, verdicts } = rendre("1500+500")
    assert.equal(lancer(JSON.stringify(reponses)).status, 0)
    assert.deepEqual(JSON.parse(readFileSync(sortie, "utf8")), verdicts)
    for (const contenu of [JSON.stringify({ ...reponses, trous: "autre" }), JSON.stringify({ ...reponses, taille: "cinquante" }), "::error::RUSE"]) {
      const { status, stdout, stderr } = lancer(contenu)
      assert.equal(status, 3)
      assert.doesNotMatch(stdout + stderr, /RUSE/)
      assert.throws(() => readFileSync(sortie), /ENOENT/)
    }
  } finally {
    rmSync(dossier, { recursive: true, force: true })
  }
})
