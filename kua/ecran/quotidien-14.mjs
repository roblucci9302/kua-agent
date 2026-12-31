// Gestes quotidiens, quatorzième série : les tailles d'écran du navigateur intégré.
//
// Le faux modèle ouvre une page qui affiche et envoie sa largeur, et qui a deux boutons : un fond et une cible placée
// en bas à droite. Le banc choisit « Téléphone » dans le menu par de vrais clics, clique la cible sur l'image réduite,
// puis revient à « Taille du volet ». Jugé sur ce que la page envoie et sur l'écran. Témoin « -temoin » : le banc choisit
// « Ordinateur » à la place ; la ligne des 390 points, et elle seule, DOIT sortir rouge.

import { existsSync } from "node:fs";
import { git } from "./quotidien-10.mjs";

const TAILLE = "agent-navigateur-taille";
export const LIGNES_TEMOIN = { [TAILLE]: ["la page reçoit 390 points de large"] };

// La même page et les mêmes textes que faux_modele.py ; les mêmes noms que webview-ui/src/kua/textes.ts.
export const PAGE = "/page-taille-du-banc";
export const LARGEUR_RECUE = "/largeur-du-banc?l=";
export const BOUTON_RECU = "/bouton-du-banc?nom=";
export const FIN = "TAILLE-FIN-BANC";
export const MENU = "Taille de la page";
export const VOLET = "Taille du volet";
export const TELEPHONE = { nom: "Téléphone · 390 × 844", width: 390, height: 844 };
export const ORDINATEUR = { nom: "Ordinateur · 1440 × 900", width: 1440, height: 900 };
// Le milieu de la cible, en parts de la page (et donc de son image) : 20 % de côté, à 10 % du bas et de la droite.
export const CIBLE = { x: 0.8, y: 0.8 };
const DEMANDE = "TAILLE-DEMANDE";
const PREMIERE = "kua-scenario:texte PREMIER-TAILLE-BANC";
const REPONSE_TEXTE = "Réponse du banc d'essai de Kua.";
const CHROME = "/Applications/Google Chrome.app";
const DELAI_CARTE_MS = 60_000;
const DELAI_PAGE_MS = 60_000;
const TOLERANCE_PX = 1;
const TOLERANCE_RAPPORT = 0.02;

const oui = (vrai) => (vrai ? "oui" : "non");
/** La dernière valeur que la page a envoyée sous ce préfixe, dans le journal du faux modèle. */
export const dernierEnvoi = (journal, prefixe) => journal.map((r) => r.page).findLast((p) => p?.startsWith(prefixe))?.slice(prefixe.length);
const memeRapport = (boite, taille) => boite.height > 0
  && Math.abs(boite.width / boite.height - taille.width / taille.height) <= (taille.width / taille.height) * TOLERANCE_RAPPORT;

/** « entière », ou ce qui cloche : débord du volet, image qui ne remplit pas son hôte, déformée ou agrandie. */
export function imageEntiere({ volet, hote, image, points }, taille) {
  const dedans = (boite, cadre) => boite.left >= cadre.left - TOLERANCE_PX && boite.top >= cadre.top - TOLERANCE_PX
    && boite.left + boite.width <= cadre.left + cadre.width + TOLERANCE_PX && boite.top + boite.height <= cadre.top + cadre.height + TOLERANCE_PX;
  if (!dedans(hote, volet) || !dedans(image, volet)) return "elle dépasse du volet";
  if (!dedans(hote, image)) return "elle ne remplit pas sa place";
  if (!memeRapport(hote, taille) || !memeRapport(points, taille)) return "elle n'a pas les proportions choisies";
  return hote.width > taille.width + TOLERANCE_PX ? "elle est agrandie" : "entière";
}

