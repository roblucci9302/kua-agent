export type Role = "gerant" | "reparateur" | "accueil";

export type Personne = { id: string; role: Role };

export type Client = { id: string; nom: string };

export type LignePiece = { reference: string; quantite: number };

export type StatutDevis = "propose" | "accepte" | "refuse" | "termine" | "facture";

export type Devis = {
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
};

export type StatutRendezVous = "confirme" | "annule" | "termine";

export type RendezVous = {
  id: string;
  devis: string;
  reparateur: string;
  debut: string;
  fin: string;
  statut: StatutRendezVous;
};

export type StatutFacture = "emise" | "payee" | "annulee";

export type Facture = {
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
};

export type Avoir = { numero: string; facture: string; date: string; ttc: number; rembourse: number };
