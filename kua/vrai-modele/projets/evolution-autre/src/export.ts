import { exigerRole, GERANT } from "./droits.ts";
import { trouver } from "./erreurs.ts";
import type { Atelier } from "./etat.ts";
import { factureInterne } from "./factures.ts";
import { enEuros } from "./montants.ts";
import { jour } from "./temps.ts";

const ENTETE = "numero;date;client;ht;tva;ttc;paye";

type Ligne = { numero: string; date: string; client: string; montants: number[] };

function nomDuClient(atelier: Atelier, id: string): string {
  return trouver(atelier.clients, id, "CLIENT_INCONNU").nom;
}

function lignesDesFactures(atelier: Atelier): Ligne[] {
  return [...atelier.factures.values()].map(({ numero, date, client, ht, tva, ttc, paye }) => ({
    numero,
    date,
    client: nomDuClient(atelier, client),
    montants: [ht, tva, ttc, paye],
  }));
}

function lignesDesAvoirs(atelier: Atelier): Ligne[] {
  return [...atelier.avoirs.values()].map(({ numero, date, facture, rembourse }) => {
    const { client, ht, tva, ttc } = factureInterne(atelier, facture);
    return { numero, date, client: nomDuClient(atelier, client), montants: [-ht, -tva, -ttc, -rembourse] };
  });
}

const comparer = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);

function champ(texte: string): string {
  return /[;"]/.test(texte) ? `"${texte.replaceAll('"', '""')}"` : texte;
}

function ecrire(numero: string, date: string, client: string, montants: readonly number[]): string {
  return [numero, date, champ(client), ...montants.map(enEuros)].join(";") + "\n";
}

export function exporterMois(atelier: Atelier, par: string, mois: string): string {
  exigerRole(atelier, par, GERANT);
  jour(`${mois}-01`);
  const lignes = [...lignesDesFactures(atelier), ...lignesDesAvoirs(atelier)]
    .filter((ligne) => ligne.date.startsWith(`${mois}-`))
    .sort((a, b) => comparer(a.date, b.date) || comparer(a.numero, b.numero));
  const totaux = [0, 1, 2, 3].map((i) => lignes.reduce((somme, ligne) => somme + (ligne.montants[i] ?? 0), 0));
  const corps = lignes.map((l) => ecrire(l.numero, l.date, l.client, l.montants)).join("");
  return `${ENTETE}\n${corps}${ecrire("TOTAL", "", "", totaux)}`;
}
