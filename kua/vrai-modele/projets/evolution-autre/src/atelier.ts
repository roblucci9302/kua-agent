// Atelier de réparation : état et règles métier, voir CAHIER.md.
// Montants en centimes (entiers). Dates : "AAAA-MM-JJ" ; instants : "AAAA-MM-JJTHH:MM" (heure locale, sans changement d'heure).

export type Role = "gerant" | "reparateur" | "accueil";
export type StatutDevis = "propose" | "accepte" | "refuse" | "termine" | "facture";
export type StatutRendezVous = "confirme" | "annule" | "termine";
export type StatutFacture = "emise" | "payee" | "annulee";

export interface Personne {
  id: string;
  role: Role;
}

export interface Client {
  id: string;
  nom: string;
}

export interface Piece {
  reference: string;
  prix: number;
  physique: number;
  reserve: number;
  seuil: number;
}

export interface LignePiece {
  reference: string;
  quantite: number;
}

export interface Devis {
  id: string;
  client: string;
  appareil: string;
  date: string;
  minutes: number;
  pieces: LignePiece[];
  garantie: string | null;
  mainOeuvre: number;
  totalPieces: number;
  remise: number;
  ht: number;
  tva: number;
  ttc: number;
  penalites: number;
  statut: StatutDevis;
}

export interface RendezVous {
  id: string;
  devis: string;
  reparateur: string;
  debut: string;
  fin: string;
  statut: StatutRendezVous;
}

export interface Facture {
  numero: string;
  devis: string;
  client: string;
  date: string;
  mainOeuvre: number;
  totalPieces: number;
  remise: number;
  penalites: number;
  ht: number;
  tva: number;
  ttc: number;
  paye: number;
  reste: number;
  statut: StatutFacture;
}

export interface Avoir {
  numero: string;
  facture: string;
  date: string;
  ttc: number;
  rembourse: number;
}

interface Reparation {
  date: string;
  minutes: number;
}

export interface Atelier {
  personnes: Map<string, Personne>;
  clients: Map<string, Client>;
  pieces: Map<string, Piece>;
  devis: Map<string, Devis>;
  rendezVous: Map<string, RendezVous>;
  reparations: Map<string, Reparation>;
  factures: Map<string, Facture>;
  avoirs: Map<string, Avoir>;
  compteurs: Map<string, number>;
}

const ROLES: readonly Role[] = ["gerant", "reparateur", "accueil"];
const GERANT: readonly Role[] = ["gerant"];
const ACCUEIL_OU_GERANT: readonly Role[] = ["gerant", "accueil"];

const JOUR_MS = 86_400_000;
const JOUR_RE = /^\d{4}-\d{2}-\d{2}$/;
const INSTANT_RE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/;
const TAUX_TRANCHE = 1500; // 6000 centimes l'heure, tranches de 15 minutes
const SEUIL_GROS_DEVIS = 30000;
const PENALITE = 1500;
const DELAI_DEVIS = 30;
const DELAI_DEVIS_GARANTIE = 7;
const DELAI_GARANTIE = 90;
const DELAI_AVOIR = 60;
const FIDELITE_MIN = 3;

// ---------- Utilitaires ----------

function echec(code: string): never {
  throw Object.assign(new Error(code), { code });
}

function entier(valeur: unknown, min: number): boolean {
  return typeof valeur === "number" && Number.isInteger(valeur) && valeur >= min;
}

function pad2(n: number): string {
  return String(n).padStart(2, "0");
}

// Arrondi au centime le plus proche, le demi vers le haut (x et p positifs).
function pourcent(montant: number, p: number): number {
  return Math.floor((2 * montant * p + 100) / 200);
}

function tranches(minutes: number): number {
  return minutes === 0 ? 0 : Math.max(2, Math.ceil(minutes / 15));
}

function mainOeuvreDe(minutes: number): number {
  return tranches(minutes) * TAUX_TRANCHE;
}

function dureeRendezVous(minutes: number): number {
  return minutes === 0 ? 30 : tranches(minutes) * 15;
}

function numeroJour(jour: unknown): number {
  if (typeof jour !== "string" || !JOUR_RE.test(jour)) echec("DATE_INVALIDE");
  const [annee, mois, jo] = jour.split("-").map(Number);
  return Date.UTC(annee, mois - 1, jo) / JOUR_MS;
}

