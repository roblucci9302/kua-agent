import { enEuros, enInstant, enMinutes, jourDeSemaine, joursEntre, mainOeuvrePour, pourcentage, tranches } from "./calculs.ts";
import type { Atelier, Avoir, Devis, Facture, LignePiece, Piece, RendezVous, Role } from "./types.ts";

export type { Atelier, Avoir, Devis, Facture, LignePiece, RendezVous, Role };

const ROLES: readonly string[] = ["gerant", "reparateur", "accueil"];
const GUICHET: readonly Role[] = ["accueil", "gerant"];
const GERANT: readonly Role[] = ["gerant"];

// --- Refus et vérifications communes ---

function refus(code: string): Error & { code: string } {
  return Object.assign(new Error(code), { code });
}

function exiger(condition: boolean, code: string): asserts condition {
  if (!condition) throw refus(code);
}

function trouver<T>(table: Map<string, T>, cle: string, code = "INTROUVABLE"): T {
  const valeur = table.get(cle);
  exiger(valeur !== undefined, code);
  return valeur;
}

function autoriser(atelier: Atelier, par: string, roles: readonly Role[]): Role {
  const role = trouver(atelier.personnes, par, "PERSONNE_INCONNUE");
  exiger(roles.includes(role), "INTERDIT");
  return role;
}

function exigerEntier(valeur: number, minimum: number): void {
  exiger(Number.isSafeInteger(valeur) && valeur >= minimum, "VALEUR_INVALIDE");
}

function trouverPiece(atelier: Atelier, reference: string): Piece {
  return trouver(atelier.pieces, reference, "PIECE_INCONNUE");
}

function prochainNumero(atelier: Atelier, prefixe: "F" | "A", date: string): string {
  const serie = `${prefixe}-${date.slice(0, 4)}`;
  const rang = (atelier.compteurs.get(serie) ?? 0) + 1;
  atelier.compteurs.set(serie, rang);
  return `${serie}-${String(rang).padStart(3, "0")}`;
}

// --- Personnes, clients, pièces ---

export function creerAtelier(): Atelier {
  return {
    personnes: new Map(),
    clients: new Map(),
    pieces: new Map(),
    devis: new Map(),
    rendezVous: new Map(),
    factures: new Map(),
    avoirs: [],
    compteurs: new Map(),
    derniereDateFacture: "",
  };
}

export function ajouterPersonne(atelier: Atelier, { id, role }: { id: string; role: Role }): void {
  exiger(ROLES.includes(role), "ROLE_INCONNU");
  exiger(!atelier.personnes.has(id), "DEJA_EXISTANT");
  atelier.personnes.set(id, role);
}

export function ajouterClient(atelier: Atelier, par: string, { id, nom }: { id: string; nom: string }): void {
  autoriser(atelier, par, GUICHET);
  exiger(!atelier.clients.has(id), "DEJA_EXISTANT");
  exiger(nom.trim() !== "", "NOM_VIDE");
  atelier.clients.set(id, nom);
}

export function ajouterPiece(
  atelier: Atelier,
  par: string,
  { reference, prix, quantite, seuil }: { reference: string; prix: number; quantite: number; seuil: number },
): void {
  autoriser(atelier, par, GERANT);
  exiger(!atelier.pieces.has(reference), "DEJA_EXISTANT");
  exigerEntier(prix, 1);
  exigerEntier(quantite, 0);
  exigerEntier(seuil, 0);
  atelier.pieces.set(reference, { prix, physique: quantite, reserve: 0, seuil });
}

export function changerPrix(atelier: Atelier, par: string, reference: string, prix: number): void {
  autoriser(atelier, par, GERANT);
  const piece = trouverPiece(atelier, reference);
  exigerEntier(prix, 1);
  piece.prix = prix;
}

export function recevoir(atelier: Atelier, par: string, reference: string, quantite: number): void {
  autoriser(atelier, par, GERANT);
  const piece = trouverPiece(atelier, reference);
  exigerEntier(quantite, 1);
  piece.physique += quantite;
}

export function stockDe(atelier: Atelier, reference: string): { physique: number; reserve: number; disponible: number } {
  const { physique, reserve } = trouverPiece(atelier, reference);
  return { physique, reserve, disponible: physique - reserve };
}

export function aCommander(atelier: Atelier): string[] {
  return [...atelier.pieces]
    .filter(([, piece]) => piece.physique - piece.reserve <= piece.seuil)
    .map(([reference]) => reference)
    .sort();
}

// --- Devis ---

