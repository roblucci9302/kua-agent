// Compte rendu des tâches jouées avec un vrai modèle : une page HTML autonome, et un résumé en Markdown.
import { FAUX, TABLE_DU_BANC, choisir } from "./lancement.mjs";

const LIBELLES = { reussi: "Réussi", rate: "Raté", "pas-verifie": "Pas pu vérifier" };
/** Un nom inconnu ne fait pas perdre un compte rendu déjà payé : il est écrit tel quel. */
function modeDe(mode) {
  if (mode === FAUX) return "Faux fournisseur local : ces mesures ne disent rien d'un vrai modèle.";
  try { return `Vrai modèle : ${choisir(mode).modele.nom}.`; } catch { return `Modèle inconnu : ${mode}.`; }
}
const nomsDe = (ids = []) => ids.map((id) => TABLE_DU_BANC.find((modele) => modele.id === id)?.nom ?? id).join(", ") || "—";
const STYLE = `body{font:16px/1.5 system-ui,sans-serif;max-width:1000px;margin:2rem auto;padding:0 1rem;color:#1d1d1f}
table{border-collapse:collapse;width:100%;font-size:14px}td,th{border:1px solid #ddd;padding:.4rem .6rem;text-align:left}
img{max-width:100%;border:1px solid #ccc;border-radius:8px;margin:.3rem 0}blockquote{margin:.5rem 0;padding:.5rem 1rem;background:#f5f5f7;white-space:pre-wrap}
.reussi{color:#146c2e}.rate{color:#b3261e}.pas-verifie{color:#8a5a00}`;
const ENTITES = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" };
const echapper = (texte) => String(texte).replace(/[&<>"']/g, (c) => ENTITES[c]);

const secondes = (ms) => (typeof ms === "number" ? `${(ms / 1000).toFixed(1).replace(".", ",")} s` : "—");
const nombre = (valeur) => (typeof valeur === "number" ? String(valeur).replace(/\B(?=(\d{3})+$)/g, " ") : "—");
export const dollars = (valeur) => (typeof valeur === "number" ? `${valeur.toFixed(5).replace(".", ",")} $` : "—");
export const total = (taches, lire) => taches.reduce((somme, tache) => somme + (lire(tache) ?? 0), 0);

const BILAN = { reussi: "Sait faire", rate: "Pas encore", "pas-verifie": "Pas pu vérifier" };
/** La liste à lire en premier : une ligne par tâche, en mots de tous les jours. */
// « controle » vérifie le banc, pas Kua.
const bilanDe = (taches) => taches.filter((t) => t.id !== "controle").map((t) => `${BILAN[t.verdict]} : ${t.capacite ?? t.nom ?? t.id}${t.score ? ` (${t.score})` : ""}`);

const TITRES = ["Tâche", "Verdict", "Modèle", "Durée", "Premier signe", "Premier mot", "Cartes", "Demandes", "Entrée", "Cache lu", "Cache écrit", "Sortie", "Coût"];
const cartesDe = (cartes, lectures) => `${cartes}${lectures ? ` (dont ${lectures} lecture${lectures > 1 ? "s" : ""})` : ""}`;
const colonnes = (t) => [
  t.nom ?? t.id, LIBELLES[t.verdict], nomsDe(t.modeles), secondes(t.dureeMs), secondes(t.premierSigneMs), secondes(t.premierMotMs),
  cartesDe(t.cartes?.length ?? 0, t.lectures), nombre(t.demandes),
  nombre(t.jetons?.entree), nombre(t.jetons?.cacheLecture), nombre(t.jetons?.cacheEcriture), nombre(t.jetons?.sortie),
  `${dollars(t.dollars)}${t.estimees ? ` (dont ${t.estimees} demande(s) coupée(s), comptées au maximum)` : ""}`,
];
const JETONS = ["entree", "cacheLecture", "cacheEcriture", "sortie"];
const totaux = (taches) => [
  "Total", `${taches.filter((t) => t.verdict === "reussi").length} sur ${taches.length}`, "", secondes(total(taches, (t) => t.dureeMs)), "", "",
  cartesDe(total(taches, (t) => t.cartes?.length), total(taches, (t) => t.lectures)), nombre(total(taches, (t) => t.demandes)),
  ...JETONS.map((nom) => nombre(total(taches, (t) => t.jetons?.[nom]))), dollars(total(taches, (t) => t.dollars)),
];
const signe = (ok) => (ok === null ? "?" : ok ? "oui" : "NON");
// Une tâche à plusieurs demandes : les mesures de chacune.
const parDemande = (t) => (t.etapes ?? []).map((e, rang) => `Demande ${rang + 1} : ${e.fin}, ${secondes(e.dureeMs)}, ${e.cartes?.length ?? 0} carte(s), ${dollars(e.dollars)}`);
const remarques = (t) => [
  ...parDemande(t),
  ...(t.depart ? [`Parti de : projets/${t.depart}`] : []),
  ...(t.mesure ? [`Code touché : ${t.mesure.fichiers} fichier(s) de src/, ${t.mesure.lignes} ligne(s) ajoutée(s) ou retirée(s)`] : []),
  ...(t.raison ? [`Pas jugée : ${t.raison}`] : []),
  ...(t.coutsAnormaux ? [`Coût anormal : ${t.coutsAnormaux} demande(s) facturée(s) plus cher que notre table`] : []),
  ...(t.sortiesDepassees ? [`Limite de sortie dépassée : ${t.sortiesDepassees} réponse(s) plus longue(s) que demandé, réflexion comprise`] : []),
  ...(t.arretsRares ?? []).map((arret) => `Réponse arrêtée par le fournisseur : ${arret}`),
  ...(t.erreursDuFournisseur ?? []).map((e) => `Refus du fournisseur : ${e.statut}, ${e.erreur}`),
  ...(t.refusees ?? []).map((e) => `Refus de la passerelle : ${e.statut} ${e.code} ${e.cause ?? ""}`),
];

export function rendreResume({ mode, taches }) {
  const propre = (texte) => String(texte).replace(/[|\n]/g, " ");
  const lignes = [...taches.map(colonnes), totaux(taches)].map((cellules) => `| ${cellules.map(propre).join(" | ")} |`);
  const details = taches.map((t) => [`### ${t.nom ?? t.id} : ${LIBELLES[t.verdict]}`, "",
    ...remarques(t).map((r) => `- ${propre(r)}`), ...t.faits.map((f) => `- ${signe(f.ok)} : ${f.nom} (${propre(f.obtenu)})`),
    ...(t.cartes ?? []).map((c, i) => `- carte ${i + 1} : ${propre(c.commande ?? c.titre ?? c.texte)} → ${propre(c.clique)}`), ""].join("\n"));
  return [`# Tâches jouées dans Kua`, "", modeDe(mode), "", "## Ce que Kua sait faire", "", ...bilanDe(taches).map((l) => `- ${l.replace(/[|\n]/g, " ")}`), "", `| ${TITRES.join(" | ")} |`, `|${TITRES.map(() => "---").join("|")}|`, ...lignes, "",
    `Coût total, d'après l'usage rendu par le fournisseur : ${dollars(total(taches, (t) => t.dollars))}.`, "", ...details].join("\n");
}

function rendreTache(t) {
  const faits = t.faits.map((f) => `<li>${signe(f.ok)} : ${echapper(f.nom)} (${echapper(f.obtenu)})</li>`).join("");
  const cartes = (t.cartes ?? []).map((c, i) => `<li>Carte ${i + 1}${c.sortie ? " (sortie de la protection)" : ""} : <code>${echapper(c.commande ?? c.titre ?? c.texte)}</code> → ${echapper(c.clique)}</li>`).join("");
  const images = (t.images ?? []).map((nom) => `<p>${echapper(nom)}</p><img src="taches/${echapper(t.id)}/${echapper(nom)}" alt="${echapper(nom)}">`).join("");
  const textes = (t.textes ?? []).map((texte) => `<blockquote>${echapper(texte)}</blockquote>`).join("");
  return `<section><h2>${echapper(t.nom ?? t.id)} : <span class="${t.verdict}">${LIBELLES[t.verdict]}</span></h2>
${(t.etapes?.map((e) => e.demande) ?? [t.demande]).map((d) => `<p>Demande : « ${echapper(d ?? "")} »</p>`).join("")}${remarques(t).map((r) => `<p>${echapper(r)}</p>`).join("")}<ul>${faits}${cartes}</ul>
<details><summary>Ce que l'agent a dit</summary>${textes}</details><details open><summary>Images</summary>${images}</details></section>`;
}

export function rendreHtml(rapport) {
  const { mode, date, taches } = rapport;
  return `<!doctype html><html lang="fr"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>Tâches jouées dans Kua</title><style>${STYLE}</style></head>
<body><h1>Tâches jouées dans Kua</h1><p>${echapper(modeDe(mode))} ${echapper(date)}</p>
<h2>Ce que Kua sait faire</h2><ul>${bilanDe(taches).map((l) => `<li>${echapper(l)}</li>`).join("")}</ul>
<table><tr>${TITRES.map((t) => `<th>${t}</th>`).join("")}</tr>${taches.map((t) => `<tr>${colonnes(t).map((c, i) => `<td${i === 1 ? ` class="${t.verdict}"` : ""}>${echapper(c)}</td>`).join("")}</tr>`).join("")}<tr>${totaux(taches).map((c) => `<th>${echapper(c)}</th>`).join("")}</tr></table>
<p>Coût total, d'après l'usage rendu par le fournisseur : ${dollars(total(taches, (t) => t.dollars))}.</p>${taches.map(rendreTache).join("")}</body></html>`;
}
