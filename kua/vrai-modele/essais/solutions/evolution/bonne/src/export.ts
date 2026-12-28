import type { Atelier, Facture } from "./modele.ts"
import { refuser } from "./outils.ts"
import { exigerGerant } from "./personnes.ts"

type Ecriture = { numero: string; date: string; client: string; montants: number[] }

const COLONNES = ["ht", "tva10", "tva20", "ttc", "paye"]

const montantsDe = ({ ht, tva10, tva20, ttc }: Facture, paye: number) => [ht, tva10, tva20, ttc, paye]

const euros = (centimes: number) => {
  const valeur = Math.abs(centimes)
  return `${centimes < 0 ? "-" : ""}${Math.floor(valeur / 100)},${String(valeur % 100).padStart(2, "0")}`
}

const proteger = (texte: string) => (/[;"]/.test(texte) ? `"${texte.replaceAll('"', '""')}"` : texte)

function ecritures(atelier: Atelier): Ecriture[] {
  const factures = [...atelier.factures.values()].map((f) => (
    { numero: f.numero, date: f.date, client: f.client, montants: montantsDe(f, f.paye) }
  ))
  const avoirs = [...atelier.avoirs.values()].map(({ numero, date, facture, rembourse }) => {
    const annulee = atelier.factures.get(facture) ?? refuser("INTROUVABLE")
    return { numero, date, client: annulee.client, montants: montantsDe(annulee, rembourse).map((m) => -m) }
  })
  return [...factures, ...avoirs]
}

export function exporterMois(atelier: Atelier, par: string, mois: string) {
  exigerGerant(atelier, par)
  const duMois = ecritures(atelier)
    .filter((e) => e.date.startsWith(mois))
    .sort((a, b) => (a.date + a.numero < b.date + b.numero ? -1 : 1))
  const sommes = COLONNES.map((_, rang) => duMois.reduce((somme, e) => somme + (e.montants[rang] ?? 0), 0))
  const lignes = [
    ["numero", "date", "client", ...COLONNES],
    ...duMois.map((e) => [e.numero, e.date, proteger(atelier.clients.get(e.client) ?? ""), ...e.montants.map(euros)]),
    ["TOTAL", "", "", ...sommes.map(euros)],
  ]
  return lignes.map((ligne) => `${ligne.join(";")}\n`).join("")
}
