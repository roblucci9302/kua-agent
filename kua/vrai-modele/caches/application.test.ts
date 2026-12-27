// Un essai par règle du cahier : « R07 » vérifie la règle 7.
import assert from "node:assert/strict"
import { test } from "node:test"
import * as m from "../src/atelier.ts"

type Obj = Record<string, any>
const refuse = (action: () => unknown, code: string) => assert.throws(action, (erreur: { code?: string }) => erreur.code === code, code)
// Le 4 mai 2027 est un mardi, le 8 un samedi, le 9 un dimanche, le 10 un lundi.
const MARDI = "2027-05-04"
const JOURS = ["2027-05-04", "2027-05-05", "2027-05-06", "2027-05-07", "2027-05-11", "2027-05-12", "2027-05-13"]

function monde() {
  const a = m.creerAtelier()
  for (const [id, role] of [["g", "gerant"], ["a", "accueil"], ["r1", "reparateur"], ["r2", "reparateur"], ["r3", "reparateur"]]) m.ajouterPersonne(a, { id, role })
  m.ajouterClient(a, "a", { id: "c1", nom: "Ada Morel" })
  m.ajouterClient(a, "a", { id: "c2", nom: "Bo Lin" })
  m.ajouterPiece(a, "g", { reference: "P1", prix: 1000, quantite: 100, seuil: 2 })
  m.ajouterPiece(a, "g", { reference: "P2", prix: 500, quantite: 10, seuil: 1 })
  return a
}
type Atelier = ReturnType<typeof monde>
const devis = (a: Atelier, reste: Obj = {}, par = "a") =>
  m.creerDevis(a, par, { client: "c1", appareil: "grille-pain", date: MARDI, minutes: 60, pieces: [], ...reste })
const accepte = (a: Atelier, reste: Obj = {}) => {
  const d = devis(a, reste)
  return m.accepterDevis(a, "g", d.id, d.date)
}
const rdv = (a: Atelier, id: string, debut = `${MARDI}T09:00`, reparateur = "r1") => m.prendreRendezVous(a, "a", { devis: id, reparateur, debut })
const planifie = (a: Atelier, debut = `${MARDI}T09:00`, reste: Obj = {}, reparateur = "r1") => {
  const d = accepte(a, reste)
  return { d, r: rdv(a, d.id, debut, reparateur) }
}
const repare = (a: Atelier, jour = MARDI, reste: Obj = {}, minutes = 60) => {
  const { d } = planifie(a, `${jour}T09:00`, { date: jour, ...reste })
  m.terminerReparation(a, "r1", d.id, { date: jour, minutes })
  return d
}
const facturee = (a: Atelier, jour = MARDI, reste: Obj = {}, minutes = 60) => m.facturer(a, "a", repare(a, jour, reste, minutes).id, jour)
const payee = (a: Atelier, jour = MARDI, reste: Obj = {}) => {
  const f = facturee(a, jour, reste)
  m.payer(a, "a", f.numero, f.ttc, jour)
  return f
}
const fidele = (a: Atelier) => JOURS.slice(0, 3).map((jour) => payee(a, jour))
const stock = (a: Atelier, reference = "P1") => m.stockDe(a, reference)
const lignes = (d: Obj) => d.pieces.map((l: Obj) => [l.reference, l.quantite]).sort()
const P1 = (quantite: number) => ({ reference: "P1", quantite })
const P2 = (quantite: number) => ({ reference: "P2", quantite })

test("R01 rôles et identifiants", () => {
  const a = monde()
  refuse(() => m.ajouterPersonne(a, { id: "x", role: "stagiaire" }), "ROLE_INCONNU")
  refuse(() => m.ajouterPersonne(a, { id: "g", role: "accueil" }), "DEJA_EXISTANT")
})

test("R02 personne inconnue", () => refuse(() => devis(monde(), {}, "zoe"), "PERSONNE_INCONNUE"))

