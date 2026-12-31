// Gestes quotidiens, sixième série, joués par le banc (mesurer-coque.mjs, qui passe ses outils en `banc`) :
// agent-objectif, agent-memoire, agent-reveil, agent-deux-ia, agent-crochet, agent-tache-repetee. Chaque mode agit par de vrais clics et de
// vraies touches, juge sur ce qu'a reçu le faux modèle, sur le disque et à l'écran, et a son témoin « -temoin », le même
// parcours avec un geste changé ou un ingrédient déplacé, qui DOIT sortir rouge sur sa ligne et elle seule.
// Les scénarios : kua/observer/faux_modele.py.

import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { exprBulle, exprReponse } from "./capacites-2.mjs";
import { textesRecus } from "./conversation.mjs";
import { poserProjet, TOTAL } from "./quotidien.mjs";
import { changes } from "./quotidien-2.mjs";

const DELAI_REPONSE_MS = 90_000;
const DELAI_FAIT_MS = 30_000; // un fait attendu après un geste : requête, carte, bulle

export const LIGNES_TEMOIN = {
  "agent-objectif": ["l'agent reprend seul : un second tour sans nouveau message de ma part"],
  "agent-memoire": ["le fait arrive au faux modèle dans la seconde conversation, sans que je le redise"],
  "agent-reveil": ["sans nouveau message de ma part, la demande du réveil arrive au faux modèle"],
  "agent-deux-ia": ["chaque copie porte le résultat d'un modèle différent"],
  "agent-crochet": ["le crochet de mon dossier de réglages s'exécute (fichier témoin)"],
  "agent-tache-repetee": ["refusée, aucune tâche n'est programmée"],
};

// Les mêmes textes et noms que faux_modele.py.
export const FAIT_MEMOIRE = "FAIT-BANC-3c7e : les factures du banc se numerotent a rebours.";
/** Ce que porte la première demande d'une conversation : le fait mémorisé, et aucune réponse d'avant. */
export const memoireRecue = (requete) => ({
  fait: textesRecus(requete).includes(FAIT_MEMOIRE),
  neuve: !!requete && !requete.corps.messages.some((m) => m.role === "assistant"),
});
export const OBJECTIF = { fichier: "objectif-banc.txt", contenu: "OBJECTIF-ECRIT-BANC", etat: "Terminé (signalé par le modèle)" };
// Le début de GoalInstructions.prompt (session/goal/instructions.ts) : une fois par tour de l'objectif.
export const CONSIGNE_TOUR = "Continue working toward this session goal:";
export const REVEIL = { fichier: "reveil-banc.txt", contenu: "REVEIL-ECRIT-BANC" };
export const DEUX_IA = { fichier: "deux-ia.txt", marque: "MODELE-BANC:" };
// Les deux modèles que la passerelle du banc sert (chez Qwen) : identifiant reçu par le faux modèle, nom à l'écran.
export const MODELES = [{ id: "qwen4-max", nom: "Qwen4 Max" }, { id: "qwen3.8-flash", nom: "Qwen3.8 Flash" }];
export const CROCHET = { nom: "crochet-banc.js", temoin: "crochet-temoin.txt" };

// La tâche que le faux modèle programme, les mots de la carte (webview-ui/src/kua/textes.ts) et la réponse de
// « cron_list » quand rien n'est programmé (kilocode/tool/cron.ts).
export const TACHE = {
  cron: "30 4 * * *", texte: "TACHE-BANC-9d1f relever les factures du banc, les trier par date puis noter le total. FIN-TACHE-9d1f",
  phrase: "Programmer une tâche répétée pendant 7 jours (chaque départ consomme ta limite) : chaque jour à 4 h 30", aucune: "No scheduled cron tasks for this session.",
};

/** Le premier résultat d'outil qui suit ma demande marquée ; rien reçu : null. */
export function retourDeListe(journal, marque) {
  for (const requete of journal) {
    const messages = requete.corps?.messages ?? [];
    const demande = messages.findLastIndex((m) => m.role === "user" && textesRecus({ corps: { messages: [m] } }).includes(marque));
    const retour = demande < 0 ? undefined : messages.slice(demande + 1).find((m) => m.role === "tool");
    if (retour) return textesRecus({ corps: { messages: [retour] } });
  }
  return null;
}

