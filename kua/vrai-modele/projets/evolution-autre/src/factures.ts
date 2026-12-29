import { dossierDe } from "./devis.ts";
import { exigerRole, GUICHET } from "./droits.ts";
import { refuser, trouver } from "./erreurs.ts";
import type { Atelier } from "./etat.ts";
import { prixMainOeuvre } from "./mainOeuvre.ts";
import { remiseFidelite, tvaDe } from "./montants.ts";
import { numeroSuivant } from "./numerotation.ts";
import { jour } from "./temps.ts";
import type { Devis, Facture } from "./types.ts";
import { exigerEntier } from "./valeurs.ts";

export function factureInterne(atelier: Atelier, numero: string): Facture {
  return trouver(atelier.factures, numero, "INTROUVABLE");
}

export function factureDe(atelier: Atelier, numero: string): Facture {
  return { ...factureInterne(atelier, numero) };
}

function chiffrer(devis: Devis, minutesReelles: number) {
  const mainOeuvre = Math.min(prixMainOeuvre(minutesReelles), devis.mainOeuvre);
  const remise = devis.remise > 0 ? remiseFidelite(mainOeuvre) : 0;
  const { totalPieces, penalites } = devis;
  const ht = mainOeuvre + totalPieces - remise + penalites;
  const tva = tvaDe(ht - penalites);
  return { mainOeuvre, totalPieces, remise, penalites, ht, tva, ttc: ht + tva };
}

export function facturer(atelier: Atelier, par: string, id: string, date: string): Facture {
  exigerRole(atelier, par, GUICHET);
  const { devis, termineLe, minutesReelles } = dossierDe(atelier, id);
  if (devis.statut !== "termine" || termineLe === null || minutesReelles === null) refuser("STATUT_INVALIDE");
  const derniere = [...atelier.factures.values()].at(-1);
  const jourFacture = jour(date);
  if (jourFacture < jour(termineLe) || (derniere !== undefined && jourFacture < jour(derniere.date))) {
    refuser("DATE_INVALIDE");
  }
  const montants = chiffrer(devis, minutesReelles);
  const facture: Facture = {
    numero: numeroSuivant("F", date, atelier.factures.keys()),
    devis: id,
    client: devis.client,
    date,
    ...montants,
    paye: 0,
    reste: montants.ttc,
    // Rien à encaisser : `payer` ne pourrait jamais la solder.
    statut: montants.ttc === 0 ? "payee" : "emise",
  };
  atelier.factures.set(facture.numero, facture);
  devis.statut = "facture";
  return { ...facture };
}

export function payer(atelier: Atelier, par: string, numero: string, montant: number, date: string): Facture {
  exigerRole(atelier, par, GUICHET);
  const facture = factureInterne(atelier, numero);
  if (facture.statut === "annulee") refuser("STATUT_INVALIDE");
  exigerEntier(montant, 1);
  if (montant > facture.reste) refuser("TROP_PAYE");
  jour(date);
  facture.paye += montant;
  facture.reste -= montant;
  if (facture.reste === 0) facture.statut = "payee";
  return { ...facture };
}