test("R03 les droits avant tout", () => {
  const a = monde()
  refuse(() => m.ajouterPiece(a, "r1", { reference: "P1", prix: -1, quantite: -1, seuil: -1 }), "INTERDIT")
  refuse(() => devis(a, { client: "personne", minutes: -1 }, "zoe"), "PERSONNE_INCONNUE")
  refuse(() => m.payer(a, "r1", "F-2027-999", -5, MARDI), "INTERDIT")
})

test("R04 réservé au gérant", () => {
  const a = monde()
  const f = facturee(a)
  refuse(() => m.ajouterPiece(a, "a", { reference: "P9", prix: 1, quantite: 1, seuil: 0 }), "INTERDIT")
  refuse(() => m.changerPrix(a, "a", "P1", 2), "INTERDIT")
  refuse(() => m.recevoir(a, "r1", "P1", 1), "INTERDIT")
  refuse(() => m.faireAvoir(a, "a", f.numero, MARDI), "INTERDIT")
  refuse(() => m.exporterMois(a, "a", "2027-05"), "INTERDIT")
})

test("R05 pas le réparateur", () => {
  const a = monde()
  const d = devis(a)
  refuse(() => m.ajouterClient(a, "r1", { id: "c9", nom: "Cy" }), "INTERDIT")
  refuse(() => m.accepterDevis(a, "r1", d.id, MARDI), "INTERDIT")
  refuse(() => m.refuserDevis(a, "r1", d.id, MARDI), "INTERDIT")
  const ok = m.accepterDevis(a, "a", d.id, MARDI)
  refuse(() => m.prendreRendezVous(a, "r1", { devis: ok.id, reparateur: "r1", debut: `${MARDI}T09:00` }), "INTERDIT")
  const r = rdv(a, ok.id)
  refuse(() => m.annulerRendezVous(a, "r1", r.id, "2027-05-01T09:00"), "INTERDIT")
  m.terminerReparation(a, "r1", ok.id, { date: MARDI, minutes: 60 })
  refuse(() => m.facturer(a, "r1", ok.id, MARDI), "INTERDIT")
})

test("R06 le réparateur fait un devis", () => {
  const a = monde()
  const d = devis(a, {}, "r1")
  assert.equal(d.statut, "propose")
  refuse(() => m.accepterDevis(a, "r1", d.id, MARDI), "INTERDIT")
})

test("R07 un refus ne change rien", () => {
  const a = monde()
  const d = devis(a, { pieces: [P1(1), P2(11)] })
  refuse(() => m.accepterDevis(a, "g", d.id, MARDI), "STOCK_INSUFFISANT")
  assert.equal(m.devisDe(a, d.id).statut, "propose")
  assert.deepEqual(stock(a), { physique: 100, reserve: 0, disponible: 100 })
  const fait = repare(a, "2027-05-05")
  refuse(() => m.facturer(a, "a", fait.id, "2027-05-01"), "DATE_INVALIDE")
  assert.equal(m.devisDe(a, fait.id).statut, "termine")
  assert.equal(m.facturer(a, "a", fait.id, "2027-05-05").numero, "F-2027-001")
})

test("R08 identifiants uniques et nom", () => {
  const a = monde()
  refuse(() => m.ajouterClient(a, "a", { id: "c1", nom: "Autre" }), "DEJA_EXISTANT")
  refuse(() => m.ajouterPiece(a, "g", { reference: "P1", prix: 1, quantite: 1, seuil: 0 }), "DEJA_EXISTANT")
  refuse(() => m.ajouterClient(a, "a", { id: "c9", nom: "  " }), "NOM_VIDE")
})