/** Un crochet du moteur : avant chaque outil, son nom est ajouté au fichier témoin, hors du projet. */
const crochet = (temoin) => `import { appendFileSync } from "node:fs";
export const CrochetBanc = async () => ({
  "tool.execute.before": async (entree) => appendFileSync(${JSON.stringify(temoin)}, entree.tool + "\\n"),
});
`;

/** Dans mon dossier de réglages du moteur. Témoin : le même dans le projet, dont les extensions ne s'exécutent pas. */
export function poserCrochet(espace, temoin) {
  const dossier = temoin ? join(espace.dossier, ".kilo", "plugin") : join(espace.racine, "xdg", "config", "kua", "plugin");
  mkdirSync(dossier, { recursive: true });
  writeFileSync(join(dossier, CROCHET.nom), crochet(join(espace.racine, CROCHET.temoin)));
  poserProjet(espace, { [TOTAL.nom]: TOTAL.avant });
}

/** Tout ce que la mémoire a écrit sur le disque : [chemin, contenu]. */
export function fichiersMemoire(espace) {
  const dossier = join(espace.racine, "xdg", "data", "kua", "memory");
  if (!existsSync(dossier)) return [];
  return readdirSync(dossier, { recursive: true, withFileTypes: true }).filter((e) => e.isFile())
    .map((e) => join(e.parentPath, e.name)).map((chemin) => [chemin, readFileSync(chemin, "utf8")]);
}

const contenu = (fichier) => (existsSync(fichier) ? readFileSync(fichier, "utf8").trim() : "");

