// Gestes quotidiens, huitième série, joués par le banc (mesurer-coque.mjs, qui passe ses outils en `banc`) :
// agent-corriger-relecture, agent-plan-question, agent-conflit. Chaque mode agit par de vrais clics et de vraies touches, juge sur le disque et sur ce qu'a
// reçu le faux modèle, et a son témoin « -temoin », le même parcours avec un geste changé, qui DOIT sortir rouge sur sa
// ligne et elle seule. Un geste impossible : « pas pu vérifier », jamais rouge. Scénarios : kua/observer/faux_modele.py.

import { execFileSync } from "node:child_process";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { basename, join, resolve } from "node:path";
import { itemMode, modeLu, PILULE_MODE, textesRecus } from "./conversation.mjs";
import { poserProjet, TOTAL } from "./quotidien.mjs";

const DELAI_REPONSE_MS = 90_000;
const DELAI_FAIT_MS = 30_000; // un fait attendu après un geste : liste, bouton, texte

export const LIGNES_TEMOIN = {
  "agent-corriger-relecture": ["le défaut trouvé est corrigé dans le fichier"],
  "agent-plan-question": ["le plan est écrit avec ma réponse"],
  "agent-conflit": ["le conflit est résolu : les deux changements sont là, aucun marqueur ne reste"],
};

// Les mêmes textes que faux_modele.py.
export const REMISE = {
  nom: "remise.py",
  avant: "def remise(prix, taux):\n    return prix - prix * taux\n",
  defaut: "def remise(prix, taux):\n    return prix * (1 + taux)  # DEFAUT-BANC\n",
  corrige: "def remise(prix, taux):\n    return prix * (1 - taux)  # CORRIGE-BANC\n",
};
export const CHOIX_RELECTURE = { corriger: "Tout corriger", rien: "Ne rien corriger" };

// La première réponse est la mienne, la seconde celle du témoin.
export const CHOIX_TAUX = ["Taux de 20 %", "Taux de 10 %"];
export const RETENU = "Taux retenu : ";

/** La ligne du plan qui dit le taux retenu. */
export const ligneRetenue = (plan) => plan.split("\n").find((l) => l.startsWith(RETENU)) ?? "aucune";