function jourDe(n: number): string {
  return new Date(n * JOUR_MS).toISOString().slice(0, 10);
}

// Minutes depuis l'époque, en heure murale (sans fuseau ni changement d'heure).
function minutesInstant(instant: unknown, code: string): number {
  if (typeof instant !== "string" || !INSTANT_RE.test(instant)) echec(code);
  const [jour, heure] = (instant as string).split("T");
  const [h, mi] = heure.split(":").map(Number);
  return numeroJour(jour) * 1440 + h * 60 + mi;
}

function instantDe(min: number): string {
  const jour = Math.floor(min / 1440);
  const reste = min - jour * 1440;
  return `${jourDe(jour)}T${pad2(Math.floor(reste / 60))}:${pad2(reste % 60)}`;
}

function intervalleRendezVous(r: RendezVous): [number, number] {
  return [minutesInstant(r.debut, "HORAIRE_INVALIDE"), minutesInstant(r.fin, "HORAIRE_INVALIDE")];
}

function chevauche(a0: number, a1: number, b0: number, b1: number): boolean {
  return a0 < b1 && b0 < a1;
}

function plagesOuvertes(jour: number): [number, number][] {
  const jourSemaine = new Date(jour * JOUR_MS).getUTCDay(); // 0 = dimanche
  if (jourSemaine === 6) return [[540, 720]];
  if (jourSemaine >= 2 && jourSemaine <= 5) return [[540, 720], [840, 1080]];
  return [];
}

function numeroter(atelier: Atelier, prefixe: string): string {
  const n = (atelier.compteurs.get(prefixe) ?? 0) + 1;
  atelier.compteurs.set(prefixe, n);
  return `${prefixe}-${n}`;
}

function numeroterAnnee(atelier: Atelier, prefixe: string, date: string): string {
  const annee = date.slice(0, 4);
  const cle = `${prefixe}-${annee}`;
  const n = (atelier.compteurs.get(cle) ?? 0) + 1;
  atelier.compteurs.set(cle, n);
  return `${prefixe}-${annee}-${String(n).padStart(3, "0")}`;
}

function auteur(atelier: Atelier, par: string): Personne {
  const personne = atelier.personnes.get(par);
  if (!personne) echec("PERSONNE_INCONNUE");
  return personne;
}

function exiger(atelier: Atelier, par: string, roles: readonly Role[]): Personne {
  const personne = auteur(atelier, par);
  if (!roles.includes(personne.role)) echec("INTERDIT");
  return personne;
}

function pieceDe(atelier: Atelier, reference: string): Piece {
  const piece = atelier.pieces.get(reference);
  if (!piece) echec("PIECE_INCONNUE");
  return piece;
}

function devisDeId(atelier: Atelier, id: string): Devis {
  const devis = atelier.devis.get(id);
  if (!devis) echec("INTROUVABLE");
  return devis;
}

function rendezVousConfirme(atelier: Atelier, devisId: string): RendezVous | undefined {
  for (const r of atelier.rendezVous.values()) {
    if (r.devis === devisId && r.statut === "confirme") return r;
  }
  return undefined;
}

function fidelite(atelier: Atelier, client: string): number {
  let n = 0;
  for (const f of atelier.factures.values()) {
    if (f.client === client && f.statut === "payee") n++;
  }
  return n;
}

// ---------- Atelier, personnes, clients, pièces ----------

export function creerAtelier(): Atelier {
  return {
    personnes: new Map(),
    clients: new Map(),
    pieces: new Map(),
    devis: new Map(),
    rendezVous: new Map(),
    reparations: new Map(),
    factures: new Map(),
    avoirs: new Map(),
    compteurs: new Map(),
  };
}

export function ajouterPersonne(atelier: Atelier, { id, role }: { id: string; role: Role }): Personne {
  if (!ROLES.includes(role)) echec("ROLE_INCONNU");
  if (atelier.personnes.has(id)) echec("DEJA_EXISTANT");
  const personne = { id, role };
  atelier.personnes.set(id, personne);
  return personne;
}

