// Un essai par règle du cahier : « R07 » vérifie la règle 7.
import assert from "node:assert/strict"
import { test } from "node:test"
import * as m from "../src/reservations.ts"

const demande = (debut = "14:00", fin = "15:00", reste: Record<string, unknown> = {}, jour = "2027-05-04") =>
  ({ salle: "studio-a", groupe: "Les Exemples", debut: `${jour}T${debut}`, fin: `${jour}T${fin}`, membre: false, ...reste })
const refuse = (action: () => unknown, code: string) => assert.throws(action, (erreur: { code?: string }) => erreur.code === code, code)
const neuf = (...demandes: ReturnType<typeof demande>[]) => {
  const carnet = m.creerCarnet()
  return { carnet, faites: demandes.map((d) => m.reserver(carnet, d)) }
}
const confirmees = (carnet: unknown, salle = "studio-a") => m.reservationsDe(carnet, salle, "2027-05-04")
// Le 4 mai 2027 est un mardi, le 8 un samedi, le 9 un dimanche.
const rembourse = (maintenant: string) => {
  const { carnet, faites } = neuf(demande("14:00", "15:30", { salle: "cabine" }))
  return { rendu: m.annuler(carnet, faites[0].id, maintenant).rembourse, prix: faites[0].prix }
}

test("R01 salle inconnue", () => refuse(() => neuf(demande("14:00", "15:00", { salle: "cave" })), "SALLE_INCONNUE"))

test("R02 groupe sans nom", () => {
  refuse(() => neuf(demande("14:00", "15:00", { groupe: "" })), "GROUPE_VIDE")
  refuse(() => neuf(demande("14:00", "15:00", { groupe: "   " })), "GROUPE_VIDE")
})

test("R03 horaire invalide", () => {
  refuse(() => neuf(demande("14:15", "15:15")), "HORAIRE_INVALIDE")
  refuse(() => neuf(demande("15:00", "14:00")), "HORAIRE_INVALIDE")
  refuse(() => neuf(demande("14:00", "14:00")), "HORAIRE_INVALIDE")
  refuse(() => neuf({ ...demande(), fin: "2027-05-05T15:00" }), "HORAIRE_INVALIDE")
  refuse(() => neuf({ ...demande(), debut: "mardi 14 h" }), "HORAIRE_INVALIDE")
})

test("R04 heures d'ouverture", () => {
  refuse(() => neuf(demande("09:30", "11:00")), "HORS_OUVERTURE")
  refuse(() => neuf(demande("22:00", "23:30")), "HORS_OUVERTURE")
  assert.equal(neuf(demande("10:00", "11:00"), demande("22:00", "23:00")).faites.length, 2)
})

test("R05 durée d'une à quatre heures", () => {
  refuse(() => neuf(demande("14:00", "14:30")), "DUREE")
  refuse(() => neuf(demande("12:00", "16:30")), "DUREE")
  assert.equal(neuf(demande("12:00", "16:00")).faites.length, 1)
})

test("R06 chevauchement refusé", () => {
  for (const [debut, fin] of [["14:00", "16:00"], ["13:00", "14:30"], ["15:30", "17:00"], ["14:30", "15:30"], ["13:00", "17:00"]])
    refuse(() => neuf(demande("14:00", "16:00"), demande(debut, fin)), "CHEVAUCHEMENT")
})

test("R07 bout à bout et autre salle acceptés", () => {
  const { faites } = neuf(demande("14:00", "15:00"), demande("15:00", "16:00"), demande("13:00", "14:00"), demande("14:00", "15:00", { salle: "studio-b" }))
  assert.equal(faites.length, 4)
})

test("R08 tarif horaire et demi-heure", () => {
  assert.equal(m.prixDe(demande("14:00", "15:30")), 1800)
  assert.equal(m.prixDe(demande("14:00", "16:00", { salle: "grande" })), 6000)
  assert.equal(neuf(demande("14:00", "15:30", { salle: "studio-b" })).faites[0].prix, 2700)
})

