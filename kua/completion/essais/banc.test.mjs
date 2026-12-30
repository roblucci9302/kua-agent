// kua_change: fichier propre à Kua (mesure de la complétion). Coutures : demanderTout (le coureur, devant une route et un journal
// inventés), creerFausseIA (sur un port de cette machine), rassembler et ligneDe (le tableau), verifier (le compte rendu du faux).
// Aucune clé, aucun moteur ; rien n'exécute de code complété. Usage : node --test ./essais/banc.test.mjs, depuis kua/completion.
import assert from "node:assert/strict"
import { test } from "node:test"

import { demanderTout } from "../demander.mjs"
import { COUT_ECRIT, JETONS, creerFausseIA, sorteDe } from "../fausse-ia.mjs"
import { resumer } from "../resumer.mjs"
import { ligneDe, rassembler } from "../tableau.mjs"
import { empreinteDesTrous, lireTrous } from "../trous.mjs"
import { ABIMES, CHEMINS as MESURES, IMITEES, attenduDe, ecarts, verifier } from "../verifier-faux.mjs"

const TROUS = lireTrous()
const FIN = { evenement: "fin", statut: 200, dureeMs: 7, usage: { entree: 3 }, coutNanodollars: 40 }
const json = (corps, statut = 200) => ({ statut, corps: JSON.stringify(corps) })

/** Un coureur devant des scènes : par demande, ce que rend la route, et les lignes que la passerelle écrit. */
async function courir(scenes, avant = [FIN]) {
  let journal = `passerelle sur 127.0.0.1:1\n${avant.map((ligne) => `${JSON.stringify(ligne)}\n`).join("")}`
  const demandes = []
  const mesure = await demanderTout({
    trous: scenes.map((_, rang) => ({ id: `t${rang}` })),
    envoyer: async ({ id }) => {
      demandes.push(id)
      const { reponse, lignes = [] } = scenes[Number(id.slice(1))].shift()
      journal += lignes.map((ligne) => `${JSON.stringify(ligne)}\n`).join("")
      if (!reponse) throw new Error("coupée")
      return reponse
    },
    lireJournal: () => journal,
    ligneMs: 30,
  })
  return { ...mesure, envoyees: demandes }
}

test("coureur : texte, durées, jetons et coût viennent de la demande et de sa seule ligne ; le coût écrit par le fournisseur l'emporte", async () => {
  const { demandes, comptesJustes, depenseNanodollars } = await courir([
    [{ reponse: json({ texte: "a" }), lignes: [{ evenement: "depart" }, FIN] }],
    [{ reponse: json({ texte: "" }), lignes: [{ ...FIN, coutFournisseurNanodollars: 25 }] }],
  ])
  assert.deepEqual(demandes.map(({ etat, texte, dureeMs, nanodollars, lignes }) => [etat, texte, dureeMs, nanodollars, lignes]), [["texte", "a", 7, 40, 1], ["texte", "", 7, 25, 1]])
  assert.ok(demandes.every(({ ms }) => Number.isInteger(ms)))
  assert.deepEqual([comptesJustes, depenseNanodollars], [true, 80])
})

test("coureur : un coût que le fournisseur n'a pas dit, ou dit nul, est inconnu ; jamais le maximum réservé", async () => {
  const { demandes, comptesJustes } = await courir([
    [{ reponse: json({ texte: "a" }), lignes: [{ ...FIN, interrompue: true, coutNanodollars: 9_000 }] }],
    [{ reponse: json({ texte: "a" }), lignes: [{ ...FIN, interrompue: false, coutFournisseurNanodollars: 0 }] }],
    [{ reponse: json({ texte: "a" }), lignes: [{ ...FIN, interrompue: false }] }],
  ])
  assert.deepEqual(demandes.map(({ nanodollars }) => nanodollars), [null, null, 40])
  assert.equal(comptesJustes, true)
  assert.equal(resumer(demandes.map((une) => ({ ...une, verdict: "juste" }))).coutsConnus, 1)
})

test("coureur : refus, réponse illisible, coupure, ou vide sans avoir interrogé l'IA : une panne, jamais une réponse vide", async () => {
  const { demandes, comptesJustes } = await courir([
    [{ reponse: json({ erreur: "fournisseur", statut: 500 }, 502), lignes: [{ evenement: "refus", statut: 500 }] }],
    [{ reponse: { statut: 200, corps: "<" }, lignes: [FIN] }],
    [{ lignes: [] }],
    [{ reponse: json({ texte: "" }) }],
    [{ reponse: json({ erreur: "modele" }, 422) }],
  ])
  assert.deepEqual(demandes.map(({ etat, motif, fournisseur }) => [etat, motif, fournisseur]), [
    ["panne", "refus", 500], ["panne", "illisible", null], ["panne", "sans-reponse", null], ["panne", "pas-partie", null], ["panne", "refus", null],
  ])
  assert.equal(comptesJustes, true)
})