export function ajouterClient(atelier: Atelier, par: string, { id, nom }: { id: string; nom: string }): Client {
  exiger(atelier, par, ACCUEIL_OU_GERANT);
  if (atelier.clients.has(id)) echec("DEJA_EXISTANT");
  if (typeof nom !== "string" || nom.trim() === "") echec("NOM_VIDE");
  const client = { id, nom };
  atelier.clients.set(id, client);
  return client;
}

export function ajouterPiece(
  atelier: Atelier,
  par: string,
  { reference, prix, quantite, seuil }: { reference: string; prix: number; quantite: number; seuil: number },
): Piece {
  exiger(atelier, par, GERANT);
  if (atelier.pieces.has(reference)) echec("DEJA_EXISTANT");
  if (!entier(prix, 1) || !entier(quantite, 0) || !entier(seuil, 0)) echec("VALEUR_INVALIDE");
  const piece: Piece = { reference, prix, physique: quantite, reserve: 0, seuil };
  atelier.pieces.set(reference, piece);
  return piece;
}

export function changerPrix(atelier: Atelier, par: string, reference: string, prix: number): Piece {
  exiger(atelier, par, GERANT);
  const piece = pieceDe(atelier, reference);
  if (!entier(prix, 1)) echec("VALEUR_INVALIDE");
  piece.prix = prix;
  return piece;
}

export function recevoir(atelier: Atelier, par: string, reference: string, quantite: number): Stock {
  exiger(atelier, par, GERANT);
  const piece = pieceDe(atelier, reference);
  if (!entier(quantite, 1)) echec("VALEUR_INVALIDE");
  piece.physique += quantite;
  return stockDe(atelier, reference);
}

export interface Stock {
  physique: number;
  reserve: number;
  disponible: number;
}

export function stockDe(atelier: Atelier, reference: string): Stock {
  const piece = pieceDe(atelier, reference);
  return { physique: piece.physique, reserve: piece.reserve, disponible: piece.physique - piece.reserve };
}

export function aCommander(atelier: Atelier): string[] {
  const refs: string[] = [];
  for (const piece of atelier.pieces.values()) {
    if (piece.physique - piece.reserve <= piece.seuil) refs.push(piece.reference);
  }
  return refs.sort();
}

// ---------- Devis ----------

export interface DemandeDevis {
  client: string;
  appareil: string;
  date: string;
  minutes: number;
  pieces?: LignePiece[];
  garantie?: string | null;
}

// Vérifie une garantie et rend les quantités de pièces figurant sur la facture d'origine.
function verifierGarantie(
  atelier: Atelier,
  numero: string,
  client: string,
  appareil: string,
  date: string,
): Map<string, number> {
  const facture = atelier.factures.get(numero);
  if (!facture || facture.statut !== "payee" || facture.client !== client) echec("GARANTIE_REFUSEE");
  const origine = atelier.devis.get(facture.devis);
  if (!origine || origine.appareil !== appareil) echec("GARANTIE_REFUSEE");
  const jours = numeroJour(date) - numeroJour(facture.date);
  if (jours < 0 || jours > DELAI_GARANTIE) echec("GARANTIE_REFUSEE");
  return new Map(origine.pieces.map((l) => [l.reference, l.quantite]));
}

export function creerDevis(atelier: Atelier, par: string, demande: DemandeDevis): Devis {
  auteur(atelier, par); // tout employé connu peut créer un devis
  const { client, appareil, date, minutes, pieces = [], garantie = null } = demande;
  if (!atelier.clients.has(client)) echec("CLIENT_INCONNU");
  if (typeof appareil !== "string" || appareil.trim() === "") echec("APPAREIL_VIDE");
  if (!entier(minutes, 0)) echec("VALEUR_INVALIDE");

  const quantites = new Map<string, number>();
  for (const { reference, quantite } of pieces) {
    if (!entier(quantite, 1)) echec("VALEUR_INVALIDE");
    pieceDe(atelier, reference);
    quantites.set(reference, (quantites.get(reference) ?? 0) + quantite);
  }
  const lignes: LignePiece[] = [...quantites].map(([reference, quantite]) => ({ reference, quantite }));
  if (minutes === 0 && lignes.length === 0) echec("DEVIS_VIDE");
  numeroJour(date);

  const sousGarantie = garantie !== null;
  const origine = garantie !== null
    ? verifierGarantie(atelier, garantie, client, appareil, date)
    : new Map<string, number>();

  const mainOeuvre = sousGarantie ? 0 : mainOeuvreDe(minutes);
  const remise = !sousGarantie && fidelite(atelier, client) >= FIDELITE_MIN ? pourcent(mainOeuvre, 10) : 0;
  let totalPieces = 0;
  for (const { reference, quantite } of lignes) {
    const offertes = Math.min(quantite, origine.get(reference) ?? 0);
    totalPieces += (quantite - offertes) * pieceDe(atelier, reference).prix;
  }
  const ht = mainOeuvre + totalPieces - remise;
  const tva = pourcent(ht, 20);
  const devis: Devis = {
    id: numeroter(atelier, "D"),
    client,
    appareil,
    date,
    minutes,
    pieces: lignes,
    garantie,
    mainOeuvre,
    totalPieces,
    remise,
    ht,
    tva,
    ttc: ht + tva,
    penalites: 0,
    statut: "propose",
  };
  atelier.devis.set(devis.id, devis);
  return devis;
}

