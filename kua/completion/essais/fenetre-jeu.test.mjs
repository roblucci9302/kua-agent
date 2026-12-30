// kua_change: fichier propre à Kua (mesure de la complétion). Le jeu figé des fenêtres (fenetre/jeu.jsonl) et son tirage. Coutures :
// lireJeu et trousDe (le jeu lu, puis raccourci), tirer (le tirage, sur des fichiers inventés), et les vraies fonctions du moteur :
// sansLesCles, preparer, nettoyer. Le tirage entier se rejoue sur l'histoire du dépôt, absente ici : node fenetre/tirer.mjs --verifier.
// Aucun réseau, aucune clé. Usage : node --test ./essais/fenetre-jeu.test.mjs, depuis kua/completion.
import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import { test } from "node:test"

import { TAILLES, lireJeu, trousDe } from "../fenetre/jeu.mjs"
import { CODE, coupesDeLaLigne, langueDe, lectureDe, marquer } from "../fenetre/lire-code.mjs"
import { estCheminDeSecrets, nettoyer, preparer, sansLesCles, zonesParLaForme } from "../fenetre/moteur.mjs"
import { estDUnEssai, tirer } from "../fenetre/tirer.mjs"

const { origine, trous: TROUS } = lireJeu()
const NOMS_DES_TAILLES = ["6000+2000", "3000+1000", "1500+500"]
const RIEN = () => []
const ids = (trous) => trous.map(({ id }) => id)

test("jeu : 200 trous, quatre par fichier au plus, une ligne n'y est qu'une fois", () => {
  assert.equal(TROUS.length, 200)
  assert.equal(new Set(ids(TROUS)).size, 200)
  const parFichier = Object.values(Object.groupBy(TROUS, ({ chemin }) => chemin))
  assert.deepEqual([parFichier.length, origine.fichiers], [origine.fichiers, parFichier.length])
  assert.ok(parFichier.length >= 50)
  assert.ok(parFichier.every((siens) => siens.length <= 4))
  // Le même fichier partout : une seule empreinte, et la même ligne ne sert pas deux fois.
  assert.ok(parFichier.every((siens) => new Set(siens.map(({ empreinte }) => empreinte)).size === 1))
  assert.equal(new Set(TROUS.map(({ chemin, position, reponse }) => `${chemin} ${position + reponse.length}`)).size, 200)
})

test("jeu : 6 000 signes avant et 2 000 après, rien de plus ; la réponse finit sa ligne", () => {
  const hors = TROUS.filter(({ debut, fin, position, reponse }) =>
    debut.length !== 6_000 || fin.length !== 2_000 || position < 6_000 || !/^\r?\n/.test(fin) || reponse !== reponse.trim() || reponse.includes("\n"))
  assert.deepEqual(ids(hors), [])
})