/** Vérifie les lignes demandées et réunit celles d'une même référence. */
function regrouper(atelier: Atelier, pieces: LignePiece[]): LignePiece[] {
  const quantites = new Map<string, number>();
  for (const { reference, quantite } of pieces) {
    exigerEntier(quantite, 1);
    trouverPiece(atelier, reference);
    quantites.set(reference, (quantites.get(reference) ?? 0) + quantite);
  }
  return [...quantites].map(([reference, quantite]) => ({ reference, quantite }));
}

/** Les pièces de la facture d'origine, si la garantie s'applique. */
function piecesGaranties(atelier: Atelier, numero: string, client: string, appareil: string, date: string): LignePiece[] {
  const facture = trouver(atelier.factures, numero, "GARANTIE_REFUSEE");
  const origine = trouver(atelier.devis, facture.devis).devis;
  const age = joursEntre(facture.date, date);
  exiger(
    facture.statut === "payee" && facture.client === client && origine.appareil === appareil && age >= 0 && age <= 90,
    "GARANTIE_REFUSEE",
  );
  return origine.pieces;
}

export function creerDevis(
  atelier: Atelier,
  par: string,
  demande: { client: string; appareil: string; date: string; minutes: number; pieces: LignePiece[]; garantie?: string | null },
): Devis {
  autoriser(atelier, par, ["accueil", "gerant", "reparateur"]);
  const { client, appareil, date, minutes } = demande;
  const garantie = demande.garantie ?? null;
  exiger(atelier.clients.has(client), "CLIENT_INCONNU");
  exiger(appareil.trim() !== "", "APPAREIL_VIDE");
  exigerEntier(minutes, 0);
  const pieces = regrouper(atelier, demande.pieces);
  exiger(minutes > 0 || pieces.length > 0, "DEVIS_VIDE");

  const offertes = garantie === null ? [] : piecesGaranties(atelier, garantie, client, appareil, date);
  const totalPieces = pieces.reduce((total, { reference, quantite }) => {
    const offerte = offertes.find((ligne) => ligne.reference === reference)?.quantite ?? 0;
    return total + Math.max(0, quantite - offerte) * trouverPiece(atelier, reference).prix;
  }, 0);
  const mainOeuvre = garantie === null ? mainOeuvrePour(minutes) : 0;
  const payees = [...atelier.factures.values()].filter((f) => f.client === client && f.statut === "payee");
  const remise = payees.length >= 3 ? pourcentage(mainOeuvre, 10) : 0;
  const ht = mainOeuvre + totalPieces - remise;
  const tva = pourcentage(ht, 20);

  const devis: Devis = {
    id: `D-${atelier.devis.size + 1}`,
    client,
    appareil,
    date,
    minutes,
    pieces,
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
  // Le prix du jour est figé dans totalPieces : la facture le reprend tel quel.
  atelier.devis.set(devis.id, { devis, termineLe: null, minutesReelles: 0 });
  return structuredClone(devis);
}

export function devisDe(atelier: Atelier, id: string): Devis {
  return structuredClone(trouver(atelier.devis, id).devis);
}

function exigerReponsePossible(devis: Devis, date: string): void {
  exiger(devis.statut === "propose", "STATUT_INVALIDE");
  exiger(joursEntre(devis.date, date) >= 0, "DATE_INVALIDE");
}

export function accepterDevis(atelier: Atelier, par: string, id: string, date: string): Devis {
  const role = autoriser(atelier, par, GUICHET);
  const { devis } = trouver(atelier.devis, id);
  exiger(role === "gerant" || devis.ttc <= 30000, "INTERDIT");
  exigerReponsePossible(devis, date);
  exiger(joursEntre(devis.date, date) <= (devis.garantie === null ? 30 : 7), "DEVIS_EXPIRE");

  // Tout le stock est vérifié avant la première réservation.
  for (const { reference, quantite } of devis.pieces) {
    exiger(stockDe(atelier, reference).disponible >= quantite, "STOCK_INSUFFISANT");
  }
  for (const { reference, quantite } of devis.pieces) {
    trouverPiece(atelier, reference).reserve += quantite;
  }
  devis.statut = "accepte";
  return structuredClone(devis);
}

export function refuserDevis(atelier: Atelier, par: string, id: string, date: string): Devis {
  autoriser(atelier, par, GUICHET);
  const { devis } = trouver(atelier.devis, id);
  exigerReponsePossible(devis, date);
  devis.statut = "refuse";
  return structuredClone(devis);
}

// --- Rendez-vous ---

function rendezVousConfirmes(atelier: Atelier): RendezVous[] {
  return [...atelier.rendezVous.values()].filter((r) => r.statut === "confirme");
}

function exigerOuvert(debut: number, fin: number, instant: string): void {
  const jour = jourDeSemaine(instant);
  const minuit = enMinutes(instant.slice(0, 10));
  const plages = jour === 6 ? [[9, 12]] : jour >= 2 ? [[9, 12], [14, 18]] : [];
  exiger(
    plages.some(([ouverture, fermeture]) => debut >= minuit + ouverture * 60 && fin <= minuit + fermeture * 60),
    "FERME",
  );
}

/** Refuse le créneau si le réparateur est pris ou si les deux établis le sont à un moment. */
function exigerCreneauLibre(atelier: Atelier, reparateur: string, debut: number, fin: number): void {
  const simultanes = rendezVousConfirmes(atelier)
    .map((r) => ({ reparateur: r.reparateur, debut: enMinutes(r.debut), fin: enMinutes(r.fin) }))
    .filter((r) => r.debut < fin && debut < r.fin);
  exiger(!simultanes.some((r) => r.reparateur === reparateur), "CRENEAU_PRIS");

  // L'occupation n'augmente qu'au début d'un rendez-vous : ce sont les seuls instants à regarder.
  const instants = [debut, ...simultanes.map((r) => r.debut).filter((i) => i > debut)];
  exiger(
    instants.every((i) => simultanes.filter((r) => r.debut <= i && i < r.fin).length < 2),
    "PAS_D_ETABLI",
  );
}

export function prendreRendezVous(
  atelier: Atelier,
  par: string,
  { devis: idDevis, reparateur, debut }: { devis: string; reparateur: string; debut: string },
): RendezVous {
  autoriser(atelier, par, GUICHET);
  const { devis } = trouver(atelier.devis, idDevis);
  exiger(devis.statut === "accepte", "STATUT_INVALIDE");
  exiger(atelier.personnes.get(reparateur) === "reparateur", "PAS_REPARATEUR");
  exiger(/^\d{4}-\d{2}-\d{2}T\d{2}:(00|15|30|45)$/.test(debut), "HORAIRE_INVALIDE");

  const depart = enMinutes(debut);
  const fin = depart + (devis.minutes === 0 ? 30 : tranches(devis.minutes) * 15);
  exigerOuvert(depart, fin, debut);
  exiger(!rendezVousConfirmes(atelier).some((r) => r.devis === idDevis), "DEJA_PLANIFIE");
  exigerCreneauLibre(atelier, reparateur, depart, fin);

  const rendezVous: RendezVous = {
    id: `R-${atelier.rendezVous.size + 1}`,
    devis: idDevis,
    reparateur,
    debut,
    fin: enInstant(fin),
    statut: "confirme",
  };
  atelier.rendezVous.set(rendezVous.id, rendezVous);
  return structuredClone(rendezVous);
}

export function annulerRendezVous(atelier: Atelier, par: string, id: string, maintenant: string): RendezVous {
  const role = autoriser(atelier, par, GUICHET);
  const rendezVous = trouver(atelier.rendezVous, id);
  exiger(rendezVous.statut === "confirme", "STATUT_INVALIDE");
  const preavis = enMinutes(rendezVous.debut) - enMinutes(maintenant);
  exiger(preavis > 0, "TROP_TARD");

  rendezVous.statut = "annule";
  if (role !== "gerant" && preavis < 24 * 60) {
    trouver(atelier.devis, rendezVous.devis).devis.penalites += 1500;
  }
  return structuredClone(rendezVous);
}

export function rendezVousDe(atelier: Atelier, reparateur: string, jour: string): RendezVous[] {
  const duJour = rendezVousConfirmes(atelier)
    .filter((r) => r.reparateur === reparateur && r.debut.startsWith(`${jour}T`))
    .sort((a, b) => enMinutes(a.debut) - enMinutes(b.debut));
  return structuredClone(duJour);
}

// --- Réparation ---

export function terminerReparation(
  atelier: Atelier,
  par: string,
  idDevis: string,
  { date, minutes }: { date: string; minutes: number },
): Devis {
  const role = autoriser(atelier, par, ["gerant", "reparateur"]);
  const dossier = trouver(atelier.devis, idDevis);
  const rendezVous = rendezVousConfirmes(atelier).find((r) => r.devis === idDevis);
  exiger(rendezVous !== undefined, "PAS_PLANIFIE");
  exiger(role === "gerant" || rendezVous.reparateur === par, "INTERDIT");
  exiger(joursEntre(rendezVous.debut.slice(0, 10), date) >= 0, "DATE_INVALIDE");
  exigerEntier(minutes, 0);

  const { devis } = dossier;
  for (const { reference, quantite } of devis.pieces) {
    const piece = trouverPiece(atelier, reference);
    piece.physique -= quantite;
    piece.reserve -= quantite;
  }
  devis.statut = "termine";
  rendezVous.statut = "termine";
  dossier.termineLe = date;
  // Le temps réel ne sert qu'à la facture : devis.minutes reste le temps prévu.
  dossier.minutesReelles = minutes;
  return structuredClone(devis);
}

// --- Factures, paiements, avoirs ---

export function facturer(atelier: Atelier, par: string, idDevis: string, date: string): Facture {
  autoriser(atelier, par, GUICHET);
  const { devis, termineLe, minutesReelles } = trouver(atelier.devis, idDevis);
  exiger(devis.statut === "termine" && termineLe !== null, "STATUT_INVALIDE");
  exiger(
    joursEntre(termineLe, date) >= 0 &&
      (atelier.derniereDateFacture === "" || joursEntre(atelier.derniereDateFacture, date) >= 0),
    "DATE_INVALIDE",
  );

  const { totalPieces, penalites } = devis;
  const mainOeuvre = Math.min(mainOeuvrePour(minutesReelles), devis.mainOeuvre);
  const remise = devis.remise > 0 ? pourcentage(mainOeuvre, 10) : 0;
  const ht = mainOeuvre + totalPieces - remise + penalites;
  const tva = pourcentage(ht - penalites, 20);
  const ttc = ht + tva;
  const facture: Facture = {
    numero: prochainNumero(atelier, "F", date),
    devis: idDevis,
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
    // Rien à payer (garantie) : aucun paiement ne pourrait la solder.
    statut: ttc === 0 ? "payee" : "emise",
  };
  atelier.factures.set(facture.numero, facture);
  atelier.derniereDateFacture = date;
  devis.statut = "facture";
  return structuredClone(facture);
}

export function factureDe(atelier: Atelier, numero: string): Facture {
  return structuredClone(trouver(atelier.factures, numero));
}

export function payer(atelier: Atelier, par: string, numero: string, montant: number, _date: string): Facture {
  autoriser(atelier, par, GUICHET);
  const facture = trouver(atelier.factures, numero);
  exiger(facture.statut !== "annulee", "STATUT_INVALIDE");
  exigerEntier(montant, 1);
  exiger(montant <= facture.reste, "TROP_PAYE");

  facture.paye += montant;
  facture.reste -= montant;
  if (facture.reste === 0) facture.statut = "payee";
  return structuredClone(facture);
}

export function faireAvoir(atelier: Atelier, par: string, numero: string, date: string): Avoir {
  autoriser(atelier, par, GERANT);
  const facture = trouver(atelier.factures, numero);
  exiger(facture.statut !== "annulee", "STATUT_INVALIDE");
  const age = joursEntre(facture.date, date);
  exiger(age >= 0, "DATE_INVALIDE");
  exiger(age <= 60, "DELAI_DEPASSE");

  const avoir: Avoir = {
    numero: prochainNumero(atelier, "A", date),
    facture: numero,
    date,
    ttc: 0 - facture.ttc,
    rembourse: facture.paye,
  };
  atelier.avoirs.push(avoir);
  facture.statut = "annulee";
  facture.reste = 0;
  return structuredClone(avoir);
}

// --- Export ---

function champ(texte: string): string {
  return /[;"]/.test(texte) ? `"${texte.replaceAll('"', '""')}"` : texte;
}

function comparer(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

export function exporterMois(atelier: Atelier, par: string, mois: string): string {
  autoriser(atelier, par, GERANT);
  const factures = [...atelier.factures.values()].map((f) => ({
    numero: f.numero,
    date: f.date,
    client: f.client,
    montants: [f.ht, f.tva, f.ttc, f.paye],
  }));
  const avoirs = atelier.avoirs.map((a) => {
    const facture = trouver(atelier.factures, a.facture);
    return {
      numero: a.numero,
      date: a.date,
      client: facture.client,
      montants: [0 - facture.ht, 0 - facture.tva, a.ttc, 0 - a.rembourse],
    };
  });
  const ecritures = [...factures, ...avoirs]
    .filter((e) => e.date.startsWith(`${mois}-`))
    .sort((a, b) => comparer(a.date, b.date) || comparer(a.numero, b.numero));

  const totaux = [0, 0, 0, 0];
  const lignes = ecritures.map(({ numero, date, client, montants }) => {
    montants.forEach((montant, i) => (totaux[i] += montant));
    const nom = champ(trouver(atelier.clients, client));
    return [numero, date, nom, ...montants.map(enEuros)].join(";");
  });
  return ["numero;date;client;ht;tva;ttc;paye", ...lignes, ["TOTAL", "", "", ...totaux.map(enEuros)].join(";")]
    .map((ligne) => `${ligne}\n`)
    .join("");
}
