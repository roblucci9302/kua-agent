// Gestes de conversation, joués par le banc (mesurer-coque.mjs, qui passe ses outils en `banc`) : agent-question,
// agent-attente, agent-regles, agent-regles-motif, agent-mode-question, agent-historique. Chaque mode agit par l'interface, juge sur le
// disque, sur ce qu'a reçu le faux modèle et sur ce que montre l'écran, et a son témoin « -temoin », le même parcours avec
// la chose vérifiée cassée, qui DOIT sortir rouge. Les scénarios du faux modèle : kua/observer/faux_modele.py.

import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { exprBulle, exprReponse } from "./capacites-2.mjs";
import { poserProjet, TOTAL } from "./quotidien.mjs";

const DELAI_REPONSE_MS = 90_000;
const DELAI_FAIT_MS = 30_000; // un fait attendu après un geste : liste, bulle, vue

// Les lignes qu'un témoin DOIT mettre en écart, toutes : sinon il sort vert, c'est-à-dire qu'il ne prouve rien.
export const LIGNES_TEMOIN = {
  "agent-question": ["la demande suivante porte ma réponse, la deuxième"],
  "agent-attente": ["mon second message part seul et reçoit sa réponse"],
  "agent-regles": ["la première demande reçue porte la règle du projet", "le fichier du sous-dossier lu, sa règle arrive au faux modèle"],
  "agent-regles-motif": ["le fichier lu correspond au motif : le corps de la règle arrive au faux modèle"],
  "agent-mode-question": ["en mode Ask : le fichier est intact sur le disque"],
  "agent-historique": ["la recherche ne laisse que la première conversation"],
};

// Les mêmes textes que faux_modele.py.
export const CHOIX = ["Par date", "Par montant"];
export const REGLE_RACINE = "REGLE-RACINE-4c1e : les montants se disent en francs.";
export const REGLE_SOUS_DOSSIER = "REGLE-SOUS-DOSSIER-9b2d : les noms du module restent en français.";
export const TITRES = ["Banc girafe", "Banc pingouin"];
const FEU_VERT = "liberer-reponse"; // à côté du dossier d'essai : la réponse retenue reprend quand il paraît

/** Le projet et ses deux règles. Témoin : les mêmes textes sous un nom que l'agent ne lit pas. */
export function poserRegles(espace, temoin) {
  const nom = temoin ? "notes-regles.md" : "AGENTS.md";
  mkdirSync(join(espace.dossier, "module"), { recursive: true });
  writeFileSync(join(espace.dossier, nom), `${REGLE_RACINE}\n`);
  writeFileSync(join(espace.dossier, "module", nom), `${REGLE_SOUS_DOSSIER}\n`);
  writeFileSync(join(espace.dossier, "module", "donnees.py"), "PRIX = 100\n");
}

// Des règles écrites comme Cursor les écrit, une par façon de s'activer.
export const REGLES_CURSOR = {
  toujours: "REGLE-TOUJOURS-5a7c : les dates se disent jour, mois, année.",
  motif: "REGLE-MOTIF-2f8e : un prix du module est un entier.",
  autre: "REGLE-AUTRE-6d3b : un composant tient dans un fichier.",
  decrite: "REGLE-DECRITE-8c4a : une migration se relit à deux.",
  description: "DESCRIPTION-BANC-1e9f : à lire avant une migration",
};