test("jeu : coupé entre deux mots d'une ligne de code, au moins 8 signes à trouver", () => {
  const hors = TROUS.filter(({ debut, reponse }) => {
    const avant = debut.split("\n").at(-1)
    return reponse.length < 8 || !/\w.*\s$/.test(avant) || !/\w/.test(reponse) || /^\s*(?:\/\/|\/?\*|#)/.test(avant)
  })
  assert.deepEqual(ids(hors), [])
})

test("jeu : des fichiers de Kua seulement, ni essais, ni textes, ni secrets", () => {
  // Kilo n'a aucun chemin qui porte ce nom : relevé au tirage, sur les deux commits de l'amont.
  const hors = TROUS.filter(({ chemin, langue }) =>
    !/kua/.test(chemin) || estDUnEssai(chemin) || /textes|vocabulaire|tutoiement|consignes/.test(chemin) || estCheminDeSecrets(chemin) || langue !== langueDe(chemin))
  assert.deepEqual(ids(hors), [])
  assert.ok(TROUS.every(({ empreinte }) => /^[0-9a-f]{64}$/.test(empreinte)))
  for (const commit of [origine.commit, origine.amont, origine.base]) assert.match(commit, /^[0-9a-f]{40}$/)
})

test("tailles : la fenêtre raccourcie est la partie la plus proche du curseur", () => {
  assert.deepEqual(Object.keys(TAILLES), NOMS_DES_TAILLES)
  for (const [taille, avant, apres] of [["6000+2000", 6_000, 2_000], ["3000+1000", 3_000, 1_000], ["1500+500", 1_500, 500]]) {
    const coupes = trousDe(taille)
    assert.deepEqual(ids(coupes), ids(TROUS))
    for (const [rang, { debut, fin }] of coupes.entries()) {
      assert.deepEqual([debut.length, fin.length], [avant, apres])
      assert.ok(TROUS[rang].debut.endsWith(debut) && TROUS[rang].fin.startsWith(fin))
    }
  }
  assert.throws(() => trousDe("6000"), /taille inconnue/)
  assert.throws(() => trousDe("constructor"), /taille inconnue/)
})

test("filtre de clés du moteur : le texte en sort intact aux trois tailles, et arrive entier dans la demande", () => {
  for (const taille of NOMS_DES_TAILLES)
    for (const { id, chemin, langue, debut, fin } of trousDe(taille)) {
      const montre = sansLesCles({ debut, fin }, RIEN)
      assert.ok(montre?.debut === debut && montre.fin === fin, `${id} changé par le filtre à ${taille}`)
      const { message, balise } = preparer({ chemin, langue, ...montre })
      assert.ok(message.endsWith(`\n\n${debut}${balise}${fin}`), `${id} changé par la demande à ${taille}`)
    }
})

test("filtre de clés du moteur : une clé ajoutée au texte est vue, sinon « intact » ne voudrait rien dire", () => {
  const cle = ["kq7Zt2Xw", "9LmP4sVb", "R3nY"].join("")
  for (const { debut, fin } of trousDe("1500+500").slice(0, 20)) {
    const montre = sansLesCles({ debut: `const apiKey = "${cle}"\n${debut}`, fin }, RIEN)
    assert.ok(montre && !montre.debut.includes(cle))
  }
})

test("jeu : aucune forme de clé, que le contrôle de la machine prendrait pour une fuite", () => {
  const texte = readFileSync(new URL("../fenetre/jeu.jsonl", import.meta.url), "utf8")
  assert.doesNotMatch(texte, /sk-ant-[A-Za-z0-9_-]{20,}|sk-or-v1-[0-9a-f]{20,}/)
})

test("nettoyage du moteur : la bonne et la mauvaise réponse en sortent intactes aux trois tailles", () => {
  for (const taille of NOMS_DES_TAILLES)
    for (const { id, langue, debut, fin, bonne, mauvaise } of trousDe(taille))
      for (const texte of [bonne, mauvaise]) assert.equal(nettoyer(texte, { langue, debut, fin, balise: "<<curseur-0>>" }), texte, `${id} à ${taille}`)
  assert.ok(trousDe("6000+2000").every(({ bonne, mauvaise }) => bonne !== mauvaise))
})

/** Un long fichier de code : assez de lignes avant et après, toutes différentes. */
const long = (nom, lignes = 400) => ({ chemin: `kua/${nom}.ts`, texte: Array.from({ length: lignes }, (_, rang) => `const valeur${rang} = calculer(${rang}, "${nom}")\n`).join("") })
const COMMENTE = (texte) => texte.replaceAll("const ", "// const ")

test("tirage : la même graine rend le même jeu, une autre en rend un autre, quel que soit l'ordre des fichiers", () => {
  const fichiers = ["a", "b", "c", "d", "e"].map((nom) => long(nom))
  const { trous } = tirer(fichiers, { graine: 7, nombre: 12 })
  assert.equal(trous.length, 12)
  assert.deepEqual(tirer([...fichiers].reverse(), { graine: 7, nombre: 12 }).trous, trous)
  assert.notDeepEqual(tirer(fichiers, { graine: 8, nombre: 12 }).trous, trous)
  for (const { chemin, position, debut, reponse, fin } of trous) {
    const { texte } = fichiers.find((un) => un.chemin === chemin)
    assert.equal(texte.slice(position - 6_000, position + reponse.length + 2_000), debut + reponse + fin)
  }
})

test("tirage : pas assez de fichiers, il rend ce qu'il y a, quatre par fichier, et le dit", () => {
  const { trous, comptes } = tirer([long("a"), long("b")], { graine: 7, nombre: 200 })
  assert.deepEqual([trous.length, comptes.admissibles], [8, 2])
})

test("tirage : fichier d'essais, de textes, avec une clé, trop court ou sans code : écarté, et compté sous sa raison", () => {
  const cle = ["kq7Zt2Xw", "9LmP4sVb", "R3nY"].join("")
  const { texte } = long("x")
  const { trous, comptes } = tirer(
    [
      long("bon"),
      { chemin: "kua/essais/a.ts", texte },
      { chemin: "kua/notes.md", texte },
      { chemin: "kua/phrases.ts", texte: texte.replaceAll(/calculer.*/g, '"une phrase assez longue pour peser bien plus que le peu de code qui la porte, et de loin"') },
      { chemin: "kua/cle.ts", texte: `const apiKey = "${cle}"\n${texte}` },
      { chemin: "kua/court.ts", texte: texte.slice(0, 7_900) },
      { chemin: "kua/commentaires.ts", texte: COMMENTE(texte) },
    ],
    { graine: 7, nombre: 200 },
  )
  assert.deepEqual([...new Set(trous.map(({ chemin }) => chemin))], ["kua/bon.ts"])
  assert.deepEqual(comptes, { lus: 7, pasDuCode: 1, essais: 1, courts: 1, textes: 1, cles: 1, sansPlace: 1, admissibles: 1 })
})

test("tirage : les dossiers d'essais et leurs données, dans les deux langues", () => {
  for (const chemin of ["a/test/b.ts", "a/essais/b.mjs", "a/fixtures/b.ts", "a/temoins/b.ts", "a/essais/solutions/b.ts", "a/b.test.ts", "a/b.spec.ts", "a/__tests__/b.ts"]) assert.ok(estDUnEssai(chemin), chemin)
  for (const chemin of ["kua/ecran/verifier-ecran.mjs", "kua/completion/juger.mjs", "a/testament.ts"]) assert.ok(!estDUnEssai(chemin), chemin)
})

/** Les coupes d'une ligne, montrées par « | » ; tout le texte est lu, la ligne est la première. */
const coupes = (ligne, chemin = "a.ts", suite = "") => {
  const texte = `${ligne}\n${suite}`
  return coupesDeLaLigne(texte, marquer(texte, lectureDe(chemin)), 0, ligne.length).map((place) => `${ligne.slice(0, place)}|${ligne.slice(place)}`)
}

test("coupe : après un mot et son blanc, dans du code, jamais dans une chaîne ni devant un commentaire", () => {
  assert.deepEqual(coupes('  const nom = lire("deux mots ici")'), ['  const |nom = lire("deux mots ici")', '  const nom |= lire("deux mots ici")', '  const nom = |lire("deux mots ici")'])
  assert.deepEqual(coupes("const court = 1"), ["const |court = 1"])
  for (const ligne of ["// const nom = lire(ici, encore)", "const nom = lire(ici) // la raison", "  /** const nom = lire(ici) */", "}).toEqual("]) assert.deepEqual(coupes(ligne), [], ligne)
  assert.deepEqual(coupes("nom = lire(ici)  # raison", "a.py"), [])
  assert.deepEqual(coupes("total = calculer(tout)", "a.py"), ["total |= calculer(tout)", "total = |calculer(tout)"])
  assert.deepEqual(coupes("echo \"deux mots de texte\"", "a.sh"), ['echo |"deux mots de texte"'])
})

test("lecture du code : gabarits, motifs et commentaires ne se prennent pas l'un pour l'autre", () => {
  const code = (texte, chemin = "a.ts") => [...marquer(texte, lectureDe(chemin))].map((marque, rang) => (marque === CODE ? texte[rang] : "·")).join("")
  assert.equal(code("a = `x ${b + `y${c}`} z` + d"), "a = ·····b + ····c}·}··· + d")
  assert.equal(code('a = /["\'`]/g; b = c / d / e'), "a = ········; b = c / d / e")
  assert.equal(code('a("//") // b'), "a(····) ····")
  assert.equal(code("a = '''x\n# y''' # z", "a.py"), "a = ··········· ···")
  assert.equal(code('a="$#" # b', "a.sh"), "a=···· ···")
})