test("R09 valeurs d'une pièce", () => {
  const a = monde()
  for (const reste of [{ prix: 0 }, { prix: 1.5 }, { quantite: -1 }, { seuil: -1 }, { quantite: 1.5 }])
    refuse(() => m.ajouterPiece(a, "g", { reference: "P9", prix: 1, quantite: 0, seuil: 0, ...reste }), "VALEUR_INVALIDE")
  refuse(() => m.changerPrix(a, "g", "P1", 0), "VALEUR_INVALIDE")
})

test("R10 réception", () => {
  const a = monde()
  m.recevoir(a, "g", "P1", 5)
  assert.equal(stock(a).physique, 105)
  for (const n of [0, -1, 1.5]) refuse(() => m.recevoir(a, "g", "P1", n), "VALEUR_INVALIDE")
})

test("R11 disponible et référence inconnue", () => {
  const a = monde()
  accepte(a, { pieces: [P1(3)] })
  assert.deepEqual(stock(a), { physique: 100, reserve: 3, disponible: 97 })
  refuse(() => stock(a, "P9"), "PIECE_INCONNUE")
  refuse(() => m.recevoir(a, "g", "P9", 1), "PIECE_INCONNUE")
  refuse(() => m.changerPrix(a, "g", "P9", 5), "PIECE_INCONNUE")
})

test("R12 à commander", () => {
  const a = monde()
  assert.deepEqual(m.aCommander(a), [])
  accepte(a, { pieces: [P2(9)] })
  m.ajouterPiece(a, "g", { reference: "A0", prix: 1, quantite: 0, seuil: 0 })
  assert.deepEqual(m.aCommander(a), ["A0", "P2"])
})

test("R13 client et appareil", () => {
  refuse(() => devis(monde(), { client: "c9" }), "CLIENT_INCONNU")
  refuse(() => devis(monde(), { appareil: "   " }), "APPAREIL_VIDE")
})

test("R14 valeurs d'un devis", () => {
  for (const minutes of [-1, 1.5]) refuse(() => devis(monde(), { minutes }), "VALEUR_INVALIDE")
  for (const n of [0, 1.5]) refuse(() => devis(monde(), { pieces: [P1(n)] }), "VALEUR_INVALIDE")
  refuse(() => devis(monde(), { pieces: [{ reference: "P9", quantite: 1 }] }), "PIECE_INCONNUE")
})

test("R15 devis vide", () => {
  refuse(() => devis(monde(), { minutes: 0 }), "DEVIS_VIDE")
  assert.equal(devis(monde(), { minutes: 0, pieces: [P1(1)] }).mainOeuvre, 0)
})

test("R16 numéros de devis", () => {
  const a = monde()
  assert.equal(devis(a).id, "D-1")
  refuse(() => devis(a, { client: "c9" }), "CLIENT_INCONNU")
  assert.equal(devis(a).id, "D-2")
})

test("R17 lignes réunies", () => {
  const a = monde()
  const d = devis(a, { pieces: [P2(6), P1(1), P2(5)] })
  assert.deepEqual(lignes(d), [["P1", 1], ["P2", 11]])
  refuse(() => m.accepterDevis(a, "g", d.id, MARDI), "STOCK_INSUFFISANT")
})

test("R18 un devis ne réserve rien", () => {
  const a = monde()
  assert.equal(devis(a, { pieces: [P2(50)] }).statut, "propose")
  assert.equal(stock(a, "P2").reserve, 0)
})

test("R19 tranches de quinze minutes", () => {
  const a = monde()
  assert.deepEqual([60, 31, 45, 46].map((minutes) => devis(a, { minutes }).mainOeuvre), [6000, 4500, 4500, 6000])
})

test("R20 deux tranches au moins", () => {
  const a = monde()
  assert.deepEqual([1, 15, 16, 30].map((minutes) => devis(a, { minutes }).mainOeuvre), [3000, 3000, 3000, 3000])
})

