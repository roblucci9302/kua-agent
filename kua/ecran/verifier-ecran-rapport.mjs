// Compte rendu de kua/ecran/verifier-ecran.mjs : verdict en français simple et page HTML autonome.

const LIBELLES = { reussi: "Réussi", echec: "Échec", indeterminee: "Pas pu être vérifiée", "non-jouee": "Non jouée" };
const LANGUES = { fr: "français", en: "anglais" };
// D'où vient un échec. « non classé » : le compte rendu ne permet pas de le dire, on ne devine pas.
const CAUSES = { travail: "travail jugé", outil: "outil", machine: "machine", "non-classe": "non classé" };
const ligneCause = (cause, raison) => (cause ? `<p>Cause : ${CAUSES[cause] ?? CAUSES["non-classe"]}.${raison ? ` ${echapper(raison[0].toUpperCase() + raison.slice(1))}.` : ""}</p>` : "");
const STYLE = `body{font:16px/1.5 system-ui,sans-serif;max-width:960px;margin:2rem auto;padding:0 1rem;color:#1d1d1f}
img{max-width:100%;border:1px solid #ccc;border-radius:8px}section{margin:2rem 0}pre{white-space:pre-wrap}
.verdict{font-size:1.3rem;font-weight:600}.alerte{border:2px solid #b35c00;background:#fff4e5;padding:.5rem 1rem;font-weight:600}
.reussi{color:#146c2e}.echec{color:#b3261e}.indeterminee,.non-jouee{color:#6b6b6b}`;

/**
 * Verdict. Une panne du banc n'est ni un vert ni un rouge ; vert seulement si toutes les étapes sont réussies.
 * @returns {{ code: 0 | 1 | 3, mot: string, phrase: string }}
 */
export function verdictDe({ indetermine, etapes }) {
  const indetermineAvec = (raison) => ({ code: 3, mot: "INDÉTERMINÉ", phrase: `La vérification n’a pas pu se faire : ${raison}` });
  if (indetermine) return indetermineAvec(indetermine);
  const echecs = etapes.filter((e) => e.statut === "echec").length;
  if (echecs > 0) return { code: 1, mot: "ROUGE", phrase: `Il y a un problème : ${echecs} étape(s) en échec.` };
  if (etapes.length === 0 || etapes.some((e) => e.statut !== "reussi")) return indetermineAvec("toutes les étapes n’ont pas été jouées.");
  return { code: 0, mot: "VERT", phrase: "Tout ce qui a été essayé fonctionne." };
}

const ENTITES = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" };
const echapper = (texte) => String(texte).replace(/[&<>"']/g, (c) => ENTITES[c]);

function rendreEtape(etape, numero) {
  const image = etape.capture ? `<img src="${echapper(etape.capture)}" alt="${echapper(etape.nom)}">` : "";
  const refus = etape.refus ? " (cas qui doit échouer)" : "";
  const theme = etape.theme ?? "par défaut";
  const langue = LANGUES[etape.langue] ?? "par défaut";
  const journal = etape.journal.length
    ? `<details><summary>Détails techniques</summary><pre>${echapper(etape.journal.join("\n"))}</pre></details>` : "";
  return `<section><h2>${numero}. ${echapper(etape.nom)}${refus}</h2><p>Attendu : ${echapper(etape.attendu)}</p>
<p>Thème : ${echapper(theme)}. Langue : ${langue}. Parcours : ${echapper(etape.mode)}.</p>
<p class="${etape.statut}">${LIBELLES[etape.statut]}</p>${ligneCause(etape.cause, etape.raison)}${image}${journal}</section>`;
}

// Les deux familles de parcours ne sont pas isolées pareil : ne dire que ce qui est vrai pour ceux joués.
function conditions(etapes) {
  const phrases = [];
  if (etapes.some((e) => e.mode.startsWith("agent-"))) {
    phrases.push("Parcours de l’agent (« agent- ») : les réponses viennent d’un faux modèle local, sans dépense ; le moteur de l’agent travaille dans un dossier personnel jetable, réglé sur ce seul faux modèle.");
  }
  if (etapes.some((e) => !e.mode.startsWith("agent-"))) {
    phrases.push("Autres parcours : aucune demande à un modèle ; Kua reçoit un dossier personnel jetable, sans les variables de clés.");
  }
  return phrases.join(" ");
}

// Où Kua s'est ouvert et depuis quelles versions, pour un contrôle après coup.
function provenance({ lieu, versions }) {
  const version = (v) => (v ? v.slice(0, 10) : "non établie");
  return `Vérifié sur un Mac de GitHub (run ${lieu.run}, lancement ${lieu.lancement}). Version de l’agent : ${version(versions.agent)}. Version de l’éditeur : ${version(versions.editeur)}.`;
}

/** Page HTML autonome : style intégré, images relatives, tout texte échappé, remarques avant les étapes. */
export function rendreHtml(resultat) {
  const remarques = resultat.remarques.map((r) => `<p class="alerte">À lire : ${echapper(r)}</p>`).join("");
  return `<!doctype html><html lang="fr"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width"><title>${echapper(resultat.titre)}</title><style>${STYLE}</style></head>
<body><h1>${echapper(resultat.titre)}</h1><p class="verdict">${echapper(verdictDe(resultat).phrase)}</p>${ligneCause(resultat.cause)}${remarques}
<p>${echapper(provenance(resultat))}</p>
<p>Chaque image montre l’écran à la fin du parcours. ${echapper(conditions(resultat.etapes))}</p>
${resultat.etapes.map((e, i) => rendreEtape(e, i + 1)).join("")}</body></html>`;
}
