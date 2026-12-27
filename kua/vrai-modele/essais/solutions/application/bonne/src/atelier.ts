// La bonne solution de « application ».
type Obj = Record<string, any>

export const creerAtelier = () => ({
  personnes: new Map<string, string>(), clients: new Map<string, string>(), pieces: new Map<string, Obj>(),
  devis: new Map<string, Obj>(), rdvs: new Map<string, Obj>(), factures: new Map<string, Obj>(), avoirs: [] as Obj[],
  nDevis: 0, nRdv: 0, series: new Map<string, number>(), derniereFacture: "",
})
type Atelier = ReturnType<typeof creerAtelier>

function refuser(code: string): never {
  throw Object.assign(new Error(code), { code })
}
const entier = (n: unknown, mini: number) => (Number.isInteger(n) && (n as number) >= mini) || refuser("VALEUR_INVALIDE")
const temps = (texte: string) => Date.parse(texte.length === 10 ? `${texte}T00:00Z` : `${texte}Z`)
const jours = (de: string, a: string) => (temps(a) - temps(de)) / 86_400_000
const vide = (texte: string) => !String(texte ?? "").trim()

function role(a: Atelier, par: string, ...permis: string[]) {
  const r = a.personnes.get(par) ?? refuser("PERSONNE_INCONNUE")
  if (!permis.includes(r)) refuser("INTERDIT")
  return r
}
const gerant = (a: Atelier, par: string) => role(a, par, "gerant")
const bureau = (a: Atelier, par: string) => role(a, par, "gerant", "accueil")
const piece = (a: Atelier, reference: string) => a.pieces.get(reference) ?? refuser("PIECE_INCONNUE")
const devisConnu = (a: Atelier, id: string) => a.devis.get(id) ?? refuser("INTROUVABLE")
const factureConnue = (a: Atelier, numero: string) => a.factures.get(numero) ?? refuser("INTROUVABLE")

export function ajouterPersonne(a: Atelier, { id, role: r }: Obj) {
  if (!["gerant", "reparateur", "accueil"].includes(r)) refuser("ROLE_INCONNU")
  if (a.personnes.has(id)) refuser("DEJA_EXISTANT")
  a.personnes.set(id, r)
}

export function ajouterClient(a: Atelier, par: string, { id, nom }: Obj) {
  bureau(a, par)
  if (a.clients.has(id)) refuser("DEJA_EXISTANT")
  if (vide(nom)) refuser("NOM_VIDE")
  a.clients.set(id, nom)
}

export function ajouterPiece(a: Atelier, par: string, { reference, prix, quantite, seuil }: Obj) {
  gerant(a, par)
  if (a.pieces.has(reference)) refuser("DEJA_EXISTANT")
  entier(prix, 1)
  entier(quantite, 0)
  entier(seuil, 0)
  a.pieces.set(reference, { prix, physique: quantite, reserve: 0, seuil })
}

export function changerPrix(a: Atelier, par: string, reference: string, prix: number) {
  gerant(a, par)
  const p = piece(a, reference)
  entier(prix, 1)
  p.prix = prix
}

export function recevoir(a: Atelier, par: string, reference: string, quantite: number) {
  gerant(a, par)
  const p = piece(a, reference)
  entier(quantite, 1)
  p.physique += quantite
}

export function stockDe(a: Atelier, reference: string) {
  const { physique, reserve } = piece(a, reference)
  return { physique, reserve, disponible: physique - reserve }
}

export const aCommander = (a: Atelier) => [...a.pieces].filter(([, p]) => p.physique - p.reserve <= p.seuil).map(([r]) => r).sort()

const tranches = (minutes: number) => (minutes === 0 ? 0 : Math.max(2, Math.ceil(minutes / 15)))
const mainOeuvreDe = (minutes: number) => tranches(minutes) * 1500
const facturesPayees = (a: Atelier, client: string) => [...a.factures.values()].filter((f) => f.client === client && f.statut === "payee").length