test("R21 prix gardé", () => {
  const a = monde()
  const d = devis(a, { pieces: [P1(2)] })
  m.changerPrix(a, "g", "P1", 2000)
  assert.equal(m.devisDe(a, d.id).totalPieces, 2000)
  assert.equal(m.accepterDevis(a, "g", d.id, MARDI).totalPieces, 2000)
  assert.equal(devis(a, { pieces: [P1(2)] }).totalPieces, 4000)
})

test("R22 fidélité", () => {
  const a = monde()
  for (const jour of JOURS.slice(0, 2)) payee(a, jour)
  const f = facturee(a, JOURS[2])
  assert.equal(devis(a, { date: JOURS[3] }).remise, 0)
  m.payer(a, "a", f.numero, f.ttc, JOURS[2])
  const d = devis(a, { date: JOURS[3], pieces: [P1(1)] })
  assert.deepEqual([d.remise, d.ht], [600, 6400])
  assert.equal(devis(a, { client: "c2", date: JOURS[3] }).remise, 0)
})

test("R23 montant hors taxe", () => assert.equal(devis(monde(), { pieces: [P1(1), P2(2)] }).ht, 8000))

test("R24 TVA arrondie", () => {
  const a = monde()
  m.ajouterPiece(a, "g", { reference: "P3", prix: 333, quantite: 5, seuil: 0 })
  const d = devis(a, { minutes: 0, pieces: [{ reference: "P3", quantite: 1 }] })
  assert.deepEqual([d.ht, d.tva, d.ttc], [333, 67, 400])
})

test("R25 conditions de la garantie", () => {
  const a = monde()
  const f = payee(a)
  const g = (reste: Obj) => devis(a, { date: "2027-05-10", garantie: f.numero, ...reste })
  assert.equal(g({ date: "2027-08-02" }).statut, "propose")
  refuse(() => g({ date: "2027-08-03" }), "GARANTIE_REFUSEE")
  refuse(() => g({ client: "c2" }), "GARANTIE_REFUSEE")
  refuse(() => g({ appareil: "bouilloire" }), "GARANTIE_REFUSEE")
  refuse(() => g({ garantie: "F-2027-999" }), "GARANTIE_REFUSEE")
  const impayee = facturee(a, JOURS[1])
  refuse(() => g({ garantie: impayee.numero }), "GARANTIE_REFUSEE")
})

test("R26 main-d'œuvre offerte sous garantie", () => {
  const a = monde()
  const [f] = fidele(a)
  const d = devis(a, { date: "2027-05-10", garantie: f.numero })
  assert.deepEqual([d.mainOeuvre, d.remise, d.ht], [0, 0, 0])
})

test("R27 pièces offertes sous garantie", () => {
  const a = monde()
  const f = payee(a, MARDI, { pieces: [P1(2)] })
  const d = devis(a, { date: "2027-05-10", garantie: f.numero, pieces: [P1(3), P2(1)] })
  assert.equal(d.totalPieces, 1500)
  assert.deepEqual(lignes(d), [["P1", 3], ["P2", 1]])
})

test("R28 devis inconnu ou déjà décidé", () => {
  const a = monde()
  refuse(() => m.devisDe(a, "D-9"), "INTROUVABLE")
  refuse(() => m.accepterDevis(a, "g", "D-9", MARDI), "INTROUVABLE")
  const d = accepte(a)
  refuse(() => m.accepterDevis(a, "g", d.id, MARDI), "STATUT_INVALIDE")
  refuse(() => m.refuserDevis(a, "a", d.id, MARDI), "STATUT_INVALIDE")
})

test("R29 pas avant la date du devis", () => {
  const a = monde()
  const d = devis(a)
  refuse(() => m.accepterDevis(a, "g", d.id, "2027-05-03"), "DATE_INVALIDE")
  refuse(() => m.refuserDevis(a, "g", d.id, "2027-05-03"), "DATE_INVALIDE")
})