/** Le choix tel que le résultat de l'outil « question » le porte. */
export const reponseRecue = (recu) => recu.match(/"="([^"]*)"/)?.[1] ?? "aucune";

/** Un projet dont le changement non validé porte un défaut. */
export function poserRelecture(espace) {
  poserProjet(espace, { [REMISE.nom]: REMISE.avant });
  writeFileSync(join(espace.dossier, REMISE.nom), REMISE.defaut);
}

// La copie et la branche de départ changent la même ligne ; `consigne` : le début de ce que Kua envoie à l'agent.
export const CONFLIT = {
  nom: "taux.py",
  depart: "TAUX = 1\n",
  copie: "TAUX = 2  # COPIE-BANC\n",
  base: "TAUX = 3  # BASE-BANC\n",
  resolu: "TAUX = 2  # COPIE-BANC\nTAUX_DE_BASE = 3  # BASE-BANC\n",
  consigne: "Update the current branch in worktree",
};

/** La copie de travail dans la barre du Gestionnaire. */
export const COPIE = `d.querySelector('.am-worktree-item[data-sidebar-id]:not([data-sidebar-id="local"])')`;

const git = (dossier, ...args) => execFileSync("git", ["-C", dossier, ...args], { encoding: "utf8" }).trim();

/** Ce que disent le fichier et `git status --porcelain` d'une copie, toujours dans les mêmes mots. */
export function etatDuConflit(contenu, statut) {
  const oui = (vrai) => (vrai ? "oui" : "non");
  return `copie : ${oui(contenu.includes("COPIE-BANC"))}, base : ${oui(contenu.includes("BASE-BANC"))}, `
    + `marqueurs : ${oui(/^(<{7}|={7}$|>{7})/m.test(contenu))}, en conflit pour git : ${oui(/^(DD|AU|UD|UA|DU|AA|UU) /m.test(statut))}`;
}
export const CONFLIT_RESOLU = "copie : oui, base : oui, marqueurs : non, en conflit pour git : non";

/** Un projet et sa branche de départ sur un dépôt distant posé à côté, sur le disque : aucune connexion extérieure. */
export function poserConflit(espace) {
  poserProjet(espace, { [CONFLIT.nom]: CONFLIT.depart });
  const distant = resolve(espace.dossier, "..", `origine-${basename(espace.dossier)}.git`);
  execFileSync("git", ["init", "-q", "--bare", "-b", "main", distant]);
  git(espace.dossier, "remote", "add", "origin", distant);
  git(espace.dossier, "push", "-q", "-u", "origin", "main");
}

/** La branche de départ avance sur la même ligne, ici et sur le dépôt distant. */
export function avancerLaBase(espace) {
  writeFileSync(join(espace.dossier, CONFLIT.nom), CONFLIT.base);
  git(espace.dossier, "commit", "-q", "-m", "la base avance", "--", CONFLIT.nom);
  git(espace.dossier, "push", "-q", "origin", "main");
}

// Une commande git peut demander plusieurs accords de suite ; au-delà, c'est une boucle, et le fait n'arrivera pas.
const CARTES_MAX = 5;

/** J'accorde chaque carte qui paraît, jusqu'au fait attendu. Faux si le fait n'arrive pas. */
export async function accorderJusque({ attendreValeur, arrive, carte, accorder }) {
  for (let vues = 0; vues <= CARTES_MAX; vues++) {
    const vu = await attendreValeur(async () => ((await arrive()) ? { fait: true } : await carte().then((lue) => (lue ? { lue } : null))), DELAI_REPONSE_MS);
    if (!vu || vu.fait) return !!vu;
    await accorder(vu.lue);
  }
  return false;
}

export function installerQuotidien8(banc) {
  const { ligne, attendreCondition, attendreValeur, ENVOYEE, DOC_AGENT, SELECTEUR_FIL, SELECTEUR_COMPOSEUR, SELECTEUR_CARTE } = banc;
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

  // --- Mode Plan : une question à choix avant le plan ------------------------------------------------------------------
  async function mesurerPlanQuestion(_workbench, contexte) {
    const { etat, espace, modeAgent } = contexte;
    const { pret, resultats, juger, client } = await ouvrir(contexte);
    if (!pret) return resultats;
    const plan = join(espace.dossier, ".kilo", "plans", "banc.md");
    exiger(await banc.pointer(client, `${PILULE_MODE}?.closest('button')`), "clic sur le sélecteur de modes");
    const choisi = await banc.pointer(client, itemMode("Plan"));
    exiger(!!choisi && await attendreCondition(client, `${modeLu(DOC_AGENT)} === 'Plan'`, DELAI_FAIT_MS), "le mode « Plan » ne se choisit pas");
    juger("je choisis le mode « Plan »", "Plan", "Plan", true);

    const envoi = await banc.envoyerQuestion(client, "kua-scenario:conv-plan-choix PLAN-CHOIX-DEMANDE Ajoute un taux à total.");
    exiger(envoi === ENVOYEE, `la demande ne part pas : ${envoi}`);
    // Témoin : je clique l'autre réponse.
    const libelle = CHOIX_TAUX[modeAgent.temoin ? 1 : 0];
    await repondre(client, juger, libelle);
    await banc.imageDe(etat, contexte.options, "choix");
    await reponseArrivee(juger, espace, "PLAN-CHOIX-DEMANDE", libelle);
    const fini = await filDit(client, "PLAN-CHOIX-FIN-BANC");
    juger("la réponse finale paraît dans le fil", "« PLAN-CHOIX-FIN-BANC »", fini ? "« PLAN-CHOIX-FIN-BANC »" : "absente", fini);
    const attendu = `${RETENU}${CHOIX_TAUX[0]}.`;
    const obtenu = ligneRetenue(lire(plan));
    juger(LIGNES_TEMOIN["agent-plan-question"][0], attendu, obtenu, obtenu === attendu);
    await banc.releverTextes(client, "plan écrit avec ma réponse", SELECTEUR_FIL);
    await banc.imageDe(etat, contexte.options, "ecrit");
    return resultats;
  }

  // --- Une copie de travail en retard sur sa branche de départ, en conflit --------------------------------------------
  const METTRE_A_JOUR = `[...d.querySelectorAll('.am-ctx-menu [role="menuitem"]')].find((e) => e.textContent.includes('Mettre à jour depuis la base'))`;

  // Les gestes communs dans le panneau du Gestionnaire.
  function gestes(etat) {
    const [wb, panneau] = [etat.client, etat.clientAgent];
    const present = (trouver) => attendreCondition(panneau, `!!(() => { const d = ${DOC_AGENT}; return d && (${trouver}); })()`, DELAI_FAIT_MS);
    const clic = async (nom, trouver) => exiger(await present(trouver) && await banc.cliquerDansLePanneau(wb, panneau, trouver), `clic sur ${nom}`);

    // Dans Kua, git n'écrit dans un dépôt et ne joint un serveur qu'avec mon accord, même quand les commandes sont permises.
    const CARTE = `${DOC_AGENT}?.querySelector(${JSON.stringify(SELECTEUR_CARTE)})`;
    const lireCarte = () => panneau.evaluer(`${CARTE}?.textContent ?? null`);
    const BOUTON = `[...(d.querySelector(${JSON.stringify(SELECTEUR_CARTE)})?.querySelector('[data-slot="permission-actions"]')?.children ?? [])].find((b) => b.textContent.trim() === 'Autoriser une fois')`;
    const jusqua = (arrive) => accorderJusque({ attendreValeur, arrive, carte: lireCarte, accorder: async (lue) => {
      console.log(`accord demandé à l'agent : ${lue.replace(/\s+/g, " ").slice(0, 240)}`);
      await clic("« Autoriser une fois »", BOUTON);
      exiger(await attendreCondition(panneau, `(${CARTE}?.textContent ?? null) !== ${JSON.stringify(lue)}`, DELAI_FAIT_MS), "la carte d'accord reste après mon clic");
    } });
    return { wb, panneau, present, clic, jusqua };
  }

  // Arrêté en route, le parcours montre ce qui était à l'écran.
  const montrerArret = (jouer) => async (workbench, contexte) => {
    try {
      return await jouer(workbench, contexte);
    } catch (erreur) {
      if (contexte.etat.clientAgent) await banc.releverTextes(contexte.etat.clientAgent, "à l'arrêt", SELECTEUR_FIL).catch(() => {});
      await banc.imageDe(contexte.etat, contexte.options, "arret")?.catch(() => {});
      throw erreur;
    }
  };

  // Une copie de travail créée à la souris, dont l'agent a enregistré le changement. Le Gestionnaire est ouvert.
  async function copieEnregistree({ etat, espace }, juger, mot) {
    const { wb, panneau, clic, jusqua } = gestes(etat);
    // Cmd+N : « nouveau worktree » quand le Gestionnaire est le panneau actif (package.json).
    const touche = { key: "n", code: "KeyN", windowsVirtualKeyCode: 78, modifiers: 4 };
    for (const type of ["rawKeyDown", "keyUp"]) await wb.envoyer("Input.dispatchKeyEvent", { type, ...touche });
    await clic("la zone de tâche du dialogue", `d.querySelector('.am-nv-dialog textarea')`);
    await panneau.envoyer("Input.insertText", { text: `kua-scenario:conv-${mot} CONFLIT-DEMANDE Passe le taux à 2.` });
    await clic("« Créer un worktree »", `[...d.querySelectorAll('.am-nv-submit')].find((b) => !b.disabled)`);

    const copies = () => Object.values(banc.etatDuGestionnaire(espace).worktrees ?? {}).map(({ path }) => resolve(espace.dossier, path));
    const enregistree = (d) => lire(join(d, CONFLIT.nom)) === CONFLIT.copie && !git(d, "status", "--porcelain", "--", CONFLIT.nom);
    await jusqua(() => copies().some(enregistree));
    const copie = copies().find(enregistree);
    exiger(copie && await filDit(panneau, "CONFLIT-COPIE-BANC"), "la copie de travail n'a pas enregistré son changement");
    juger("la copie de travail porte mon changement, enregistré", JSON.stringify(CONFLIT.copie), JSON.stringify(lire(join(copie, CONFLIT.nom))), true);
    return copie;
  }

  async function mesurerConflit(_workbench, contexte) {
    const { etat, espace, modeAgent, options } = contexte;
    const { pret, resultats, juger } = await ouvrir(contexte);
    if (!pret) return resultats;
    resultats.push(await banc.ouvrirGestionnaire(contexte));
    if (!resultats.every(Boolean)) return resultats;
    const { panneau, present, clic, jusqua } = gestes(etat);
    const filPorte = (marque) => () => panneau.evaluer(`!!${FIL}?.textContent.includes(${JSON.stringify(marque)})`);

    // Témoin : le faux modèle tentera la fusion sans rien résoudre.
    const copie = await copieEnregistree(contexte, juger, modeAgent.temoin ? "conflit-temoin" : "conflit");

    avancerLaBase(espace);
    const distante = git(espace.dossier, "show", `origin/main:${CONFLIT.nom}`);
    juger("la branche de départ avance sur la même ligne", JSON.stringify(CONFLIT.base.trim()), JSON.stringify(distante), distante === CONFLIT.base.trim());

    exiger(await present(COPIE) && await banc.pointer(panneau, COPIE, { geste: "droit" }), "clic droit sur la copie de travail");
    exiger(await present(METTRE_A_JOUR), "le menu de la copie ne propose pas « Mettre à jour depuis la base »");
    await banc.releverTextes(panneau, "menu de la copie", ".am-ctx-menu");
    await banc.imageDe(etat, options, "menu");
    await clic("« Mettre à jour depuis la base »", METTRE_A_JOUR);

    const recues = () => requetes(espace, CONFLIT.consigne);
    const demande = await attendreValeur(() => recues()[0], DELAI_REPONSE_MS);
    juger("la consigne de mise à jour arrive au faux modèle", "reçue", demande ? "reçue" : "jamais reçue", !!demande);
    if (!demande) return resultats;
    // Vu en témoin aussi : sans ce conflit, un fichier sans les deux changements ne prouverait rien.
    const signale = await jusqua(() => recues().some((r) => textesRecus(r, "tool").includes("CONFLICT")));
    juger("git signale le conflit à l'agent", "CONFLICT", signale ? "CONFLICT" : "aucun", signale);
    const fini = await jusqua(filPorte("CONFLIT-FIN-BANC")) && !!await banc.auRepos(panneau);
    juger("la réponse finale paraît dans le fil", "« CONFLIT-FIN-BANC »", fini ? "« CONFLIT-FIN-BANC »" : "absente", fini);
    const obtenu = etatDuConflit(lire(join(copie, CONFLIT.nom)), git(copie, "status", "--porcelain"));
    juger(LIGNES_TEMOIN["agent-conflit"][0], CONFLIT_RESOLU, obtenu, obtenu === CONFLIT_RESOLU);
    await banc.releverTextes(panneau, "mise à jour dans le fil", SELECTEUR_FIL);
    await banc.imageDe(etat, options, "resolu");
    return resultats;
  }

  const SANS_ACCORD = { permission: { edit: "allow", bash: "allow" } };
  for (const temoin of [false, true]) {
    const modes = {
      "agent-corriger-relecture": { mesure: mesurerCorriger, preparer: poserRelecture },
      "agent-plan-question": { mesure: mesurerPlanQuestion, preparer: (espace) => poserProjet(espace, { [TOTAL.nom]: TOTAL.avant }) },
      "agent-conflit": { mesure: montrerArret(mesurerConflit), preparer: poserConflit },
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
  return { copieEnregistree, montrerArret, gestes };
}