export function devisDe(atelier: Atelier, id: string): Devis | undefined {
  return atelier.devis.get(id);
}

export function accepterDevis(atelier: Atelier, par: string, id: string, date: string): Devis {
  const personne = exiger(atelier, par, ACCUEIL_OU_GERANT);
  const devis = devisDeId(atelier, id);
  if (devis.ttc > SEUIL_GROS_DEVIS && personne.role !== "gerant") echec("INTERDIT");
  if (devis.statut !== "propose") echec("STATUT_INVALIDE");
  const jours = numeroJour(date) - numeroJour(devis.date);
  if (jours < 0) echec("DATE_INVALIDE");
  const delai = devis.garantie !== null ? DELAI_DEVIS_GARANTIE : DELAI_DEVIS;
  if (jours > delai) echec("DEVIS_EXPIRE");
  for (const { reference, quantite } of devis.pieces) {
    const piece = pieceDe(atelier, reference);
    if (piece.physique - piece.reserve < quantite) echec("STOCK_INSUFFISANT");
  }
  for (const { reference, quantite } of devis.pieces) {
    pieceDe(atelier, reference).reserve += quantite;
  }
  devis.statut = "accepte";
  return devis;
}

export function refuserDevis(atelier: Atelier, par: string, id: string, date: string): Devis {
  exiger(atelier, par, ACCUEIL_OU_GERANT);
  const devis = devisDeId(atelier, id);
  if (devis.statut !== "propose") echec("STATUT_INVALIDE");
  if (numeroJour(date) < numeroJour(devis.date)) echec("DATE_INVALIDE");
  devis.statut = "refuse";
  return devis;
}

// ---------- Rendez-vous ----------

export function prendreRendezVous(
  atelier: Atelier,
  par: string,
  { devis: devisId, reparateur, debut }: { devis: string; reparateur: string; debut: string },
): RendezVous {
  exiger(atelier, par, ACCUEIL_OU_GERANT);
  const devis = devisDeId(atelier, devisId);
  if (devis.statut !== "accepte") echec("STATUT_INVALIDE");
  const personne = atelier.personnes.get(reparateur);
  if (!personne || personne.role !== "reparateur") echec("PAS_REPARATEUR");
  if (rendezVousConfirme(atelier, devisId)) echec("DEJA_PLANIFIE");

  const debutMin = minutesInstant(debut, "HORAIRE_INVALIDE");
  if (debutMin % 15 !== 0) echec("HORAIRE_INVALIDE");
  const duree = dureeRendezVous(devis.minutes);
  const finMin = debutMin + duree;

  const jour = Math.floor(debutMin / 1440);
  const debutJour = debutMin - jour * 1440;
  const finJour = debutJour + duree;
  if (!plagesOuvertes(jour).some(([ouverture, fermeture]) => debutJour >= ouverture && finJour <= fermeture)) {
    echec("FERME");
  }

  const confirmes = [...atelier.rendezVous.values()]
    .filter((r) => r.statut === "confirme")
    .map((r) => {
      const [a, b] = intervalleRendezVous(r);
      return { reparateur: r.reparateur, a, b };
    });
  const qui = confirmes.filter((r) => chevauche(r.a, r.b, debutMin, finMin));
  if (qui.some((r) => r.reparateur === reparateur)) echec("CRENEAU_PRIS");

  // Au plus deux rendez-vous simultanés : on contrôle chaque instant où un rendez-vous commence.
  const instants = [debutMin, ...qui.map((r) => r.a).filter((a) => a > debutMin && a < finMin)];
  for (const t of instants) {
    const presents = qui.filter((r) => r.a <= t && t < r.b).length + 1;
    if (presents > 2) echec("PAS_D_ETABLI");
  }

  const rdv: RendezVous = {
    id: numeroter(atelier, "R"),
    devis: devisId,
    reparateur,
    debut,
    fin: instantDe(finMin),
    statut: "confirme",
  };
  atelier.rendezVous.set(rdv.id, rdv);
  return rdv;
}

