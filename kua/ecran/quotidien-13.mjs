// Gestes quotidiens, treizième série : l'agent se sert du navigateur intégré.
//
// AUCUN réglage du navigateur n'est posé : il est allumé d'office, c'est ce qu'on prouve. Le faux modèle sert une petite
// application (un prénom, une ville, un bouton), ouvre le navigateur, lit la page, remplit, choisit et clique, avec les
// repères lus dans ce qu'il reçoit. Jugé sur la carte d'accord, sur ce que reçoit le faux modèle, sur la demande reçue
// par l'application et sur l'écran. Témoin « -temoin » : la page ne montre pas le résultat (la demande part quand même) ;
// la ligne de ce que montre la page, et elle seule, DOIT sortir rouge.

import { existsSync } from "node:fs";
import { textesRecus } from "./conversation.mjs";
import { git } from "./quotidien-10.mjs";

const NAVIGATEUR = "agent-navigateur";
export const LIGNES_TEMOIN = { [NAVIGATEUR]: ["la page montre ce que l'agent a fait"] };

// Les mêmes pages, saisies et textes que faux_modele.py.
export const pageDuBanc = (temoin) => `/page-navigateur-du-banc${temoin ? "-temoin" : ""}`;
export const SAISIE = { prenom: "Awa", ville: "Bangui" };
export const CLIC_RECU = `/salut-du-banc?${new URLSearchParams(SAISIE)}`;
export const RESULTAT = `BONJOUR-BANC ${SAISIE.prenom} de ${SAISIE.ville}`;
export const FIN = "NAVIGATEUR-FIN-BANC";
export const SANS_REPERE = "NAVIGATEUR-SANS-REPERE";
export const ELEMENTS = { champ: ["textbox", "Prénom"], liste: ["combobox", "Ville"], bouton: ["button", "Saluer"] };
const DEMANDE = "NAVIGATEUR-DEMANDE";
const OUTIL_ABSENT = "Outil absent : browser_";
// Ouvrir, lire, remplir, choisir, cliquer.
const GESTES = 5;

const oui = (vrai) => (vrai ? "oui" : "non");
/** Le repère d'un élément, retrouvé à son rôle et à son nom dans un relevé ; la même lecture que faux_modele.py. */
export const repere = (releve, role, nom) =>
  releve.match(new RegExp(`^\\s*- '?${role} "${nom}"(?: \\[[^\\]]*\\])*? \\[ref=([A-Za-z0-9]+)\\]`, "m"))?.[1];
export const etatReleve = (releve) => Object.entries(ELEMENTS)
  .map(([quoi, [role, nom]]) => `${quoi} : ${oui(repere(releve, role, nom))}`).join(", ");
export const RELEVE_ENTIER = "champ : oui, liste : oui, bouton : oui";

/** Ce que le fil dit des gestes : leurs noms et le bouton visé, sans réglage brut. « entiers », ou ce qui cloche. */
export const NOMS = ["Lire la page", "Remplir un champ", "Choisir dans une liste", "Cliquer", ELEMENTS.bouton[1]];
export function nomsDesGestes(texte) {
  const manquent = NOMS.filter((nom) => !texte.includes(nom));
  if (manquent.length) return `il manque : ${manquent.join(", ")}`;
  return /\b(?:action|ref|text)=/.test(texte) ? "un réglage brut paraît" : "entiers";
}
/** La largeur en dessous de laquelle une conversation ne se lit plus (webview-ui/src/kua/largeurs-gestionnaire.ts). */
export const LARGEUR_LISIBLE = 320;

/** Les résultats d'outils que porte la demande la plus complète, un par geste. */
export const resultatsDOutils = (requetes) => requetes
  .map((r) => (r.corps?.messages ?? []).filter((m) => m.role === "tool").map((m) => textesRecus({ corps: { messages: [m] } })))
  .reduce((avant, apres) => (apres.length > avant.length ? apres : avant), []);

const CHROME = "/Applications/Google Chrome.app";
const DELAI_CARTE_MS = 60_000;
// Chrome se lance au premier geste, puis cinq gestes l'un après l'autre.
const DELAI_GESTES_MS = 150_000;
const DELAI_PAGE_MS = 60_000;
const PREMIERE = "kua-scenario:texte PREMIER-NAVIGATEUR-BANC";
const REPONSE_TEXTE = "Réponse du banc d'essai de Kua.";

