export type Role = "gerant" | "reparateur" | "accueil";

export interface Personne {
  id: string;
  role: Role;
}

export interface Client {
  id: string;
  nom: string;
}

export interface PieceStock {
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

export type StatutDevis = "propose" | "accepte" | "refuse" | "termine" | "facture";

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

export interface NouveauDevis {
  client: string;
  appareil: string;
  date: string;
  minutes: number;
  pieces: LignePiece[];
  garantie?: string;
}

export type StatutRendezVous = "confirme" | "annule" | "termine";

export interface RendezVous {
  id: string;
  devis: string;
  reparateur: string;
  debut: string;
  fin: string;
  statut: StatutRendezVous;
}

export type StatutFacture = "emise" | "payee" | "annulee";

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

export interface Reparation {
  date: string;
  minutes: number;
}

export interface Compteurs {
  devis: number;
  rdv: number;
  factures: Map<number, number>;
  avoirs: Map<number, number>;
}

export interface Atelier {
  personnes: Map<string, Personne>;
  clients: Map<string, Client>;
  pieces: Map<string, PieceStock>;
  devis: Map<string, Devis>;
  rendezVous: Map<string, RendezVous>;
  factures: Map<string, Facture>;
  avoirs: Map<string, Avoir>;
  reparations: Map<string, Reparation>;
  compteurs: Compteurs;
  derniereFacture: string | null;
}