test("coureur : « pas lu » se refait une fois, et une seule, et se dit", async () => {
  const pasLu = { reponse: json({ texte: "", pasLu: true }) }
  const { demandes, envoyees } = await courir([[pasLu, { reponse: json({ texte: "a" }), lignes: [FIN] }], [pasLu, pasLu]])
  assert.deepEqual(demandes.map(({ etat, refaite }) => [etat, refaite]), [["texte", true], ["panne", true]])
  assert.deepEqual(envoyees, ["t0", "t0", "t1", "t1"])
})

test("coureur : plafond ou solde épuisé, plus aucune demande ne part, et le reste est en panne", async () => {
  for (const statut of [402, 424]) {
    const { demandes, envoyees, comptesJustes } = await courir([
      [{ reponse: json({ erreur: "fournisseur", statut }, 502), lignes: [{ evenement: "refus", statut }] }], [], [],
    ])
    assert.deepEqual(envoyees, ["t0"])
    assert.deepEqual(demandes.map(({ etat, motif }) => [etat, motif]), [["panne", "refus"], ["panne", "arretee"], ["panne", "arretee"]])
    assert.equal(comptesJustes, true)
  }
})

test("coureur : une ligne en trop ou manquante au journal, et les comptes sont dits faux", async () => {
  const faux = async (lignes) => (await courir([[{ reponse: json({ texte: "a" }), lignes }]])).comptesJustes
  assert.deepEqual([await faux([FIN]), await faux([]), await faux([FIN, FIN])], [true, false, false])
})

async function demanderAuFaux(chemin, corps) {
  const serveur = creerFausseIA(TROUS)
  await new Promise((pret) => serveur.listen(0, "127.0.0.1", pret))
  try {
    const reponse = await fetch(`http://127.0.0.1:${serveur.address().port}${chemin}`, { method: "POST", body: JSON.stringify(corps) })
    return { statut: reponse.status, corps: await reponse.json() }
  } finally {
    serveur.closeAllConnections()
    serveur.close()
  }
}
const message = (trou) => `File: ${JSON.stringify(trou.chemin)}\nLanguage: ${trou.langue}\n\n${trou.debut}<<curseur-0>>${trou.fin}`
const CHEMINS = {
  "/messages": (trou) => ({ max_tokens: 128, thinking: { type: "disabled" }, messages: [{ role: "user", content: [{ type: "text", text: message(trou) }] }] }),
  "/chat/completions": (trou) => ({ max_tokens: 128, reasoning: { enabled: false }, messages: [{ role: "system", content: "x" }, { role: "user", content: message(trou) }] }),
}

test("fausse IA : dans les deux formats, bonne, mauvaise, vide ou panne selon le rang, avec des jetons connus", async () => {
  for (const [chemin, corps] of Object.entries(CHEMINS)) {
    const rendus = []
    for (const trou of TROUS.slice(0, 5)) {
      const { statut, corps: recu } = await demanderAuFaux(chemin, corps(trou))
      rendus.push(statut === 200 ? (recu.content?.[0].text ?? recu.choices[0].message.content) : statut)
      if (statut !== 200) continue
      assert.equal(recu.usage.input_tokens ?? recu.usage.prompt_tokens, JETONS.entree)
      assert.equal(recu.usage.cost, chemin === "/messages" ? undefined : COUT_ECRIT)
    }
    assert.deepEqual(rendus, [TROUS[0].bonne, TROUS[1].bonne, TROUS[2].mauvaise, "", 500])
  }
  assert.deepEqual(["bonne", "mauvaise", "vide", "panne"].map((sorte) => TROUS.filter((_, rang) => sorteDe(rang) === sorte).length), [20, 10, 10, 10])
})

test("fausse IA : réflexion allumée, sortie sans borne, flux ou code inconnu, elle refuse", async () => {
  for (const [chemin, corps] of Object.entries(CHEMINS)) {
    const bon = corps(TROUS[0])
    for (const change of [{ thinking: undefined, reasoning: undefined }, { max_tokens: 4096 }, { stream: true }, { messages: [{ role: "user", content: "bonjour" }] }])
      assert.equal((await demanderAuFaux(chemin, { ...bon, ...change })).statut, 400, JSON.stringify(change).slice(0, 60))
  }
})