export function installerQuotidien13(banc) {
  const { ligne, attendreCondition, attendreValeur, DOC_AGENT, SELECTEUR_FIL, SELECTEUR_CARTE, EXPR_CARTE_LA } = banc;
  const rouges = new Set();
  const jugees = new Set();

  // Un geste qui n'a pas pu se faire ne juge rien : ni rouge, ni vert.
  function exiger(fait, quoi) {
    if (!fait) throw new banc.EchecDemarrage(`pas pu vérifier : ${quoi}`);
  }

  async function mesurer(_workbench, contexte) {
    const { etat, espace, modeAgent, options } = contexte;
    const vue = await banc.ouvrirVueAgent(contexte);
    const resultats = [vue.resultat];
    if (!vue.pret) return resultats;
    const juger = (nom, attendu, obtenu, ok) => {
      jugees.add(nom);
      if (!ok) rouges.add(nom);
      resultats.push(ligne(nom, attendu, obtenu, !!ok));
      return !!ok;
    };
    exiger(existsSync(CHROME), "Google Chrome n'est pas installé sur cette machine");
    resultats.push(await banc.ouvrirGestionnaire(contexte));
    if (!resultats.every(Boolean)) return resultats;
    const panneau = etat.clientAgent;
    const dans = (expression) => `(() => { const d = ${DOC_AGENT}; return d && (${expression}); })()`;
    const attendre = (expression, delai = DELAI_CARTE_MS) => attendreCondition(panneau, `!!${dans(expression)}`, delai);
    const filPorte = (texte) => `d.querySelector(${JSON.stringify(SELECTEUR_FIL)})?.textContent.includes(${JSON.stringify(texte)})`;

    // Le navigateur est celui d'une conversation : il en faut une.
    const premier = await banc.envoyerQuestion(panneau, PREMIERE);
    exiger(premier === banc.ENVOYEE && await attendre(filPorte(REPONSE_TEXTE)), "la première conversation ne s'ouvre pas");

    const chemin = pageDuBanc(modeAgent.temoin);
    const envoi = await banc.envoyerQuestion(panneau,
      `kua-scenario:conv-navigateur ${DEMANDE} http://127.0.0.1:${espace.portFaux}${chemin} Essaie mon application.`);
    exiger(envoi === banc.ENVOYEE, `la demande ne part pas : ${envoi}`);
    const recues = () => banc.lireJournalFaux(espace).filter((r) => r.outils?.length && textesRecus(r, "user").includes(DEMANDE));

    const carte = !!await attendreCondition(panneau, EXPR_CARTE_LA, DELAI_CARTE_MS);
    exiger(recues().length, "la demande n'arrive pas au faux modèle");
    if (carte) await banc.releverTextes(panneau, "carte d'accord", SELECTEUR_CARTE);
    await banc.imageDe(etat, options, "carte");
    if (!juger("Kua demande avant d'ouvrir la page", "une carte d'accord", carte ? "une carte d'accord" : "aucune carte", carte)) return resultats;
    const clique = await banc.cliquerBoutonCarte(panneau, 0);
    exiger(clique === "Autoriser une fois", `clic sur « Autoriser une fois » : ${clique ?? "bouton introuvable"}`);

    // Le résultat de l'ouverture reçu : la première carte a fini son office, toute carte vue ensuite en est une autre.
    exiger(await attendreValeur(() => resultatsDOutils(recues()).length >= 1, DELAI_GESTES_MS), "la page ne s'ouvre pas");
    const fins = [FIN, SANS_REPERE, OUTIL_ABSENT].map(filPorte).join(" || ");
    await attendreCondition(panneau, `!!${dans(fins)} || ${EXPR_CARTE_LA}`, DELAI_GESTES_MS);
    const autre = !!await panneau.evaluer(EXPR_CARTE_LA);
    if (autre) await banc.releverTextes(panneau, "autre carte", SELECTEUR_CARTE);
    if (!juger("aucun autre accord pour mon application locale", "aucune autre carte", autre ? "une autre carte" : "aucune autre carte", !autre)) {
      await banc.imageDe(etat, options, "autre-carte");
      return resultats;
    }
    const fini = !!await panneau.evaluer(`!!${dans(filPorte(FIN))}`);
    const recus = resultatsDOutils(recues());

    const lu = etatReleve(recus[1] ?? "");
    juger("l'agent voit les champs et le bouton de ma page", RELEVE_ENTIER, lu, lu === RELEVE_ENTIER);
    const clicRecu = () => banc.lireJournalFaux(espace).map((r) => r.page).find((p) => p?.startsWith("/salut-du-banc"));
    const recu = fini ? await attendreValeur(clicRecu, DELAI_PAGE_MS) : clicRecu();
    juger("mon application reçoit le clic avec les bonnes valeurs", CLIC_RECU, recu || "aucun clic reçu", recu === CLIC_RECU);
    const montre = recus.length < GESTES ? `${recus.length} geste(s) sur ${GESTES}` : recus.at(-1).includes(RESULTAT) ? RESULTAT : "rien";
    juger(LIGNES_TEMOIN[NAVIGATEUR][0], RESULTAT, montre, montre === RESULTAT);
    if (montre !== RESULTAT) console.log(`dernier retour de l'outil : ${(recus.at(-1) ?? "").slice(0, 600)}`);

    const peinte = !!await attendre(`[...d.querySelectorAll('.am-browser-stream')].some((e) => e.dataset.ready === 'true' && e.getBoundingClientRect().width > 0)`, DELAI_PAGE_MS);
    const adresse = !!await attendre(`d.querySelector('.am-browser-url')?.value.includes(${JSON.stringify(chemin)})`, DELAI_PAGE_MS);
    const ecran = `image : ${oui(peinte)}, adresse de ma page : ${oui(adresse)}`;
    juger("le navigateur est à l'écran avec ma page", "image : oui, adresse de ma page : oui", ecran, peinte && adresse);
    juger("la réponse paraît", `« ${FIN} »`, fini ? `« ${FIN} »` : "absente", fini);
    const noms = nomsDesGestes(String(await panneau.evaluer(dans(`d.querySelector(${JSON.stringify(SELECTEUR_FIL)})?.textContent ?? ''`)) || ""));
    juger("chaque geste porte son nom dans le fil", "entiers", noms, noms === "entiers");
    const largeur = Math.round(Number(await panneau.evaluer(dans(`d.querySelector('.am-chat-wrapper')?.getBoundingClientRect().width ?? 0`))) || 0);
    exiger(largeur > 0, "la colonne de la conversation est introuvable");
    juger("la conversation reste lisible à côté du navigateur", `${LARGEUR_LISIBLE} points au moins`, `${largeur} points`, largeur >= LARGEUR_LISIBLE);
    await banc.releverTextes(panneau, "essai de l'application dans le fil", SELECTEUR_FIL);
    await banc.imageDe(etat, options, "navigateur");
    return resultats;
  }

  // Un dépôt et un premier commit : sans eux le Gestionnaire n'est pas prêt. Rien d'autre : aucun réglage du navigateur.
  const preparer = (espace) => {
    git(espace.dossier, "init", "-q", "-b", "main");
    git(espace.dossier, "-c", "user.email=banc@exemple.invalid", "-c", "user.name=Banc", "-c", "commit.gpgsign=false", "commit", "-q", "--allow-empty", "-m", "départ");
  };
  for (const temoin of [false, true]) {
    const mode = temoin ? `${NAVIGATEUR}-temoin` : NAVIGATEUR;
    banc.MODES.push(mode);
    banc.MODES_AGENT[mode] = { delaiMs: banc.delaiMs, langue: "fr", temoin, moteur: { permission: { edit: "allow", bash: "allow" } }, preparer };
    banc.MESURES[mode] = !temoin ? mesurer : async (workbench, contexte) => {
      rouges.clear();
      jugees.clear();
      const resultats = await mesurer(workbench, contexte);
      const attendues = LIGNES_TEMOIN[NAVIGATEUR];
      // Le témoin n'a pas atteint ce qu'il devait casser : il n'a rien jugé.
      if (!attendues.every((l) => jugees.has(l))) throw new banc.EchecDemarrage(`pas pu vérifier : le témoin n'a pas fait son geste (${[...rouges].join(" ; ")})`);
      // Le témoin ne prouve que si la ligne nommée, et elle seule, est en écart.
      const prouve = attendues.every((l) => rouges.has(l)) && rouges.size === attendues.length;
      console.log(`témoin : ${attendues.map((l) => `« ${l} »`).join(", ")} ${prouve ? "seule en écart, comme voulu" : `PAS seule en écart (${[...rouges].join(" ; ") || "rien"}) : ce témoin ne prouve rien`}`);
      return prouve ? resultats : resultats.map(() => true);
    };
  }
}
