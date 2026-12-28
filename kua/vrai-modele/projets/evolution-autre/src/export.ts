import { GERANT, exigerRole } from "./droits.ts";
import { nomDuClient } from "./clients.ts";
import { euros } from "./argent.ts";
import type { Atelier } from "./types.ts";

interface Ligne {
  numero: string;
  date: string;
  client: string;
  ht: number;
  tva: number;
  ttc: number;
  paye: number;
}

const ENTETE = "numero;date;client;ht;tva;ttc;paye";

function champ(texte: string): string {
  return /[;"]/.test(texte) ? `"${texte.replaceAll('"', '""')}"` : texte;
}

function comparer(a: Ligne, b: Ligne): number {
  if (a.date !== b.date) return a.date < b.date ? -1 : 1;
  if (a.numero === b.numero) return 0;
  return a.numero < b.numero ? -1 : 1;
}

function lignesDuMois(atelier: Atelier, mois: string): Ligne[] {
  const lignes: Ligne[] = [];
  for (const facture of atelier.factures.values()) {
    if (facture.date.slice(0, 7) !== mois) continue;
    lignes.push({
      numero: facture.numero,
      date: facture.date,
      client: nomDuClient(atelier, facture.client),
      ht: facture.ht,
      tva: facture.tva,
      ttc: facture.ttc,
      paye: facture.paye,
    });
  }
  for (const avoir of atelier.avoirs.values()) {
    if (avoir.date.slice(0, 7) !== mois) continue;
    const facture = atelier.factures.get(avoir.facture);
    if (!facture) continue;
    lignes.push({
      numero: avoir.numero,
      date: avoir.date,
      client: nomDuClient(atelier, facture.client),
      ht: -facture.ht,
      tva: -facture.tva,
      ttc: -facture.ttc,
      paye: -avoir.rembourse,
    });
  }
  return lignes.sort(comparer);
}

function ligneCsv(ligne: Ligne): string {
  return [ligne.numero, ligne.date, champ(ligne.client), euros(ligne.ht), euros(ligne.tva), euros(ligne.ttc), euros(ligne.paye)].join(";");
}

function ligneTotal(lignes: Ligne[]): string {
  const somme = (cle: "ht" | "tva" | "ttc" | "paye"): number => lignes.reduce((total, l) => total + l[cle], 0);
  return ["TOTAL", "", "", euros(somme("ht")), euros(somme("tva")), euros(somme("ttc")), euros(somme("paye"))].join(";");
}

export function exporterMois(atelier: Atelier, par: string, mois: string): string {
  exigerRole(atelier, par, GERANT);
  const lignes = lignesDuMois(atelier, mois);
  const lignesTexte = [ENTETE, ...lignes.map(ligneCsv), ligneTotal(lignes)];
  return lignesTexte.map((ligne) => `${ligne}\n`).join("");
}
