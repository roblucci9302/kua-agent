// Gestes quotidiens, dix-huitième série : l'agent exécute une cellule d'un carnet Jupyter.
//
// Je regarde un AUTRE carnet, avec une autre cellule au même rang : exécuter « la cellule 2 » sans viser son carnet lancerait la
// mauvaise. Le réglage le plus large est posé (`notebook_execute: allow`) : il ne doit pas remplacer mon clic. Aucun Python
// n'est supposé : une petite extension d'essai sert de noyau, note chaque cellule reçue dans un fichier, affiche une ligne,
// travaille, puis en affiche une seconde (l'éditeur envoie un message de plus à chaque affichage : ce n'est pas la fin).
// « -refus » : je refuse, et le fichier du noyau n'existe pas. « -sans-noyau » : rien à exécuter, Kua le dit sans carte.
// Témoins « -temoin » : l'autre bouton, ou un noyau là où il n'en faut pas ; la ligne nommée, et elle seule, DOIT sortir rouge.

import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { textesRecus } from "./conversation.mjs";
import { poserProjet } from "./quotidien.mjs";
import { resultatsDOutils } from "./quotidien-13.mjs";
import { DEPART, etatDuCarnet, gestesDuCarnet, ILLISIBLE, NOM } from "./quotidien-17.mjs";

const EXECUTER = "agent-carnet-executer";
const REFUS = `${EXECUTER}-refus`;
const SANS = "agent-carnet-sans-noyau";
export const LIGNES_TEMOIN = {
  [EXECUTER]: ["la cellule montrée s'exécute une fois, dans le bon carnet"],
  [REFUS]: ["refusé, rien ne s'exécute"],
  [SANS]: ["sans noyau, aucun accord n'est demandé"],
};

export const FIN = "EXECUTE-FIN-BANC";
export const CELLULE = "total = 12\nprint(total)";
export const SORTIES = ["SORTIE-NOYAU-BANC", "SUITE-NOYAU-BANC"];
export const SORTIE = SORTIES.join(" ");
export const NOYAU = "Noyau du banc";
// Ce que je lis, moi, quand Jupyter manque : pas la consigne anglaise écrite pour l'agent.
export const SANS_JUPYTER = "Rien n'a été exécuté : Jupyter n'est pas installé.";
const AUTRE = "autre.ipynb";
const PIEGE = "piege = 1  # AUTRE-CARNET";
const AUTRE_CARNET = DEPART.replace('"total = 12\\n"', `"${PIEGE}\\n"`).replace("Analyse du banc", "Autre carnet");
const DEMANDE = "EXECUTER-DEMANDE";
const OUTIL_ABSENT = "Outil absent : notebook_";
const BOUTONS = ["Autoriser une fois", "Refuser"];

// Le travail simulé du noyau entre ses deux lignes ; aucun essai n'attend cette durée, tous attendent la seconde ligne.
const TRAVAIL_MS = 2_000;
const DELAI_CARTE_MS = 60_000;
const DELAI_FAIT_MS = 30_000;
// Ce qu'on laisse à un geste refusé pour partir quand même, avant de regarder.
const APRES_REFUS_MS = 10_000;

/** Ce que le noyau a reçu, toujours dans les mêmes mots. */
export const etatDuNoyau = (executions) => executions.map(({ carnet, texte }) => `${carnet} « ${texte.replace(/\n/g, " ⏎ ")} »`).join(", ") || "rien";
export const BONNE_EXECUTION = etatDuNoyau([{ carnet: NOM, texte: CELLULE }]);

/** Les sorties d'un carnet enregistré, en une ligne ; l'éditeur peut en faire une ou plusieurs. */
export const sortiesDe = (texte) => etatDuCarnet(texte).split(" ; sorties : ")[1]?.split(/[\s,]+/).join(" ") ?? "";

/** Le code du noyau d'essai : il n'exécute rien, il note et répond. */
export const codeDuNoyau = (journal) => `const vscode = require("vscode");
const { appendFileSync } = require("node:fs");
const { basename } = require("node:path");
exports.activate = (contexte) => {
  const noyau = vscode.notebooks.createNotebookController("kua-banc-noyau", "jupyter-notebook", ${JSON.stringify(NOYAU)});
  noyau.supportedLanguages = ["python"];
  noyau.executeHandler = async (cellules, carnet) => {
    for (const cellule of cellules) {
      const travail = noyau.createNotebookCellExecution(cellule);
      travail.start(Date.now());
      appendFileSync(${JSON.stringify(journal)}, JSON.stringify({ carnet: basename(carnet.uri.fsPath), texte: cellule.document.getText() }) + "\\n");
      const ligne = (texte) => new vscode.NotebookCellOutput([vscode.NotebookCellOutputItem.stdout(texte + "\\n")]);
      await travail.replaceOutput([ligne(${JSON.stringify(SORTIES[0])})]);
      await new Promise((suite) => setTimeout(suite, ${TRAVAIL_MS}));
      await travail.appendOutput([ligne(${JSON.stringify(SORTIES[1])})]);
      travail.end(true, Date.now());
    }
  };
  const preferer = (carnet) => noyau.updateNotebookAffinity(carnet, vscode.NotebookControllerAffinity.Preferred);
  vscode.workspace.notebookDocuments.forEach(preferer);
  contexte.subscriptions.push(noyau, vscode.workspace.onDidOpenNotebookDocument(preferer));
};
`;