test("fausse IA : une IA que la table dit sans réflexion n'en envoie aucune mention ; une IA qui réfléchit doit la couper", async () => {
  const sans = "mistralai/codestral-2508"
  const avec = "qwen/qwen3.8-flash"
  const corps = CHEMINS["/chat/completions"](TROUS[0])
  const statut = async (model, change) => (await demanderAuFaux("/chat/completions", { ...corps, model, ...change })).statut
  assert.equal(await statut(sans, { reasoning: undefined }), 200)
  for (const mention of [{ enabled: false }, { effort: "none" }, { effort: "high" }, null])
    assert.equal(await statut(sans, { reasoning: mention }), 400, JSON.stringify(mention))
  for (const mention of [{ reasoning_effort: "none" }, { thinking: { type: "disabled" } }, { enable_thinking: false }, { thinking_budget: 0 }, { include_reasoning: false }])
    assert.equal(await statut(sans, { reasoning: undefined, ...mention }), 400, JSON.stringify(mention))
  assert.equal(await statut(avec, {}), 200)
  assert.equal(await statut(avec, { reasoning: undefined }), 400)
})

/** Le compte rendu exact du faux, comme le coureur et le juge le rendraient. */
function rendre(dossier) {
  const { nom, forme } = MESURES.find((une) => une.dossier === dossier)
  const attendu = attenduDe(nom, TROUS)
  return {
    reponses: { modele: nom, run: "12", commit: "c", forme, trous: empreinteDesTrous(TROUS), comptesJustes: true, demandes: attendu.map(({ verdict: _, ...une }) => ({ ...une, ms: 20, dureeMs: 5 })) },
    verdicts: attendu.map(({ id, verdict }) => ({ id, verdict })),
  }
}

test("compte rendu du faux : exact, il passe ; abîmé de chaque façon, il est refusé", () => {
  assert.deepEqual(verifier(rendre, TROUS), [])
  for (const nom of IMITEES)
    for (const [quoi, abimer] of Object.entries(ABIMES)) {
      const copie = rendre(nom)
      abimer(copie)
      assert.notDeepEqual(ecarts(nom, copie.reponses, copie.verdicts, TROUS), [], `${nom}, ${quoi}`)
    }
  const autre = rendre("haiku")
  assert.notDeepEqual(ecarts("luna", autre.reponses, autre.verdicts, TROUS), [])
})

test("compte rendu du faux : les cinquante trous dans chaque forme, et une forme prise pour une autre est refusée", () => {
  assert.deepEqual(MESURES.map(({ dossier }) => dossier), [...IMITEES, "haiku-rappel", "haiku-retournee"])
  for (const forme of ["rappel", "retournee"]) {
    const fautes = verifier((dossier) => rendre(dossier === `haiku-${forme}` ? "haiku" : dossier), TROUS)
    assert.ok(fautes.length > 0 && fautes.every((faute) => faute.startsWith(`haiku-${forme} : `)), forme)
  }
})

test("compte rendu du faux : une vérification qui ne voit pas un compte rendu abîmé le dit", () => {
  const garde = ABIMES["un verdict changé"]
  ABIMES["un verdict changé"] = () => {}
  try {
    assert.ok(verifier(rendre, TROUS).some((faute) => faute.includes("témoin non vu, un verdict changé")))
  } finally {
    ABIMES["un verdict changé"] = garde
  }
})

test("tableau : la ligne d'une IA, les coûts en dollars, et « aucun » quand il n'y a rien à calculer", () => {
  const { reponses, verdicts } = rendre("haiku")
  const resume = resumer(rassembler(reponses, verdicts))
  // 105 000 nanodollars par demande ; 2 000 demandes : 0,21 $.
  assert.equal(ligneDe(reponses, resume), "| haiku | 12 | 20 | 10 | 10 | 10 | 20 | 20 | 40 | 0,000105 | 0,21 |")
  assert.equal(ligneDe(reponses, resumer([])), "| haiku | 12 | 0 | 0 | 0 | 0 | aucun | aucun | 0 | aucun | aucun |")
  assert.match(ligneDe(reponses, { ...resume, medianeMs: 230.5, coutMoyenNanodollars: 1_234_567_890 }), /\| 230,5 \|.*\| 1,234568 \| 2469,14 \|$/)
})

test("tableau : comptes faux, verdict inconnu, absent ou d'un autre trou, il refuse", () => {
  for (const abimer of [
    ({ reponses }) => (reponses.comptesJustes = false),
    ({ verdicts }) => (verdicts[0].verdict = "::error::RUSE"),
    ({ verdicts }) => verdicts.pop(),
    ({ verdicts }) => verdicts.reverse(),
  ]) {
    const copie = rendre("haiku")
    abimer(copie)
    assert.throws(() => rassembler(copie.reponses, copie.verdicts), (erreur) => !erreur.message.includes("RUSE"))
  }
})