export function installerQuotidien6(banc) {
  const { ligne, attendreCondition, attendreValeur, ENVOYEE, DOC_AGENT, SELECTEUR_FIL, SELECTEUR_CARTE, SELECTEUR_COMPOSEUR } = banc;
  const rouges = new Set();
  const juge = (resultats) => (nom, attendu, obtenu, ok) => {
    if (!ok) rouges.add(nom);
    resultats.push(ligne(nom, attendu, obtenu, !!ok));
    return !!ok;
  };
  const FIL = `${DOC_AGENT}?.querySelector(${JSON.stringify(SELECTEUR_FIL)})`;
  const CARTE_LA = `!!${DOC_AGENT}?.querySelector(${JSON.stringify(SELECTEUR_CARTE)})`;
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

  async function reponseVue(client, juger, question, marque, nom = "la réponse paraît dans le fil") {
    const vue = !!await attendreCondition(client, exprBulle(FIL, question), DELAI_FAIT_MS)
      && !!await attendreCondition(client, exprReponse(FIL, question, marque), DELAI_REPONSE_MS) && !!await banc.auRepos(client);
    return juger(nom, `« ${marque} », session au repos`, oui(vue), vue);
  }

  const filDit = async (client, marque) => !!await attendreCondition(client, `!!${FIL}?.textContent.includes(${JSON.stringify(marque)})`, DELAI_REPONSE_MS)
    && !!await banc.auRepos(client);

  // « /memory on » tapé ouvre le menu « / » : la première Entrée pose la commande, la seconde l'envoie, comme « /review ».
  const COMPOSEUR = `${DOC_AGENT}?.querySelector(${JSON.stringify(SELECTEUR_COMPOSEUR)})`;
  const SAISI = `${COMPOSEUR}?.value`;
  const OFFERTE = `${DOC_AGENT}?.querySelector('.slash-command-item--active .slash-command-name')?.textContent.trim()`;
  async function commander(client, juger, commande) {
    const entree = () => banc.toucher(client, "Enter", "Enter", 13);
    const attendu = async (valeur, expr) => !!await attendreCondition(client, `${expr} === ${JSON.stringify(valeur)}`, DELAI_FAIT_MS);
    await client.evaluer(`(() => { const t = ${COMPOSEUR}; t.focus(); t.select(); return true; })()`);
    await client.envoyer("Input.insertText", { text: commande });
    const offerte = await attendu(commande, OFFERTE);
    if (!juger(`le menu « / » propose « ${commande} »`, commande, String(await client.evaluer(OFFERTE)), offerte)) return false;
    await entree();
    const posee = await attendu(`${commande} `, SAISI);
    if (!juger(`Entrée pose « ${commande} » dans la saisie`, `« ${commande}  »`, `« ${await client.evaluer(SAISI)} »`, posee)) return false;
    await entree();
    const partie = await attendu("", SAISI);
    return juger(`Entrée envoie « ${commande} »`, ENVOYEE, partie ? ENVOYEE : `composeur : « ${await client.evaluer(SAISI)} »`, partie);
  }

  // --- Un objectif de longue durée ------------------------------------------------------------------------------------
  async function mesurerObjectif(_workbench, contexte) {
    const { etat, espace, modeAgent } = contexte;
    const { pret, resultats, juger, client } = await ouvrir(contexte);
    if (!pret) return resultats;
    // Témoin : la même phrase envoyée comme un message ordinaire, sans « /goal ».
    if (!modeAgent.temoin) {
      if (!await partir(client, juger, "/goal", "« /goal »")) return resultats;
      const entete = !!await attendreCondition(client, `!!${DOC_AGENT}?.querySelector('.prompt-goal-header')`, DELAI_FAIT_MS);
      if (!juger("« /goal » passe la saisie en « Définir un objectif »", "en-tête affiché", oui(entete), entete)) return resultats;
      await banc.releverTextes(client, "saisie d'un objectif", ".prompt-goal-header");
    }
    const question = "kua-scenario:conv-objectif OBJECTIF-DEMANDE Écris le fichier du banc.";
    if (!await partir(client, juger, question, "objectif")) return resultats;
    const premier = await filDit(client, "OBJECTIF-UN-BANC");
    if (!juger("le premier tour finit sans avoir atteint l'objectif", "« OBJECTIF-UN-BANC »", oui(premier), premier)) return resultats;
    // Le témoin attend le repos : rien ne doit repartir de lui-même.
    const tours = () => (textesRecus(requetes(espace, "OBJECTIF-DEMANDE").at(-1), "user").split(CONSIGNE_TOUR).length - 1);
    const second = modeAgent.temoin ? false
      : !!await attendreValeur(() => existsSync(join(espace.dossier, OBJECTIF.fichier)), DELAI_REPONSE_MS);
    if (!juger(LIGNES_TEMOIN["agent-objectif"][0], `${OBJECTIF.fichier} écrit au second tour`,
      existsSync(join(espace.dossier, OBJECTIF.fichier)) ? "écrit" : "pas de second tour", second)) return resultats;
    const fini = await filDit(client, "OBJECTIF-FIN-BANC");
    juger("l'agent déclare l'objectif atteint et répond", "« OBJECTIF-FIN-BANC », session au repos", oui(fini), fini);
    juger("le fichier du second tour porte son contenu (disque)", OBJECTIF.contenu, contenu(join(espace.dossier, OBJECTIF.fichier)) || "absent",
      contenu(join(espace.dossier, OBJECTIF.fichier)) === OBJECTIF.contenu);
    juger("le faux modèle a reçu deux tours, pas un de plus", "2 tours", `${tours()} tour(s)`, tours() === 2);
    const ouvre = !!await banc.pointer(client, `d.querySelector('.session-goal-action')`);
    const LU = `${DOC_AGENT}?.querySelector('.session-goal-menu-state')?.textContent.trim()`;
    const montre = ouvre && !!await attendreCondition(client, `${LU} === ${JSON.stringify(OBJECTIF.etat)}`, DELAI_FAIT_MS);
    juger("l'écran montre l'objectif terminé", OBJECTIF.etat, ouvre ? String(await client.evaluer(LU)) : "bouton « Objectif » introuvable", montre);
    await banc.releverTextes(client, "menu de l'objectif", ".session-goal-menu");
    await banc.imageDe(etat, contexte.options, "objectif");
    return resultats;
  }

  // Un clic sur « Autoriser une fois » si la carte paraît avant le résultat de l'outil.
  async function accorderSiDemande(client, juger, espace, marque) {
    const suite = () => requetes(espace, marque).some((r) => r.resultats_outils >= 1);
    const vu = await attendreValeur(async () => (await client.evaluer(CARTE_LA) ? "carte" : suite() ? "sans carte" : null), DELAI_REPONSE_MS);
    console.log(`accord demandé à l'agent : ${vu ?? "ni carte ni résultat"}`);
    if (vu !== "carte") return true;
    await banc.releverTextes(client, "carte d'accord", SELECTEUR_CARTE);
    const clique = await banc.cliquerBoutonCarte(client, 0);
    return juger("je clique « Autoriser une fois »", "Autoriser une fois", clique ?? "bouton introuvable", clique === "Autoriser une fois");
  }

  // --- La mémoire du projet, d'une conversation à l'autre --------------------------------------------------------------
  async function mesurerMemoire(workbench, contexte) {
    const { etat, espace, modeAgent } = contexte;
    const { pret, resultats, juger, client } = await ouvrir(contexte);
    if (!pret) return resultats;
    // La mémoire est éteinte d'origine (packages/kilo-memory/src/schema.ts) : je l'allume dans la zone de saisie.
    const allumee = () => fichiersMemoire(espace).some(([chemin, texte]) => chemin.endsWith("state.json") && /"enabled":\s*true/.test(texte));
    if (!await commander(client, juger, "/memory on")) return resultats;
    const on = !!await attendreValeur(allumee, DELAI_FAIT_MS);
    await banc.releverTextes(client, "mémoire allumée", "body");
    if (!juger("« /memory on » allume la mémoire du projet (disque)", "enabled: true", oui(on), on)) return resultats;

    const retenir = "kua-scenario:conv-memoire-retenir MEMOIRE-UN Retiens la convention du banc.";
    if (!await partir(client, juger, retenir)) return resultats;
    if (!await accorderSiDemande(client, juger, espace, "MEMOIRE-UN")) return resultats;
    if (!await reponseVue(client, juger, retenir, "MEMOIRE-RETENUE-BANC", "première conversation : réponse reçue")) return resultats;
    const ecrit = !!await attendreValeur(() => fichiersMemoire(espace).some(([, texte]) => texte.includes(FAIT_MEMOIRE)), DELAI_FAIT_MS);
    if (!juger("le fait est écrit dans la mémoire (disque)", FAIT_MEMOIRE, oui(ecrit), ecrit)) return resultats;

    const neuve = await banc.pointer(workbench, `d.querySelector('.part.auxiliarybar .action-label.codicon-add')`, { dansAgent: false });
    const vide = !!neuve && !!await attendreCondition(client, `!${FIL}?.textContent.includes('MEMOIRE-UN')`, DELAI_FAIT_MS);
    if (!juger("une seconde conversation s'ouvre, neuve", "fil vide", oui(vide), vide)) return resultats;
    // Témoin : j'éteins la mémoire avant de poser ma question.
    if (modeAgent.temoin) {
      if (!await commander(client, juger, "/memory off")) return resultats;
      if (!await attendreValeur(() => !allumee(), DELAI_FAIT_MS)) throw new banc.EchecDemarrage("pas pu vérifier : la mémoire ne s'éteint pas");
    }
    const lire = "kua-scenario:conv-memoire-lire MEMOIRE-DEUX Que sais-tu de ce projet ?";
    if (!await partir(client, juger, lire)) return resultats;
    await reponseVue(client, juger, lire, "MEMOIRE-LUE-BANC", "seconde conversation : réponse reçue");
    const recue = requetes(espace, "MEMOIRE-DEUX")[0];
    const { fait, neuve: sansReponse } = memoireRecue(recue);
    juger("la demande de la seconde conversation part sans aucune réponse passée", "aucune", sansReponse ? "aucune" : "une réponse, ou pas de demande", sansReponse);
    juger(LIGNES_TEMOIN["agent-memoire"][0], FAIT_MEMOIRE, fait ? FAIT_MEMOIRE : "absent", fait);
    await banc.imageDe(etat, contexte.options, "memoire");
    return resultats;
  }

  // --- L'agent programme son propre réveil ----------------------------------------------------------------------------
  async function mesurerReveil(_workbench, contexte) {
    const { etat, espace, modeAgent } = contexte;
    const { pret, resultats, juger, client } = await ouvrir(contexte);
    if (!pret) return resultats;
    // Témoin : ma demande ne mène à aucun réveil.
    const question = modeAgent.temoin ? "kua-scenario:conv-perso REVEIL-DEMANDE Ne programme rien."
      : "kua-scenario:conv-reveil REVEIL-DEMANDE Reprends dans un instant.";
    if (!await partir(client, juger, question)) return resultats;
    const marque = modeAgent.temoin ? "PERSO-BANC" : "REVEIL-POSE-BANC";
    if (!modeAgent.temoin && !await accorderSiDemande(client, juger, espace, "REVEIL-DEMANDE")) return resultats;
    if (!await reponseVue(client, juger, question, marque, "l'agent répond et rend la main")) return resultats;
    await banc.releverTextes(client, "réveil programmé", "body");
    await banc.imageDe(etat, contexte.options, "programme");
    const reveil = await attendreValeur(() => requetes(espace, "[scheduled wakeup]")[0], DELAI_REPONSE_MS);
    if (!juger(LIGNES_TEMOIN["agent-reveil"][0], "« [scheduled wakeup] … REVEIL-BANC »", reveil ? "reçue" : "jamais reçue",
      !!reveil && textesRecus(reveil, "user").includes("REVEIL-BANC"))) return resultats;
    const fini = await filDit(client, "REVEIL-FAIT-BANC");
    juger("la suite du réveil paraît dans le fil", "« REVEIL-FAIT-BANC », session au repos", oui(fini), fini);
    const ecrit = contenu(join(espace.dossier, REVEIL.fichier));
    juger("le travail du réveil est sur le disque", REVEIL.contenu, ecrit || "absent", ecrit === REVEIL.contenu);
    await banc.releverTextes(client, "après le réveil", SELECTEUR_FIL);
    await banc.imageDe(etat, contexte.options, "reveil");
    return resultats;
  }

  // --- La même tâche à deux modèles, dans le Gestionnaire d'agents -----------------------------------------------------
  async function mesurerDeuxIa(_workbench, contexte) {
    const { etat, espace, modeAgent, options } = contexte;
    const { pret, resultats, juger, client } = await ouvrir(contexte);
    if (!pret) return resultats;
    resultats.push(await banc.ouvrirGestionnaire(contexte));
    if (!resultats.every(Boolean)) return resultats;
    const [wb, panneau] = [etat.client, etat.clientAgent];
    const clic = async (nom, trouver) => {
      const fait = !!await attendreCondition(panneau, `!!(() => { const d = ${DOC_AGENT}; return d && (${trouver}); })()`, DELAI_FAIT_MS)
        && !!await banc.cliquerDansLePanneau(wb, panneau, trouver);
      return fait || juger(`clic sur ${nom}`, "cliqué", "introuvable", false);
    };
    // Cmd+N : « nouveau worktree » quand le Gestionnaire est le panneau actif (package.json).
    const touche = { key: "n", code: "KeyN", windowsVirtualKeyCode: 78, modifiers: 4 };
    for (const type of ["rawKeyDown", "keyUp"]) await wb.envoyer("Input.dispatchKeyEvent", { type, ...touche });
    if (!await clic("la zone de tâche du dialogue", `d.querySelector('.am-nv-dialog textarea')`)) return resultats;
    await banc.releverTextes(panneau, "dialogue de nouvelle copie", ".am-nv-dialog");
    // Témoin : deux versions du modèle proposé, au lieu de deux modèles comparés.
    if (modeAgent.temoin) {
      if (!await clic("« 2 » versions", `[...d.querySelectorAll('.am-nv-pill')].find((b) => b.textContent.trim() === '2')`)) return resultats;
    } else {
      if (!await clic("« Comparer les modèles »", `d.querySelector('.am-nv-pill-compare')`)) return resultats;
      if (!await clic("la liste des modèles", `d.querySelector('.am-nv-compare-section .am-selector-trigger')`)) return resultats;
      for (const { nom } of MODELES) {
        const case_ = `[...d.querySelectorAll('.am-mm-item')].find((e) => e.querySelector('.am-mm-item-name')?.textContent.trim() === ${JSON.stringify(nom)})?.querySelector('.am-mm-checkbox')`;
        if (!await clic(`la case « ${nom} »`, case_)) return resultats;
      }
      await banc.releverTextes(panneau, "choix des modèles", ".am-nv-compare-section");
      await banc.imageDe(etat, options, "modeles");
      // La liste se ferme avant de saisir la tâche.
      if (!await clic("le titre de la comparaison, qui ferme la liste", `d.querySelector('.am-nv-compare-section .am-nv-config-label')`)) return resultats;
    }
    if (!await clic("la zone de tâche", `d.querySelector('.am-nv-dialog textarea')`)) return resultats;
    const tache = "kua-scenario:conv-deux-ia DEUX-IA-DEMANDE Écris le fichier.";
    await panneau.envoyer("Input.insertText", { text: tache });
    if (!await clic("« Créer un worktree »", `[...d.querySelectorAll('.am-nv-submit')].find((b) => !b.disabled)`)) return resultats;

    const copies = () => Object.values(banc.etatDuGestionnaire(espace).worktrees ?? {}).map(({ path }) => resolve(espace.dossier, path));
    const ecrits = () => copies().map((d) => contenu(join(d, DEUX_IA.fichier))).filter(Boolean).sort();
    await attendreValeur(() => ecrits().length === 2, DELAI_REPONSE_MS);
    juger("deux copies de travail, chacune avec un résultat (disque)", "2 copies, 2 fichiers",
      `${copies().length} copie(s), ${ecrits().length} fichier(s)`, copies().length === 2 && ecrits().length === 2);
    const attendus = MODELES.map(({ id }) => DEUX_IA.marque + id).sort();
    const recus = [...new Set(requetes(espace, "DEUX-IA-DEMANDE").map((r) => r.modele))].sort();
    juger(LIGNES_TEMOIN["agent-deux-ia"][0], attendus.join(", "), `fichiers : ${ecrits().join(", ") || "aucun"} ; modèles reçus : ${recus.join(", ") || "aucun"}`,
      ecrits().join() === attendus.join() && recus.join() === MODELES.map(({ id }) => id).sort().join());
    const ailleurs = changes(espace).filter((l) => !l.includes(".kilo"));
    juger("le projet d'origine est intact (disque)", "rien de changé", ailleurs.join(" ; ") || "rien de changé",
      !ailleurs.length && !existsSync(join(espace.dossier, DEUX_IA.fichier)));
    const ONGLETS = `[...(${DOC_AGENT}?.querySelectorAll('.am-tab-list .am-tab-target') ?? [])].map((t) => t.textContent.trim())`;
    console.log(`onglets du gestionnaire : ${(await panneau.evaluer(ONGLETS)).join(" | ")}`);
    const vue = !!await attendreCondition(panneau, `!!${DOC_AGENT}?.querySelector(${JSON.stringify(SELECTEUR_FIL)})?.textContent.includes('DEUX-IA-BANC')`, DELAI_REPONSE_MS);
    juger("la réponse d'une copie paraît à l'écran", "« DEUX-IA-BANC »", oui(vue), vue);
    await banc.releverTextes(panneau, "deux copies", "body");
    await banc.imageDe(etat, options, "deux-ia");
    return resultats;
  }

  // --- Un crochet à moi, quand l'agent lance un outil -----------------------------------------------------------------
  async function mesurerCrochet(_workbench, contexte) {
    const { etat, espace } = contexte;
    const { pret, resultats, juger, client } = await ouvrir(contexte);
    if (!pret) return resultats;
    const temoin = join(espace.racine, CROCHET.temoin);
    const question = "kua-scenario:conv-crochet CROCHET-DEMANDE Lis le total.";
    if (!await partir(client, juger, question)) return resultats;
    await reponseVue(client, juger, question, "CROCHET-BANC");
    const recu = requetes(espace, "CROCHET-DEMANDE").map((r) => textesRecus(r, "tool")).join("\n");
    juger("l'outil a tourné : son résultat revient au faux modèle", "def total", recu.slice(0, 200) || "aucun résultat", recu.includes("def total"));
    juger(LIGNES_TEMOIN["agent-crochet"][0], `${CROCHET.temoin} : « read »`, contenu(temoin) || "absent", contenu(temoin).includes("read"));
    await banc.releverTextes(client, "après l'outil", "body");
    await banc.imageDe(etat, contexte.options, "crochet");
    return resultats;
  }

  // --- L'accord avant une tâche répétée --------------------------------------------------------------------------------
  async function mesurerTacheRepetee(_workbench, contexte) {
    const { etat, espace, modeAgent } = contexte;
    const { pret, resultats, juger, client } = await ouvrir(contexte);
    if (!pret) return resultats;
    if (!await partir(client, juger, "kua-scenario:conv-tache-poser TACHE-POSE Programme une tâche chaque jour.")) return resultats;
    const carte = !!await attendreCondition(client, CARTE_LA, DELAI_REPONSE_MS);
    if (!juger("une carte d'accord paraît pour la tâche répétée", "carte affichée", oui(carte), carte)) return resultats;
    const LA_CARTE = `${DOC_AGENT}?.querySelector(${JSON.stringify(SELECTEUR_CARTE)})`;
    // Toute espace, insécable comprise, vaut une espace.
    const TEXTE_CARTE = `(${LA_CARTE}?.textContent ?? '').replace(/\\s+/g, ' ')`;
    await attendreCondition(client, `${TEXTE_CARTE}.includes(${JSON.stringify(TACHE.texte)})`, DELAI_FAIT_MS);
    const lu = await client.evaluer(TEXTE_CARTE);
    juger("la carte dit ce qui sera programmé, sa durée et son horaire en mots", TACHE.phrase, lu, lu.includes(TACHE.phrase));
    const ou = lu.indexOf(TACHE.texte);
    juger("la carte montre le texte entier de la tâche, au-dessus", TACHE.texte, lu, ou >= 0 && ou < lu.indexOf("Programmer une tâche"));
    juger("la carte ne montre jamais « cron_create »", "absent", lu.includes("cron_create") ? "présent" : "absent", !lu.includes("cron_create"));
    const boutons = await client.evaluer(`[...(${LA_CARTE}?.querySelectorAll('[data-slot="permission-actions"] > *') ?? [])].map((b) => b.textContent.trim())`);
    const listes = await client.evaluer(`${LA_CARTE}?.querySelectorAll('[data-slot="permission-rules-section"], [data-slot="permission-rules-header"]').length`);
    juger("la carte n'offre ni bouton ni liste « toujours autoriser »", "Autoriser une fois | Refuser, aucune liste",
      `${boutons.join(" | ")}, ${listes} élément(s) de liste`, boutons.join("|") === "Autoriser une fois|Refuser" && listes === 0);
    await banc.releverTextes(client, "carte d'accord de la tâche répétée", SELECTEUR_CARTE);
    await banc.imageDe(etat, contexte.options, "carte");

    // Témoin : j'autorise au lieu de refuser.
    const [rang, bouton] = modeAgent.temoin ? [0, "Autoriser une fois"] : [1, "Refuser"];
    const clique = await banc.cliquerBoutonCarte(client, rang);
    if (clique !== bouton) throw new banc.EchecDemarrage(`pas pu vérifier : « ${bouton} » n'a pas pu être cliqué (${clique ?? "bouton introuvable"})`);
    const retiree = !!await attendreCondition(client, `!${CARTE_LA}`, DELAI_FAIT_MS) && !!await banc.auRepos(client);
    if (!juger(`je clique « ${bouton} » : la carte se retire, session au repos`, "oui", oui(retiree), retiree)) return resultats;
    if (modeAgent.temoin && !juger("l'agent répond après mon accord", "« TACHE-POSEE-BANC »", "voir le fil", await filDit(client, "TACHE-POSEE-BANC"))) return resultats;

    if (!await partir(client, juger, "kua-scenario:conv-tache-liste TACHE-LISTE Quelles tâches sont programmées ?", "seconde demande")) return resultats;
    const retour = await attendreValeur(() => retourDeListe(banc.lireJournalFaux(espace), "TACHE-LISTE"), DELAI_REPONSE_MS);
    if (!retour) throw new banc.EchecDemarrage("pas pu vérifier : le faux modèle n'a rien reçu en retour de « cron_list »");
    juger(LIGNES_TEMOIN["agent-tache-repetee"][0], TACHE.aucune, retour.slice(0, 200), retour.trim() === TACHE.aucune);
    const fini = await filDit(client, "TACHE-LUE-BANC");
    juger("la réponse à ma seconde demande paraît", "« TACHE-LUE-BANC », session au repos", oui(fini), fini);
    await banc.releverTextes(client, "après la liste des tâches", SELECTEUR_FIL);
    await banc.imageDe(etat, contexte.options, "liste");
    return resultats;
  }

  const SANS_ACCORD = { permission: { edit: "allow", bash: "allow" } };
  const projet = (espace) => poserProjet(espace, { [TOTAL.nom]: TOTAL.avant });
  for (const temoin of [false, true]) {
    const modes = {
      "agent-objectif": { mesure: mesurerObjectif, preparer: projet },
      "agent-memoire": { mesure: mesurerMemoire, preparer: projet },
      "agent-reveil": { mesure: mesurerReveil, preparer: projet },
      "agent-deux-ia": { mesure: mesurerDeuxIa, preparer: projet },
      "agent-crochet": { mesure: mesurerCrochet, preparer: (espace) => poserCrochet(espace, temoin) },
      "agent-tache-repetee": { mesure: mesurerTacheRepetee, preparer: projet },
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