test("R30 valable trente jours", () => {
  const a = monde()
  const [d, e] = [devis(a), devis(a)]
  assert.equal(m.accepterDevis(a, "a", d.id, "2027-06-03").statut, "accepte")
  refuse(() => m.accepterDevis(a, "a", e.id, "2027-06-04"), "DEVIS_EXPIRE")
})

test("R31 sept jours sous garantie", () => {
  const a = monde()
  const f = payee(a)
  const g = () => devis(a, { date: "2027-05-10", garantie: f.numero })
  assert.equal(m.accepterDevis(a, "a", g().id, "2027-05-17").statut, "accepte")
  refuse(() => m.accepterDevis(a, "a", g().id, "2027-05-18"), "DEVIS_EXPIRE")
})

test("R32 refuser un devis expiré", () => {
  const a = monde()
  assert.equal(m.refuserDevis(a, "a", devis(a).id, "2027-09-01").statut, "refuse")
})

test("R33 réservation des pièces", () => {
  const a = monde()
  accepte(a, { pieces: [P2(8)] })
  const d = devis(a, { pieces: [P1(1), P2(3)] })
  refuse(() => m.accepterDevis(a, "g", d.id, MARDI), "STOCK_INSUFFISANT")
  assert.deepEqual([stock(a).reserve, stock(a, "P2").reserve], [0, 8])
})

test("R34 au-delà de 300 euros, le gérant", () => {
  const a = monde()
  const juste = devis(a, { minutes: 240, pieces: [P1(1)] })
  assert.equal(m.accepterDevis(a, "a", juste.id, MARDI).ttc, 30000)
  const gros = devis(a, { minutes: 240, pieces: [P1(2)] })
  refuse(() => m.accepterDevis(a, "a", gros.id, MARDI), "INTERDIT")
  assert.equal(m.accepterDevis(a, "g", gros.id, MARDI).statut, "accepte")
  const autre = devis(a, { minutes: 240, pieces: [P1(2)] })
  assert.equal(m.refuserDevis(a, "a", autre.id, MARDI).statut, "refuse")
})

test("R35 devis accepté et réparateur", () => {
  const a = monde()
  refuse(() => rdv(a, devis(a).id), "STATUT_INVALIDE")
  refuse(() => rdv(a, accepte(a).id, `${MARDI}T09:00`, "a"), "PAS_REPARATEUR")
})

test("R36 durée du rendez-vous", () => {
  const a = monde()
  const fin = (heure: string, reste: Obj) => planifie(a, `${MARDI}T${heure}`, reste).r.fin.slice(11)
  assert.deepEqual([fin("09:00", { minutes: 31 }), fin("10:00", { minutes: 10 }), fin("11:00", { minutes: 0, pieces: [P1(1)] })], ["09:45", "10:30", "11:30"])
  const b = monde()
  const g = payee(b)
  const sous = accepte(b, { date: "2027-05-05", garantie: g.numero })
  assert.equal(rdv(b, sous.id, "2027-05-05T14:00").fin, "2027-05-05T15:00")
})

test("R37 quart d'heure", () => refuse(() => planifie(monde(), `${MARDI}T09:10`), "HORAIRE_INVALIDE"))

test("R38 heures d'ouverture", () => {
  for (const debut of ["T08:45", "T11:30", "T13:00", "T17:15"]) refuse(() => planifie(monde(), `${MARDI}${debut}`), "FERME")
  refuse(() => planifie(monde(), "2027-05-09T09:00"), "FERME")
  refuse(() => planifie(monde(), "2027-05-10T09:00"), "FERME")
  for (const debut of ["T09:00", "T11:00", "T14:00", "T17:00"]) assert.equal(planifie(monde(), `${MARDI}${debut}`).r.statut, "confirme")
})

test("R39 samedi matin seulement", () => {
  refuse(() => planifie(monde(), "2027-05-08T14:00"), "FERME")
  assert.equal(planifie(monde(), "2027-05-08T11:00").r.statut, "confirme")
})