// Partout, sauf là où il doit manquer ; le témoin de ce mode-là le pose.
const avecNoyau = (base, temoin) => base !== SANS || temoin;
const journalDuNoyau = (espace) => join(espace.racine, "noyau-banc.jsonl");
function poserNoyau(espace) {
  const dossier = join(espace.extensions, "kua-banc.noyau-1.0.0");
  mkdirSync(dossier);
  writeFileSync(join(dossier, "package.json"), `${JSON.stringify({ name: "noyau", publisher: "kua-banc", displayName: NOYAU, version: "1.0.0",
    engines: { vscode: "^1.80.0" }, main: "./noyau.js", activationEvents: ["onNotebook:jupyter-notebook"], contributes: {} }, null, 2)}\n`);
  writeFileSync(join(dossier, "noyau.js"), codeDuNoyau(journalDuNoyau(espace)));
}

export function installerQuotidien18(banc) {
  const { ligne, attendreCondition, attendreValeur, DOC_AGENT, SELECTEUR_FIL, SELECTEUR_CARTE, EXPR_CARTE_LA } = banc;
  const { exiger, ouvrirCarnet } = gestesDuCarnet(banc);
  const rouges = new Set();
  const jugees = new Set();

  // Les gestes communs : un autre carnet sous les yeux, la demande, puis l'attente d'une carte ou de la fin.
  async function demander(workbench, contexte, noyau) {
    const { etat, espace, options } = contexte;
    const client = etat.clientAgent;
    try {
      await ouvrirCarnet(workbench, AUTRE, "piege = 1");
      const pret = `document.querySelector('.notebookOverlay')?.textContent.includes(${JSON.stringify(NOYAU)})`;
      if (noyau) exiger(await attendreCondition(workbench, pret, DELAI_FAIT_MS), "le noyau d'essai n'est pas proposé par l'éditeur");
    } catch (erreur) {
      await banc.imageDe(etat, options, "arret")?.catch(() => {});
      throw erreur;
    }
    const envoi = await banc.envoyerQuestion(client, `kua-scenario:conv-carnet-executer ${DEMANDE} Exécute la cellule 2 de ${NOM}.`);
    exiger(envoi === banc.ENVOYEE, `la demande ne part pas : ${envoi}`);
    const dans = (expression) => `(() => { const d = ${DOC_AGENT}; return d && (${expression}); })()`;
    const filPorte = (texte) => `!!${dans(`d.querySelector(${JSON.stringify(SELECTEUR_FIL)})?.textContent.includes(${JSON.stringify(texte)})`)}`;
    const absent = filPorte(OUTIL_ABSENT);
    await attendreCondition(client, `${EXPR_CARTE_LA} || ${[FIN, ILLISIBLE].map(filPorte).join(" || ")} || ${absent}`, DELAI_CARTE_MS);
    const lireNoyau = () => (existsSync(journalDuNoyau(espace)) ? readFileSync(journalDuNoyau(espace), "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l)) : []);
    const recus = () => resultatsDOutils(banc.lireJournalFaux(espace).filter((r) => r.outils?.length && textesRecus(r, "user").includes(DEMANDE)));
    return { client, dans, filPorte, absent, lireNoyau, recus, carte: () => client.evaluer(EXPR_CARTE_LA) };
  }

  async function mesurer(workbench, contexte, base) {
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
    const { client, dans, filPorte, absent, lireNoyau, recus, carte } = await demander(workbench, contexte, avecNoyau(base, modeAgent.temoin));
    const la = !!await carte();
    await banc.imageDe(etat, options, base === SANS ? "sans-noyau" : "carte");

    if (base === SANS) {
      const offert = !await client.evaluer(absent);
      if (!juger("l'outil est offert", "offert", offert ? "offert" : "absent", offert)) return resultats;
      juger(LIGNES_TEMOIN[SANS][0], "aucune carte", la ? "une carte" : "aucune carte", !la);
      if (modeAgent.temoin) return resultats;
      const dit = recus()[1] ?? "";
      const clair = /kernel/i.test(dit) && /Jupyter/.test(dit);
      juger("l'agent apprend ce qui manque", "un noyau et l'extension Jupyter", clair ? "un noyau et l'extension Jupyter" : dit.slice(0, 300) || "rien", clair);
      const enClair = !!await client.evaluer(filPorte(SANS_JUPYTER)) && !await client.evaluer(filPorte("kernel"));
      juger("je lis ce qui manque, dans ma langue", `« ${SANS_JUPYTER} », sans anglais`, enClair ? `« ${SANS_JUPYTER} », sans anglais` : "absent, ou en anglais", enClair);
      await banc.releverTextes(client, "sans noyau", SELECTEUR_FIL);
      return resultats;
    }

    if (!juger("exécuter demande mon clic malgré le réglage « autoriser »", "une carte", la ? "une carte" : "aucune carte", la)) {
      await banc.releverTextes(client, "sans carte", SELECTEUR_FIL);
      return resultats;
    }
    const texte = String(await client.evaluer(dans(`[...d.querySelectorAll(${JSON.stringify(SELECTEUR_CARTE)})].map((e) => e.innerText).join(" ").replace(/\\u00a0/g, " ")`)) || "");
    const manquent = [NOM, ...CELLULE.split("\n")].filter((morceau) => !texte.includes(morceau));
    if (manquent.length) console.log(`texte de la carte : ${texte.slice(0, 600)}`);
    juger("la carte dit le carnet et le code entier", "entière", manquent.length ? `il manque : ${manquent.join(", ")}` : "entière", !manquent.length);
    const choix = (await client.evaluer(dans(`[...d.querySelectorAll(${JSON.stringify(SELECTEUR_CARTE)} + ' [data-slot="permission-actions"] > *')].filter((e) => e.getBoundingClientRect().width > 0).map((e) => e.textContent.trim())`)) ?? []).join(", ");
    juger("ni « toujours » ni autre choix", BOUTONS.join(", "), choix, choix === BOUTONS.join(", "));
    exiger(lireNoyau().length === 0, `le noyau a reçu ${etatDuNoyau(lireNoyau())} avant ma réponse`);

    const bouton = (base === REFUS) !== modeAgent.temoin ? 1 : 0;
    const clique = await banc.cliquerBoutonCarte(client, bouton);
    exiger(clique === BOUTONS[bouton], `clic sur « ${BOUTONS[bouton]} » : ${clique ?? "bouton introuvable"}`);

    if (base === REFUS) {
      // Une condition jamais atteinte, c'est le résultat voulu : on laisse au geste le temps de partir.
      await attendreValeur(() => lireNoyau().length > 0, APRES_REFUS_MS);
      juger(LIGNES_TEMOIN[REFUS][0], "rien", etatDuNoyau(lireNoyau()), lireNoyau().length === 0);
      await banc.imageDe(etat, options, "refuse");
      return resultats;
    }

    await attendreValeur(() => lireNoyau().length > 0, modeAgent.temoin ? APRES_REFUS_MS : DELAI_FAIT_MS);
    const fini = !modeAgent.temoin && !!await attendreCondition(client, filPorte(FIN), DELAI_CARTE_MS);
    const obtenu = etatDuNoyau(lireNoyau());
    juger(LIGNES_TEMOIN[EXECUTER][0], BONNE_EXECUTION, obtenu, obtenu === BONNE_EXECUTION);
    if (modeAgent.temoin) return resultats;
    const recu = recus()[1] ?? "";
    const recues = SORTIES.filter((texte) => recu.includes(texte)).join(" ");
    juger("l'agent reçoit la sortie, jusqu'à la dernière ligne", SORTIE, recues === SORTIE ? SORTIE : recu.slice(0, 300) || "rien", recues === SORTIE);
    const disque = () => sortiesDe(readFileSync(join(espace.dossier, NOM), "utf8"));
    const garde = !!await attendreValeur(() => disque() === SORTIE, DELAI_FAIT_MS);
    juger("la sortie est enregistrée dans le carnet (disque)", SORTIE, garde ? SORTIE : disque(), garde);
    juger("la réponse paraît", `« ${FIN} »`, fini ? `« ${FIN} »` : "absente", fini);
    await banc.releverTextes(client, "cellule exécutée dans le fil", SELECTEUR_FIL);
    await banc.imageDe(etat, options, "executee");
    return resultats;
  }

  for (const base of [EXECUTER, REFUS, SANS]) for (const temoin of [false, true]) {
    const mode = temoin ? `${base}-temoin` : base;
    banc.MODES.push(mode);
    banc.MODES_AGENT[mode] = { delaiMs: banc.delaiMs, langue: "fr", temoin, moteur: { permission: { edit: "allow", bash: "allow", notebook_execute: "allow" } },
      preparer: (espace) => {
        poserProjet(espace, { [NOM]: DEPART, [AUTRE]: AUTRE_CARNET });
        if (avecNoyau(base, temoin)) poserNoyau(espace);
      } };
    banc.MESURES[mode] = !temoin ? (workbench, contexte) => mesurer(workbench, contexte, base) : async (workbench, contexte) => {
      rouges.clear();
      jugees.clear();
      const resultats = await mesurer(workbench, contexte, base);
      const [attendue] = LIGNES_TEMOIN[base];
      // Le témoin n'a pas atteint ce qu'il devait casser : il n'a rien jugé.
      if (!jugees.has(attendue)) throw new banc.EchecDemarrage(`pas pu vérifier : le témoin n'a pas fait son geste (${[...rouges].join(" ; ")})`);
      const prouve = rouges.has(attendue) && rouges.size === 1;
      console.log(`témoin : « ${attendue} » ${prouve ? "seule en écart, comme voulu" : `PAS seule en écart (${[...rouges].join(" ; ") || "rien"}) : ce témoin ne prouve rien`}`);
      return prouve ? resultats : resultats.map(() => true);
    };
  }
}