export function installerQuotidien14(banc) {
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
    const envoi = await banc.envoyerQuestion(panneau,
      `kua-scenario:conv-taille ${DEMANDE} http://127.0.0.1:${espace.portFaux}${PAGE} Montre ma page.`);
    exiger(envoi === banc.ENVOYEE, `la demande ne part pas : ${envoi}`);
    exiger(await attendreCondition(panneau, EXPR_CARTE_LA, DELAI_CARTE_MS), "aucune carte d'accord pour ouvrir la page");
    await banc.releverTextes(panneau, "carte d'accord", SELECTEUR_CARTE);
    const clique = await banc.cliquerBoutonCarte(panneau, 0);
    exiger(clique === "Autoriser une fois", `clic sur « Autoriser une fois » : ${clique ?? "bouton introuvable"}`);

    const journal = () => banc.lireJournalFaux(espace);
    const largeur = () => Number(dernierEnvoi(journal(), LARGEUR_RECUE) ?? 0);
    exiger(await attendre(filPorte(FIN), DELAI_PAGE_MS), "la page ne s'ouvre pas");
    exiger(await attendreValeur(() => largeur() > 0, DELAI_PAGE_MS), "la page n'envoie pas sa largeur");

    const visibleDe = (selecteur) => `[...d.querySelectorAll(${JSON.stringify(selecteur)})].find(visible)`;
    const cliquer = (trouver, part) => banc.cliquerDansLePanneau(etat.client, panneau, trouver, undefined, part);
    // Rend le choix que le menu montrait coché en s'ouvrant.
    const choisir = async (nom) => {
      exiger(await cliquer(visibleDe(`button[aria-label="${MENU}"]`)), `le bouton « ${MENU} » est introuvable`);
      const entree = `[...d.querySelectorAll('[role="menuitemradio"]')].find((e) => e.textContent.trim() === ${JSON.stringify(nom)})`;
      exiger(await attendre(entree), `« ${nom} » est absent du menu`);
      const coche = await panneau.evaluer(dans(`[...d.querySelectorAll('[role="menuitemradio"][aria-checked="true"]')].map((e) => e.textContent.trim()).join(", ")`));
      exiger(await cliquer(entree), `« ${nom} » ne se clique pas`);
      exiger(await attendre(`!d.querySelector('[role="menuitemradio"]')`), "le menu ne se referme pas");
      return coche || "rien";
    };
    const releve = () => panneau.evaluer(dans(`(() => {
      const hote = [...d.querySelectorAll('.am-browser-stream')].find((e) => e.getBoundingClientRect().width > 0);
      const toile = hote?.querySelector('canvas'); const volet = hote?.closest('.am-browser-viewport');
      if (!toile || !volet) return null;
      const boite = (e) => { const r = e.getBoundingClientRect(); return { left: r.left, top: r.top, width: r.width, height: r.height }; };
      return { volet: boite(volet), hote: boite(hote), image: boite(toile), points: { width: toile.width, height: toile.height } };
    })()`));

    const voulue = modeAgent.temoin ? ORDINATEUR : TELEPHONE;
    await choisir(voulue.nom);
    await attendreValeur(() => largeur() === voulue.width, DELAI_PAGE_MS);
    juger(LIGNES_TEMOIN[TAILLE][0], `${TELEPHONE.width} points`, `${largeur()} points`, largeur() === TELEPHONE.width);

    // Une image à la nouvelle taille : avant elle, la vue ignore les clics.
    let vu = null;
    await attendreValeur(async () => {
      vu = await releve();
      return vu && memeRapport(vu.points, voulue) && imageEntiere(vu, voulue) === "entière";
    }, DELAI_PAGE_MS);
    exiger(vu, "l'image de la page est introuvable");
    const entiere = imageEntiere(vu, voulue);
    juger("l'image de la page est entière dans le volet", "entière", entiere, entiere === "entière");
    await banc.imageDe(etat, options, "taille-choisie");

    exiger(vu.hote.width < voulue.width, "l'image n'est pas réduite sur cet écran");
    exiger(await cliquer(visibleDe(".am-browser-stream canvas"), CIBLE), "l'image de la page ne se clique pas");
    const touche = await attendreValeur(() => dernierEnvoi(journal(), BOUTON_RECU), DELAI_PAGE_MS);
    juger("image réduite, mon clic arrive au bon bouton", "cible", touche || "aucun clic reçu", touche === "cible");

    const coche = await choisir(VOLET);
    juger("le menu coche la taille choisie", voulue.nom, coche, coche === voulue.nom);
    let volet = 0;
    const rendue = await attendreValeur(async () => {
      volet = Math.round((await releve())?.volet.width ?? 0);
      return volet > 0 && Math.abs(largeur() - volet) <= TOLERANCE_PX;
    }, DELAI_PAGE_MS);
    exiger(volet > 0, "le volet est introuvable");
    juger("« Taille du volet » rend la largeur du volet", `${volet} points`, `${largeur()} points`, rendue);
    console.log(`volet rendu : ${oui(rendue)}`);
    await banc.imageDe(etat, options, "taille-du-volet");
    return resultats;
  }

  // Un dépôt et un premier commit : sans eux le Gestionnaire n'est pas prêt.
  const preparer = (espace) => {
    git(espace.dossier, "init", "-q", "-b", "main");
    git(espace.dossier, "-c", "user.email=banc@exemple.invalid", "-c", "user.name=Banc", "-c", "commit.gpgsign=false", "commit", "-q", "--allow-empty", "-m", "départ");
  };
  for (const temoin of [false, true]) {
    const mode = temoin ? `${TAILLE}-temoin` : TAILLE;
    banc.MODES.push(mode);
    banc.MODES_AGENT[mode] = { delaiMs: banc.delaiMs, langue: "fr", temoin, moteur: { permission: { edit: "allow", bash: "allow" } }, preparer };
    banc.MESURES[mode] = !temoin ? mesurer : async (workbench, contexte) => {
      rouges.clear();
      jugees.clear();
      const resultats = await mesurer(workbench, contexte);
      const attendues = LIGNES_TEMOIN[TAILLE];
      // Le témoin n'a pas atteint ce qu'il devait casser : il n'a rien jugé.
      if (!attendues.every((l) => jugees.has(l))) throw new banc.EchecDemarrage(`pas pu vérifier : le témoin n'a pas fait son geste (${[...rouges].join(" ; ")})`);
      // Le témoin ne prouve que si la ligne nommée, et elle seule, est en écart.
      const prouve = attendues.every((l) => rouges.has(l)) && rouges.size === attendues.length;
      console.log(`témoin : ${attendues.map((l) => `« ${l} »`).join(", ")} ${prouve ? "seule en écart, comme voulu" : `PAS seule en écart (${[...rouges].join(" ; ") || "rien"}) : ce témoin ne prouve rien`}`);
      return prouve ? resultats : resultats.map(() => true);
    };
  }
}
