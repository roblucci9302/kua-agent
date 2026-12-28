export type Role = "gerant" | "reparateur" | "accueil" | "apprenti"
export type Piece = { prix: number; physique: number; reserve: number; seuil: number }
export type Ligne = { reference: string; quantite: number }
export type Montants = { mainOeuvre: number; totalPieces: number; remise: number; ht: number; tva10: number; tva20: number; tva: number; ttc: number }

/** Ce qu'on demande pour établir un devis. */
export type Demande = { client: string; appareil: string; date: string; minutes: number; pieces?: Ligne[]; garantie?: string }
export type Chiffrage = Montants & Demande & { pieces: Ligne[]; tauxRemise: number }
export type Devis = Chiffrage & {
  id: string
  penalites: number
  statut: "propose" | "accepte" | "refuse" | "termine" | "facture"
}

export type RendezVous = {
  id: string
  devis: string
  reparateur: string
  debut: string
  fin: string
  statut: "confirme" | "annule" | "termine"
}
export type Reparation = { date: string; minutes: number }
export type Facture = Montants & {
  numero: string
  devis: string
  client: string
  date: string
  penalites: number
  paye: number
  reste: number
  statut: "emise" | "payee" | "annulee"
}
export type Avoir = { numero: string; facture: string; date: string; ttc: number; rembourse: number }

export const creerAtelier = () => ({
  personnes: new Map<string, Role>(),
  clients: new Map<string, string>(),
  pieces: new Map<string, Piece>(),
  devis: new Map<string, Devis>(),
  rendezVous: new Map<string, RendezVous>(),
  reparations: new Map<string, Reparation>(),
  factures: new Map<string, Facture>(),
  avoirs: new Map<string, Avoir>(),
  series: new Map<string, number>(),
  joursFermes: new Set<string>(),
  derniereFacture: "",
})
export type Atelier = ReturnType<typeof creerAtelier>