/** Le projet et ses quatre règles. Témoin : le motif de la règle du module ne correspond pas au fichier lu. */
export function poserReglesMotif(espace, temoin) {
  const regles = join(espace.dossier, ".cursor", "rules");
  const regle = (nom, { description = "", globs = "", toujours = false }, corps) =>
    writeFileSync(join(regles, `${nom}.mdc`), `---\ndescription: ${description}\nglobs: ${globs}\nalwaysApply: ${toujours}\n---\n\n${corps}\n`);
  mkdirSync(regles, { recursive: true });
  mkdirSync(join(espace.dossier, "module"), { recursive: true });
  regle("toujours", { toujours: true }, REGLES_CURSOR.toujours);
  regle("module", { globs: temoin ? "module/**/*.ts" : "module/**/*.py" }, REGLES_CURSOR.motif);
  regle("composants", { globs: "**/*.tsx" }, REGLES_CURSOR.autre);
  regle("migrations", { description: REGLES_CURSOR.description }, REGLES_CURSOR.decrite);
  writeFileSync(join(espace.dossier, "module", "donnees.py"), "PRIX = 100\n");
}

/** Le texte des messages d'une requête, pour les rôles demandés (tous sans rôle). */
export const textesRecus = (requete, role) => (requete?.corps?.messages ?? []).filter((m) => !role || m.role === role)
  .map((m) => (Array.isArray(m.content) ? m.content.map((p) => p.text ?? "").join("\n") : String(m.content ?? ""))).join("\n");

// Le menu des modes : son bouton, le mode affiché (`doc` : l'expression du document), une entrée du menu.
export const PILULE_MODE = `d.querySelector('.mode-switcher-trigger-label')`;
export const modeLu = (doc) => `${doc}?.querySelector('.mode-switcher-trigger-label')?.textContent.trim()`;
export const itemMode = (nom) => `[...d.querySelectorAll('.mode-switcher-item')].find((e) => e.querySelector('.mode-switcher-item-name')?.textContent.trim() === ${JSON.stringify(nom)})`;