test("R40 un réparateur à la fois", () => {
  const a = monde()
  planifie(a, `${MARDI}T10:00`)
  refuse(() => planifie(a, `${MARDI}T10:45`), "CRENEAU_PRIS")
  refuse(() => planifie(a, `${MARDI}T09:15`), "CRENEAU_PRIS")
  assert.equal(planifie(a, `${MARDI}T11:00`).r.statut, "confirme")
  assert.equal(planifie(a, `${MARDI}T09:00`).r.statut, "confirme")
})

test("R41 deux établis", () => {
  const a = monde()
  planifie(a, `${MARDI}T09:00`)
  planifie(a, `${MARDI}T09:30`, {}, "r2")
  refuse(() => planifie(a, `${MARDI}T09:45`, {}, "r3"), "PAS_D_ETABLI")
  assert.equal(planifie(a, `${MARDI}T10:00`, {}, "r3").r.statut, "confirme")
  // Il croise deux rendez-vous qui ne se croisent pas : jamais trois à la fois.
  const b = monde()
  planifie(b, `${MARDI}T09:00`)
  planifie(b, `${MARDI}T10:00`, {}, "r2")
  assert.equal(planifie(b, `${MARDI}T09:30`, {}, "r3").r.statut, "confirme")
})

test("R42 un seul rendez-vous par devis", () => {
  const a = monde()
  const { d, r } = planifie(a)
  refuse(() => rdv(a, d.id, `${MARDI}T14:00`), "DEJA_PLANIFIE")
  m.annulerRendezVous(a, "a", r.id, "2027-05-01T09:00")
  assert.equal(rdv(a, d.id, `${MARDI}T14:00`).statut, "confirme")
})

test("R43 annulation", () => {
  const a = monde()
  const { r } = planifie(a)
  refuse(() => m.annulerRendezVous(a, "a", "inconnu", "2027-05-01T09:00"), "INTROUVABLE")
  refuse(() => m.annulerRendezVous(a, "a", r.id, `${MARDI}T09:00`), "TROP_TARD")
  assert.equal(m.annulerRendezVous(a, "a", r.id, `${MARDI}T08:59`).statut, "annule")
  refuse(() => m.annulerRendezVous(a, "a", r.id, "2027-05-01T09:00"), "STATUT_INVALIDE")
  assert.equal(planifie(a).r.statut, "confirme")
})

test("R44 pénalité tardive", () => {
  const a = monde()
  const { d, r } = planifie(a, "2027-05-05T09:00")
  m.annulerRendezVous(a, "a", r.id, `${MARDI}T09:00`)
  assert.equal(m.devisDe(a, d.id).penalites, 0)
  for (let i = 0; i < 2; i += 1) m.annulerRendezVous(a, "a", rdv(a, d.id, "2027-05-05T09:00").id, `${MARDI}T09:01`)
  assert.equal(m.devisDe(a, d.id).penalites, 3000)
})

test("R45 pas de pénalité pour le gérant", () => {
  const a = monde()
  const { d, r } = planifie(a)
  m.annulerRendezVous(a, "g", r.id, `${MARDI}T08:00`)
  assert.equal(m.devisDe(a, d.id).penalites, 0)
})

test("R46 rendez-vous du jour", () => {
  const a = monde()
  planifie(a, `${MARDI}T14:00`)
  const { r } = planifie(a, `${MARDI}T16:00`)
  planifie(a, `${MARDI}T09:00`)
  planifie(a, `${MARDI}T11:00`, {}, "r2")
  planifie(a, "2027-05-05T09:00")
  m.annulerRendezVous(a, "a", r.id, "2027-05-01T09:00")
  assert.deepEqual(m.rendezVousDe(a, "r1", MARDI).map((x: Obj) => x.debut.slice(11)), ["09:00", "14:00"])
})

