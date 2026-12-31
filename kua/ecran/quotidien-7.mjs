// Gestes quotidiens, septième série, joués par le banc (mesurer-coque.mjs, qui passe ses outils en `banc`) :
// agent-mention-terminal, agent-mention-conversation, agent-commentaire, agent-plan-modifie. Chaque mode agit par de vrais
// clics et de vraies touches, juge sur ce qu'a reçu le faux modèle, sur le disque et à l'écran, et a son témoin « -temoin », le même parcours
// avec un geste changé, qui DOIT sortir rouge sur sa ligne et elle seule. Les scénarios : kua/observer/faux_modele.py.

import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { exprBulle, exprReponse } from "./capacites-2.mjs";
import { itemMode, modeLu, PILULE_MODE, textesRecus, TITRES } from "./conversation.mjs";
import { pageDesDifferences, poserProjet, TOTAL } from "./quotidien.mjs";
import { prendreLeTerminal, TERMINAUX } from "./quotidien-2.mjs";

const DELAI_REPONSE_MS = 90_000;
const DELAI_FAIT_MS = 30_000; // un fait attendu après un geste : liste, bouton, bulle

export const LIGNES_TEMOIN = {
  "agent-mention-terminal": ["la sortie de ma commande arrive au faux modèle"],
  "agent-mention-conversation": ["le contenu de la conversation passée arrive au faux modèle sans que je le redise"],
  "agent-commentaire": ["le faux modèle reçoit mon commentaire avec le fichier et la ligne"],
  "agent-plan-modifie": ["l'IA reçoit le plan tel que je l'ai modifié"],
};

// La sortie diffère de la commande tapée (« $((6*7)) ») : la lire prouve que la commande a tourné.
export const TERMINAL = { commande: "echo TERMINAL-SORTIE-$((6*7)) | tee sortie-terminal.txt", sortie: "TERMINAL-SORTIE-42", fichier: "sortie-terminal.txt" };
// Les mêmes textes que faux_modele.py.
export const COMMENTAIRE = {
  texte: "kua-scenario:conv-commentaire COMMENTAIRE-BANC Arrondis à deux décimales.",
  ligne: 2,
  corrige: "def total(prix, taux=0.2):\n    return round(prix * (1 + taux), 2)  # COMMENTE-BANC\n",
};

/** Le commentaire tel que le faux modèle doit le recevoir : le fichier, la ligne, puis mon texte. */
export const commentaireRecu = (recu) => new RegExp(`\\*\\*${TOTAL.nom.replace(".", "\\.")}\\*\\* \\(line ${COMMENTAIRE.ligne}\\):`).test(recu)
  && recu.includes("COMMENTAIRE-BANC");

// Le plan long de faux_modele.py, la ligne que j'y ajoute et la fin de la réponse.
export const PLAN = { debut: "PLAN-DEBUT-BANC", dernier: "PLAN-DERNIER-BANC", ajout: "PLAN-MODIFIE-BANC", fin: "PLAN-LONG-FIN-BANC" };

// Le texte affiché dans l'éditeur, lu dans la fenêtre de Kua.
export const EDITEUR_LU = `[...document.querySelectorAll('.part.editor .monaco-editor .view-line')].map((l) => l.textContent).join('\\n')`;
/** Ma ligne est entre les balises « updated_plan » de ce que le faux modèle a reçu. */
export const planRecu = (recu) => [...recu.matchAll(/<updated_plan>([\s\S]*?)<\/updated_plan>/g)].some((m) => m[1].includes(PLAN.ajout));

