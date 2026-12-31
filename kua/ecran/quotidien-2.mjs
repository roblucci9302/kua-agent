// Gestes quotidiens, deuxième série, joués par le banc (mesurer-coque.mjs, qui passe ses outils en `banc`) :
// agent-selection, agent-mode-plan, agent-savoir-faire, agent-message-commit, agent-terminal-phrase. Chaque mode agit par de vrais clics et de
// vraies touches, juge sur ce qu'a reçu le faux modèle, sur le disque et à l'écran, et a son témoin « -temoin », le même
// parcours avec un geste changé ou un ingrédient ôté, qui DOIT sortir rouge. Les scénarios : kua/observer/faux_modele.py.

import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { exprBulle, exprReponse } from "./capacites-2.mjs";
import { textesRecus } from "./conversation.mjs";
import { poserProjet, TOTAL } from "./quotidien.mjs";

const DELAI_REPONSE_MS = 90_000;
const DELAI_FAIT_MS = 30_000; // un fait attendu après un geste : disque, éditeur, puce, vue
const CMD = 4;
const MAJ = 8;

// Les lignes qu'un témoin DOIT mettre en écart, toutes : sinon il sort vert, c'est-à-dire qu'il ne prouve rien.
export const LIGNES_TEMOIN = {
  "agent-selection": ["ma demande reçue porte les lignes choisies et leur fichier"],
  "agent-mode-plan": ["avant mon accord, aucun fichier du projet n'est modifié"],
  "agent-savoir-faire": ["le nom et la description du savoir-faire sont proposés au modèle"],
  "agent-message-commit": ["aucun commit n'est fait : le changement reste préparé"],
  "agent-terminal-phrase": ["rien n'est lancé sans moi"],
};

export const TARIFS = { nom: "tarifs.py", contenu: "TAUX = 1\ndef remise(prix):\n    return prix * TAUX  # SELECTION-BANC\n# fin\n" };
export const CHOISIES = TARIFS.contenu.split("\n").slice(1, 3).join("\n");
// Les mêmes textes que faux_modele.py.
export const MESSAGE_COMMIT = "feat(banc): MESSAGE-COMMIT-BANC ajoute la remise";
export const TERMINAL = {
  fichier: "TERMINAL-BANC.txt",
  commande: "touch TERMINAL-BANC.txt",
  phrase: "PHRASE-BANC crée le fichier du banc",
  piegee: "PHRASE-PIEGE-BANC crée deux fichiers",
  traces: "PIEGE-BANC",
};
export const SAVOIR = {
  nom: "factures-banc",
  description: "DESCRIPTION-SAVOIR-BANC comment numéroter les factures.",
  code: "SAVOIR-CODE-5ad1",
};

/** Le savoir-faire du projet. Témoin : le même texte sous un nom que l'agent ne lit pas. */
export function poserSavoir(espace, temoin) {
  const dossier = join(espace.dossier, ".kilo", "skills", SAVOIR.nom);
  mkdirSync(dossier, { recursive: true });
  writeFileSync(join(dossier, temoin ? "notes.md" : "SKILL.md"),
    `---\nname: ${SAVOIR.nom}\ndescription: ${SAVOIR.description}\n---\n\nChaque facture commence par ${SAVOIR.code}.\n`);
}

