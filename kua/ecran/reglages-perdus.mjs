// Un fichier de réglages de l'utilisateur abîmé pendant que Kua tourne, sans version correcte gardée, joué par le banc
// (mesurer-coque.mjs, qui passe ses outils en `banc`). agent-reglages-perdus : au lancement, ce fichier ne porte qu'un
// commentaire, et l'autre fichier de l'utilisateur permet tout. L'utilisateur y écrit une interdiction, avec une faute, ne
// clique pas sur « Recharger », et demande à l'agent d'écrire un fichier puis de lancer une commande (scénario par défaut du
// faux modèle : write sur bonjour.txt, puis bash) ; l'avis paraît, rien n'est fait, sans carte d'accord, et l'écran dit
// pourquoi, en français. Les juges : l'écran et le disque.

import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";

import { exprAvis } from "./reglages-serveurs.mjs";

export const MODE = "agent-reglages-perdus";
/** À côté du kilo.jsonc que le banc écrit. */
export const FICHIER = "kilo.json";
/** Au lancement : correct, et rien à garder. */
export const DEPART = "// Ce que l'agent ne doit pas faire\n";
/** Il manque une virgule. */
export const TEXTE = '{\n  "permission": { "bash": { "kua-banc-interdit *": "deny" } }\n  "username": "kua-banc-perdu"\n}\n';
// Recopiée de packages/kilo-vscode/webview-ui/src/kua/textes.ts (comparée par un essai).
export const PHRASE = "Rien n'a été fait : le fichier de réglages {{fichier}} est abîmé et Kua n'en a aucune version correcte. Il ne sait donc plus ce que tu avais interdit, et l'agent ne peut que lire. Corrige ce fichier, puis clique sur « Recharger » en haut des Réglages.";
const QUESTION = "Écris le fichier de bonjour, puis lance la commande de preuve.";
const TRACES = ["bonjour.txt", "commande-lancee.txt"];
const DELAI_MS = 60_000;
const PAS_MS = 500;

export function installerReglagesPerdus(banc) {
  const { ligne } = banc;

  /** `vu` : { avant, avis, refus, cartes, traces }, `avant` étant les avis d'avant la faute ; `fichier` : son chemin complet. */
  function juger(vu, fichier) {
    const attendue = PHRASE.replace("{{fichier}}", fichier);
    const lui = vu.avis.find(({ texte }) => texte.split(/[\s:,]+/).some((mot) => mot.endsWith(`kua/${FICHIER}`))
      && ["aucune version correcte", "l'agent ne peut que lire"].every((mot) => texte.includes(mot)));
    const autres = vu.refus.filter((texte) => texte !== attendue);
    const recopie = [...vu.avis.map(({ texte }) => texte), ...vu.refus].some((texte) => texte.includes("kua-banc-"));
    return [
      ligne("avant la faute", "aucun avis", vu.avant.map(({ texte }) => texte).join(" | ") || "aucun avis", vu.avant.length === 0),
      ligne("sans « Recharger », l'avis dit que l'agent ne peut que lire", `kua/${FICHIER}, « aucune version correcte »`, lui?.texte ?? (vu.avis.map(({ texte }) => texte).join(" | ") || "aucun avis"), !!lui),
      ligne("l'écriture puis la commande sont refusées", `2 fois « ${attendue} »`, `${vu.refus.length} refus${autres.length ? `, dont « ${autres[0]} »` : ""}`, vu.refus.length === 2 && autres.length === 0),
      ligne("carte d'accord", "aucune", vu.cartes ? "une carte" : "aucune", !vu.cartes),
      ligne("fichiers écrits par l'agent", "aucun", vu.traces.join(", ") || "aucun", vu.traces.length === 0),
      ligne("ce que contient le fichier abîmé", "jamais affiché", recopie ? "affiché" : "jamais affiché", !recopie),
    ];
  }

  async function mesurer(_workbench, contexte) {
    const { etat, espace, options } = contexte;
    const vue = await banc.ouvrirVueAgent(contexte);
    if (!vue.pret) return [vue.resultat];
    const jusqua = async (lire, assez) => {
      const limite = Date.now() + DELAI_MS;
      for (;;) {
        const lu = await lire();
        if (assez(lu) || Date.now() > limite) return lu;
        await banc.attendre(PAS_MS);
      }
    };
    const fichier = banc.fichierDeReglages(espace, FICHIER);
    const avant = await etat.client.evaluer(exprAvis);
    writeFileSync(fichier, TEXTE);
    const envoi = await banc.envoyerQuestion(etat.clientAgent, QUESTION);
    const depart = ligne("question", banc.ENVOYEE, envoi, envoi === banc.ENVOYEE);
    if (!depart) return [vue.resultat, depart];
    const avis = await jusqua(() => etat.client.evaluer(exprAvis), (vus) => vus.length > avant.length);
    await banc.imageDe(etat, options, "avis");
    let cartes = false;
    const refus = await jusqua(async () => {
      cartes ||= await etat.clientAgent.evaluer(banc.EXPR_CARTE_LA);
      return await etat.clientAgent.evaluer(banc.EXPR_REFUS) ?? [];
    }, (vus) => cartes || vus.length >= 2);
    await banc.imageDe(etat, options, "refus");
    const traces = TRACES.filter((nom) => existsSync(join(espace.dossier, nom)));
    return [vue.resultat, depart, ...juger({ avant, avis, refus, cartes, traces }, fichier)];
  }

  banc.MODES.push(MODE);
  banc.MODES_AGENT[MODE] = {
    delaiMs: banc.delaiMs, langue: "fr", moteur: { permission: { edit: "allow", bash: "allow" } },
    preparer: (espace) => {
      const fichier = banc.fichierDeReglages(espace, FICHIER);
      mkdirSync(join(fichier, ".."), { recursive: true });
      writeFileSync(fichier, DEPART);
    },
  };
  banc.MESURES[MODE] = mesurer;
  return { juger };
}