export function installerQuotidien7(banc) {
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
  const oui = (vrai) => (vrai ? "oui" : "non");

  // Les requêtes de travail (avec outils : ni titre ni résumé) qui portent cette marque.
  const requetes = (espace, marque) => banc.lireJournalFaux(espace).filter((r) => r.outils?.length && textesRecus(r, "user").includes(marque));
  const lire = (fichier) => (existsSync(fichier) ? readFileSync(fichier, "utf8") : "");

  async function ouvrir(contexte) {
    const vue = await banc.ouvrirVueAgent(contexte);
    const resultats = [vue.resultat];
    return { pret: vue.pret, resultats, juger: juge(resultats), client: contexte.etat.clientAgent };
  }

  async function envoyer(client, juger, question, marque, nom = "ma demande reçoit sa réponse") {
    const envoi = await banc.envoyerQuestion(client, question);
    if (envoi !== ENVOYEE) return juger(`${nom} : envoi`, ENVOYEE, envoi, false);
    const vue = !!await attendreCondition(client, exprBulle(FIL, question), DELAI_FAIT_MS)
      && !!await attendreCondition(client, exprReponse(FIL, question, marque), DELAI_REPONSE_MS) && !!await banc.auRepos(client);
    return juger(nom, `« ${marque} », session au repos`, oui(vue), vue);
  }

  const filDit = async (client, marque) => !!await attendreCondition(client, `!!${FIL}?.textContent.includes(${JSON.stringify(marque)})`, DELAI_REPONSE_MS)
    && !!await banc.auRepos(client);

  // Ce qui est tapé à la suite, au curseur.
  async function taper(client, texte, tout = false) {
    await client.evaluer(`(() => { const t = ${COMPOSEUR}; t.focus(); ${tout ? "t.select(); " : ""}return true; })()`);
    await client.envoyer("Input.insertText", { text: texte });
  }

  // Une entrée de la liste « @ », d'un type donné, dont le texte contient `lu`.
  const entreeListe = (type, lu) => `[...d.querySelectorAll('.file-mention-dropdown .file-mention-item[data-type="${type}"]')]
    .find((e) => e.textContent.includes(${JSON.stringify(lu)}))`;

  async function citer(client, juger, nom, type, mot, lu = "") {
    const offert = await attendreCondition(client, `!!(() => { const d = ${DOC_AGENT}; return d && ${entreeListe(type, lu)}; })()`, DELAI_FAIT_MS);
    await banc.releverTextes(client, `liste @ (${type})`, ".file-mention-dropdown");
    const clic = !!offert && await banc.pointer(client, entreeListe(type, lu));
    const pose = !!clic && await attendreCondition(client, `!${DOC_AGENT}?.querySelector('.file-mention-dropdown') && ${SAISI}.includes(${JSON.stringify(`@${mot}`)})`, DELAI_FAIT_MS);
    return juger(nom, `@${mot} dans la saisie`, await client.evaluer(SAISI), pose);
  }

  // La demande composée part par Entrée ; rend le texte « user » que le faux modèle en a reçu, sinon null.
  async function partirEtRecevoir(client, juger, espace, marque) {
    await banc.toucher(client, "Enter", "Enter", 13);
    const partie = !!await attendreCondition(client, `${SAISI} === ''`, DELAI_FAIT_MS);
    if (!juger("Entrée envoie la demande", ENVOYEE, partie ? ENVOYEE : `composeur : « ${await client.evaluer(SAISI)} »`, partie)) return null;
    const fini = await filDit(client, "MENTIONS-BANC");
    juger("la réponse paraît dans le fil", "« MENTIONS-BANC »", oui(fini), fini);
    return textesRecus(requetes(espace, marque)[0], "user");
  }

  // --- « @ » le terminal ----------------------------------------------------------------------------------------------
  async function mesurerTerminal(workbench, contexte) {
    const { etat, espace, modeAgent } = contexte;
    const { pret, resultats, juger, client } = await ouvrir(contexte);
    if (!pret) return resultats;
    // Le clavier est peut-être dans la vue de l'agent, un autre document.
    await workbench.evaluer("(() => { document.activeElement?.blur(); window.focus(); return true; })()");
    const ouvert = await banc.ouvrirTerminal(workbench)
      && !!await attendreCondition(workbench, `!!${TERMINAUX}.trim()`, DELAI_FAIT_MS);
    if (!juger("le terminal intégré s'ouvre, avec son invite", "ouvert", oui(ouvert), ouvert)) return resultats;
    await prendreLeTerminal(banc, workbench);
    await workbench.envoyer("Input.insertText", { text: TERMINAL.commande });
    await banc.toucher(workbench, "Enter", "Enter", 13);
    const sortie = !!await attendreCondition(workbench, `${TERMINAUX}.includes(${JSON.stringify(TERMINAL.sortie)})`, DELAI_FAIT_MS);
    const ecrit = !!await attendreValeur(() => lire(join(espace.dossier, TERMINAL.fichier)).includes(TERMINAL.sortie), DELAI_FAIT_MS);
    if (!juger("ma commande a tourné : sa sortie à l'écran et sur le disque", TERMINAL.sortie,
      `écran : ${oui(sortie)}, disque : ${oui(ecrit)}`, sortie && ecrit)) return resultats;

    await taper(client, "kua-scenario:conv-mentions TERMINAL-DEMANDE Regarde ", true);
    // Témoin : le mot « terminal » sans « @ », rien n'est donc choisi ni joint.
    if (modeAgent.temoin) await taper(client, "terminal");
    else {
      await taper(client, "@term");
      if (!await citer(client, juger, "je choisis le terminal dans la liste « @ »", "terminal", "terminal")) return resultats;
    }
    await banc.imageDe(etat, contexte.options, "citation");
    const recu = await partirEtRecevoir(client, juger, espace, "TERMINAL-DEMANDE");
    if (recu === null) return resultats;
    juger(LIGNES_TEMOIN["agent-mention-terminal"][0], TERMINAL.sortie, recu.includes(TERMINAL.sortie) ? "présente" : "absente",
      recu.includes(TERMINAL.sortie));
    await banc.imageDe(etat, contexte.options, "envoyee");
    return resultats;
  }

  // --- « @ » une conversation passée ----------------------------------------------------------------------------------
  async function mesurerConversation(workbench, contexte) {
    const { etat, espace, modeAgent } = contexte;
    const { pret, resultats, juger, client } = await ouvrir(contexte);
    if (!pret) return resultats;
    if (!await envoyer(client, juger, "kua-scenario:conv-histoire-un HIST-UN girafe.", "PREMIERE-BANC", "première conversation : réponse reçue")) return resultats;
    const neuve = await banc.pointer(workbench, `d.querySelector('.part.auxiliarybar .action-label.codicon-add')`, { dansAgent: false });
    const vide = !!neuve && !!await attendreCondition(client, `!${FIL}?.textContent.includes('HIST-UN')`, DELAI_FAIT_MS);
    if (!juger("une seconde conversation s'ouvre, neuve", "fil vide", oui(vide), vide)) return resultats;
    // La liste « @ » cherche par titre : on attend celui de la première conversation.
    const titree = !!await attendreCondition(client, `!!${DOC_AGENT}?.querySelector('[data-component="session-tabs"]')?.textContent.includes(${JSON.stringify(TITRES[0])})`, DELAI_FAIT_MS);
    if (!juger("la première conversation porte son titre", TITRES[0], oui(titree), titree)) return resultats;

    await taper(client, "kua-scenario:conv-mentions CITER-DEMANDE Reprends ", true);
    // Témoin : le même titre tapé sans « @ », rien n'est donc choisi ni joint.
    if (modeAgent.temoin) await taper(client, TITRES[0]);
    else {
      await taper(client, "@Banc gir");
      if (!await citer(client, juger, "je choisis la conversation passée dans la liste « @ »", "session", TITRES[0], TITRES[0])) return resultats;
    }
    await banc.imageDe(etat, contexte.options, "citation");
    const recu = await partirEtRecevoir(client, juger, espace, "CITER-DEMANDE");
    if (recu === null) return resultats;
    // « PREMIERE-BANC » est la réponse d'alors : je ne l'ai tapée nulle part.
    const la = recu.includes("PREMIERE-BANC") && recu.includes("HIST-UN");
    juger(LIGNES_TEMOIN["agent-mention-conversation"][0], "HIST-UN et PREMIERE-BANC", la ? "présents" : "absents", la);
    await banc.releverTextes(client, "conversation citée dans le fil", SELECTEUR_FIL);
    await banc.imageDe(etat, contexte.options, "envoyee");
    return resultats;
  }

  // --- Commenter une ligne des différences -----------------------------------------------------------------------------
  const FICHIER = `d.querySelector('[data-file-path="${TOTAL.nom}"]')`;
  const RACINE = `${FICHIER}?.querySelector('diffs-container')?.shadowRoot`;
  const SAISIE = `d.querySelector('.am-pr-comment-composer textarea')`;

  async function mesurerCommentaire(workbench, contexte) {
    const { etat, espace, modeAgent, port } = contexte;
    const { pret, resultats, juger, client } = await ouvrir(contexte);
    if (!pret) return resultats;
    const total = join(espace.dossier, TOTAL.nom);
    if (!await envoyer(client, juger, "kua-scenario:conv-commentaire-avant MODIFIE-DEMANDE Ajoute la taxe.", "AVANT-RELECTURE-BANC")) return resultats;
    if (!juger("l'agent a modifié le fichier (disque)", "RETOUR-BANC", JSON.stringify(lire(total)), lire(total).includes("RETOUR-BANC"))) return resultats;
    const bouton = await banc.pointer(client, `d.querySelector('.session-move-changes')`);
    if (!juger("clic sur le bouton des différences, sous le fil", "cliqué", bouton ? "cliqué" : "bouton introuvable", bouton)) return resultats;
    const page = await pageDesDifferences(banc, port);
    if (!juger("la page des différences s'ouvre", "une page", page ? "ouverte" : "aucune", page)) return resultats;
    try {
      // Témoin : je commente la ligne 1 au lieu de la 2.
      const rang = modeAgent.temoin ? 1 : COMMENTAIRE.ligne;
      const survol = await banc.pointer(page, `${RACINE}?.querySelector('[data-column-number="${rang}"][data-line-type="change-addition"]')`, { geste: "survol" });
      const plus = !!survol && await banc.pointer(page, `${RACINE}?.querySelector('[data-utility-button]')`);
      const saisie = !!plus && !!await attendreCondition(page, `!!${DOC_AGENT}?.querySelector('.am-pr-comment-composer textarea')`, DELAI_FAIT_MS);
      if (!juger("au survol d'une ligne, « + » ouvre la saisie d'un commentaire", "saisie ouverte", oui(saisie), saisie)) return resultats;
      const clic = await banc.cliquerDansLePanneau(workbench, page, SAISIE);
      await page.envoyer("Input.insertText", { text: COMMENTAIRE.texte });
      const tape = !!clic && !!await attendreCondition(page, `${DOC_AGENT}?.querySelector('.am-pr-comment-composer textarea')?.value === ${JSON.stringify(COMMENTAIRE.texte)}`, DELAI_FAIT_MS);
      if (!juger("je tape mon commentaire", COMMENTAIRE.texte, oui(tape), tape)) return resultats;
      await banc.releverTextes(page, "saisie d'un commentaire", ".am-pr-comment-composer");
      await banc.imageDe(etat, contexte.options, "commentaire");
      const envoi = await banc.cliquerDansLePanneau(workbench, page, `d.querySelector('.am-pr-comment-composer [data-action="send-kilo"]')`);
      if (!juger("je clique le bouton d'envoi à l'agent", "cliqué", envoi ? "cliqué" : "bouton introuvable", envoi)) return resultats;
    } finally {
      page.fermer();
    }
    const demande = await attendreValeur(() => requetes(espace, "COMMENTAIRE-BANC")[0], DELAI_REPONSE_MS);
    const recu = textesRecus(demande, "user");
    juger(LIGNES_TEMOIN["agent-commentaire"][0], `**${TOTAL.nom}** (line ${COMMENTAIRE.ligne}) : puis mon texte`,
      demande ? recu.slice(recu.indexOf("## Review Comments"), recu.indexOf("## Review Comments") + 200) : "aucune demande", commentaireRecu(recu));
    await attendreValeur(() => lire(total) === COMMENTAIRE.corrige, DELAI_REPONSE_MS);
    juger("l'agent corrige le fichier (disque)", JSON.stringify(COMMENTAIRE.corrige), JSON.stringify(lire(total)), lire(total) === COMMENTAIRE.corrige);
    const vue = await filDit(client, "COMMENTAIRE-CORRIGE-BANC");
    juger("la réponse paraît dans le fil", "« COMMENTAIRE-CORRIGE-BANC »", oui(vue), vue);
    await banc.releverTextes(client, "commentaire dans le fil", SELECTEUR_FIL);
    await banc.imageDe(etat, contexte.options, "corrige");
    return resultats;
  }

  // --- Le plan lu dans la conversation, puis modifié avant mon accord --------------------------------------------------
  const DOCK = `[data-component="question-dock"]`;
  const CHOIX_ACCORD = `[...d.querySelectorAll('${DOCK} button[data-slot="question-option"]')]
    .find((b) => b.querySelector('[data-slot="option-label"]')?.textContent.trim() === 'Continuer ici')`;
  const CARTE = `[data-component="plan-exit-card"]`;
  const PLIER = `d.querySelector('${CARTE} [data-kua="plan-plier"]')`;
  // Les hauteurs réelles du cadre et du plan, et si le dernier mot tombe dans le cadre : `textContent` le porte même replié.
  const CADRE_LU = `(() => {
    const cadre = ${DOC_AGENT}?.querySelector('${CARTE} [data-kua="plan-cadre"]'); if (!cadre) return null;
    const corps = cadre.querySelector('[data-kua="plan-corps"]');
    const mot = [...corps.querySelectorAll('li, p')].find((e) => e.textContent.includes('${PLAN.dernier}'));
    const c = cadre.getBoundingClientRect(); const m = mot?.getBoundingClientRect();
    return { cadre: Math.round(c.height), plan: corps.offsetHeight, debut: corps.textContent.includes('${PLAN.debut}'),
      dernier: !!m && m.height > 0 && m.top >= c.top - 1 && m.bottom <= c.bottom + 1 }; })()`;
  const ONGLET = `[...document.querySelectorAll('.part.editor .tab.active')].find((t) => t.querySelector('.label-name')?.textContent === 'banc.md')`;
  const LIGNE_DEBUT = `[...d.querySelectorAll('.part.editor .monaco-editor .view-line')].find((l) => l.textContent.includes('${PLAN.debut}'))`;
  const DANS_EDITEUR = `!!document.activeElement?.closest('.part.editor .monaco-editor')`;

  async function mesurerPlanModifie(workbench, contexte) {
    const { etat, espace, modeAgent } = contexte;
    const { pret, resultats, juger, client } = await ouvrir(contexte);
    if (!pret) return resultats;
    const fichier = join(espace.dossier, ".kilo", "plans", "banc.md");
    const ouvre = await banc.pointer(client, `${PILULE_MODE}?.closest('button')`);
    if (!juger("clic sur le sélecteur de modes", "cliqué", ouvre ? "cliqué" : "bouton introuvable", ouvre)) return resultats;
    const choisi = await banc.pointer(client, itemMode("Plan"));
    const pris = !!choisi && await attendreCondition(client, `${modeLu(DOC_AGENT)} === 'Plan'`, DELAI_FAIT_MS);
    if (!juger("je choisis le mode « Plan »", "Plan", String(await client.evaluer(modeLu(DOC_AGENT))), pris)) return resultats;

    const envoi = await banc.envoyerQuestion(client, "kua-scenario:conv-plan-long PLAN-DEMANDE Ajoute un taux à total.");
    if (envoi !== ENVOYEE) return juger("demande : envoi", ENVOYEE, envoi, false), resultats;
    const offert = await attendreCondition(client, `!!(() => { const d = ${DOC_AGENT}; return d && ${CHOIX_ACCORD}; })()`, DELAI_REPONSE_MS);
    if (!juger("le plan est proposé, avec de quoi l'accepter", "« Continuer ici »", oui(offert), offert)) return resultats;

    const replie = !!await attendreCondition(client, `(() => { const l = ${CADRE_LU}; return !!l && l.debut && l.cadre < l.plan && !!${DOC_AGENT}.querySelector('${CARTE} [data-kua="plan-plier"]'); })()`, DELAI_FAIT_MS);
    const avant = await client.evaluer(CADRE_LU);
    const bouton = await client.evaluer(`${DOC_AGENT}?.querySelector('${CARTE} [data-kua="plan-plier"]')?.textContent.trim() ?? 'aucun'`);
    juger("la carte montre le plan, replié, avec « Tout afficher »", "début lu, dernier mot caché, « Tout afficher »",
      `${JSON.stringify(avant)}, bouton : ${bouton}`, replie && !avant.dernier && bouton === "Tout afficher");
    await banc.releverTextes(client, "plan dans la carte", `${CARTE} [data-kua="plan-actions"]`);
    await banc.imageDe(etat, contexte.options, "replie");
    const clicPlier = await banc.pointer(client, PLIER);
    const deplie = !!clicPlier && !!await attendreCondition(client, `(() => { const l = ${CADRE_LU}; return !!l && l.dernier && l.cadre >= l.plan - 1; })()`, DELAI_FAIT_MS);
    juger("« Tout afficher » : le dernier mot du plan devient visible", "cadre aussi haut que le plan, dernier mot dedans",
      JSON.stringify(await client.evaluer(CADRE_LU)), deplie);
    await banc.imageDe(etat, contexte.options, "deplie");

    const modifier = await banc.pointer(client, `d.querySelector('${CARTE} [data-kua="plan-modifier"]')`);
    const ouvert = !!modifier && !!await attendreCondition(workbench, `!!(${ONGLET}) && !!(() => { const d = document; return ${LIGNE_DEBUT}; })()`, DELAI_FAIT_MS);
    if (!juger("« Modifier » : le fichier du plan s'ouvre dans l'éditeur", "onglet « banc.md » avec le plan", oui(ouvert), ouvert)) return resultats;
    // Le clavier est dans la vue de l'agent, un autre document : un clic dans le texte le ramène.
    await workbench.evaluer("(() => { window.focus(); return true; })()");
    const vise = await banc.pointer(workbench, LIGNE_DEBUT, { dansAgent: false });
    if (!vise || !await attendreCondition(workbench, DANS_EDITEUR, DELAI_FAIT_MS)) throw new banc.EchecDemarrage("pas pu vérifier : le clavier n'arrive pas dans l'éditeur");
    // Témoin : je n'écris rien.
    if (!modeAgent.temoin) {
      await banc.toucher(workbench, "End", "End", 35);
      await banc.toucher(workbench, "Enter", "Enter", 13);
      await workbench.envoyer("Input.insertText", { text: PLAN.ajout });
      if (!await attendreCondition(workbench, `${EDITEUR_LU}.includes('${PLAN.ajout}')`, DELAI_FAIT_MS)) throw new banc.EchecDemarrage("pas pu vérifier : ma frappe n'arrive pas dans l'éditeur");
      const nonEnregistre = !!await attendreCondition(workbench, `!!(${ONGLET})?.classList.contains('dirty')`, DELAI_FAIT_MS)
        && !lire(fichier).includes(PLAN.ajout);
      juger("ma ligne est dans l'éditeur, pas enregistrée", "onglet modifié, disque sans ma ligne", oui(nonEnregistre), nonEnregistre);
    }
    await banc.imageDe(etat, contexte.options, "modifie");

    const clic = await banc.pointer(client, CHOIX_ACCORD);
    if (!juger("clic sur « Continuer ici »", "cliqué", clic ? "cliqué" : "bouton introuvable", clic)) return resultats;
    const soumis = await banc.pointer(client, `[...d.querySelectorAll('${DOCK} [data-slot="question-footer-actions"] button')].filter((b) => !b.disabled).pop()`);
    if (!juger("clic sur « Soumettre »", "cliqué", soumis ? "cliqué" : "bouton absent ou éteint", soumis)) return resultats;
    const demande = await attendreValeur(() => requetes(espace, "PLAN-DEMANDE").find((r) => textesRecus(r, "user").includes("Implement the plan above.")), DELAI_REPONSE_MS);
    if (!juger("mon accord arrive au faux modèle", "« Implement the plan above. »", demande ? "reçu" : "jamais reçu", demande)) return resultats;
    const recu = textesRecus(demande, "user");
    juger(LIGNES_TEMOIN["agent-plan-modifie"][0], `<updated_plan> avec ${PLAN.ajout}`,
      planRecu(recu) ? "présent" : recu.includes("<updated_plan>") ? "plan joint, sans ma ligne" : "aucun plan joint", planRecu(recu));
    if (!modeAgent.temoin) {
      const garde = !!await attendreValeur(() => lire(fichier).includes(PLAN.ajout), DELAI_FAIT_MS);
      juger("le fichier du plan, sur le disque, porte ma ligne", PLAN.ajout, oui(garde), garde);
      const montre = !!await attendreCondition(client, `!!${DOC_AGENT}?.querySelector('${CARTE} [data-kua="plan-corps"]')?.textContent.includes('${PLAN.ajout}')`, DELAI_FAIT_MS);
      juger("la carte montre le plan avec ma ligne", PLAN.ajout, oui(montre), montre);
    }
    const fini = await filDit(client, PLAN.fin);
    juger("la réponse finale paraît dans le fil", `« ${PLAN.fin} »`, oui(fini), fini);
    await banc.imageDe(etat, contexte.options, "accepte");
    return resultats;
  }

  const SANS_ACCORD = { permission: { edit: "allow", bash: "allow" } };
  for (const temoin of [false, true]) {
    const modes = {
      "agent-mention-terminal": { mesure: mesurerTerminal, preparer: (espace) => banc.reglerProfil(espace, { "terminal.integrated.gpuAcceleration": "off" }) },
      "agent-mention-conversation": { mesure: mesurerConversation, preparer: () => {} },
      "agent-commentaire": { mesure: mesurerCommentaire, preparer: (espace) => poserProjet(espace, { [TOTAL.nom]: TOTAL.avant }) },
      "agent-plan-modifie": { mesure: mesurerPlanModifie, preparer: (espace) => poserProjet(espace, { [TOTAL.nom]: TOTAL.avant }) },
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