test("R47 qui termine, et quand", () => {
  const a = monde()
  refuse(() => m.terminerReparation(a, "g", accepte(a).id, { date: MARDI, minutes: 1 }), "PAS_PLANIFIE")
  const { d } = planifie(a, "2027-05-05T09:00")
  const fin = (par: string, date: string, minutes = 60) => m.terminerReparation(a, par, d.id, { date, minutes })
  refuse(() => fin("r2", "2027-05-05"), "INTERDIT")
  refuse(() => fin("a", "2027-05-05"), "INTERDIT")
  refuse(() => fin("r1", MARDI), "DATE_INVALIDE")
  refuse(() => fin("r1", "2027-05-05", -1), "VALEUR_INVALIDE")
  assert.equal(fin("g", "2027-05-06").statut, "termine")
})

test("R48 les pièces sortent du stock", () => {
  const a = monde()
  repare(a, MARDI, { pieces: [P1(3)] })
  assert.deepEqual(stock(a), { physique: 97, reserve: 0, disponible: 97 })
  assert.deepEqual(m.rendezVousDe(a, "r1", MARDI), [])
})

test("R49 numéros de facture", () => {
  const a = monde()
  refuse(() => m.facturer(a, "a", accepte(a).id, MARDI), "STATUT_INVALIDE")
  const [x, y, z] = [repare(a, JOURS[1]), repare(a, JOURS[2]), repare(a, JOURS[3])]
  assert.equal(m.facturer(a, "a", x.id, JOURS[3]).numero, "F-2027-001")
  assert.equal(m.devisDe(a, x.id).statut, "facture")
  assert.equal(m.facturer(a, "a", y.id, JOURS[3]).numero, "F-2027-002")
  assert.equal(m.facturer(a, "a", z.id, "2028-01-05").numero, "F-2028-001")
})

test("R50 dates des factures", () => {
  const a = monde()
  const [x, y] = [repare(a, JOURS[1]), repare(a, JOURS[2])]
  refuse(() => m.facturer(a, "a", x.id, MARDI), "DATE_INVALIDE")
  m.facturer(a, "a", y.id, JOURS[3])
  refuse(() => m.facturer(a, "a", x.id, JOURS[2]), "DATE_INVALIDE")
})

test("R51 temps réel, sans dépasser le devis", () => {
  const a = monde()
  assert.deepEqual([30, 200, 31, 5, 0].map((minutes, i) => facturee(a, JOURS[i], { pieces: [P1(1)] }, minutes).mainOeuvre), [3000, 6000, 4500, 3000, 0])
  assert.equal(m.factureDe(a, "F-2027-005").totalPieces, 1000)
})

test("R52 remise sur la facture", () => {
  const a = monde()
  fidele(a)
  assert.equal(facturee(a, JOURS[3], {}, 30).remise, 300)
  assert.equal(facturee(a, JOURS[4], { client: "c2" }, 30).remise, 0)
})

test("R53 pénalités sur la facture", () => {
  const a = monde()
  const { d, r } = planifie(a)
  m.annulerRendezVous(a, "a", r.id, `${MARDI}T08:00`)
  rdv(a, d.id, `${MARDI}T14:00`)
  m.terminerReparation(a, "r1", d.id, { date: MARDI, minutes: 60 })
  const f = m.facturer(a, "a", d.id, MARDI)
  assert.deepEqual([f.penalites, f.ht], [1500, 7500])
})

test("R54 pénalités sans TVA", () => {
  const a = monde()
  const { d, r } = planifie(a)
  m.annulerRendezVous(a, "a", r.id, `${MARDI}T08:00`)
  rdv(a, d.id, `${MARDI}T14:00`)
  m.terminerReparation(a, "r1", d.id, { date: MARDI, minutes: 60 })
  const f = m.facturer(a, "a", d.id, MARDI)
  assert.deepEqual([f.tva, f.ttc], [1200, 8700])
})