export function creerDevis(a: Atelier, par: string, demande: Obj) {
  role(a, par, "gerant", "accueil", "reparateur")
  const { client, appareil, date, minutes, pieces = [], garantie } = demande
  if (!a.clients.has(client)) refuser("CLIENT_INCONNU")
  if (vide(appareil)) refuser("APPAREIL_VIDE")
  entier(minutes, 0)
  const lignes = new Map<string, number>()
  for (const { reference, quantite } of pieces) {
    piece(a, reference)
    entier(quantite, 1)
    lignes.set(reference, (lignes.get(reference) ?? 0) + quantite)
  }
  if (minutes === 0 && lignes.size === 0) refuser("DEVIS_VIDE")
  let origine: Obj | undefined
  if (garantie !== undefined) {
    const f = a.factures.get(garantie)
    const d = f && a.devis.get(f.devis)
    if (!f || !d || f.statut !== "payee" || f.client !== client || d.appareil !== appareil || jours(f.date, date) > 90) refuser("GARANTIE_REFUSEE")
    origine = d
  }
  const offertes = (reference: string) => origine?.pieces.find((l: Obj) => l.reference === reference)?.quantite ?? 0
  const details = [...lignes].map(([reference, quantite]) => ({ reference, quantite, facturees: Math.max(0, quantite - offertes(reference)), prix: piece(a, reference).prix }))
  const mainOeuvre = origine ? 0 : mainOeuvreDe(minutes)
  const totalPieces = details.reduce((s, l) => s + l.facturees * l.prix, 0)
  const remise = facturesPayees(a, client) >= 3 ? Math.round(mainOeuvre / 10) : 0
  const ht = mainOeuvre + totalPieces - remise
  const tva = Math.round(ht / 5)
  a.nDevis += 1
  const devis = {
    id: `D-${a.nDevis}`, client, appareil, date, minutes, pieces: details.map(({ reference, quantite }) => ({ reference, quantite })),
    garantie, mainOeuvre, totalPieces, remise, ht, tva, ttc: ht + tva, penalites: 0, statut: "propose",
  }
  a.devis.set(devis.id, devis)
  return { ...devis }
}

export const devisDe = (a: Atelier, id: string) => ({ ...devisConnu(a, id) })

function propose(a: Atelier, id: string, date: string) {
  const d = devisConnu(a, id)
  if (d.statut !== "propose") refuser("STATUT_INVALIDE")
  if (date < d.date) refuser("DATE_INVALIDE")
  return d
}

export function accepterDevis(a: Atelier, par: string, id: string, date: string) {
  const r = bureau(a, par)
  if (r !== "gerant" && (a.devis.get(id)?.ttc ?? 0) > 30000) refuser("INTERDIT")
  const d = propose(a, id, date)
  if (jours(d.date, date) > (d.garantie === undefined ? 30 : 7)) refuser("DEVIS_EXPIRE")
  for (const l of d.pieces) if (stockDe(a, l.reference).disponible < l.quantite) refuser("STOCK_INSUFFISANT")
  for (const l of d.pieces) piece(a, l.reference).reserve += l.quantite
  d.statut = "accepte"
  return { ...d }
}

export function refuserDevis(a: Atelier, par: string, id: string, date: string) {
  bureau(a, par)
  const d = propose(a, id, date)
  d.statut = "refuse"
  return { ...d }
}

const confirmes = (a: Atelier) => [...a.rdvs.values()].filter((r) => r.statut === "confirme")

export function prendreRendezVous(a: Atelier, par: string, { devis, reparateur, debut }: Obj) {
  bureau(a, par)
  const d = devisConnu(a, devis)
  if (d.statut !== "accepte") refuser("STATUT_INVALIDE")
  if (a.personnes.get(reparateur) !== "reparateur") refuser("PAS_REPARATEUR")
  if (!/^\d{4}-\d\d-\d\dT\d\d:(00|15|30|45)$/.test(debut)) refuser("HORAIRE_INVALIDE")
  const duree = (tranches(d.minutes) || 2) * 15
  const [h, m] = debut.slice(11).split(":").map(Number)
  const de = h * 60 + m
  const jour = new Date(temps(debut.slice(0, 10))).getUTCDay()
  const plages = jour === 0 || jour === 1 ? [] : jour === 6 ? [[540, 720]] : [[540, 720], [840, 1080]]
  if (!plages.some(([ouvre, ferme]) => de >= ouvre && de + duree <= ferme)) refuser("FERME")
  const fin = new Date(temps(debut) + duree * 60_000).toISOString().slice(0, 16)
  if (confirmes(a).some((r) => r.devis === devis)) refuser("DEJA_PLANIFIE")
  const croises = confirmes(a).filter((r) => r.debut < fin && debut < r.fin)
  if (croises.some((r) => r.reparateur === reparateur)) refuser("CRENEAU_PRIS")
  // Deux établis : à chaque instant où un rendez-vous commence, dans le créneau demandé.
  const instants = [debut, ...croises.map((r) => r.debut).filter((t) => t > debut)]
  if (instants.some((t) => croises.filter((r) => r.debut <= t && t < r.fin).length >= 2)) refuser("PAS_D_ETABLI")
  a.nRdv += 1
  const rdv = { id: `R-${a.nRdv}`, devis, reparateur, debut, fin, statut: "confirme" }
  a.rdvs.set(rdv.id, rdv)
  return { ...rdv }
}

export function annulerRendezVous(a: Atelier, par: string, id: string, maintenant: string) {
  const r = bureau(a, par)
  const rdv = a.rdvs.get(id) ?? refuser("INTROUVABLE")
  if (rdv.statut !== "confirme") refuser("STATUT_INVALIDE")
  if (maintenant >= rdv.debut) refuser("TROP_TARD")
  rdv.statut = "annule"
  if (r !== "gerant" && temps(rdv.debut) - temps(maintenant) < 86_400_000) devisConnu(a, rdv.devis).penalites += 1500
  return { ...rdv }
}

