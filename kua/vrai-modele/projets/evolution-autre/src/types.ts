export type Role = "gerant" | "reparateur" | "accueil";

export type LignePiece = { reference: string; quantite: number };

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
  statut: "propose" | "accepte" | "refuse" | "termine" | "facture";
};

export type RendezVous = {
  id: string;
  devis: string;
  reparateur: string;
  debut: string;
  fin: string;
  statut: "confirme" | "annule" | "termine";
};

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
  statut: "emise" | "payee" | "annulee";
};

export type Avoir = {
  numero: string;
  facture: string;
  date: string;
  ttc: number;
  rembourse: number;
};

export type Piece = {
  prix: number;
  physique: number;
  reserve: number;
  seuil: number;
};

/** Un devis tel qu'il est conservé, avec ce que la forme publique ne montre pas. */
export type DossierDevis = {
  devis: Devis;
  termineLe: string | null;
  /** Temps réellement passé, connu une fois la réparation terminée. */
  minutesReelles: number;
};

export type Atelier = {
  personnes: Map<string, Role>;
  clients: Map<string, string>;
  pieces: Map<string, Piece>;
  devis: Map<string, DossierDevis>;
  rendezVous: Map<string, RendezVous>;
  factures: Map<string, Facture>;
  avoirs: Avoir[];
  /** Dernier numéro attribué, par préfixe et année : "F-2027" -> 3. */
  compteurs: Map<string, number>;
  derniereDateFacture: string;
};