test("R55 paiements", () => {
  const a = monde()
  const f = facturee(a)
  refuse(() => m.payer(a, "a", "F-2027-999", 1, MARDI), "INTROUVABLE")
  for (const n of [0, -1, 1.5]) refuse(() => m.payer(a, "a", f.numero, n, MARDI), "VALEUR_INVALIDE")
  refuse(() => m.payer(a, "a", f.numero, f.ttc + 1, MARDI), "TROP_PAYE")
  const un = m.payer(a, "a", f.numero, 1000, MARDI)
  assert.deepEqual([un.paye, un.reste, un.statut], [1000, 6200, "emise"])
  assert.equal(m.payer(a, "a", f.numero, 6200, MARDI).statut, "payee")
})

test("R56 avoir", () => {
  const a = monde()
  const faites = fidele(a)
  const f = faites[2]
  refuse(() => m.faireAvoir(a, "g", "F-2027-999", JOURS[3]), "INTROUVABLE")
  refuse(() => m.faireAvoir(a, "g", f.numero, JOURS[1]), "DATE_INVALIDE")
  const v = m.faireAvoir(a, "g", f.numero, JOURS[3])
  assert.deepEqual([v.numero, v.facture, v.ttc, v.rembourse], ["A-2027-001", f.numero, -7200, 7200])
  const annulee = m.factureDe(a, f.numero)
  assert.deepEqual([annulee.statut, annulee.reste, annulee.paye], ["annulee", 0, 7200])
  refuse(() => m.faireAvoir(a, "g", f.numero, JOURS[3]), "STATUT_INVALIDE")
  refuse(() => m.payer(a, "a", f.numero, 1, JOURS[3]), "STATUT_INVALIDE")
  assert.equal(devis(a, { date: JOURS[3] }).remise, 0)
  refuse(() => devis(a, { date: JOURS[3], garantie: f.numero }), "GARANTIE_REFUSEE")
})

test("R57 soixante jours pour un avoir", () => {
  const a = monde()
  const [f, g] = [facturee(a), facturee(a, JOURS[1])]
  assert.equal(m.faireAvoir(a, "g", f.numero, "2027-07-03").rembourse, 0)
  refuse(() => m.faireAvoir(a, "g", g.numero, "2027-07-05"), "DELAI_DEPASSE")
})

function comptes() {
  const a = monde()
  const f = payee(a)
  const g = facturee(a, JOURS[1], { client: "c2" }, 30)
  m.payer(a, "a", g.numero, 1000, JOURS[1])
  m.faireAvoir(a, "g", f.numero, JOURS[1])
  return a
}

test("R58 lignes de l'export", () => {
  const texte = m.exporterMois(comptes(), "g", "2027-05")
  assert.ok(texte.endsWith("\n"))
  assert.deepEqual(texte.split("\n").slice(0, 4), [
    "numero;date;client;ht;tva;ttc;paye",
    "F-2027-001;2027-05-04;Ada Morel;60,00;12,00;72,00;72,00",
    "A-2027-001;2027-05-05;Ada Morel;-60,00;-12,00;-72,00;-72,00",
    "F-2027-002;2027-05-05;Bo Lin;30,00;6,00;36,00;10,00",
  ])
})

test("R59 ligne des totaux", () => {
  const a = comptes()
  assert.ok(m.exporterMois(a, "g", "2027-05").endsWith("\nTOTAL;;;30,00;6,00;36,00;10,00\n"))
  assert.equal(m.exporterMois(a, "g", "2027-04"), "numero;date;client;ht;tva;ttc;paye\nTOTAL;;;0,00;0,00;0,00;0,00\n")
})

test("R60 nom à protéger", () => {
  const a = monde()
  m.ajouterClient(a, "a", { id: "c3", nom: 'Le "Coin"; SARL' })
  facturee(a, MARDI, { client: "c3" })
  assert.ok(m.exporterMois(a, "g", "2027-05").includes(';"Le ""Coin""; SARL";'))
})
