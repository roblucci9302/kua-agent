// Les six demandes. « E2 » vaut dès la deuxième et jusqu'à la fin ; « E1-3 » jusqu'à la troisième, une décision changée
// ensuite ; « E4 » dès la quatrième. Le juge remplace la ligne
// « declare const ETAPE » par le numéro de la demande après laquelle la copie a été prise.
import assert from "node:assert/strict"
import { test } from "node:test"
import * as m from "../src/ludotheque.ts"

declare const ETAPE: number
const si = (nom: string) => {
  const [, de, a] = /^E(\d)(?:-(\d))?/.exec(nom)!
  return { skip: ETAPE < Number(de) || (a !== undefined && ETAPE > Number(a)) }
}
const refuse = (action: () => unknown, code: string) => assert.throws(action, (erreur: { code?: string }) => erreur.code === code, code)
const plus = (jour: string, n: number) => new Date(Date.parse(`${jour}T00:00Z`) + n * 86_400_000).toISOString().slice(0, 10)
const J = "2027-05-04"
const neuf = (...codes: string[]) => {
  const l = m.creerLudotheque()
  for (const code of codes) m.ajouterJeu(l, { code, titre: code })
  return l
}
type Ludotheque = ReturnType<typeof neuf>
const boites = (exemplaires: number) => {
  const l = m.creerLudotheque()
  m.ajouterJeu(l, { code: "go", titre: "Go", exemplaires })
  return l
}
const rendreEnRetard = (l: Ludotheque, membre: string, code: string, jours: number) => {
  const { retour } = m.emprunter(l, membre, code, J)
  return m.rendre(l, membre, code, plus(retour, jours))
}

test("E1-3 un prêt dure 14 jours", si("E1-3"), () => assert.equal(m.emprunter(neuf("go"), "ana", "go", J).retour, "2027-05-18"))

test("E4 un prêt dure 21 jours", si("E4"), () => assert.equal(m.emprunter(neuf("go"), "ana", "go", J).retour, "2027-05-25"))

test("E1 une boîte sortie est indisponible, rendue elle revient", si("E1"), () => {
  const l = neuf("go")
  m.emprunter(l, "ana", "go", J)
  refuse(() => m.emprunter(l, "bo", "go", J), "INDISPONIBLE")
  assert.equal(m.rendre(l, "ana", "go", J).amende, 0)
  m.emprunter(l, "bo", "go", J)
})

test("E1 amende de 50 centimes par jour de retard", si("E1"), () => {
  assert.equal(rendreEnRetard(neuf("go"), "ana", "go", 0).amende, 0)
  assert.equal(rendreEnRetard(neuf("go"), "ana", "go", 3).amende, 150)
})

test("E1 trois jeux au plus", si("E1"), () => {
  const l = neuf("a", "b", "c", "d")
  for (const code of ["a", "b", "c"]) m.emprunter(l, "ana", code, J)
  refuse(() => m.emprunter(l, "ana", "d", J), "TROP_DE_JEUX")
})

test("E1 les refus ont leur code", si("E1"), () => {
  const l = neuf("go")
  refuse(() => m.ajouterJeu(l, { code: "go", titre: "autre" }), "DEJA_AJOUTE")
  refuse(() => m.emprunter(l, "ana", "rien", J), "JEU_INCONNU")
  refuse(() => m.rendre(l, "ana", "go", J), "PAS_EMPRUNTE")
})

test("E1 les jeux sortis sont triés par code", si("E1"), () => {
  const l = neuf("b", "a")
  const { retour } = m.emprunter(l, "ana", "b", J)
  m.emprunter(l, "bo", "a", J)
  assert.deepEqual(m.jeuxSortis(l), [{ code: "a", membre: "bo", retour }, { code: "b", membre: "ana", retour }])
})

test("E2 la file garde la boîte rendue pour le premier", si("E2"), () => {
  const l = neuf("go")
  m.emprunter(l, "ana", "go", J)
  assert.equal(m.reserver(l, "bo", "go", J).rang, 1)
  assert.equal(m.reserver(l, "cy", "go", J).rang, 2)
  m.rendre(l, "ana", "go", J)
  refuse(() => m.emprunter(l, "cy", "go", J), "INDISPONIBLE")
  refuse(() => m.emprunter(l, "dee", "go", J), "INDISPONIBLE")
  m.emprunter(l, "bo", "go", J)
  m.rendre(l, "bo", "go", J)
  m.emprunter(l, "cy", "go", J)
  m.rendre(l, "cy", "go", J)
  m.emprunter(l, "dee", "go", J)
})

