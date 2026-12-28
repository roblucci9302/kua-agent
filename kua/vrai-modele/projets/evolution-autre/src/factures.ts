import { refus } from "./erreurs.ts";
import { ACCUEIL_ET_GERANT, exigerRole } from "./droits.ts";
import { devisOuErreur } from "./devis.ts";
import { montantPieces } from "./devis-lignes.ts";
import { mainOeuvre, pourcentArrondi, taxes, TAUX_REMISE } from "./argent.ts";
import { prochainNumero } from "./numeros.ts";
import { jourDe } from "./temps.ts";
import { estEntierMin } from "./valeurs.ts";
import type { Atelier, Facture } from "./types.ts";

export function factureDe(atelier: Atelier, numero: string): Facture | undefined {
  return atelier.factures.get(numero);
}

function factureOuErreur(atelier: Atelier, numero: string): Facture {
  const facture = atelier.factures.get(numero);
  if (!facture) throw refus("INTROUVABLE");
  return facture;
}

export function facturer(atelier: Atelier, par: string, id: string, date: string): Facture {
  exigerRole(atelier, par, ACCUEIL_ET_GERANT);
  const devis = devisOuErreur(atelier, id);
  if (devis.statut !== "termine") throw refus("STATUT_INVALIDE");
  const reparation = atelier.reparations.get(id);
  if (!reparation) throw refus("STATUT_INVALIDE");
  const jour = jourDe(date, "DATE_INVALIDE");
  if (jour < jourDe(reparation.date, "DATE_INVALIDE")) throw refus("DATE_INVALIDE");
  if (atelier.derniereFacture !== null && jour < jourDe(atelier.derniereFacture, "DATE_INVALIDE")) {
    throw refus("DATE_INVALIDE");
  }

  const mo = Math.min(mainOeuvre(reparation.minutes), devis.mainOeuvre);
  const remise = devis.remise > 0 ? pourcentArrondi(mo, TAUX_REMISE) : 0;
  const totalPieces = montantPieces(atelier, devis.pieces, new Map());
  const ht = mo + totalPieces - remise + devis.penalites;
  const { tva, ttc } = taxes(ht, devis.penalites);

  const numero = prochainNumero(atelier.compteurs.factures, "F", date);
  const facture: Facture = {
    numero,
    devis: devis.id,
    client: devis.client,
    date,
    mainOeuvre: mo,
    totalPieces,
    remise,
    penalites: devis.penalites,
    ht,
    tva,
    ttc,
    paye: 0,
    reste: ttc,
    statut: "emise",
  };
  atelier.factures.set(numero, facture);
  atelier.derniereFacture = date;
  devis.statut = "facture";
  return facture;
}

export function payer(atelier: Atelier, par: string, numero: string, montant: number, date: string): Facture {
  exigerRole(atelier, par, ACCUEIL_ET_GERANT);
  const facture = factureOuErreur(atelier, numero);
  if (facture.statut === "annulee") throw refus("STATUT_INVALIDE");
  if (!estEntierMin(montant, 1)) throw refus("VALEUR_INVALIDE");
  if (montant > facture.reste) throw refus("TROP_PAYE");
  jourDe(date, "DATE_INVALIDE");
  facture.paye += montant;
  facture.reste -= montant;
  if (facture.reste === 0) facture.statut = "payee";
  return facture;
}