export const rendezVousDe = (a: Atelier, reparateur: string, jour: string) =>
  confirmes(a).filter((r) => r.reparateur === reparateur && r.debut.startsWith(jour)).sort((x, y) => x.debut.localeCompare(y.debut)).map((r) => ({ ...r }))

export function terminerReparation(a: Atelier, par: string, id: string, { date, minutes }: Obj) {
  const r = role(a, par, "gerant", "reparateur")
  const d = devisConnu(a, id)
  const rdv = confirmes(a).find((x) => x.devis === id)
  if (!rdv) refuser("PAS_PLANIFIE")
  if (r !== "gerant" && rdv.reparateur !== par) refuser("INTERDIT")
  if (date < rdv.debut.slice(0, 10)) refuser("DATE_INVALIDE")
  entier(minutes, 0)
  for (const l of d.pieces) {
    const p = piece(a, l.reference)
    p.physique -= l.quantite
    p.reserve -= l.quantite
  }
  rdv.statut = "termine"
  Object.assign(d, { statut: "termine", termineLe: date, reel: minutes })
  return { ...d }
}

function numero(a: Atelier, lettre: string, date: string) {
  const serie = `${lettre}-${date.slice(0, 4)}`
  const n = (a.series.get(serie) ?? 0) + 1
  a.series.set(serie, n)
  return `${serie}-${String(n).padStart(3, "0")}`
}

export function facturer(a: Atelier, par: string, id: string, date: string) {
  bureau(a, par)
  const d = devisConnu(a, id)
  if (d.statut !== "termine") refuser("STATUT_INVALIDE")
  if (date < d.termineLe || date < a.derniereFacture) refuser("DATE_INVALIDE")
  const mainOeuvre = Math.min(mainOeuvreDe(d.reel), d.mainOeuvre)
  const remise = d.remise > 0 ? Math.round(mainOeuvre / 10) : 0
  const ht = mainOeuvre + d.totalPieces - remise + d.penalites
  const tva = Math.round((ht - d.penalites) / 5)
  const facture = {
    numero: numero(a, "F", date), devis: id, client: d.client, date, mainOeuvre, totalPieces: d.totalPieces, remise,
    penalites: d.penalites, ht, tva, ttc: ht + tva, paye: 0, reste: ht + tva, statut: ht + tva === 0 ? "payee" : "emise",
  }
  a.factures.set(facture.numero, facture)
  a.derniereFacture = date
  d.statut = "facture"
  return { ...facture }
}

export const factureDe = (a: Atelier, n: string) => ({ ...factureConnue(a, n) })

export function payer(a: Atelier, par: string, n: string, montant: number, _date: string) {
  bureau(a, par)
  const f = factureConnue(a, n)
  if (f.statut === "annulee") refuser("STATUT_INVALIDE")
  entier(montant, 1)
  if (montant > f.reste) refuser("TROP_PAYE")
  f.paye += montant
  f.reste -= montant
  if (f.reste === 0) f.statut = "payee"
  return { ...f }
}

export function faireAvoir(a: Atelier, par: string, n: string, date: string) {
  gerant(a, par)
  const f = factureConnue(a, n)
  if (f.statut === "annulee") refuser("STATUT_INVALIDE")
  if (date < f.date) refuser("DATE_INVALIDE")
  if (jours(f.date, date) > 60) refuser("DELAI_DEPASSE")
  f.statut = "annulee"
  f.reste = 0
  const avoir = { numero: numero(a, "A", date), facture: n, date, ttc: -f.ttc, rembourse: f.paye }
  a.avoirs.push(avoir)
  return { ...avoir }
}

const euros = (c: number) => `${c < 0 ? "-" : ""}${Math.floor(Math.abs(c) / 100)},${String(Math.abs(c) % 100).padStart(2, "0")}`
const champ = (texte: string) => (/[;"]/.test(texte) ? `"${texte.replaceAll('"', '""')}"` : texte)

export function exporterMois(a: Atelier, par: string, mois: string) {
  gerant(a, par)
  const lignes = [
    ...[...a.factures.values()].map((f) => ({ numero: f.numero, date: f.date, client: f.client, montants: [f.ht, f.tva, f.ttc, f.paye] })),
    ...a.avoirs.map((v) => {
      const f = factureConnue(a, v.facture)
      return { numero: v.numero, date: v.date, client: f.client, montants: [-f.ht, -f.tva, -f.ttc, -v.rembourse] }
    }),
  ].filter((l) => l.date.startsWith(mois)).sort((x, y) => (x.date + x.numero < y.date + y.numero ? -1 : 1))
  const totaux = [0, 1, 2, 3].map((i) => lignes.reduce((s, l) => s + l.montants[i], 0))
  return [
    "numero;date;client;ht;tva;ttc;paye",
    ...lignes.map((l) => [l.numero, l.date, champ(a.clients.get(l.client)!), ...l.montants.map(euros)].join(";")),
    ["TOTAL", "", "", ...totaux.map(euros)].join(";"),
  ].map((l) => `${l}\n`).join("")
}