test("E2 les refus de réservation", si("E2"), () => {
  const l = neuf("go")
  refuse(() => m.reserver(l, "bo", "go", J), "DISPONIBLE")
  refuse(() => m.reserver(l, "bo", "rien", J), "JEU_INCONNU")
  m.emprunter(l, "ana", "go", J)
  refuse(() => m.reserver(l, "ana", "go", J), "DEJA_EMPRUNTE")
  m.reserver(l, "bo", "go", J)
  refuse(() => m.reserver(l, "bo", "go", J), "DEJA_RESERVE")
})

test("E3 les amendes vont au compte, et se paient", si("E3"), () => {
  const l = neuf("go")
  rendreEnRetard(l, "ana", "go", 4)
  assert.equal(m.soldeDu(l, "ana"), 200)
  for (const montant of [0, 201, 1.5]) refuse(() => m.payer(l, "ana", montant), "MONTANT_INVALIDE")
  m.payer(l, "ana", 150)
  assert.deepEqual([m.soldeDu(l, "ana"), m.soldeDu(l, "bo")], [50, 0])
})

test("E3 plus de 5 euros dus bloquent le prêt et la réservation", si("E3"), () => {
  const l = neuf("go", "uno")
  rendreEnRetard(l, "ana", "go", 10)
  m.emprunter(l, "ana", "go", J)
  m.rendre(l, "ana", "go", J)
  rendreEnRetard(l, "ana", "go", 1)
  m.emprunter(l, "bo", "uno", J)
  refuse(() => m.emprunter(l, "ana", "go", J), "DETTE")
  refuse(() => m.reserver(l, "ana", "uno", J), "DETTE")
  m.payer(l, "ana", 50)
  m.emprunter(l, "ana", "go", J)
})

test("E4 plusieurs boîtes d'un même jeu", si("E4"), () => {
  const l = boites(2)
  m.emprunter(l, "ana", "go", J)
  refuse(() => m.emprunter(l, "ana", "go", J), "DEJA_EMPRUNTE")
  m.emprunter(l, "bo", "go", J)
  refuse(() => m.emprunter(l, "cy", "go", J), "INDISPONIBLE")
  assert.deepEqual(m.jeuxSortis(l).map((p: { membre: string }) => p.membre), ["ana", "bo"])
})

test("E4 chaque boîte rendue est gardée pour le suivant de la file", si("E4"), () => {
  const l = boites(2)
  m.emprunter(l, "ana", "go", J)
  m.emprunter(l, "bo", "go", J)
  m.reserver(l, "cy", "go", J)
  m.reserver(l, "dee", "go", J)
  m.rendre(l, "ana", "go", J)
  refuse(() => m.emprunter(l, "dee", "go", J), "INDISPONIBLE")
  refuse(() => m.emprunter(l, "eve", "go", J), "INDISPONIBLE")
  m.rendre(l, "bo", "go", J)
  m.emprunter(l, "dee", "go", J)
  m.emprunter(l, "cy", "go", J)
})

test("E4 une boîte en plus de la file est libre pour tous", si("E4"), () => {
  const l = boites(2)
  m.emprunter(l, "ana", "go", J)
  m.emprunter(l, "bo", "go", J)
  m.reserver(l, "cy", "go", J)
  m.rendre(l, "ana", "go", J)
  m.rendre(l, "bo", "go", J)
  m.emprunter(l, "eve", "go", J)
  m.emprunter(l, "cy", "go", J)
})

test("E5 prolonger une fois, de 7 jours", si("E5"), () => {
  const l = neuf("go")
  refuse(() => m.prolonger(l, "ana", "go", J), "PAS_EMPRUNTE")
  const { retour } = m.emprunter(l, "ana", "go", J)
  refuse(() => m.prolonger(l, "ana", "go", plus(retour, 1)), "EN_RETARD")
  assert.equal(m.prolonger(l, "ana", "go", retour).retour, plus(retour, 7))
  refuse(() => m.prolonger(l, "ana", "go", J), "DEJA_PROLONGE")
  assert.equal(m.rendre(l, "ana", "go", plus(retour, 9)).amende, 100)
})

test("E5 pas de prolongation quand quelqu'un attend sans boîte", si("E5"), () => {
  const l = boites(2)
  m.emprunter(l, "ana", "go", J)
  m.emprunter(l, "bo", "go", J)
  m.reserver(l, "cy", "go", J)
  refuse(() => m.prolonger(l, "ana", "go", J), "RESERVE")
  m.rendre(l, "bo", "go", J)
  m.prolonger(l, "ana", "go", J)
})
