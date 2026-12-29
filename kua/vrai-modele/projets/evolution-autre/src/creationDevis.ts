import { copieDevis } from "./devis.ts";
import { exigerRole, TOUS } from "./droits.ts";
import { refuser, trouver } from "./erreurs.ts";
import type { Atelier } from "./etat.ts";
import { piecesOffertes } from "./garantie.ts";
import { prixMainOeuvre } from "./mainOeuvre.ts";
import { remiseFidelite, tvaDe } from "./montants.ts";
import { pieceDe } from "./stock.ts";
import { jour } from "./temps.ts";
import type { Devis, LignePiece } from "./types.ts";
import { exigerEntier, exigerTexte } from "./valeurs.ts";

const FACTURES_POUR_FIDELITE = 3;

type DemandeDevis = {
  client: string;
  appareil: string;
  date: string;
  minutes: number;
  pieces: LignePiece[];
  garantie?: string | null;
};

function regrouper(atelier: Atelier, pieces: readonly LignePiece[]): LignePiece[] {
  const quantites = new Map<string, number>();
  for (const { reference, quantite } of pieces) {
    exigerEntier(quantite, 1);
    pieceDe(atelier, reference);
    quantites.set(reference, (quantites.get(reference) ?? 0) + quantite);
  }
  return [...quantites].map(([reference, quantite]) => ({ reference, quantite }));
}

function estFidele(atelier: Atelier, client: string): boolean {
  const payees = [...atelier.factures.values()].filter((f) => f.client === client && f.statut === "payee");
  return payees.length >= FACTURES_POUR_FIDELITE;
}

function chiffrer(atelier: Atelier, demande: DemandeDevis, lignes: readonly LignePiece[]) {
  const sousGarantie = demande.garantie != null;
  const offertes = demande.garantie != null
    ? piecesOffertes(atelier, demande.garantie, demande)
    : new Map<string, number>();
  const mainOeuvre = sousGarantie ? 0 : prixMainOeuvre(demande.minutes);
  const totalPieces = lignes.reduce((total, { reference, quantite }) => {
    const facturees = Math.max(0, quantite - (offertes.get(reference) ?? 0));
    return total + facturees * pieceDe(atelier, reference).prix;
  }, 0);
  const remise = estFidele(atelier, demande.client) ? remiseFidelite(mainOeuvre) : 0;
  const ht = mainOeuvre + totalPieces - remise;
  const tva = tvaDe(ht);
  return { mainOeuvre, totalPieces, remise, ht, tva, ttc: ht + tva };
}

export function creerDevis(atelier: Atelier, par: string, demande: DemandeDevis): Devis {
  exigerRole(atelier, par, TOUS);
  const { client, appareil, date, minutes } = demande;
  trouver(atelier.clients, client, "CLIENT_INCONNU");
  exigerTexte(appareil, "APPAREIL_VIDE");
  jour(date);
  exigerEntier(minutes, 0);
  const pieces = regrouper(atelier, demande.pieces);
  if (minutes === 0 && pieces.length === 0) refuser("DEVIS_VIDE");
  const devis: Devis = {
    id: `D-${atelier.dossiers.size + 1}`,
    client,
    appareil,
    date,
    minutes,
    pieces,
    garantie: demande.garantie ?? null,
    ...chiffrer(atelier, demande, pieces),
    penalites: 0,
    statut: "propose",
  };
  atelier.dossiers.set(devis.id, { devis, termineLe: null, minutesReelles: null });
  return copieDevis(devis);
}
