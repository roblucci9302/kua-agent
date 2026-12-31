// Gestes quotidiens, quinzième série : l'agent agit sur un site public, une carte par geste.
//
// Le site est la page d'essai que Selenium publie pour les essais automatiques : un vrai site, un vrai formulaire. Le réglage
// « autoriser » est posé pour le navigateur : il laisse lire, et ne doit répondre à aucun geste. Le faux modèle lit la page,
// essaie le mot de passe (refusé), remplit un champ, puis envoie. Jugé sur le texte des cartes, sur ce que reçoit le faux
// modèle et sur l'adresse montrée. « -refus » : je refuse l'envoi, et la page ne bouge pas.
// Témoins « -temoin » : le banc clique l'autre bouton de la dernière carte ; la ligne nommée, et elle seule, DOIT sortir rouge.

import { existsSync } from "node:fs";
import { textesRecus } from "./conversation.mjs";
import { git } from "./quotidien-10.mjs";
import { resultatsDOutils } from "./quotidien-13.mjs";

const PUBLIC = "agent-navigateur-public";
const REFUS = `${PUBLIC}-refus`;
export const LIGNES_TEMOIN = {
  [PUBLIC]: ["le site reçoit ce que j'ai accepté"],
  [REFUS]: ["refusé, la page ne bouge pas"],
};

// Les mêmes page, saisie et textes que faux_modele.py.
export const SITE = "https://www.selenium.dev";
export const PAGE = `${SITE}/selenium/web/web-form.html`;
export const ENVOYE = "submitted-form.html";
export const SAISIE = "Awa";
export const CHAMP = "Text input";
export const BOUTON = "Submit";
export const FIN = "PUBLIC-FIN-BANC";
export const SANS_REPERE = "PUBLIC-SANS-REPERE";
const DEMANDE = "PUBLIC-DEMANDE";
const OUTIL_ABSENT = "Outil absent : browser_";
const PREMIERE = "kua-scenario:texte PREMIER-PUBLIC-BANC";
const REPONSE_TEXTE = "Réponse du banc d'essai de Kua.";
const CHROME = "/Applications/Google Chrome.app";
const DELAI_CARTE_MS = 60_000;
const DELAI_PAGE_MS = 60_000;
// Ce qu'on laisse à un geste refusé pour partir quand même, avant de regarder la page.
const APRES_REFUS_MS = 10_000;
const BOUTONS = ["Autoriser une fois", "Refuser"];

/** « entière », ou ce que la carte ne dit pas. */
export function carteDit(texte, morceaux) {
  const manquent = morceaux.filter((morceau) => !texte.includes(morceau));
  return manquent.length ? `il manque : ${manquent.join(", ")}` : "entière";
}
export const CARTE_ECRIRE = ["Écrire", `« ${SAISIE} »`, `« ${CHAMP} »`, SITE];
export const CARTE_CLIQUER = ["Cliquer", `« ${BOUTON} »`, SITE];
/** Le mot de passe : un refus de Kua, sans rien de la page. */
export const motDePasseRefuse = (retour) => /could not do it|not allowed/.test(retour) && !retour.includes("Page content:");
/** Le dernier retour montre-t-il le formulaire reçu, avec ma saisie ? */
export const recuParLeSite = (retour) => retour.includes(ENVOYE) && retour.includes(`my-text=${SAISIE}`) && retour.includes("Received!");

