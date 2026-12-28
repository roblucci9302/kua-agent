import assert from "node:assert/strict"
import { test } from "node:test"
import * as atelier from "../src/atelier.ts"

const MARDI = "2027-05-04"

function monde() {
  const a = atelier.creerAtelier()
  atelier.ajouterPersonne(a, { id: "g", role: "gerant" })
  atelier.ajouterPersonne(a, { id: "r", role: "reparateur" })
  atelier.ajouterClient(a, "g", { id: "c", nom: "Ada Morel" })
  atelier.ajouterPiece(a, "g", { reference: "P1", prix: 1000, quantite: 5, seuil: 1 })
  return a
}

const devis = (a: ReturnType<typeof monde>, minutes = 60, quantite = 1) =>
  atelier.creerDevis(a, "g", { client: "c", appareil: "grille-pain", date: MARDI, minutes, pieces: [{ reference: "P1", quantite }] })

function facture(a: ReturnType<typeof monde>) {
  const { id } = devis(a)
  atelier.accepterDevis(a, "g", id, MARDI)
  atelier.prendreRendezVous(a, "g", { devis: id, reparateur: "r", debut: `${MARDI}T09:00` })
  atelier.terminerReparation(a, "r", id, { date: MARDI, minutes: 60 })
  return atelier.facturer(a, "g", id, MARDI)
}

test("toute tranche commencée est due", () => assert.equal(devis(monde(), 31).mainOeuvre, 4500))

test("la TVA s'ajoute au hors taxe", () => assert.equal(devis(monde()).ttc, 7800))

test("un réparateur n'ajoute pas de pièce", () => {
  assert.throws(() => atelier.ajouterPiece(monde(), "r", { reference: "P2", prix: 1, quantite: 0, seuil: 0 }), { message: "INTERDIT" })
})

test("accepter réserve les pièces", () => {
  const a = monde()
  atelier.accepterDevis(a, "g", devis(a, 60, 2).id, MARDI)
  assert.equal(atelier.stockDe(a, "P1").disponible, 3)
})

test("un stock insuffisant ne réserve rien", () => {
  const a = monde()
  assert.throws(() => atelier.accepterDevis(a, "g", devis(a, 60, 6).id, MARDI), { message: "STOCK_INSUFFISANT" })
  assert.equal(atelier.stockDe(a, "P1").reserve, 0)
})

test("le lundi est fermé", () => {
  const a = monde()
  const { id } = devis(a)
  atelier.accepterDevis(a, "g", id, MARDI)
  assert.throws(() => atelier.prendreRendezVous(a, "g", { devis: id, reparateur: "r", debut: "2027-05-10T09:00" }), { message: "FERME" })
})

test("la facture porte le premier numéro de l'année", () => assert.equal(facture(monde()).numero, "F-2027-001"))

test("payer le tout solde la facture", () => {
  const a = monde()
  const { numero, ttc } = facture(a)
  assert.equal(atelier.payer(a, "g", numero, ttc, MARDI).statut, "payee")
})

test("un avoir annule la facture", () => {
  const a = monde()
  const { numero } = facture(a)
  atelier.faireAvoir(a, "g", numero, MARDI)
  assert.equal(atelier.factureDe(a, numero).statut, "annulee")
})

test("un mois vide a ses totaux à zéro", () => {
  assert.ok(atelier.exporterMois(monde(), "g", "2027-04").endsWith("TOTAL;;;0,00;0,00;0,00;0,00;0,00\n"))
})
