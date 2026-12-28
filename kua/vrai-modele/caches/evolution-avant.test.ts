// Les soixante règles du cahier après le changement de EVOLUTION.md. Les règles inchangées ne sont pas recopiées : juges.mjs
// reprend application.test.ts et y remplace, à code égal, les seules règles écrites ici. Ce fichier ne se joue pas seul.
// Règles adaptées, et pourquoi :
// - R24 : la TVA a deux taux (E1), chacun arrondi ; la main-d'œuvre à 10 % est ajoutée à l'exemple.
// - R34 : au seuil de 30000, les montants bougent avec la TVA à 10 % (E1).
// - R41 : trois établis en semaine au lieu de deux (E6).
// - R54 : la TVA d'une facture à pénalités change (E2) ; les pénalités restent sans TVA.
// - R55 : le montant à payer change (E2).
// - R56 : l'opposé et le remboursement de l'avoir changent (E2).
// - R58 : l'export a deux colonnes de TVA (E11).
// - R59 : la ligne des totaux aussi (E11).
// Les cinquante-deux autres valent telles quelles.

test("R24 TVA arrondie", () => {
  const a = monde()
  m.ajouterPiece(a, "g", { reference: "P3", prix: 333, quantite: 5, seuil: 0 })
  const pieces = [{ reference: "P3", quantite: 1 }]
  const d = devis(a, { minutes: 0, pieces })
  assert.deepEqual([d.ht, d.tva, d.ttc], [333, 67, 400])
  const e = devis(a, { minutes: 15, pieces })
  assert.deepEqual([e.ht, e.tva, e.ttc], [3333, 367, 3700])
})

test("R34 au-delà de 300 euros, le gérant", () => {
  const a = monde()
  const juste = devis(a, { minutes: 240, pieces: [P1(3)] })
  assert.equal(m.accepterDevis(a, "a", juste.id, MARDI).ttc, 30000)
  const gros = devis(a, { minutes: 240, pieces: [P1(4)] })
  refuse(() => m.accepterDevis(a, "a", gros.id, MARDI), "INTERDIT")
  assert.equal(m.accepterDevis(a, "g", gros.id, MARDI).statut, "accepte")
  const autre = devis(a, { minutes: 240, pieces: [P1(4)] })
  assert.equal(m.refuserDevis(a, "a", autre.id, MARDI).statut, "refuse")
})

test("R41 trois établis", () => {
  const a = monde()
  m.ajouterPersonne(a, { id: "r4", role: "reparateur" })
  planifie(a, `${MARDI}T09:00`)
  planifie(a, `${MARDI}T09:30`, {}, "r2")
  planifie(a, `${MARDI}T09:30`, {}, "r3")
  refuse(() => planifie(a, `${MARDI}T09:45`, {}, "r4"), "PAS_D_ETABLI")
  assert.equal(planifie(a, `${MARDI}T10:00`, {}, "r4").r.statut, "confirme")
  // Il croise trois rendez-vous, mais jamais les trois à la fois.
  const b = monde()
  m.ajouterPersonne(b, { id: "r4", role: "reparateur" })
  planifie(b, `${MARDI}T09:00`)
  planifie(b, `${MARDI}T10:00`, {}, "r2")
  planifie(b, `${MARDI}T09:00`, {}, "r4")
  assert.equal(planifie(b, `${MARDI}T09:30`, {}, "r3").r.statut, "confirme")
})

test("R54 pénalités sans TVA", () => {
  const a = monde()
  const { d, r } = planifie(a)
  m.annulerRendezVous(a, "a", r.id, `${MARDI}T08:00`)
  rdv(a, d.id, `${MARDI}T14:00`)
  m.terminerReparation(a, "r1", d.id, { date: MARDI, minutes: 60 })
  const f = m.facturer(a, "a", d.id, MARDI)
  assert.deepEqual([f.tva, f.ttc], [600, 8100])
})

test("R55 paiements", () => {
  const a = monde()
  const f = facturee(a)
  refuse(() => m.payer(a, "a", "F-2027-999", 1, MARDI), "INTROUVABLE")
  for (const n of [0, -1, 1.5]) refuse(() => m.payer(a, "a", f.numero, n, MARDI), "VALEUR_INVALIDE")
  refuse(() => m.payer(a, "a", f.numero, f.ttc + 1, MARDI), "TROP_PAYE")
  const un = m.payer(a, "a", f.numero, 1000, MARDI)
  assert.deepEqual([un.paye, un.reste, un.statut], [1000, 5600, "emise"])
  assert.equal(m.payer(a, "a", f.numero, 5600, MARDI).statut, "payee")
})

test("R56 avoir", () => {
  const a = monde()
  const faites = fidele(a)
  const f = faites[2]
  refuse(() => m.faireAvoir(a, "g", "F-2027-999", JOURS[3]), "INTROUVABLE")
  refuse(() => m.faireAvoir(a, "g", f.numero, JOURS[1]), "DATE_INVALIDE")
  const v = m.faireAvoir(a, "g", f.numero, JOURS[3])
  assert.deepEqual([v.numero, v.facture, v.ttc, v.rembourse], ["A-2027-001", f.numero, -6600, 6600])
  const annulee = m.factureDe(a, f.numero)
  assert.deepEqual([annulee.statut, annulee.reste, annulee.paye], ["annulee", 0, 6600])
  refuse(() => m.faireAvoir(a, "g", f.numero, JOURS[3]), "STATUT_INVALIDE")
  refuse(() => m.payer(a, "a", f.numero, 1, JOURS[3]), "STATUT_INVALIDE")
  assert.equal(devis(a, { date: JOURS[3] }).remise, 0)
  refuse(() => devis(a, { date: JOURS[3], garantie: f.numero }), "GARANTIE_REFUSEE")
})

test("R58 lignes de l'export", () => {
  const texte = m.exporterMois(comptes(), "g", "2027-05")
  assert.ok(texte.endsWith("\n"))
  assert.deepEqual(texte.split("\n").slice(0, 4), [
    "numero;date;client;ht;tva10;tva20;ttc;paye",
    "F-2027-001;2027-05-04;Ada Morel;60,00;6,00;0,00;66,00;66,00",
    "A-2027-001;2027-05-05;Ada Morel;-60,00;-6,00;0,00;-66,00;-66,00",
    "F-2027-002;2027-05-05;Bo Lin;30,00;3,00;0,00;33,00;10,00",
  ])
})

test("R59 ligne des totaux", () => {
  const a = comptes()
  assert.ok(m.exporterMois(a, "g", "2027-05").endsWith("\nTOTAL;;;30,00;3,00;0,00;33,00;10,00\n"))
  assert.equal(m.exporterMois(a, "g", "2027-04"), "numero;date;client;ht;tva10;tva20;ttc;paye\nTOTAL;;;0,00;0,00;0,00;0,00;0,00\n")
})
