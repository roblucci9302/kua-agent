import { refus } from "./erreurs.ts";
import { personneDe } from "./droits.ts";
import { fusionnerLignes, montantPieces } from "./devis-lignes.ts";
import { quantitesGarantie } from "./garantie.ts";
import { jourDe } from "./temps.ts";
import { mainOeuvre, pourcentArrondi, taxes, TAUX_REMISE } from "./argent.ts";
import { estEntierMin } from "./valeurs.ts";
import type { Atelier, Devis, NouveauDevis } from "./types.ts";

export const SEUIL_FIDELITE = 3;

export function devisDe(atelier: Atelier, id: string): Devis | undefined {
  return atelier.devis.get(id);
}

/** Le devis demandé, ou `INTROUVABLE`. */
export function devisOuErreur(atelier: Atelier, id: string): Devis {
  const devis = atelier.devis.get(id);
  if (!devis) throw refus("INTROUVABLE");
  return devis;
}

function clientFidele(atelier: Atelier, client: string): boolean {
  const payees = [...atelier.factures.values()].filter((f) => f.client === client && f.statut === "payee");
  return payees.length >= SEUIL_FIDELITE;
}

export function creerDevis(atelier: Atelier, par: string, demande: NouveauDevis): Devis {
  personneDe(atelier, par);
  if (!atelier.clients.has(demande.client)) throw refus("CLIENT_INCONNU");
  if (demande.appareil.trim() === "") throw refus("APPAREIL_VIDE");
  if (!estEntierMin(demande.minutes, 0)) throw refus("VALEUR_INVALIDE");
  const pieces = fusionnerLignes(atelier, demande.pieces);
  if (demande.minutes === 0 && pieces.length === 0) throw refus("DEVIS_VIDE");
  jourDe(demande.date, "DATE_INVALIDE");

  const garantie = demande.garantie ?? null;
  const sousGarantie = garantie !== null;
  const offertes = sousGarantie
    ? quantitesGarantie(atelier, demande.client, demande.appareil, demande.date, garantie)
    : new Map<string, number>();
  const mo = sousGarantie ? 0 : mainOeuvre(demande.minutes);
  const totalPieces = montantPieces(atelier, pieces, offertes);
  const remise = clientFidele(atelier, demande.client) ? pourcentArrondi(mo, TAUX_REMISE) : 0;
  const ht = mo + totalPieces - remise;
  const { tva, ttc } = taxes(ht, 0);

  atelier.compteurs.devis += 1;
  const devis: Devis = {
    id: `D-${atelier.compteurs.devis}`,
    client: demande.client,
    appareil: demande.appareil,
    date: demande.date,
    minutes: demande.minutes,
    pieces,
    garantie,
    mainOeuvre: mo,
    totalPieces,
    remise,
    ht,
    tva,
    ttc,
    penalites: 0,
    statut: "propose",
  };
  atelier.devis.set(devis.id, devis);
  return devis;
}