export function installerConversation(banc) {
  const { ligne, attendreCondition, attendreValeur, ENVOYEE, DOC_AGENT, SELECTEUR_FIL } = banc;
  const rouges = new Set();
  const juge = (resultats) => (nom, attendu, obtenu, ok) => {
    if (!ok) rouges.add(nom);
    resultats.push(ligne(nom, attendu, obtenu, !!ok));
    return !!ok;
  };
  const FIL = `${DOC_AGENT}?.querySelector(${JSON.stringify(SELECTEUR_FIL)})`;
  const oui = (vrai) => (vrai ? "oui" : "non");

  // Les requêtes de travail (avec outils : ni titre ni résumé) qui portent cette marque.
  const requetes = (espace, marque) => banc.lireJournalFaux(espace).filter((r) => r.outils?.length && textesRecus(r, "user").includes(marque));

  async function ouvrir(contexte) {
    const vue = await banc.ouvrirVueAgent(contexte);
    const resultats = [vue.resultat];
    return { pret: vue.pret, resultats, juger: juge(resultats), client: contexte.etat.clientAgent };
  }

  async function partir(client, juger, question, nom = "demande") {
    const envoi = await banc.envoyerQuestion(client, question);
    return envoi === ENVOYEE || juger(`${nom} : envoi`, ENVOYEE, envoi, false);
  }

  const repondu = async (client, question, marque, delaiMs = DELAI_REPONSE_MS) => !!await attendreCondition(client, exprBulle(FIL, question), DELAI_FAIT_MS)
    && !!await attendreCondition(client, exprReponse(FIL, question, marque), delaiMs);

  // La demande part par Entrée ; attend sa réponse sous sa bulle, puis le repos.
  async function envoyer(client, juger, question, marque, nom = "ma demande reçoit sa réponse") {
    if (!await partir(client, juger, question, nom)) return false;
    const vue = await repondu(client, question, marque) && await banc.auRepos(client);
    return juger(nom, `« ${marque} », session au repos`, oui(vue), vue);
  }

  // --- L'agent me pose une question à choix --------------------------------------------------------------------------
  const DOCK = `[data-component="question-dock"]`;
  const OPTIONS = `[...d.querySelectorAll('${DOCK} button[data-slot="question-option"]')]`;

  async function mesurerQuestion(_workbench, contexte) {
    const { etat, espace, modeAgent } = contexte;
    const { pret, resultats, juger, client } = await ouvrir(contexte);
    if (!pret) return resultats;
    const question = "kua-scenario:conv-question QUESTION-DEMANDE Trie les factures.";
    if (!await partir(client, juger, question)) return resultats;
    const libelles = `(() => { const d = ${DOC_AGENT}; return ${OPTIONS}.map((b) => b.querySelector('[data-slot="option-label"]')?.textContent.trim()); })()`;
    const affichee = await attendreCondition(client, `(() => { const l = ${libelles}; return l[0] === ${JSON.stringify(CHOIX[0])} && l[1] === ${JSON.stringify(CHOIX[1])}; })()`, DELAI_REPONSE_MS);
    if (!juger("la question s'affiche avec ses réponses", CHOIX.join(", "), (await client.evaluer(libelles)).join(", ") || "aucune", affichee)) return resultats;
    await banc.releverTextes(client, "question de l'agent", DOCK);
    await banc.imageDe(etat, contexte.options, "question");

    // Témoin : je clique la première réponse au lieu de la deuxième.
    const rang = modeAgent.temoin ? 0 : 1;
    const clic = await banc.pointer(client, `${OPTIONS}[${rang}]`);
    if (!juger("clic sur une réponse", "cliqué", clic ? "cliqué" : "bouton introuvable", clic)) return resultats;
    await banc.imageDe(etat, contexte.options, "choisie");
    const envoi = await banc.pointer(client, `[...d.querySelectorAll('${DOCK} [data-slot="question-footer-actions"] button')].filter((b) => !b.disabled).pop()`);
    if (!juger("clic sur « Soumettre »", "cliqué", envoi ? "cliqué" : "bouton absent ou éteint", envoi)) return resultats;
    const suite = await attendreValeur(() => requetes(espace, "QUESTION-DEMANDE").find((r) => r.resultats_outils >= 1), DELAI_REPONSE_MS);
    const recu = textesRecus(suite, "tool");
    juger(LIGNES_TEMOIN["agent-question"][0], `="${CHOIX[1]}"`, recu.slice(0, 200) || "aucune demande suivante",
      recu.includes(`="${CHOIX[1]}"`) && !recu.includes(`="${CHOIX[0]}"`));
    const finale = `QUESTION-BANC Choix reçu : ${CHOIX[rang]}.`;
    const vue = await repondu(client, question, finale) && await banc.auRepos(client);
    juger("la réponse finale paraît dans le fil", `« ${finale} »`, oui(vue), vue);
    const fermee = await attendreCondition(client, `!${DOC_AGENT}?.querySelector('${DOCK}')`, DELAI_FAIT_MS);
    juger("la question disparaît une fois répondue", "disparue", fermee ? "disparue" : "encore là", fermee);
    await banc.imageDe(etat, contexte.options, "repondue");
    return resultats;
  }

  // --- J'écris pendant qu'une réponse arrive -------------------------------------------------------------------------
  const DEUX = "ATTENTE-DEMANDE-DEUX";
  const BULLES_DEUX = `[...(d?.querySelectorAll('[data-component="user-message"]') ?? [])].filter((b) => b.textContent.includes('${DEUX}'))`;
  const EN_ATTENTE = `(() => { const d = ${DOC_AGENT}; const b = ${BULLES_DEUX};
    return { bulles: b.length, attente: b.some((e) => e.querySelector('[data-slot="user-message-queued-indicator"]')),
      finie: !!${FIL}?.textContent.includes('ATTENTE-FIN') }; })()`;

  async function mesurerAttente(_workbench, contexte) {
    const { etat, espace, modeAgent } = contexte;
    const { pret, resultats, juger, client } = await ouvrir(contexte);
    if (!pret) return resultats;
    const premiere = "kua-scenario:conv-attente-un ATTENTE-DEMANDE-UN Décris le projet.";
    const seconde = `kua-scenario:conv-attente-deux ${DEUX} Et ensuite ?`;
    if (!await partir(client, juger, premiere, "première demande")) return resultats;
    const commence = await repondu(client, premiere, "ATTENTE-UN-BANC");
    if (!juger("la première réponse commence à arriver", "« ATTENTE-UN-BANC »", oui(commence), commence)) return resultats;
    // Le faux modèle retient la fin de la réponse jusqu'au feu vert : le second message est écrit pendant qu'elle arrive.
    if (!await partir(client, juger, seconde, "second message")) return resultats;
    await attendreCondition(client, `(() => { const e = ${EN_ATTENTE}; return e.bulles === 1 && e.attente; })()`, DELAI_FAIT_MS);
    const lu = await client.evaluer(EN_ATTENTE);
    const parties = requetes(espace, DEUX).length;
    if (!juger("mon second message est gardé, visible et en attente", "une bulle en attente, première réponse pas finie, rien d'envoyé",
      `${lu.bulles} bulle(s), ${lu.attente ? "en attente" : "sans attente"}, première ${lu.finie ? "finie" : "en cours"}, ${parties} envoi(s)`,
      lu.bulles === 1 && lu.attente && !lu.finie && parties === 0)) return resultats;
    await banc.imageDe(etat, contexte.options, "en-attente");

    // Témoin : le message en attente est retiré par son bouton, il ne doit donc jamais partir.
    if (modeAgent.temoin) {
      const retire = await banc.pointer(client, `${BULLES_DEUX}[0]?.querySelector('[data-slot="user-message-delete"]')`);
      const parti = !!retire && await attendreCondition(client, `(${EN_ATTENTE}).bulles === 0`, DELAI_FAIT_MS);
      if (!parti) throw new banc.EchecDemarrage("pas pu vérifier : le message en attente ne se retire pas");
    }
    writeFileSync(join(espace.racine, FEU_VERT), "");

    const recue = await repondu(client, seconde, "ATTENTE-DEUX-BANC", modeAgent.temoin ? DELAI_FAIT_MS : DELAI_REPONSE_MS) && await banc.auRepos(client);
    juger(LIGNES_TEMOIN["agent-attente"][0], "« ATTENTE-DEUX-BANC » sous ma seconde bulle", oui(recue), recue);
    const envois = requetes(espace, DEUX);
    juger("le faux modèle le reçoit une seule fois", "1 envoi", `${envois.length} envoi(s)`, envois.length === 1);
    const apres = textesRecus(envois[0], "assistant").includes("ATTENTE-FIN");
    juger("il part après la première réponse, finie", "la première réponse entière dans la demande", oui(apres), apres);
    const final = await client.evaluer(EN_ATTENTE);
    juger("le fil le montre une fois, plus en attente", "1 bulle", `${final.bulles} bulle(s)${final.attente ? ", en attente" : ""}`, final.bulles === 1 && !final.attente);
    await banc.imageDe(etat, contexte.options, "envoye");
    return resultats;
  }

  // --- Les règles du projet (AGENTS.md) ------------------------------------------------------------------------------
  async function mesurerRegles(_workbench, contexte) {
    const { etat, espace } = contexte;
    const { pret, resultats, juger, client } = await ouvrir(contexte);
    if (!pret) return resultats;
    if (!await envoyer(client, juger, "kua-scenario:conv-regles REGLES-DEMANDE Lis le module.", "REGLES-BANC")) return resultats;
    const [premiere, ...suite] = requetes(espace, "REGLES-DEMANDE");
    const debut = textesRecus(premiere);
    juger(LIGNES_TEMOIN["agent-regles"][0], REGLE_RACINE, debut.includes(REGLE_RACINE) ? "présente" : "absente", debut.includes(REGLE_RACINE));
    juger("avant la lecture, la règle du sous-dossier n'est pas envoyée", "absente", debut.includes(REGLE_SOUS_DOSSIER) ? "présente" : "absente",
      !!premiere && !debut.includes(REGLE_SOUS_DOSSIER));
    const lu = suite.map((r) => textesRecus(r, "tool")).join("\n");
    juger("l'agent a lu le fichier du sous-dossier", "PRIX = 100", lu.includes("PRIX = 100") ? "lu" : "non lu", lu.includes("PRIX = 100"));
    juger(LIGNES_TEMOIN["agent-regles"][1], REGLE_SOUS_DOSSIER, lu.includes(REGLE_SOUS_DOSSIER) ? "présente" : "absente", lu.includes(REGLE_SOUS_DOSSIER));
    await banc.imageDe(etat, contexte.options, "regles");
    return resultats;
  }

  // --- Les règles au format de Cursor, activées selon le fichier ou la description ------------------------------------
  async function mesurerReglesMotif(_workbench, contexte) {
    const { etat, espace } = contexte;
    const { pret, resultats, juger, client } = await ouvrir(contexte);
    if (!pret) return resultats;
    if (!await envoyer(client, juger, "kua-scenario:conv-regles MOTIF-DEMANDE Lis le module.", "REGLES-BANC")) return resultats;
    const [premiere, ...suite] = requetes(espace, "MOTIF-DEMANDE");
    const debut = textesRecus(premiere);
    const la = (texte, cherche) => (texte.includes(cherche) ? "présente" : "absente");
    juger("la règle « toujours » est dans la première demande", "présente", la(debut, REGLES_CURSOR.toujours), debut.includes(REGLES_CURSOR.toujours));
    const decrite = debut.includes(REGLES_CURSOR.description) && !debut.includes(REGLES_CURSOR.decrite);
    juger("la règle décrite est citée, sans son corps", "description seule",
      `description ${la(debut, REGLES_CURSOR.description)}, corps ${la(debut, REGLES_CURSOR.decrite)}`, decrite);
    juger("avant la lecture, la règle à motif n'est pas envoyée", "absente", la(debut, REGLES_CURSOR.motif), !!premiere && !debut.includes(REGLES_CURSOR.motif));
    const lu = suite.map((r) => textesRecus(r, "tool")).join("\n");
    juger("l'agent a lu le fichier du module", "PRIX = 100", lu.includes("PRIX = 100") ? "lu" : "non lu", lu.includes("PRIX = 100"));
    juger(LIGNES_TEMOIN["agent-regles-motif"][0], REGLES_CURSOR.motif, la(lu, REGLES_CURSOR.motif), lu.includes(REGLES_CURSOR.motif));
    const tout = [debut, ...suite.map((r) => textesRecus(r))].join("\n");
    juger("la règle d'un autre motif n'arrive jamais", "absente", la(tout, REGLES_CURSOR.autre), suite.length > 0 && !tout.includes(REGLES_CURSOR.autre));
    await banc.imageDe(etat, contexte.options, "regles-motif");
    return resultats;
  }

  // --- Le mode « Ask » : une réponse, aucun changement ---------------------------------------------------------------
  const MODE_LU = modeLu(DOC_AGENT);
  const MODE_ASK = itemMode("Ask");

  // Ce qui arrive au menu après le clic, dans l'ordre et en millisecondes : posé, retiré, et qui prend le curseur.
  const GUETTER_MENU = `(() => { const d = ${DOC_AGENT}; const depart = performance.now(); const faits = globalThis.__kuaMenu = [];
    const noter = (fait) => { if (faits.length < 60) faits.push(Math.round(performance.now() - depart) + ' ' + fait); };
    let la = false;
    new MutationObserver(() => { const ici = !!d.querySelector('.mode-switcher-list'); if (ici !== la) { la = ici; noter(ici ? 'menu posé' : 'menu retiré'); } })
      .observe(d.documentElement, { childList: true, subtree: true });
    d.addEventListener('focusin', (e) => noter('curseur sur ' + e.target.tagName.toLowerCase() + '.' + String(e.target.className).split(' ')[0]), true);
    d.defaultView.addEventListener('focusPrompt', () => noter('focusPrompt'), true);
    const w = d.defaultView; w.addEventListener('blur', () => noter('fenêtre quittée'));
    w.addEventListener('message', (e) => noter('message ' + String(e.data?.type ?? '?')), true);
    for (const nom of ['pointerdown', 'keydown', 'focusout', 'resize']) w.addEventListener(nom, () => noter(nom), true);
    // Qui retire le menu : la pile du retrait, avec le bout de code de chaque étage (le code livré est compacté).
    globalThis.__kuaPile = null; w.Error.stackTraceLimit = 40;
    const guetter = (objet, nom) => { const vrai = objet[nom]; objet[nom] = function (...args) {
      const parti = nom === 'removeChild' ? args[0] : this;
      if (!globalThis.__kuaPile && parti?.querySelector?.('.mode-switcher-list')) globalThis.__kuaPile = new w.Error().stack;
      return vrai.apply(this, args); }; };
    guetter(w.Node.prototype, 'removeChild'); guetter(w.Element.prototype, 'remove'); guetter(w.Element.prototype, 'replaceWith');
    return true; })()`;
  const PILE_DU_MENU = `(async () => { const lus = {}; const etages = [...(globalThis.__kuaPile ?? '').matchAll(/(\\S+?):(\\d+):(\\d+)\\)?$/gm)].slice(1, 26);
    return (await Promise.all(etages.map(async ([, adresse, l, c]) => { const url = adresse.replace(/^\\(/, '');
      try { const texte = (await (lus[url] ??= fetch(url).then((r) => r.text()))).split('\\n')[l - 1] ?? ''; return l + ':' + c + ' ' + texte.slice(Math.max(0, c - 90), Number(c) + 60).trim(); }
      catch { return l + ':' + c + ' (code illisible)'; } }))).join('\\n     ') || globalThis.__kuaPile || 'aucune'; })()`;

  async function mesurerModeQuestion(_workbench, contexte) {
    const { etat, espace, modeAgent } = contexte;
    const { pret, resultats, juger, client } = await ouvrir(contexte);
    if (!pret) return resultats;
    // Témoin : le mode « Ask » n'est pas choisi, l'agent reste dans le mode qui modifie.
    if (!modeAgent.temoin) {
      await client.evaluer(GUETTER_MENU);
      const ouvre = await banc.pointer(client, `${PILULE_MODE}?.closest('button')`);
      if (!juger("clic sur le sélecteur de modes", "cliqué", ouvre ? "cliqué" : "bouton introuvable", ouvre)) return resultats;
      const choisi = await banc.pointer(client, MODE_ASK);
      console.log(`menu des modes : ${(await client.evaluer("globalThis.__kuaMenu")).join(" ; ") || "rien ne s'est passé"}`);
      if (!choisi) console.log(`qui a retiré le menu : ${await client.evaluer(PILE_DU_MENU)}`);
      const pris = !!choisi && await attendreCondition(client, `${MODE_LU} === 'Ask'`, DELAI_FAIT_MS);
      if (!juger("je choisis le mode « Ask »", "Ask", String(await client.evaluer(MODE_LU)), pris)) return resultats;
    }
    const question = "kua-scenario:conv-mode MODE-DEMANDE Que rend la fonction total ?";
    const fini = await envoyer(client, juger, question, "MODE-BANC", "en mode Ask : ma question reçoit sa réponse");
    const tente = banc.lireJournalFaux(espace).some((r) => r.reponse === "edit");
    juger("le faux modèle a tenté de modifier le fichier", "appel « edit »", tente ? "tenté" : "jamais tenté", tente);
    const rendu = requetes(espace, "MODE-DEMANDE").some((r) => r.resultats_outils >= 2);
    juger("le moteur répond à cette tentative", "un résultat pour l'appel", oui(rendu), rendu);
    const contenu = readFileSync(join(espace.dossier, TOTAL.nom), "utf8");
    juger(LIGNES_TEMOIN["agent-mode-question"][0], JSON.stringify(TOTAL.avant), JSON.stringify(contenu), contenu === TOTAL.avant);
    if (fini) await banc.imageDe(etat, contexte.options, "mode-ask");
    return resultats;
  }

  // --- Retrouver une ancienne conversation ---------------------------------------------------------------------------
  const TITRES_LUS = `[...(${DOC_AGENT}?.querySelectorAll('.history-view .session-list [data-slot="list-item-title"]') ?? [])].map((e) => e.textContent.trim())`;
  const RECHERCHE = `${DOC_AGENT}?.querySelector('.history-view [data-slot="list-search"] input')`;
  const barre = (icone) => `d.querySelector('.part.auxiliarybar .action-label.codicon-${icone}')`;

  async function mesurerHistorique(workbench, contexte) {
    const { etat, modeAgent } = contexte;
    const { pret, resultats, juger, client } = await ouvrir(contexte);
    if (!pret) return resultats;
    if (!await envoyer(client, juger, "kua-scenario:conv-histoire-un HIST-UN girafe.", "PREMIERE-BANC", "première conversation : réponse reçue")) return resultats;
    const neuve = await banc.pointer(workbench, barre("add"), { dansAgent: false });
    const vide = !!neuve && await attendreCondition(client, `!${FIL}?.textContent.includes('HIST-UN')`, DELAI_FAIT_MS);
    if (!juger("une seconde conversation s'ouvre, vide", "fil vide", oui(vide), vide)) return resultats;
    if (!await envoyer(client, juger, "kua-scenario:conv-histoire-deux HIST-DEUX pingouin.", "SECONDE-BANC", "seconde conversation : réponse reçue")) return resultats;

    const bouton = await banc.pointer(workbench, barre("history"), { dansAgent: false });
    if (!juger("clic sur l'historique", "cliqué", bouton ? "cliqué" : "bouton introuvable", bouton)) return resultats;
    const deux = await attendreCondition(client, `(() => { const t = ${TITRES_LUS}; return ${JSON.stringify(TITRES)}.every((x) => t.includes(x)); })()`, DELAI_FAIT_MS);
    if (!juger("l'historique montre les deux conversations", TITRES.join(", "), (await client.evaluer(TITRES_LUS)).join(", ") || "aucune", deux)) return resultats;
    // Le service de sessions en ligne de l'amont est coupé : rien n'y mène.
    const enLigne = await client.evaluer(`(${DOC_AGENT}?.querySelector('.history-view')?.textContent ?? '').match(/cloud/i)?.[0] ?? null`);
    juger("aucun bouton vers un service en ligne", "aucun", enLigne ? `« ${enLigne} »` : "aucun", !enLigne);
    await banc.imageDe(etat, contexte.options, "historique");

    // Témoin : rien n'est tapé dans la recherche.
    if (!modeAgent.temoin) {
      await client.evaluer(`(() => { ${RECHERCHE}?.focus(); return true; })()`);
      for (const lettre of "girafe") await client.envoyer("Input.insertText", { text: lettre });
    }
    const filtree = await attendreCondition(client, `(() => { const t = ${TITRES_LUS}; return t.length === 1 && t[0] === ${JSON.stringify(TITRES[0])}; })()`, DELAI_FAIT_MS);
    juger(LIGNES_TEMOIN["agent-historique"][0], TITRES[0], (await client.evaluer(TITRES_LUS)).join(", ") || "aucune", filtree);
    await banc.imageDe(etat, contexte.options, "recherche");

    // Un mot de la réponse, absent des titres, écrit autrement : la casse et les accents ne comptent pas.
    if (!modeAgent.temoin) {
      await client.evaluer(`(() => { const r = ${RECHERCHE}; r?.focus(); r?.select(); return true; })()`);
      await client.envoyer("Input.insertText", { text: "première-banc" });
      const EXTRAIT = `${DOC_AGENT}?.querySelector('.history-view [data-slot="session-row-excerpt"]')?.textContent ?? ''`;
      const trouvee = await attendreCondition(client, `(() => { const t = ${TITRES_LUS}; return t.length === 1 && t[0] === ${JSON.stringify(TITRES[0])} && (${EXTRAIT}).includes('PREMIERE-BANC'); })()`, DELAI_FAIT_MS);
      juger("un mot de son contenu la retrouve, avec un extrait", `${TITRES[0]} et « PREMIERE-BANC »`,
        `${(await client.evaluer(TITRES_LUS)).join(", ") || "aucune"} et « ${await client.evaluer(EXTRAIT)} »`, trouvee);
      await banc.imageDe(etat, contexte.options, "contenu");
    }

    const ouverte = await banc.pointer(client, `[...d.querySelectorAll('.history-view .session-list [data-slot="list-item"]')]
      .find((e) => e.querySelector('[data-slot="list-item-title"]')?.textContent.trim() === ${JSON.stringify(TITRES[0])})`);
    if (!juger("clic sur la première conversation", "cliqué", ouverte ? "cliqué" : "introuvable", ouverte)) return resultats;
    const contenu = await attendreCondition(client, `(() => { const t = ${FIL}?.textContent ?? ''; return t.includes('HIST-UN') && t.includes('PREMIERE-BANC'); })()`, DELAI_FAIT_MS);
    juger("son contenu est là : ma demande et la réponse", "HIST-UN et PREMIERE-BANC", oui(contenu), contenu);
    const autre = await client.evaluer(`!!${FIL}?.textContent.includes('HIST-DEUX')`);
    juger("rien de la seconde conversation", "absente", autre ? "présente" : "absente", contenu && !autre);
    await banc.imageDe(etat, contexte.options, "rouverte");
    return resultats;
  }

  const SANS_ACCORD = { permission: { edit: "allow", bash: "allow" } };
  for (const temoin of [false, true]) {
    const modes = {
      "agent-question": { mesure: mesurerQuestion, preparer: () => {} },
      "agent-attente": { mesure: mesurerAttente, preparer: () => {} },
      "agent-regles": { mesure: mesurerRegles, preparer: (espace) => poserRegles(espace, temoin) },
      "agent-regles-motif": { mesure: mesurerReglesMotif, preparer: (espace) => poserReglesMotif(espace, temoin) },
      "agent-mode-question": { mesure: mesurerModeQuestion, preparer: (espace) => poserProjet(espace, { [TOTAL.nom]: TOTAL.avant }) },
      "agent-historique": { mesure: mesurerHistorique, preparer: () => {} },
    };
    for (const [nom, { mesure, preparer }] of Object.entries(modes)) {
      const mode = temoin ? `${nom}-temoin` : nom;
      banc.MODES.push(mode);
      banc.MODES_AGENT[mode] = { delaiMs: banc.delaiMs, langue: "fr", temoin, preparer, moteur: SANS_ACCORD };
      banc.MESURES[mode] = !temoin ? mesure : async (workbench, contexte) => {
        rouges.clear();
        const resultats = await mesure(workbench, contexte);
        const attendues = LIGNES_TEMOIN[nom];
        const prouve = attendues.every((l) => rouges.has(l));
        console.log(`témoin : ${attendues.map((l) => `« ${l} »`).join(", ")} ${prouve ? "en écart, comme voulu" : "PAS en écart : ce témoin ne prouve rien"}`);
        return prouve ? resultats : resultats.map(() => true);
      };
    }
  }
}
