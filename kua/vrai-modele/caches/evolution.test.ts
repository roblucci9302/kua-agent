// Les règles nouvelles de EVOLUTION.md : « N07 » juge la règle E6 ou un croisement, le nom dit laquelle. Les outils (monde,
// devis, planifie, payee…) sont ceux d'application.test.ts : juges.mjs place son début avant ce fichier, qui ne se joue pas seul.

const P3 = { reference: "P3", quantite: 1 }
const avecP3 = () => {
  const a = monde()
  m.ajouterPiece(a, "g", { reference: "P3", prix: 333, quantite: 5, seuil: 0 })
  return a
}
const avecApprenti = () => {
  const a = monde()
  m.ajouterPersonne(a, { id: "p", role: "apprenti" })
  return a
}
const tvas = (x: Obj) => [x.tva10, x.tva20, x.tva, x.ttc]
/** Une facture payée par jour donné, pour le client c1. */
const payees = (a: Atelier, jours: string[]) => jours.map((jour) => payee(a, jour))
const SIX_JOURS = JOURS.slice(0, 6)
const APRES = "2027-05-18"

test("N01 E1 deux taux sur le devis", () => {
  const a = avecP3()
  assert.deepEqual(tvas(devis(a, { pieces: [P1(1)] })), [600, 200, 800, 7800])
  const d = devis(a, { minutes: 45, pieces: [P3] })
  assert.deepEqual(tvas(d), [450, 67, 517, 5350])
  assert.deepEqual(tvas(m.devisDe(a, d.id)), [450, 67, 517, 5350])
})

test("N02 E2 deux taux sur la facture, pénalités sans TVA", () => {
  const a = monde()
  const { d, r } = planifie(a, `${MARDI}T09:00`, { pieces: [P1(1)] })
  m.annulerRendezVous(a, "a", r.id, `${MARDI}T08:00`)
  rdv(a, d.id, `${MARDI}T14:00`)
  m.terminerReparation(a, "r1", d.id, { date: MARDI, minutes: 30 })
  const f = m.facturer(a, "a", d.id, MARDI)
  assert.deepEqual([f.ht, ...tvas(f)], [5500, 300, 200, 500, 6000])
  assert.deepEqual(tvas(m.factureDe(a, f.numero)), [300, 200, 500, 6000])
})

test("N03 E3 quinze pour cent dès six factures payées", () => {
  const a = monde()
  const montants = () => {
    const d = devis(a, { date: APRES })
    return [d.remise, d.ht, d.tva10]
  }
  payees(a, JOURS.slice(0, 2))
  assert.deepEqual(montants(), [0, 6000, 600])
  payees(a, JOURS.slice(2, 5))
  assert.deepEqual(montants(), [600, 5400, 540])
  payees(a, JOURS.slice(5, 6))
  assert.deepEqual(montants(), [900, 5100, 510])
})

test("N04 E3 la facture garde le taux du devis", () => {
  const a = monde()
  payees(a, JOURS.slice(0, 3))
  const d = accepte(a, { date: JOURS[3] })
  payees(a, JOURS.slice(3, 6))
  rdv(a, d.id, `${APRES}T09:00`)
  m.terminerReparation(a, "r1", d.id, { date: APRES, minutes: 60 })
  const f = m.facturer(a, "a", d.id, APRES)
  assert.deepEqual([f.remise, ...tvas(f)], [600, 540, 0, 540, 5940])
})

test("N05 E4 l'apprenti répare mais ne chiffre pas", () => {
  const a = avecApprenti()
  refuse(() => devis(a, {}, "p"), "INTERDIT")
  const { d } = planifie(a, `${MARDI}T09:00`, {}, "p")
  refuse(() => m.accepterDevis(a, "p", devis(a).id, MARDI), "INTERDIT")
  refuse(() => m.terminerReparation(a, "r1", d.id, { date: MARDI, minutes: 60 }), "INTERDIT")
  assert.equal(m.terminerReparation(a, "p", d.id, { date: MARDI, minutes: 60 }).statut, "termine")
  const autre = planifie(a, `${MARDI}T10:00`).d
  refuse(() => m.terminerReparation(a, "p", autre.id, { date: MARDI, minutes: 60 }), "INTERDIT")
})

test("N06 E5 une heure au plus pour l'apprenti", () => {
  const a = avecApprenti()
  refuse(() => planifie(a, `${MARDI}T09:00`, { minutes: 61 }, "p"), "TROP_LONG")
  assert.equal(planifie(a, `${MARDI}T09:00`, { minutes: 60 }, "p").r.fin, `${MARDI}T10:00`)
  assert.equal(planifie(a, `${MARDI}T10:00`, { minutes: 75 }).r.statut, "confirme")
})