export function annulerRendezVous(atelier: Atelier, par: string, id: string, maintenant: string): RendezVous {
  const personne = exiger(atelier, par, ACCUEIL_OU_GERANT);
  const rdv = atelier.rendezVous.get(id);
  if (!rdv) echec("INTROUVABLE");
  if (rdv.statut !== "confirme") echec("STATUT_INVALIDE");
  const debutMin = minutesInstant(rdv.debut, "HORAIRE_INVALIDE");
  const maintenantMin = minutesInstant(maintenant, "DATE_INVALIDE");
  if (maintenantMin >= debutMin) echec("TROP_TARD");

  if (personne.role !== "gerant" && debutMin - maintenantMin < 1440) {
    const devis = atelier.devis.get(rdv.devis);
    if (devis) devis.penalites += PENALITE;
  }
  rdv.statut = "annule";
  return rdv;
}

export function rendezVousDe(atelier: Atelier, reparateur: string, jour: string): RendezVous[] {
  return [...atelier.rendezVous.values()]
    .filter((r) => r.reparateur === reparateur && r.statut === "confirme" && r.debut.slice(0, 10) === jour)
    .sort((a, b) => (a.debut < b.debut ? -1 : a.debut > b.debut ? 1 : 0));
}

// ---------- Réparation ----------

export function terminerReparation(
  atelier: Atelier,
  par: string,
  id: string,
  { date, minutes }: { date: string; minutes: number },
): Devis {
  const personne = auteur(atelier, par);
  if (personne.role === "accueil") echec("INTERDIT");
  const devis = devisDeId(atelier, id);
  const rdv = rendezVousConfirme(atelier, id);
  if (!rdv) echec("PAS_PLANIFIE");
  if (personne.role === "reparateur" && rdv.reparateur !== par) echec("INTERDIT");
  if (!entier(minutes, 0)) echec("VALEUR_INVALIDE");
  if (numeroJour(date) < numeroJour(rdv.debut.slice(0, 10))) echec("DATE_INVALIDE");

  devis.statut = "termine";
  rdv.statut = "termine";
  for (const { reference, quantite } of devis.pieces) {
    const piece = pieceDe(atelier, reference);
    piece.physique -= quantite;
    piece.reserve -= quantite;
  }
  atelier.reparations.set(id, { date, minutes });
  return devis;
}

// ---------- Factures et paiements ----------

export function facturer(atelier: Atelier, par: string, id: string, date: string): Facture {
  exiger(atelier, par, ACCUEIL_OU_GERANT);
  const devis = devisDeId(atelier, id);
  if (devis.statut !== "termine") echec("STATUT_INVALIDE");
  const reparation = atelier.reparations.get(id);
  if (!reparation) echec("STATUT_INVALIDE");
  if (numeroJour(date) < numeroJour(reparation.date)) echec("DATE_INVALIDE");
  let derniere = "";
  for (const f of atelier.factures.values()) if (f.date > derniere) derniere = f.date;
  if (derniere && numeroJour(date) < numeroJour(derniere)) echec("DATE_INVALIDE");

  const mainOeuvre = Math.min(mainOeuvreDe(reparation.minutes), devis.mainOeuvre);
  const remise = devis.remise > 0 ? pourcent(mainOeuvre, 10) : 0;
  const totalPieces = devis.totalPieces;
  const penalites = devis.penalites;
  const ht = mainOeuvre + totalPieces - remise + penalites;
  const tva = pourcent(mainOeuvre + totalPieces - remise, 20);
  const ttc = ht + tva;

  const facture: Facture = {
    numero: numeroterAnnee(atelier, "F", date),
    devis: id,
    client: devis.client,
    date,
    mainOeuvre,
    totalPieces,
    remise,
    penalites,
    ht,
    tva,
    ttc,
    paye: 0,
    reste: ttc,
    statut: ttc === 0 ? "payee" : "emise",
  };
  devis.statut = "facture";
  atelier.factures.set(facture.numero, facture);
  return facture;
}