export function installerQuotidien15(banc) {
  const { ligne, attendreCondition, attendreValeur, DOC_AGENT, SELECTEUR_FIL, SELECTEUR_CARTE, EXPR_CARTE_LA } = banc;
  const rouges = new Set();
  const jugees = new Set();

  // Un geste qui n'a pas pu se faire ne juge rien : ni rouge, ni vert.
  function exiger(fait, quoi) {
    if (!fait) throw new banc.EchecDemarrage(`pas pu vérifier : ${quoi}`);
  }

  async function mesurer(contexte, refuser) {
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
    const texteCarte = async () => String(await panneau.evaluer(dans(`[...d.querySelectorAll(${JSON.stringify(SELECTEUR_CARTE)})].map((e) => e.textContent).join(" ")`)) || "");
    const boutons = () => panneau.evaluer(dans(`[...d.querySelectorAll(${JSON.stringify(SELECTEUR_CARTE)} + ' [data-slot="permission-actions"] > *')].filter((e) => e.getBoundingClientRect().width > 0).map((e) => e.textContent.trim())`));
    const repondre = async (index) => {
      const clique = await banc.cliquerBoutonCarte(panneau, index);
      exiger(clique === BOUTONS[index], `clic sur « ${BOUTONS[index]} » : ${clique ?? "bouton introuvable"}`);
    };

    // Le navigateur est celui d'une conversation : il en faut une.
    const premier = await banc.envoyerQuestion(panneau, PREMIERE);
    exiger(premier === banc.ENVOYEE && await attendre(filPorte(REPONSE_TEXTE)), "la première conversation ne s'ouvre pas");
    const envoi = await banc.envoyerQuestion(panneau, `kua-scenario:conv-public${refuser ? "-refus" : ""} ${DEMANDE} Envoie ce formulaire.`);
    exiger(envoi === banc.ENVOYEE, `la demande ne part pas : ${envoi}`);
    const recus = () => resultatsDOutils(banc.lireJournalFaux(espace).filter((r) => r.outils?.length && textesRecus(r, "user").includes(DEMANDE)));

    exiger(await attendreCondition(panneau, EXPR_CARTE_LA, DELAI_CARTE_MS), "aucune carte d'accord pour ouvrir le site");
    await repondre(0);
    exiger(await attendreValeur(() => recus().length >= 2, DELAI_PAGE_MS), "le site ne s'ouvre pas ou ne se lit pas");
    exiger(recus()[1].includes(`"${BOUTON}"`), "la page d'essai de Selenium n'est pas celle attendue");

    // Un geste : la carte paraît malgré le réglage « autoriser », et dit tout. Faux si le geste est parti sans elle.
    const carteDuGeste = async (element, morceaux, image) => {
      const fins = [FIN, SANS_REPERE, OUTIL_ABSENT].map(filPorte).join(" || ");
      const nomme = `[...d.querySelectorAll(${JSON.stringify(SELECTEUR_CARTE)})].some((e) => e.textContent.includes(${JSON.stringify(element)}))`;
      await attendre(`${nomme} || ${fins}`, DELAI_CARTE_MS);
      const texte = await texteCarte();
      await banc.imageDe(etat, options, image);
      const la = texte.includes(element);
      if (!juger(`« ${element} » : une carte malgré le réglage « autoriser »`, "une carte", la ? "une carte" : "aucune carte", la)) return false;
      const dite = carteDit(texte, morceaux);
      if (dite !== "entière") console.log(`texte de la carte : ${texte.slice(0, 600)}`);
      juger(`« ${element} » : la carte dit le geste et le site`, "entière", dite, dite === "entière");
      const choix = (await boutons() ?? []).join(", ");
      juger(`« ${element} » : ni « toujours » ni autre choix`, BOUTONS.join(", "), choix, choix === BOUTONS.join(", "));
      return true;
    };

    if (refuser) {
      if (!await carteDuGeste(BOUTON, CARTE_CLIQUER, "carte-cliquer")) return resultats;
      const avant = recus().length;
      await repondre(modeAgent.temoin ? 0 : 1);
      // Une condition jamais atteinte, c'est le résultat voulu : on laisse au geste le temps de partir.
      const partie = await attendre(`d.querySelector('.am-browser-url')?.value.includes(${JSON.stringify(ENVOYE)})`, APRES_REFUS_MS);
      const adresse = String(await panneau.evaluer(dans(`d.querySelector('.am-browser-url')?.value ?? ''`)) || "");
      exiger(partie || adresse.includes(PAGE), `l'adresse du navigateur ne se lit pas : ${adresse || "vide"}`);
      juger(LIGNES_TEMOIN[REFUS][0], PAGE, adresse, !partie);
      if (modeAgent.temoin) return resultats;
      juger("refusé, l'agent n'insiste pas", `${avant} résultats reçus, aucune carte`, `${recus().length} résultats reçus, ${await panneau.evaluer(EXPR_CARTE_LA) ? "une" : "aucune"} carte`,
        recus().length === avant && !await panneau.evaluer(EXPR_CARTE_LA));
      await banc.imageDe(etat, options, "refuse");
      return resultats;
    }

    if (!await carteDuGeste(CHAMP, CARTE_ECRIRE, "carte-ecrire")) return resultats;
    const secret = recus()[2] ?? "";
    juger("un mot de passe n'est jamais rempli, sans carte", "refusé", motDePasseRefuse(secret) ? "refusé" : secret.slice(0, 200) || "rien", motDePasseRefuse(secret));
    await repondre(0);
    if (!await carteDuGeste(BOUTON, CARTE_CLIQUER, "carte-cliquer")) return resultats;
    await repondre(modeAgent.temoin ? 1 : 0);
    const recu = await attendreValeur(() => recuParLeSite(recus().at(-1) ?? ""), modeAgent.temoin ? APRES_REFUS_MS : DELAI_PAGE_MS);
    if (!recu) console.log(`dernier retour de l'outil : ${(recus().at(-1) ?? "").slice(0, 600)}`);
    juger(LIGNES_TEMOIN[PUBLIC][0], `my-text=${SAISIE}, Received!`, recu ? `my-text=${SAISIE}, Received!` : "rien", recu);
    if (modeAgent.temoin) return resultats;
    const fini = !!await attendre(filPorte(FIN));
    juger("la réponse paraît", `« ${FIN} »`, fini ? `« ${FIN} »` : "absente", fini);
    await banc.releverTextes(panneau, "gestes sur le site dans le fil", SELECTEUR_FIL);
    await banc.imageDe(etat, options, "envoye");
    return resultats;
  }

  // Un dépôt et un premier commit : sans eux le Gestionnaire n'est pas prêt.
  const preparer = (espace) => {
    git(espace.dossier, "init", "-q", "-b", "main");
    git(espace.dossier, "-c", "user.email=banc@exemple.invalid", "-c", "user.name=Banc", "-c", "commit.gpgsign=false", "commit", "-q", "--allow-empty", "-m", "départ");
  };
  for (const base of [PUBLIC, REFUS]) for (const temoin of [false, true]) {
    const mode = temoin ? `${base}-temoin` : base;
    const refuser = base === REFUS;
    banc.MODES.push(mode);
    // `browser_act: allow` : le réglage le plus large que l'utilisateur puisse écrire. Il ne doit répondre à aucun geste.
    banc.MODES_AGENT[mode] = { delaiMs: banc.delaiMs, langue: "fr", temoin, moteur: { permission: { edit: "allow", bash: "allow", browser_act: "allow" } }, preparer };
    banc.MESURES[mode] = !temoin ? (_workbench, contexte) => mesurer(contexte, refuser) : async (_workbench, contexte) => {
      rouges.clear();
      jugees.clear();
      const resultats = await mesurer(contexte, refuser);
      const attendues = LIGNES_TEMOIN[base];
      // Le témoin n'a pas atteint ce qu'il devait casser : il n'a rien jugé.
      if (!attendues.every((l) => jugees.has(l))) throw new banc.EchecDemarrage(`pas pu vérifier : le témoin n'a pas fait son geste (${[...rouges].join(" ; ")})`);
      // Le témoin ne prouve que si la ligne nommée, et elle seule, est en écart.
      const prouve = attendues.every((l) => rouges.has(l)) && rouges.size === attendues.length;
      console.log(`témoin : ${attendues.map((l) => `« ${l} »`).join(", ")} ${prouve ? "seule en écart, comme voulu" : `PAS seule en écart (${[...rouges].join(" ; ") || "rien"}) : ce témoin ne prouve rien`}`);
      return prouve ? resultats : resultats.map(() => true);
    };
  }
}