test("N07 E6 trois établis, deux le samedi", () => {
  const a = monde()
  m.ajouterPersonne(a, { id: "r4", role: "reparateur" })
  for (const r of ["r1", "r2", "r3"]) assert.equal(planifie(a, `${MARDI}T09:00`, {}, r).r.statut, "confirme")
  refuse(() => planifie(a, `${MARDI}T09:00`, {}, "r4"), "PAS_D_ETABLI")
  for (const r of ["r1", "r2"]) assert.equal(planifie(a, "2027-05-08T09:00", {}, r).r.statut, "confirme")
  refuse(() => planifie(a, "2027-05-08T09:45", {}, "r3"), "PAS_D_ETABLI")
})

test("N08 E7 modifier un devis", () => {
  const a = monde()
  const d = devis(a, { pieces: [P1(1)] })
  devis(a)
  m.changerPrix(a, "g", "P1", 2000)
  payees(a, JOURS.slice(0, 3))
  const e = m.modifierDevis(a, "r1", d.id, { minutes: 30, pieces: [P1(1), P1(1)] }, "2027-06-01")
  assert.deepEqual([e.id, e.date, e.statut, e.mainOeuvre, e.totalPieces, e.remise], [d.id, "2027-06-01", "propose", 3000, 4000, 300])
  assert.deepEqual([...tvas(e), ...lignes(e)], [270, 800, 1070, 7770, ["P1", 2]])
  assert.equal(m.devisDe(a, d.id).ttc, 7770)
  // Trente jours à partir de la nouvelle date.
  assert.equal(m.accepterDevis(a, "a", d.id, "2027-07-01").statut, "accepte")
})

test("N09 E7 E8 une modification refusée ne change rien", () => {
  const a = avecApprenti()
  const d = devis(a, { pieces: [P1(1)] })
  const avant = structuredClone(m.devisDe(a, d.id))
  m.changerPrix(a, "g", "P1", 2000)
  const modifier = (reste: Obj, code: string, par = "a", id = d.id, date = MARDI) =>
    refuse(() => m.modifierDevis(a, par, id, { minutes: 60, pieces: [], ...reste }, date), code)
  modifier({}, "INTERDIT", "p")
  modifier({}, "INTROUVABLE", "a", "D-9")
  modifier({}, "DATE_INVALIDE", "a", d.id, "2027-05-03")
  modifier({ minutes: -1 }, "VALEUR_INVALIDE")
  modifier({ pieces: [P1(1), P1(0)] }, "VALEUR_INVALIDE")
  modifier({ pieces: [{ reference: "P9", quantite: 1 }] }, "PIECE_INCONNUE")
  modifier({ minutes: 0 }, "DEVIS_VIDE")
  assert.deepEqual(m.devisDe(a, d.id), avant)
  m.accepterDevis(a, "g", d.id, MARDI)
  modifier({}, "STATUT_INVALIDE")
})

test("N10 E9 fermer un jour", () => {
  const a = monde()
  const tard = planifie(a, `${MARDI}T14:00`)
  const tot = planifie(a, `${MARDI}T09:00`, {}, "r2")
  const garde = planifie(a, "2027-05-05T09:00")
  refuse(() => m.fermerJour(a, "a", MARDI), "INTERDIT")
  const annules = m.fermerJour(a, "g", MARDI)
  assert.deepEqual(annules.map((r: Obj) => [r.id, r.statut]), [[tot.r.id, "annule"], [tard.r.id, "annule"]])
  assert.deepEqual([m.devisDe(a, tot.d.id).penalites, m.devisDe(a, tard.d.id).penalites], [0, 0])
  assert.deepEqual(m.rendezVousDe(a, "r1", MARDI), [])
  assert.deepEqual(m.rendezVousDe(a, "r1", "2027-05-05").map((r: Obj) => r.id), [garde.r.id])
  refuse(() => rdv(a, tot.d.id, `${MARDI}T16:00`), "FERME")
  assert.equal(rdv(a, tot.d.id, "2027-05-06T09:00").statut, "confirme")
})

test("N11 E10 fermer deux fois", () => {
  const a = monde()
  planifie(a)
  assert.equal(m.fermerJour(a, "g", MARDI).length, 1)
  assert.deepEqual(m.fermerJour(a, "g", MARDI), [])
  assert.deepEqual(m.fermerJour(a, "g", "2027-05-05"), [])
  refuse(() => planifie(a, "2027-05-05T09:00"), "FERME")
})