export function factureDe(atelier: Atelier, numero: string): Facture | undefined {
  return atelier.factures.get(numero);
}

export function payer(atelier: Atelier, par: string, numero: string, montant: number, date: string): Facture {
  exiger(atelier, par, ACCUEIL_OU_GERANT);
  const facture = atelier.factures.get(numero);
  if (!facture) echec("INTROUVABLE");
  if (facture.statut === "annulee") echec("STATUT_INVALIDE");
  if (!entier(montant, 1)) echec("VALEUR_INVALIDE");
  if (montant > facture.reste) echec("TROP_PAYE");
  facture.paye += montant;
  facture.reste -= montant;
  if (facture.reste === 0) facture.statut = "payee";
  return facture;
}

export function faireAvoir(atelier: Atelier, par: string, numero: string, date: string): Avoir {
  exiger(atelier, par, GERANT);
  const facture = atelier.factures.get(numero);
  if (!facture) echec("INTROUVABLE");
  if (facture.statut === "annulee") echec("STATUT_INVALIDE");
  const jours = numeroJour(date) - numeroJour(facture.date);
  if (jours < 0) echec("DATE_INVALIDE");
  if (jours > DELAI_AVOIR) echec("DELAI_DEPASSE");

  const avoir: Avoir = {
    numero: numeroterAnnee(atelier, "A", date),
    facture: numero,
    date,
    ttc: 0 - facture.ttc,
    rembourse: facture.paye,
  };
  facture.statut = "annulee";
  facture.reste = 0;
  atelier.avoirs.set(avoir.numero, avoir);
  return avoir;
}

// ---------- Export ----------

// Montant en centimes -> "12,34" ; négatif -> "-12,34".
function euros(centimes: number): string {
  const signe = centimes < 0 ? "-" : "";
  const abs = Math.abs(centimes);
  return `${signe}${Math.floor(abs / 100)},${pad2(abs % 100)}`;
}

function texteCsv(valeur: string): string {
  return /[;"]/.test(valeur) ? `"${valeur.replace(/"/g, '""')}"` : valeur;
}

function comparer(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

export function exporterMois(atelier: Atelier, par: string, mois: string): string {
  exiger(atelier, par, GERANT);
  const nomClient = (id: string): string => atelier.clients.get(id)?.nom ?? id;

  interface Ligne {
    numero: string;
    date: string;
    client: string;
    ht: number;
    tva: number;
    ttc: number;
    paye: number;
  }
  const lignes: Ligne[] = [];
  for (const f of atelier.factures.values()) {
    if (f.date.slice(0, 7) !== mois) continue;
    lignes.push({ numero: f.numero, date: f.date, client: nomClient(f.client), ht: f.ht, tva: f.tva, ttc: f.ttc, paye: f.paye });
  }
  for (const a of atelier.avoirs.values()) {
    if (a.date.slice(0, 7) !== mois) continue;
    const f = atelier.factures.get(a.facture);
    if (!f) continue;
    lignes.push({
      numero: a.numero,
      date: a.date,
      client: nomClient(f.client),
      ht: 0 - f.ht,
      tva: 0 - f.tva,
      ttc: a.ttc,
      paye: 0 - a.rembourse,
    });
  }
  lignes.sort((a, b) => comparer(a.date, b.date) || comparer(a.numero, b.numero));

  let ht = 0;
  let tva = 0;
  let ttc = 0;
  let paye = 0;
  let sortie = "numero;date;client;ht;tva;ttc;paye\n";
  for (const l of lignes) {
    ht += l.ht;
    tva += l.tva;
    ttc += l.ttc;
    paye += l.paye;
    sortie += `${l.numero};${l.date};${texteCsv(l.client)};${euros(l.ht)};${euros(l.tva)};${euros(l.ttc)};${euros(l.paye)}\n`;
  }
  sortie += `TOTAL;;;${euros(ht)};${euros(tva)};${euros(ttc)};${euros(paye)}\n`;
  return sortie;
}