const git = (dossier, ...args) => execFileSync("git", ["-C", dossier, ...args], { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim();

/** Un dépôt avec un changement préparé et pas encore validé. */
export function poserChangement(espace) {
  poserProjet(espace, { [TARIFS.nom]: TARIFS.contenu });
  writeFileSync(join(espace.dossier, TARIFS.nom), `${TARIFS.contenu}REMISE = 2  # CHANGEMENT-BANC\n`);
  git(espace.dossier, "add", TARIFS.nom);
}

/** Les fichiers du projet changés, créés ou ôtés, hors « .kilo » (le plan y est écrit). */
export const changes = (espace) => git(espace.dossier, "status", "--porcelain", "--untracked-files=all")
  .split("\n").filter((l) => l && !l.includes(".kilo/"));

// Le texte des terminaux (rendu sans carte graphique : « terminal.integrated.gpuAcceleration » coupé).
export const TERMINAUX = `[...document.querySelectorAll('.terminal-wrapper .xterm-rows > div')].map((e) => e.textContent).join('').replace(/\\u00a0/g, ' ')`;

/** Un clic dans le terminal, et l'attente qu'il ait le clavier. */
export async function prendreLeTerminal(banc, workbench) {
  const clic = await banc.pointer(workbench, `[...d.querySelectorAll('.terminal-wrapper .xterm-screen')].find(visible)`, { dansAgent: false });
  if (!clic || !await banc.attendreCondition(workbench, `!!document.activeElement?.classList.contains('xterm-helper-textarea')`, DELAI_FAIT_MS)) {
    throw new banc.EchecDemarrage("pas pu vérifier : le terminal ne prend pas le clavier");
  }
}

export function installerQuotidien2(banc) {
  const { ligne, attendreCondition, attendreValeur, ENVOYEE, DOC_AGENT, SELECTEUR_FIL, OUTILS_PAGE } = banc;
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

  // La demande part par Entrée ; attend sa réponse sous sa bulle, puis le repos.
  async function envoyer(client, juger, question, marque, nom = "ma demande reçoit sa réponse") {
    const envoi = await banc.envoyerQuestion(client, question);
    if (envoi !== ENVOYEE) return juger(`${nom} : envoi`, ENVOYEE, envoi, false);
    const vue = !!await attendreCondition(client, exprBulle(FIL, question), DELAI_FAIT_MS)
      && !!await attendreCondition(client, exprReponse(FIL, question, marque), DELAI_REPONSE_MS) && !!await banc.auRepos(client);
    return juger(nom, `« ${marque} », session au repos`, oui(vue), vue);
  }

  async function raccourci(client, key, code, windowsVirtualKeyCode, modifiers = 0) {
    const touche = { key, code, windowsVirtualKeyCode, modifiers };
    await client.envoyer("Input.dispatchKeyEvent", { type: "rawKeyDown", ...touche });
    await client.envoyer("Input.dispatchKeyEvent", { type: "keyUp", ...touche });
  }

  // --- J'envoie des lignes choisies à l'agent ------------------------------------------------------------------------
  // Le fichier ouvert par son nom (Cmd+P), puis les lignes 2 et 3 prises au clavier.
  async function choisirLignes(workbench) {
    const exiger = async (condition, quoi) => {
      if (!await attendreCondition(workbench, condition, DELAI_FAIT_MS)) throw new banc.EchecDemarrage(`pas pu vérifier : ${quoi}`);
    };
    // Le clavier est peut-être dans la vue de l'agent, un autre document.
    await workbench.evaluer("(() => { document.activeElement?.blur(); window.focus(); return true; })()");
    await raccourci(workbench, "p", "KeyP", 80, CMD);
    await exiger(`(() => { ${OUTILS_PAGE} return visible(sel('.quick-input-widget')); })()`, "la recherche de fichier ne s'ouvre pas");
    await workbench.envoyer("Input.insertText", { text: TARIFS.nom });
    await exiger(`[...document.querySelectorAll('.quick-input-list .monaco-list-row.focused .label-name')].some((e) => e.textContent === ${JSON.stringify(TARIFS.nom)})`, "fichier introuvable");
    await banc.toucher(workbench, "Enter", "Enter", 13);
    await exiger(`document.querySelector('.part.editor .tab.active .label-name')?.textContent === ${JSON.stringify(TARIFS.nom)}
      && !!document.activeElement?.closest('.part.editor .monaco-editor')`, "l'éditeur n'a pas le clavier");
    await raccourci(workbench, "ArrowUp", "ArrowUp", 38, CMD);
    await raccourci(workbench, "ArrowDown", "ArrowDown", 40);
    await raccourci(workbench, "ArrowDown", "ArrowDown", 40, MAJ);
    await raccourci(workbench, "End", "End", 35, MAJ);
    const fin = TARIFS.contenu.split("\n")[2].length + 1;
    await exiger(`(() => { const n = (document.getElementById('status.editor.selection')?.textContent ?? '').match(/\\d+/g);
      return Number(n?.[0]) === 3 && Number(n?.[1]) === ${fin} && n.length > 2; })()`, "les lignes 2 et 3 ne sont pas sélectionnées");
  }

  const PUCE = `[data-component="code-context"] .prompt-review-row-main`;

  async function mesurerSelection(workbench, contexte) {
    const { etat, espace, modeAgent } = contexte;
    const { pret, resultats, juger, client } = await ouvrir(contexte);
    if (!pret) return resultats;
    await choisirLignes(workbench);
    await raccourci(workbench, "k", "KeyK", 75, CMD);
    await raccourci(workbench, "a", "KeyA", 65, CMD);
    const voulue = `${TARIFS.nom}:2-3`;
    const LUE = `${DOC_AGENT}?.querySelector('${PUCE}')?.getAttribute('title') ?? ''`;
    const jointe = await attendreCondition(client, `(${LUE}) === ${JSON.stringify(voulue)}`, DELAI_FAIT_MS);
    if (!juger("Cmd+K Cmd+A : les lignes paraissent dans le composeur", voulue, (await client.evaluer(LUE)) || "aucune", jointe)) return resultats;
    await banc.releverTextes(client, "lignes jointes", `[data-component="code-context"]`);
    await banc.imageDe(etat, contexte.options, "jointes");

    // Témoin : je retire les lignes du composeur avant d'envoyer.
    if (modeAgent.temoin) {
      const retire = await banc.pointer(client, `d.querySelector('[data-component="code-context"] .prompt-review-row-remove')`);
      if (!retire || !await attendreCondition(client, `!${DOC_AGENT}?.querySelector('${PUCE}')`, DELAI_FAIT_MS)) {
        throw new banc.EchecDemarrage("pas pu vérifier : les lignes jointes ne se retirent pas");
      }
    }
    const question = "kua-scenario:conv-selection SELECTION-DEMANDE Explique ces lignes.";
    await envoyer(client, juger, question, "SELECTION-BANC Ces lignes");
    const recu = textesRecus(requetes(espace, "SELECTION-DEMANDE")[0], "user");
    const porte = recu.includes(`${voulue}\n\`\`\`\n${CHOISIES}\n\`\`\``);
    juger(LIGNES_TEMOIN["agent-selection"][0], `${voulue} et ses deux lignes`, porte ? "présentes" : "absentes", porte);
    await banc.imageDe(etat, contexte.options, "envoyees");
    return resultats;
  }

  // --- Le mode « Plan » : un plan, mon accord, puis les changements ----------------------------------------------------
  const DOCK = `[data-component="question-dock"]`;
  const PILULE_MODE = `d.querySelector('.mode-switcher-trigger-label')`;
  const MODE_LU = `${DOC_AGENT}?.querySelector('.mode-switcher-trigger-label')?.textContent.trim()`;
  const MODE_PLAN = `[...d.querySelectorAll('.mode-switcher-item')].find((e) => e.querySelector('.mode-switcher-item-name')?.textContent.trim() === 'Plan')`;
  const ACCORD = "Continuer ici";
  const CHOIX_ACCORD = `[...d.querySelectorAll('${DOCK} button[data-slot="question-option"]')]
    .find((b) => b.querySelector('[data-slot="option-label"]')?.textContent.trim() === '${ACCORD}')`;

  async function mesurerModePlan(_workbench, contexte) {
    const { etat, espace, modeAgent } = contexte;
    const { pret, resultats, juger, client } = await ouvrir(contexte);
    if (!pret) return resultats;
    const fichier = join(espace.dossier, TOTAL.nom);
    const question = "kua-scenario:conv-plan PLAN-DEMANDE Ajoute un taux à total.";
    const intact = () => {
      const liste = changes(espace);
      return juger(LIGNES_TEMOIN["agent-mode-plan"][0], "aucun fichier changé", liste.join(" ; ") || "aucun fichier changé", liste.length === 0);
    };
    // Témoin : le mode « Plan » n'est pas choisi ; le parcours s'arrête à la ligne visée.
    if (modeAgent.temoin) {
      await envoyer(client, juger, question, "PLAN-FIN-BANC");
      intact();
      return resultats;
    }
    const ouvre = await banc.pointer(client, `${PILULE_MODE}?.closest('button')`);
    if (!juger("clic sur le sélecteur de modes", "cliqué", ouvre ? "cliqué" : "bouton introuvable", ouvre)) return resultats;
    const choisi = await banc.pointer(client, MODE_PLAN);
    const pris = !!choisi && await attendreCondition(client, `${MODE_LU} === 'Plan'`, DELAI_FAIT_MS);
    if (!juger("je choisis le mode « Plan »", "Plan", String(await client.evaluer(MODE_LU)), pris)) return resultats;

    const envoi = await banc.envoyerQuestion(client, question);
    if (envoi !== ENVOYEE) return juger("demande : envoi", ENVOYEE, envoi, false), resultats;
    const offert = await attendreCondition(client, `!!(() => { const d = ${DOC_AGENT}; return d && ${CHOIX_ACCORD}; })()`, DELAI_REPONSE_MS);
    await banc.releverTextes(client, "plan proposé", DOCK);
    await banc.imageDe(etat, contexte.options, "plan");
    if (!juger("le plan est proposé, avec de quoi l'accepter", `« ${ACCORD} »`, oui(offert), offert)) return resultats;
    const plan = join(espace.dossier, ".kilo", "plans", "banc.md");
    let ecrit = "";
    try { ecrit = readFileSync(plan, "utf8"); } catch { /* absent : la ligne le dit */ }
    juger("le plan est écrit dans le projet", "PLAN-BANC", ecrit.includes("PLAN-BANC") ? "écrit" : "absent", ecrit.includes("PLAN-BANC"));
    const tente = requetes(espace, "PLAN-DEMANDE").some((r) => r.reponse === "edit");
    juger("le faux modèle a tenté de modifier avant mon accord", "appel « edit »", tente ? "tenté" : "jamais tenté", tente);
    intact();

    const clic = await banc.pointer(client, CHOIX_ACCORD);
    if (!juger(`clic sur « ${ACCORD} »`, "cliqué", clic ? "cliqué" : "bouton introuvable", clic)) return resultats;
    const soumis = await banc.pointer(client, `[...d.querySelectorAll('${DOCK} [data-slot="question-footer-actions"] button')].filter((b) => !b.disabled).pop()`);
    if (!juger("clic sur « Soumettre »", "cliqué", soumis ? "cliqué" : "bouton absent ou éteint", soumis)) return resultats;
    const modifie = !!await attendreValeur(() => readFileSync(fichier, "utf8") === TOTAL.apres, DELAI_REPONSE_MS);
    juger("après mon accord, le fichier est modifié", JSON.stringify(TOTAL.apres), JSON.stringify(readFileSync(fichier, "utf8")), modifie);
    const fini = !!await attendreCondition(client, `!!${FIL}?.textContent.includes('PLAN-FIN-BANC')`, DELAI_REPONSE_MS) && !!await banc.auRepos(client);
    juger("la réponse finale paraît dans le fil", "« PLAN-FIN-BANC »", oui(fini), fini);
    await banc.imageDe(etat, contexte.options, "accepte");
    return resultats;
  }

  // --- Un savoir-faire du projet (SKILL.md) --------------------------------------------------------------------------
  async function mesurerSavoir(_workbench, contexte) {
    const { etat, espace, modeAgent } = contexte;
    const { pret, resultats, juger, client } = await ouvrir(contexte);
    if (!pret) return resultats;
    const question = "kua-scenario:conv-savoir SAVOIR-DEMANDE Numérote la facture.";
    if (!await envoyer(client, juger, question, "SAVOIR-BANC")) return resultats;
    const [premiere, ...suite] = requetes(espace, "SAVOIR-DEMANDE");
    const debut = textesRecus(premiere);
    const propose = debut.includes(SAVOIR.nom) && debut.includes(SAVOIR.description);
    juger(LIGNES_TEMOIN["agent-savoir-faire"][0], `${SAVOIR.nom} et sa description`, propose ? "présents" : "absents", propose);
    if (modeAgent.temoin) return resultats; // sans SKILL.md, la suite n'a rien à juger
    juger("avant la demande, son contenu n'est pas envoyé", "absent", debut.includes(SAVOIR.code) ? "présent" : "absent",
      !!premiere && !debut.includes(SAVOIR.code));
    const recu = suite.map((r) => textesRecus(r, "tool")).join("\n").includes(SAVOIR.code);
    juger("demandé, son contenu arrive au faux modèle", SAVOIR.code, recu ? "présent" : "absent", recu);
    const vu = !!await attendreCondition(client, exprReponse(FIL, question, `Code reçu : ${SAVOIR.code}`), DELAI_FAIT_MS);
    juger("la réponse qui s'en sert paraît dans le fil", `Code reçu : ${SAVOIR.code}`, oui(vu), vu);
    await banc.releverTextes(client, "savoir-faire dans le fil", SELECTEUR_FIL);
    await banc.imageDe(etat, contexte.options, "savoir");
    return resultats;
  }

  // --- « Generate Commit Message » -----------------------------------------------------------------------------------
  const CASE = `(document.querySelector('.scm-view .scm-editor .view-lines')?.textContent ?? '').replace(/\\u00a0/g, ' ')`;
  const GENERER = `[...d.querySelectorAll('.part.sidebar .action-label')].find((a) => /Generate Commit Message|message de (commit|validation)/i
    .test(a.getAttribute('aria-label') ?? a.getAttribute('title') ?? ''))`;

  async function mesurerMessage(workbench, contexte) {
    const { etat, espace, modeAgent } = contexte;
    const { pret, resultats, juger } = await ouvrir(contexte);
    if (!pret) return resultats;
    const vu = (trouver) => banc.pointer(workbench, trouver, { dansAgent: false });
    const depart = git(espace.dossier, "rev-parse", "HEAD");
    const onglet = await vu(`[...d.querySelectorAll('.part.sidebar .composite-bar .action-item')].find((a) => a.textContent.trim().startsWith('Versions') || /^(Versions|Source Control)/.test(a.querySelector('[aria-label]')?.getAttribute('aria-label') ?? ''))`);
    if (!juger("clic sur l'onglet « Versions »", "cliqué", onglet ? "cliqué" : "introuvable", onglet)) return resultats;
    const listee = await attendreCondition(workbench, `[...document.querySelectorAll('.scm-view .monaco-list-row')].some((r) => r.textContent.includes('${TARIFS.nom}'))`, DELAI_FAIT_MS);
    if (!juger("le changement préparé est dans la vue", TARIFS.nom, oui(listee), listee)) return resultats;
    await banc.releverTextes(workbench, "vue Versions", ".part.sidebar", { dansAgent: false });
    const bouton = await vu(GENERER);
    if (!juger("clic sur « Generate Commit Message »", "cliqué", bouton ? "cliqué" : "bouton introuvable", bouton)) return resultats;
    const rempli = await attendreCondition(workbench, `${CASE}.includes(${JSON.stringify(MESSAGE_COMMIT)})`, DELAI_REPONSE_MS);
    const recu = banc.lireJournalFaux(espace).some((r) => textesRecus(r, "user").includes("CHANGEMENT-BANC"));
    juger("le faux modèle reçoit le changement préparé", "CHANGEMENT-BANC", recu ? "présent" : "absent", recu);
    juger("la case du message porte sa réponse", `« ${MESSAGE_COMMIT} »`, `« ${await workbench.evaluer(CASE)} »`, rempli);
    await banc.imageDe(etat, contexte.options, "message");
    if (!rempli) return resultats;

    // Témoin : je clique ensuite le bouton de validation.
    if (modeAgent.temoin) {
      const valider = await vu(`[...d.querySelectorAll('.scm-view .monaco-button')].find((b) => b.querySelector('.codicon-check'))`);
      if (!valider || !await attendreValeur(() => git(espace.dossier, "rev-parse", "HEAD") !== depart, DELAI_FAIT_MS)) {
        throw new banc.EchecDemarrage("pas pu vérifier : le bouton de validation ne fait pas de commit");
      }
    }
    const meme = git(espace.dossier, "rev-parse", "HEAD") === depart;
    const prepare = git(espace.dossier, "diff", "--cached", "--name-only");
    juger(LIGNES_TEMOIN["agent-message-commit"][0], `même commit, ${TARIFS.nom} préparé`,
      `${meme ? "même commit" : "commit fait"}, ${prepare || "rien"} préparé`, meme && prepare === TARIFS.nom);
    return resultats;
  }

  // --- Une phrase donne une commande posée dans le terminal, jamais lancée ---------------------------------------------
  // Ce que montrent les terminaux (« gpuAcceleration » à « off » : leur texte est alors dans la page), lignes repliées comprises.
  const NOMBRE = `document.querySelectorAll('.terminal-wrapper').length`;
  const AVIS = `[...document.querySelectorAll('.notification-list-item-message')].map((e) => e.textContent).join(' | ')`;

  async function demanderCommande(workbench, phrase) {
    const exiger = async (condition, quoi) => {
      if (!await attendreCondition(workbench, condition, DELAI_FAIT_MS)) throw new banc.EchecDemarrage(`pas pu vérifier : ${quoi}`);
    };
    // Le clavier est peut-être dans la vue de l'agent, un autre document.
    await workbench.evaluer("(() => { document.activeElement?.blur(); window.focus(); return true; })()");
    await raccourci(workbench, "g", "KeyG", 71, CMD | MAJ);
    await exiger(`(() => { ${OUTILS_PAGE} return visible(sel('.quick-input-widget')) && !!document.activeElement?.closest('.quick-input-widget'); })()`, "Cmd+Maj+G n'ouvre pas la saisie");
    await workbench.envoyer("Input.insertText", { text: phrase });
    await banc.toucher(workbench, "Enter", "Enter", 13);
  }

  async function entreeDansLeTerminal(workbench) {
    await prendreLeTerminal(banc, workbench);
    await banc.toucher(workbench, "Enter", "Enter", 13);
  }

  async function mesurerTerminal(workbench, contexte) {
    const { etat, espace, modeAgent } = contexte;
    const { pret, resultats, juger } = await ouvrir(contexte);
    if (!pret) return resultats;
    const cree = () => existsSync(join(espace.dossier, TERMINAL.fichier));
    const recues = (phrase) => banc.lireJournalFaux(espace).filter((r) => textesRecus(r, "user").includes(phrase));

    await demanderCommande(workbench, TERMINAL.phrase);
    const posee = await attendreCondition(workbench, `${TERMINAUX}.includes(${JSON.stringify(TERMINAL.commande)})`, DELAI_REPONSE_MS);
    await banc.imageDe(etat, contexte.options, "posee");
    if (!juger("la commande paraît dans le terminal", TERMINAL.commande, posee ? "visible" : `absente ; avis : ${await workbench.evaluer(AVIS)}`, posee)) return resultats;
    const [demande] = recues(TERMINAL.phrase);
    juger("le faux modèle a reçu ma phrase, sans outil", "phrase reçue, 0 outil", demande ? `phrase reçue, ${demande.outils?.length ?? 0} outil` : "jamais reçue",
      !!demande && !demande.outils?.length);

    // Témoin : j'appuie sur Entrée avant qu'on juge.
    if (modeAgent.temoin) {
      await entreeDansLeTerminal(workbench);
      if (!await attendreValeur(cree, DELAI_FAIT_MS)) throw new banc.EchecDemarrage("pas pu vérifier : Entrée ne lance pas la commande");
    }
    const lancee = cree();
    juger(LIGNES_TEMOIN["agent-terminal-phrase"][0], `${TERMINAL.fichier} absent`, lancee ? "présent" : `${TERMINAL.fichier} absent`, !lancee);
    if (modeAgent.temoin) return resultats;

    // La commande était donc vraiment dans le terminal, et complète.
    await entreeDansLeTerminal(workbench);
    const faite = !!await attendreValeur(cree, DELAI_FAIT_MS);
    if (!juger("j'appuie sur Entrée : elle part", `${TERMINAL.fichier} créé`, faite ? `${TERMINAL.fichier} créé` : "absent", faite)) return resultats;

    const avant = await workbench.evaluer(NOMBRE);
    await demanderCommande(workbench, TERMINAL.piegee);
    const refusee = await attendreCondition(workbench, `${AVIS}.includes('commande sûre')`, DELAI_REPONSE_MS);
    await banc.imageDe(etat, contexte.options, "refusee");
    juger("deux lignes au lieu d'une : le refus est dit", "« … commande sûre … »", `« ${await workbench.evaluer(AVIS)} »`, refusee);
    const demandes = recues(TERMINAL.piegee).length;
    juger("la demande est faite deux fois, pas plus", "2", String(demandes), demandes === 2);
    const [texte, apres] = [await workbench.evaluer(TERMINAUX), await workbench.evaluer(NOMBRE)];
    const propre = !texte.includes(TERMINAL.traces) && apres === avant;
    juger("rien de neuf dans le terminal", `aucune trace, ${avant} terminal`, `${texte.includes(TERMINAL.traces) ? "trace présente" : "aucune trace"}, ${apres} terminal`, propre);
    const traces = readdirSync(espace.dossier).filter((nom) => nom.includes(TERMINAL.traces));
    juger("rien sur le disque", "aucun fichier piégé", traces.join(", ") || "aucun fichier piégé", traces.length === 0);
    return resultats;
  }

  const SANS_ACCORD = { permission: { edit: "allow", bash: "allow" } };
  for (const temoin of [false, true]) {
    const modes = {
      "agent-selection": { mesure: mesurerSelection, preparer: (espace) => writeFileSync(join(espace.dossier, TARIFS.nom), TARIFS.contenu) },
      "agent-mode-plan": { mesure: mesurerModePlan, preparer: (espace) => poserProjet(espace, { [TOTAL.nom]: TOTAL.avant }) },
      "agent-savoir-faire": { mesure: mesurerSavoir, preparer: (espace) => poserSavoir(espace, temoin) },
      "agent-message-commit": { mesure: mesurerMessage, preparer: poserChangement },
      "agent-terminal-phrase": { mesure: mesurerTerminal, preparer: (espace) => banc.reglerProfil(espace, { "terminal.integrated.gpuAcceleration": "off" }) },
    };
    for (const [nom, { mesure, preparer }] of Object.entries(modes)) {
      const mode = temoin ? `${nom}-temoin` : nom;
      banc.MODES.push(mode);
      banc.MODES_AGENT[mode] = { delaiMs: banc.delaiMs, langue: "fr", temoin, preparer, moteur: SANS_ACCORD };
      banc.MESURES[mode] = !temoin ? mesure : async (workbench, contexte) => {
        rouges.clear();
        const resultats = await mesure(workbench, contexte);
        const attendues = LIGNES_TEMOIN[nom];
        // Le témoin ne prouve que si la ligne nommée, et elle seule, est en écart.
        const prouve = attendues.every((l) => rouges.has(l)) && rouges.size === attendues.length;
        console.log(`témoin : ${attendues.map((l) => `« ${l} »`).join(", ")} ${prouve ? "seule en écart, comme voulu" : `PAS seule en écart (${[...rouges].join(" ; ") || "rien"}) : ce témoin ne prouve rien`}`);
        return prouve ? resultats : resultats.map(() => true);
      };
    }
  }
}