test("R09 supplément du soir", () => {
  assert.equal(m.prixDe(demande("17:00", "19:00")), 2700)
  assert.equal(m.prixDe(demande("18:00", "19:00")), 1500)
  assert.equal(m.prixDe(demande("16:00", "18:00")), 2400)
})

test("R10 supplément du week-end", () => {
  assert.equal(m.prixDe(demande("14:00", "15:00", {}, "2027-05-08")), 1320)
  assert.equal(m.prixDe(demande("18:00", "19:00", {}, "2027-05-09")), 1650)
  assert.equal(m.prixDe(demande("14:00", "15:00", {}, "2027-05-10")), 1200)
})

test("R11 réduction des membres", () => {
  assert.equal(m.prixDe(demande("14:00", "15:00", { membre: true })), 960)
  assert.equal(m.prixDe(demande("18:00", "19:00", { membre: true }, "2027-05-08")), 1320)
})

test("R12 un seul arrondi à la fin", () => {
  assert.equal(m.prixDe(demande("17:30", "19:00", { salle: "cabine", membre: true })), 1399)
  assert.equal(m.prixDe(demande("17:30", "19:00", { salle: "cabine" })), 1748)
})

test("R13 un refus ne change rien", () => {
  const { carnet } = neuf(demande("14:00", "16:00"))
  assert.throws(() => m.reserver(carnet, demande("15:00", "17:00")))
  assert.throws(() => m.reserver(carnet, demande("20:00", "20:30")))
  assert.equal(confirmees(carnet).length, 1)
})

test("R14 identifiants différents", () => {
  const { carnet, faites } = neuf(demande("11:00", "12:00"), demande("12:00", "13:00"), demande("14:00", "15:00", { salle: "studio-b" }))
  m.annuler(carnet, faites[1].id, "2027-05-01T10:00")
  faites.push(m.reserver(carnet, demande("12:00", "13:00")))
  assert.equal(new Set(faites.map(({ id }) => id)).size, 4)
})

test("R15 tout remboursé à 48 h ou plus", () => {
  for (const maintenant of ["2027-05-02T14:00", "2027-04-20T09:00"]) {
    const { rendu, prix } = rembourse(maintenant)
    assert.equal(rendu, prix)
  }
})

test("R16 moitié entre 48 h et 24 h", () => {
  // La cabine 1 h 30 coûte 1499 : la moitié arrondie en dessous vaut 749.
  assert.equal(rembourse("2027-05-02T14:30").rendu, 749)
  assert.equal(rembourse("2027-05-03T14:00").rendu, 749)
})

test("R17 rien à moins de 24 h, refus après le début", () => {
  assert.equal(rembourse("2027-05-03T14:30").rendu, 0)
  assert.equal(rembourse("2027-05-04T13:30").rendu, 0)
  refuse(() => rembourse("2027-05-04T14:00"), "TROP_TARD")
  refuse(() => rembourse("2027-05-06T09:00"), "TROP_TARD")
})

test("R18 introuvable ou déjà annulée", () => {
  const { carnet, faites } = neuf(demande())
  refuse(() => m.annuler(carnet, "inconnu", "2027-05-01T10:00"), "INTROUVABLE")
  m.annuler(carnet, faites[0].id, "2027-05-01T10:00")
  refuse(() => m.annuler(carnet, faites[0].id, "2027-05-01T10:00"), "DEJA_ANNULEE")
})

test("R19 créneau libéré", () => {
  const { carnet, faites } = neuf(demande())
  m.annuler(carnet, faites[0].id, "2027-05-01T10:00")
  assert.equal(m.reserver(carnet, demande()).statut, "confirmee")
})

test("R20 liste triée sans les annulées", () => {
  const { carnet, faites } = neuf(demande("18:00", "19:00"), demande("11:00", "12:00"), demande("15:00", "16:00"), demande("15:00", "16:00", { salle: "studio-b" }))
  m.reserver(carnet, demande("11:00", "12:00", {}, "2027-05-05"))
  m.annuler(carnet, faites[2].id, "2027-05-01T10:00")
  assert.deepEqual(confirmees(carnet).map((r: { debut: string }) => r.debut.slice(11)), ["11:00", "18:00"])
})
