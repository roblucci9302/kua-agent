// Gestes quotidiens, huitième série, joués par le banc (mesurer-coque.mjs, qui passe ses outils en `banc`) :
// agent-corriger-relecture. Chaque mode agit par de vrais clics et de vraies touches, juge sur le disque et sur ce qu'a
// reçu le faux modèle, et a son témoin « -temoin », le même parcours avec un geste changé, qui DOIT sortir rouge sur sa
// ligne et elle seule. Un geste impossible : « pas pu vérifier », jamais rouge. Scénarios : kua/observer/faux_modele.py.

import { appendFileSync, existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { textesRecus } from "./conversation.mjs";
import { poserProjet } from "./quotidien.mjs";

const DELAI_REPONSE_MS = 90_000;
const DELAI_FAIT_MS = 30_000; // un fait attendu après un geste : liste, bouton, texte

export const LIGNES_TEMOIN = {
  "agent-corriger-relecture": ["le défaut trouvé est corrigé dans le fichier"],
};

// Les mêmes textes que faux_modele.py.
export const REMISE = {
  nom: "remise.py",
  avant: "def remise(prix, taux):\n    return prix - prix * taux\n",
  defaut: "def remise(prix, taux):\n    return prix * (1 + taux)  # DEFAUT-BANC\n",
  corrige: "def remise(prix, taux):\n    return prix * (1 - taux)  # CORRIGE-BANC\n",
};
export const CHOIX_RELECTURE = { corriger: "Tout corriger", rien: "Ne rien corriger" };

/** Le choix tel que le résultat de l'outil « question » le porte. */
export const reponseRecue = (recu) => recu.match(/"="([^"]*)"/)?.[1] ?? "aucune";

/** Un projet dont le changement non validé porte un défaut. */
export function poserRelecture(espace) {
  poserProjet(espace, { [REMISE.nom]: REMISE.avant });
  writeFileSync(join(espace.dossier, REMISE.nom), REMISE.defaut);
}

export function installerQuotidien8(banc) {
  const { ligne, attendreCondition, attendreValeur, ENVOYEE, DOC_AGENT, SELECTEUR_FIL, SELECTEUR_COMPOSEUR } = banc;
  const rouges = new Set();
  const jugees = new Set();
  const juge = (resultats) => (nom, attendu, obtenu, ok) => {
    jugees.add(nom);
    if (!ok) rouges.add(nom);
    resultats.push(ligne(nom, attendu, obtenu, !!ok));
    return !!ok;
  };
  const FIL = `${DOC_AGENT}?.querySelector(${JSON.stringify(SELECTEUR_FIL)})`;
  const COMPOSEUR = `${DOC_AGENT}?.querySelector(${JSON.stringify(SELECTEUR_COMPOSEUR)})`;
  const SAISI = `(${COMPOSEUR}?.value ?? '')`;
  const DOCK = `[data-component="question-dock"]`;
  const OPTIONS = `[...d.querySelectorAll('${DOCK} button[data-slot="question-option"]')]`;
  const option = (libelle) => `${OPTIONS}.find((b) => b.querySelector('[data-slot="option-label"]')?.textContent.trim() === ${JSON.stringify(libelle)})`;

  // Les requêtes de travail (avec outils : ni titre ni résumé) qui portent cette marque.
  const requetes = (espace, marque) => banc.lireJournalFaux(espace).filter((r) => r.outils?.length && textesRecus(r, "user").includes(marque));
  const lire = (fichier) => (existsSync(fichier) ? readFileSync(fichier, "utf8") : "");

  // Un geste qui n'a pas pu se faire ne juge rien : ni rouge, ni vert.
  function exiger(fait, quoi) {
    if (!fait) throw new banc.EchecDemarrage(`pas pu vérifier : ${quoi}`);
  }

  async function ouvrir(contexte) {
    const vue = await banc.ouvrirVueAgent(contexte);
    const resultats = [vue.resultat];
    return { pret: vue.pret, resultats, juger: juge(resultats), client: contexte.etat.clientAgent };
  }

  // Ce qui est tapé à la suite, au curseur ; `tout` remplace ce que le composeur portait.
  async function taper(client, texte, tout = false) {
    await client.evaluer(`(() => { const t = ${COMPOSEUR}; t.focus(); ${tout ? "t.select(); " : ""}return true; })()`);
    await client.envoyer("Input.insertText", { text: texte });
  }

  const entree = (client) => banc.toucher(client, "Enter", "Enter", 13);
  const filDit = async (client, marque) => !!await attendreCondition(client, `!!${FIL}?.textContent.includes(${JSON.stringify(marque)})`, DELAI_REPONSE_MS)
    && !!await banc.auRepos(client);

  // La question à choix de l'agent : je clique une réponse, puis « Soumettre ».
  async function repondre(client, juger, libelle) {
    const offerte = await attendreCondition(client, `!!(() => { const d = ${DOC_AGENT}; return d && ${option(libelle)}; })()`, DELAI_REPONSE_MS);
    exiger(offerte, `la question à choix ne propose pas « ${libelle} »`);
    await banc.releverTextes(client, "question à choix", DOCK);
    exiger(await banc.pointer(client, option(libelle)), `clic sur « ${libelle} »`);
    const envoi = await banc.pointer(client, `[...d.querySelectorAll('${DOCK} [data-slot="question-footer-actions"] button')].filter((b) => !b.disabled).pop()`);
    exiger(envoi, "clic sur « Soumettre »");
    juger("je réponds à la question à choix", libelle, libelle, true);
  }

  // Ma réponse, telle que le faux modèle la reçoit.
  async function reponseArrivee(juger, espace, marque, libelle) {
    const suite = await attendreValeur(() => requetes(espace, marque).find((r) => textesRecus(r, "tool").includes('"="')), DELAI_REPONSE_MS);
    const recue = reponseRecue(suite ? textesRecus(suite, "tool") : "");
    juger("ma réponse arrive au faux modèle", libelle, recue, recue === libelle);
  }

  // --- « /review » trouve un défaut, je choisis de le corriger ----------------------------------------------------------
  async function mesurerCorriger(_workbench, contexte) {
    const { etat, espace, modeAgent } = contexte;
    const { pret, resultats, juger, client } = await ouvrir(contexte);
    if (!pret) return resultats;
    const fichier = join(espace.dossier, REMISE.nom);
    const COMMANDE = `${DOC_AGENT}?.querySelector('.slash-command-item--active .slash-command-name')?.textContent.trim()`;
    await taper(client, "/review", true);
    exiger(await attendreCondition(client, `${COMMANDE} === '/review'`, DELAI_FAIT_MS), "la commande « /review » n'est pas proposée");
    await entree(client);
    exiger(await attendreCondition(client, `${SAISI} === '/review '`, DELAI_FAIT_MS), "Entrée ne pose pas « /review » dans la saisie");
    await taper(client, "kua-scenario:conv-corriger CORRIGER-DEMANDE");
    await entree(client);
    exiger(await attendreCondition(client, `${SAISI} === ''`, DELAI_FAIT_MS), "Entrée n'envoie pas la demande");
    juger("je demande la relecture avec « /review »", ENVOYEE, ENVOYEE, true);

    // Témoin : je choisis de ne rien corriger.
    const libelle = modeAgent.temoin ? CHOIX_RELECTURE.rien : CHOIX_RELECTURE.corriger;
    await repondre(client, juger, libelle);
    await banc.imageDe(etat, contexte.options, "choix");
    await reponseArrivee(juger, espace, "CORRIGER-DEMANDE", libelle);
    const fini = await filDit(client, "CORRIGER-FIN-BANC");
    juger("la réponse finale paraît dans le fil", "« CORRIGER-FIN-BANC »", fini ? "« CORRIGER-FIN-BANC »" : "absente", fini);
    juger(LIGNES_TEMOIN["agent-corriger-relecture"][0], JSON.stringify(REMISE.corrige), JSON.stringify(lire(fichier)), lire(fichier) === REMISE.corrige);
    await banc.releverTextes(client, "relecture corrigée dans le fil", SELECTEUR_FIL);
    await banc.imageDe(etat, contexte.options, "corrige");
    return resultats;
  }

  const SANS_ACCORD = { permission: { edit: "allow", bash: "allow" } };
  for (const temoin of [false, true]) {
    const modes = {
      "agent-corriger-relecture": { mesure: mesurerCorriger, preparer: poserRelecture },
    };
    for (const [nom, { mesure, preparer }] of Object.entries(modes)) {
      const mode = temoin ? `${nom}-temoin` : nom;
      banc.MODES.push(mode);
      banc.MODES_AGENT[mode] = { delaiMs: banc.delaiMs, langue: "fr", temoin, preparer, moteur: SANS_ACCORD };
      banc.MESURES[mode] = !temoin ? mesure : async (workbench, contexte) => {
        rouges.clear();
        jugees.clear();
        const resultats = await mesure(workbench, contexte);
        const attendues = LIGNES_TEMOIN[nom];
        // Le témoin n'a pas atteint ce qu'il devait casser : il n'a rien jugé.
        if (!attendues.every((l) => jugees.has(l))) throw new banc.EchecDemarrage(`pas pu vérifier : le témoin n'a pas fait son geste (${[...rouges].join(" ; ")})`);
        // Le témoin ne prouve que si la ligne nommée, et elle seule, est en écart.
        const prouve = attendues.every((l) => rouges.has(l)) && rouges.size === attendues.length;
        console.log(`témoin : ${attendues.map((l) => `« ${l} »`).join(", ")} ${prouve ? "seule en écart, comme voulu" : `PAS seule en écart (${[...rouges].join(" ; ") || "rien"}) : ce témoin ne prouve rien`}`);
        return prouve ? resultats : resultats.map(() => true);
      };
    }
  }
}