test("N12 E2 E3 la remise à 15 % reste après un avoir", () => {
  const a = monde()
  const faites = payees(a, SIX_JOURS)
  const d = accepte(a, { date: SIX_JOURS[5] })
  m.faireAvoir(a, "g", faites[0].numero, SIX_JOURS[5])
  assert.equal(devis(a, { date: SIX_JOURS[5] }).remise, 600)
  rdv(a, d.id, `${APRES}T09:00`)
  m.terminerReparation(a, "r1", d.id, { date: APRES, minutes: 45 })
  const f = m.facturer(a, "a", d.id, APRES)
  assert.deepEqual([f.mainOeuvre, f.remise, ...tvas(f)], [4500, 675, 383, 0, 383, 4208])
})

test("N13 E4 E6 E9 le samedi à deux établis, apprenti compris", () => {
  const a = avecApprenti()
  const samedi = "2027-05-08"
  planifie(a, `${samedi}T09:00`, {}, "p")
  const { d, r } = planifie(a, `${samedi}T09:00`)
  refuse(() => planifie(a, `${samedi}T09:30`, {}, "r2"), "PAS_D_ETABLI")
  m.annulerRendezVous(a, "a", r.id, "2027-05-01T09:00")
  assert.equal(rdv(a, d.id, `${samedi}T09:30`, "r2").statut, "confirme")
  assert.deepEqual(m.fermerJour(a, "g", samedi).map((x: Obj) => x.reparateur), ["p", "r2"])
})

test("N14 E11 export à deux TVA, avoir et totaux", () => {
  const a = monde()
  const f = payee(a, MARDI, { pieces: [P1(1)] })
  const g = facturee(a, JOURS[1], { client: "c2" }, 30)
  m.payer(a, "a", g.numero, 1000, JOURS[1])
  m.faireAvoir(a, "g", f.numero, JOURS[1])
  assert.equal(m.exporterMois(a, "g", "2027-05"), [
    "numero;date;client;ht;tva10;tva20;ttc;paye",
    "F-2027-001;2027-05-04;Ada Morel;70,00;6,00;2,00;78,00;78,00",
    "A-2027-001;2027-05-05;Ada Morel;-70,00;-6,00;-2,00;-78,00;-78,00",
    "F-2027-002;2027-05-05;Bo Lin;30,00;3,00;0,00;33,00;10,00",
    "TOTAL;;;30,00;3,00;0,00;33,00;10,00",
    "",
  ].join("\n"))
})

test("N15 E7 modifier un devis sous garantie", () => {
  const a = monde()
  const f = payee(a, MARDI, { pieces: [P1(2)] })
  const d = devis(a, { date: "2027-05-10", garantie: f.numero, pieces: [P1(1)] })
  const modifier = (date: string) => m.modifierDevis(a, "a", d.id, { minutes: 120, pieces: [P1(3), P2(1)] }, date)
  const e = modifier("2027-06-01")
  assert.deepEqual([e.garantie, e.mainOeuvre, e.remise, e.totalPieces, ...tvas(e)], [f.numero, 0, 0, 1500, 0, 300, 300, 1800])
  // Quatre-vingt-dix jours après la facture d'origine, jugés à la nouvelle date.
  assert.equal(modifier("2027-08-02").date, "2027-08-02")
  const avant = structuredClone(m.devisDe(a, d.id))
  refuse(() => modifier("2027-08-03"), "GARANTIE_REFUSEE")
  assert.deepEqual(m.devisDe(a, d.id), avant)
})

test("N16 E7 un devis périmé se modifie et redevient acceptable", () => {
  const a = monde()
  const d = devis(a)
  refuse(() => m.accepterDevis(a, "a", d.id, "2027-07-01"), "DEVIS_EXPIRE")
  assert.equal(m.modifierDevis(a, "a", d.id, { minutes: 60, pieces: [] }, "2027-07-01").statut, "propose")
  assert.equal(m.accepterDevis(a, "a", d.id, "2027-07-31").statut, "accepte")
})

test("N17 E5 E7 quel refus passe devant", () => {
  const a = avecApprenti()
  const d = accepte(a)
  refuse(() => m.modifierDevis(a, "a", d.id, { minutes: 60, pieces: [] }, "2027-05-03"), "STATUT_INVALIDE")
  // Un lundi, et plus d'une heure : la durée se dit avant la fermeture.
  refuse(() => planifie(a, "2027-05-10T09:00", { minutes: 61 }, "p"), "TROP_LONG")
})

test("N18 E9 à début égal, dans l'ordre de sort()", () => {
  const a = monde()
  for (const id of ["ada", "Zoe"]) m.ajouterPersonne(a, { id, role: "reparateur" })
  for (const r of ["r1", "ada", "Zoe"]) planifie(a, `${MARDI}T09:00`, {}, r)
  assert.deepEqual(m.fermerJour(a, "g", MARDI).map((x: Obj) => x.reparateur), ["Zoe", "ada", "r1"])
})
