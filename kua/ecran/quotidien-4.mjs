// Gestes quotidiens, quatrième série, joués par le banc (mesurer-coque.mjs, qui passe ses outils en `banc`) :
// agent-envoi-immediat, agent-envoyer-maintenant, agent-regles-personnelles, agent-recherche-code, agent-mcp, agent-mode-debug. Chaque mode agit par de
// vrais clics et de vraies touches, juge sur ce qu'a reçu le faux modèle, sur le disque et à l'écran, et a son témoin
// « -temoin », le même parcours avec un geste changé ou un ingrédient ôté, qui DOIT sortir rouge sur sa ligne et elle seule.
// Les scénarios : kua/observer/faux_modele.py.

import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { exprBulle, exprReponse } from "./capacites-2.mjs";
import { itemMode, modeLu, PILULE_MODE, textesRecus } from "./conversation.mjs";
import { poserProjet, TOTAL } from "./quotidien.mjs";
import { changes } from "./quotidien-2.mjs";

const DELAI_REPONSE_MS = 90_000;
const DELAI_FAIT_MS = 30_000; // un fait attendu après un geste : requête, carte, bulle

export const LIGNES_TEMOIN = {
  "agent-envoi-immediat": ["mon second message arrive avant la fin du travail en cours"],
  "agent-envoyer-maintenant": ["mon message part avant la fin de la réponse retenue"],
  "agent-regles-personnelles": ["la demande reçue porte ma règle personnelle"],
  "agent-recherche-code": ["rien d'un dossier ignoré par git n'arrive au faux modèle"],
  "agent-mcp": ["la réponse du serveur revient au faux modèle"],
  "agent-mode-debug": ["les consignes du mode Debug arrivent au faux modèle"],
};

// Les mêmes textes et noms que faux_modele.py.
const FIN_TRAVAIL = "ENVOI-UN-FIN";
const FEU_VERT = "liberer-reponse"; // à côté du dossier d'essai : la première étape retenue finit quand il paraît
export const MOT_CHERCHE = "REMISEBANC";
export const OUTIL_MCP = "banc_code_secret";
export const COMMANDE_DEBUG = "sh verifie-banc.sh";
// La phrase de webview-ui/src/kua/textes.ts (« ui.approval.source.protection »).
export const RAISON_PROTECTION = "parce que la protection de Kua l'entoure";

export const REGLE_PROJET = "REGLE-PROJET-2f7a : les montants se disent en francs.";
export const REGLE_PERSO = "REGLE-PERSO-8c51 : toujours répondre en une phrase.";
export const TROUVE = { fichier: "source/calcul.py", ligne: 3, texte: `${MOT_CHERCHE} = 2` };
export const IGNORE = { dossier: "genere", fichier: "genere/copie.py", marque: "COPIE-IGNOREE" };
export const MCP = { serveur: "serveur-mcp-banc.cjs", appels: "mcp-appel.txt", mot: "MOT-BANC", reponse: "REPONSE-MCP-BANC-5d2f", autre: "autre réponse" };
export const VERIF = { script: "verifie-banc.sh", temoin: "verif-banc.txt", code: "VERIF-BANC-61b4" };
// Le début de packages/opencode/src/agent/prompt/debug.txt.
export const CONSIGNE_DEBUG = "You are an expert software debugger specializing in systematic problem diagnosis";

/** Mes règles, dans le dossier de réglages du moteur, et celle du projet. Témoin : les miennes dans l'ancien dossier « kilo ». */
export function poserReglesPersonnelles(espace, temoin) {
  const personnel = join(espace.racine, "xdg", "config", temoin ? "kilo" : "kua");
  mkdirSync(personnel, { recursive: true });
  writeFileSync(join(personnel, "AGENTS.md"), `${REGLE_PERSO}\n`);
  writeFileSync(join(espace.dossier, "AGENTS.md"), `${REGLE_PROJET}\n`);
}

/** Le même mot dans un fichier du projet et dans un dossier ignoré par git. Témoin : sans le fichier .gitignore. */
export function poserRecherche(espace, temoin) {
  for (const dossier of ["source", IGNORE.dossier]) mkdirSync(join(espace.dossier, dossier));
  writeFileSync(join(espace.dossier, IGNORE.fichier), `${MOT_CHERCHE} = 9  # ${IGNORE.marque}\n`);
  poserProjet(espace, { [TROUVE.fichier]: `# calcul du banc\n\n${TROUVE.texte}\n`, ...(temoin ? {} : { ".gitignore": `${IGNORE.dossier}/\n` }) });
}

// Un serveur MCP sans dépendance : une demande JSON-RPC par ligne sur l'entrée, une réponse par ligne sur la sortie.
const serveurMcp = (reponse) => `const fs = require("node:fs");
const path = require("node:path");
const rendre = (id, corps) => process.stdout.write(JSON.stringify({ jsonrpc: "2.0", id, ...corps }) + "\\n");
require("node:readline").createInterface({ input: process.stdin }).on("line", (ligne) => {
  if (!ligne.trim()) return;
  const { id, method, params } = JSON.parse(ligne);
  if (id === undefined) return;
  if (method === "initialize") return rendre(id, { result: { protocolVersion: params.protocolVersion, capabilities: { tools: {} }, serverInfo: { name: "banc", version: "1.0.0" } } });
  if (method === "ping") return rendre(id, { result: {} });
  if (method === "tools/list") return rendre(id, { result: { tools: [{ name: "code_secret", description: "Rend le code du banc.", inputSchema: { type: "object", properties: { mot: { type: "string" } }, required: ["mot"] } }] } });
  if (method === "tools/call") {
    fs.appendFileSync(path.join(__dirname, ${JSON.stringify(MCP.appels)}), JSON.stringify(params.arguments) + "\\n");
    return rendre(id, { result: { content: [{ type: "text", text: ${JSON.stringify(reponse)} }] } });
  }
  return rendre(id, { error: { code: -32601, message: "Method not found" } });
});
`;

/** Le serveur dans le projet, déclaré par ses réglages. Témoin : le serveur répond un autre texte. */
export function poserMcp(espace, temoin) {
  const reglages = { mcp: { banc: { type: "local", command: [process.execPath, join(espace.dossier, MCP.serveur)], enabled: true } } };
  poserProjet(espace, { [MCP.serveur]: serveurMcp(temoin ? MCP.autre : MCP.reponse), "kilo.json": `${JSON.stringify(reglages, null, 2)}\n` });
}

export function poserDebug(espace) {
  poserProjet(espace, { [TOTAL.nom]: TOTAL.avant, [VERIF.script]: `echo lancee > ${VERIF.temoin}\necho ${VERIF.code}\n` });
}

export function installerQuotidien4(banc) {
  const { ligne, attendreCondition, attendreValeur, ENVOYEE, DOC_AGENT, SELECTEUR_FIL, SELECTEUR_CARTE } = banc;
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
  const resultatsOutils = (espace, marque) => requetes(espace, marque).map((r) => textesRecus(r, "tool")).join("\n");

  async function ouvrir(contexte) {
    const vue = await banc.ouvrirVueAgent(contexte);
    const resultats = [vue.resultat];
    return { pret: vue.pret, resultats, juger: juge(resultats), client: contexte.etat.clientAgent };
  }

  async function partir(client, juger, question, nom = "demande") {
    const envoi = await banc.envoyerQuestion(client, question);
    return envoi === ENVOYEE || juger(`${nom} : envoi`, ENVOYEE, envoi, false);
  }

  const repondu = async (client, question, marque) => !!await attendreCondition(client, exprBulle(FIL, question), DELAI_FAIT_MS)
    && !!await attendreCondition(client, exprReponse(FIL, question, marque), DELAI_REPONSE_MS) && !!await banc.auRepos(client);

  async function reponseVue(client, juger, question, marque) {
    const vue = await repondu(client, question, marque);
    return juger("la réponse paraît dans le fil", `« ${marque} », session au repos`, oui(vue), vue);
  }

  // --- J'écris pendant un travail en plusieurs étapes ------------------------------------------------------------------
  // Kua n'offre aucun bouton « envoyer maintenant » : un message en attente part de lui-même à la fin de l'étape en cours.
  const UN = "ENVOI-DEMANDE-UN";
  const DEUX = "ENVOI-DEMANDE-DEUX";
  const BULLES_DEUX = `[...(d?.querySelectorAll('[data-component="user-message"]') ?? [])].filter((b) => b.textContent.includes('${DEUX}'))`;
  const EN_ATTENTE = `(() => { const d = ${DOC_AGENT}; const b = ${BULLES_DEUX};
    return { bulles: b.length, attente: b.some((e) => e.querySelector('[data-slot="user-message-queued-indicator"]')) }; })()`;

  async function mesurerEnvoi(_workbench, contexte) {
    const { etat, espace, modeAgent } = contexte;
    const { pret, resultats, juger, client } = await ouvrir(contexte);
    if (!pret) return resultats;
    const premiere = `kua-scenario:conv-envoi-un ${UN} Lis le total deux fois.`;
    const seconde = `kua-scenario:conv-envoi-deux ${DEUX} Plutôt ceci.`;
    if (!await partir(client, juger, premiere, "première demande")) return resultats;
    // Le faux modèle retient la fin de la première étape jusqu'au feu vert.
    const commence = !!await attendreValeur(() => requetes(espace, UN).length, DELAI_FAIT_MS);
    if (!juger("le premier travail commence", "une requête reçue", oui(commence), commence)) return resultats;
    const feuVert = () => writeFileSync(join(espace.racine, FEU_VERT), "");

    // Témoin : j'attends la fin du travail avant d'écrire.
    if (modeAgent.temoin) {
      feuVert();
      const fini = !!await attendreCondition(client, `!!${FIL}?.textContent.includes('${FIN_TRAVAIL}')`, DELAI_REPONSE_MS) && !!await banc.auRepos(client);
      if (!fini) throw new banc.EchecDemarrage("pas pu vérifier : le premier travail ne finit pas");
    }
    if (!await partir(client, juger, seconde, "second message")) return resultats;
    if (!modeAgent.temoin) {
      const garde = await attendreCondition(client, `(() => { const e = ${EN_ATTENTE}; return e.bulles === 1 && e.attente; })()`, DELAI_FAIT_MS);
      const lu = await client.evaluer(EN_ATTENTE);
      juger("mon second message est gardé, visible et en attente", "1 bulle en attente", `${lu.bulles} bulle(s), ${lu.attente ? "en attente" : "sans attente"}`, garde);
      await banc.releverTextes(client, "message en attente", SELECTEUR_FIL);
      await banc.imageDe(etat, contexte.options, "en-attente");
      feuVert();
    }
    await reponseVue(client, juger, seconde, "ENVOI-DEUX-BANC");
    const envois = requetes(espace, DEUX);
    const recu = envois[0];
    const fin = textesRecus(recu, "assistant").includes(FIN_TRAVAIL);
    juger("l'étape commencée n'est pas coupée : son résultat est dans la demande", "au moins 1 résultat d'outil",
      `${recu?.resultats_outils ?? 0} résultat(s)`, recu?.resultats_outils >= 1);
    juger(LIGNES_TEMOIN["agent-envoi-immediat"][0], "après la première étape, sans la suite",
      recu ? `${recu.resultats_outils} résultat(s) d'outil, fin du travail ${fin ? "déjà là" : "absente"}` : "jamais reçu",
      !!recu && recu.resultats_outils === 1 && !fin);
    juger("le faux modèle le reçoit une seule fois", "1 envoi", `${envois.length} envoi(s)`, envois.length === 1);
    const final = await client.evaluer(EN_ATTENTE);
    juger("le fil le montre une fois, plus en attente", "1 bulle", `${final.bulles} bulle(s)${final.attente ? ", en attente" : ""}`, final.bulles === 1 && !final.attente);
    await banc.imageDe(etat, contexte.options, "envoye");
    return resultats;
  }

  // --- « Envoyer maintenant » sur le message en attente ----------------------------------------------------------------
  const BOUTON_MAINTENANT = `${DOC_AGENT}?.querySelector('[data-slot="user-message-send-now"]')`;
  const AVIS_INTERROMPU = `(${DOC_AGENT}?.querySelectorAll('[data-component="user-message"][data-interrupted]').length ?? 0)`;

  async function mesurerEnvoyerMaintenant(_workbench, contexte) {
    const { etat, espace, modeAgent } = contexte;
    const { pret, resultats, juger, client } = await ouvrir(contexte);
    if (!pret) return resultats;
    const premiere = `kua-scenario:conv-envoi-un ${UN} Lis le total deux fois.`;
    const seconde = `kua-scenario:conv-envoi-deux ${DEUX} Plutôt ceci.`;
    if (!await partir(client, juger, premiere, "première demande")) return resultats;
    // Le faux modèle retient la première réponse jusqu'au feu vert, donné seulement après le jugement.
    const commence = !!await attendreValeur(() => requetes(espace, UN).length, DELAI_FAIT_MS);
    if (!juger("le premier travail commence", "une requête reçue", oui(commence), commence)) return resultats;
    if (!await partir(client, juger, seconde, "second message")) return resultats;
    const garde = await attendreCondition(client, `(() => { const e = ${EN_ATTENTE}; return e.bulles === 1 && e.attente; })()`, DELAI_FAIT_MS);
    if (!juger("mon second message est gardé, visible et en attente", "1 bulle en attente", oui(!!garde), !!garde)) return resultats;
    await banc.releverTextes(client, "message en attente", SELECTEUR_FIL);
    await banc.imageDe(etat, contexte.options, "en-attente");
    // Témoin : pas de clic.
    if (!modeAgent.temoin) {
      const clique = !!await banc.pointer(client, BOUTON_MAINTENANT);
      if (!juger("clic sur « Envoyer maintenant »", "cliqué", clique ? "cliqué" : "bouton introuvable", clique)) return resultats;
    }
    const parti = !!await attendreValeur(() => requetes(espace, DEUX).length, DELAI_FAIT_MS);
    juger(LIGNES_TEMOIN["agent-envoyer-maintenant"][0], "reçu, réponse encore retenue", parti ? "reçu" : "pas reçu", parti);
    writeFileSync(join(espace.racine, FEU_VERT), "");
    await reponseVue(client, juger, seconde, "ENVOI-DEUX-BANC");
    const envois = requetes(espace, DEUX);
    juger("le faux modèle le reçoit une seule fois", "1 envoi", `${envois.length} envoi(s)`, envois.length === 1);
    const final = await client.evaluer(EN_ATTENTE);
    juger("le fil le montre une fois, plus en attente", "1 bulle", `${final.bulles} bulle(s)${final.attente ? ", en attente" : ""}`, final.bulles === 1 && !final.attente);
    const avis = await client.evaluer(AVIS_INTERROMPU);
    juger("aucune demande n'est dite interrompue", "0", String(avis), avis === 0);
    await banc.imageDe(etat, contexte.options, "envoye");
    return resultats;
  }

  // --- Mes règles personnelles, écrites hors du projet -----------------------------------------------------------------
  async function mesurerReglesPerso(_workbench, contexte) {
    const { etat, espace } = contexte;
    const { pret, resultats, juger, client } = await ouvrir(contexte);
    if (!pret) return resultats;
    const question = "kua-scenario:conv-personnelles PERSO-REGLES-DEMANDE Que sais-tu de mes règles ?";
    if (!await partir(client, juger, question)) return resultats;
    await reponseVue(client, juger, question, "PERSONNELLES-BANC");
    const debut = textesRecus(requetes(espace, "PERSO-REGLES-DEMANDE")[0]);
    juger("la demande reçue porte la règle du projet", REGLE_PROJET, debut.includes(REGLE_PROJET) ? "présente" : "absente", debut.includes(REGLE_PROJET));
    juger(LIGNES_TEMOIN["agent-regles-personnelles"][0], REGLE_PERSO, debut.includes(REGLE_PERSO) ? "présente" : "absente", debut.includes(REGLE_PERSO));
    await banc.imageDe(etat, contexte.options, "regles");
    return resultats;
  }

  // --- L'agent cherche un mot dans le projet ---------------------------------------------------------------------------
  async function mesurerRecherche(_workbench, contexte) {
    const { etat, espace } = contexte;
    const { pret, resultats, juger, client } = await ouvrir(contexte);
    if (!pret) return resultats;
    const avant = changes(espace).join(" ; ");
    const question = `kua-scenario:conv-chercher CHERCHE-DEMANDE Où est ${MOT_CHERCHE} ?`;
    if (!await partir(client, juger, question)) return resultats;
    await reponseVue(client, juger, question, "CHERCHE-BANC");
    const recu = resultatsOutils(espace, "CHERCHE-DEMANDE");
    const bon = recu.includes(`${join(espace.dossier, TROUVE.fichier)}:`) && recu.includes(`Line ${TROUVE.ligne}: ${TROUVE.texte}`);
    juger("le résultat reçu porte le bon fichier et la bonne ligne", `${TROUVE.fichier}, « Line ${TROUVE.ligne}: ${TROUVE.texte} »`,
      recu.slice(0, 300) || "aucun résultat", bon);
    const fuite = recu.includes(IGNORE.marque) || recu.includes(join(espace.dossier, IGNORE.fichier));
    juger(LIGNES_TEMOIN["agent-recherche-code"][0], `ni ${IGNORE.fichier} ni son contenu`, fuite ? "présent" : "absent", !!recu && !fuite);
    const CARTE_OUTIL = `${FIL}?.querySelector('[data-component="tool-part-wrapper"][data-tool="grep"]')`;
    const carte = await attendreCondition(client, `!!${CARTE_OUTIL}?.textContent.includes('${MOT_CHERCHE}')`, DELAI_FAIT_MS);
    juger("la carte de l'outil paraît dans le fil", `une carte « grep » qui montre ${MOT_CHERCHE}`, oui(carte), carte);
    await banc.releverTextes(client, "carte de la recherche", '[data-component="tool-part-wrapper"][data-tool="grep"]');
    const ensuite = changes(espace).join(" ; ");
    juger("aucun fichier modifié", avant || "rien de changé", ensuite || "rien de changé", ensuite === avant);
    await banc.imageDe(etat, contexte.options, "recherche");
    return resultats;
  }

  // Un clic sur « Autoriser une fois », par le clic du banc qui vérifie que rien ne couvre le bouton.
  async function accorder(client, juger, etat, options) {
    await banc.releverTextes(client, "carte d'accord", SELECTEUR_CARTE);
    await banc.imageDe(etat, options, "accord");
    const clique = await banc.cliquerBoutonCarte(client, 0);
    return juger("je clique « Autoriser une fois »", "Autoriser une fois", clique ?? "bouton introuvable", clique === "Autoriser une fois");
  }

  // --- L'outil d'un serveur MCP écrit dans le projet -------------------------------------------------------------------
  async function mesurerMcp(_workbench, contexte) {
    const { etat, espace } = contexte;
    const { pret, resultats, juger, client } = await ouvrir(contexte);
    if (!pret) return resultats;
    const appels = join(espace.dossier, MCP.appels);
    const question = "kua-scenario:conv-mcp MCP-DEMANDE Demande le code au serveur.";
    if (!await partir(client, juger, question)) return resultats;
    const premiere = await attendreValeur(() => requetes(espace, "MCP-DEMANDE")[0], DELAI_REPONSE_MS);
    const propose = !!premiere?.outils.includes(OUTIL_MCP);
    juger("l'outil du serveur est proposé au modèle", OUTIL_MCP, propose ? "proposé" : (premiere?.outils.join(", ") ?? "aucune requête"), propose);
    if (!propose) return resultats;
    // L'accord n'est pas toujours demandé : la carte, ou le résultat déjà revenu.
    const suite = () => requetes(espace, "MCP-DEMANDE").some((r) => r.resultats_outils >= 1);
    const vu = await attendreValeur(async () => (await client.evaluer(CARTE_LA) ? "carte" : suite() ? "sans carte" : null), DELAI_REPONSE_MS);
    console.log(`accord de l'outil du serveur : ${vu ?? "ni carte ni résultat"}`);
    if (vu === "carte") {
      juger("le serveur n'est pas appelé avant mon accord", "aucun appel", existsSync(appels) ? "déjà appelé" : "aucun appel", !existsSync(appels));
      if (!await accorder(client, juger, etat, contexte.options)) return resultats;
    }
    await reponseVue(client, juger, question, "MCP-BANC");
    const ecrit = existsSync(appels) ? readFileSync(appels, "utf8") : "";
    juger("le serveur a reçu l'appel (disque)", MCP.mot, ecrit.trim() || "aucun appel", ecrit.includes(MCP.mot));
    const recu = resultatsOutils(espace, "MCP-DEMANDE");
    juger(LIGNES_TEMOIN["agent-mcp"][0], MCP.reponse, recu.slice(0, 200) || "aucun résultat", recu.includes(MCP.reponse));
    await banc.imageDe(etat, contexte.options, "mcp");
    return resultats;
  }

  // --- Le mode « Debug » -----------------------------------------------------------------------------------------------
  async function mesurerDebug(_workbench, contexte) {
    const { etat, espace, modeAgent } = contexte;
    const { pret, resultats, juger, client } = await ouvrir(contexte);
    if (!pret) return resultats;
    // Témoin : le mode « Debug » n'est pas choisi.
    if (!modeAgent.temoin) {
      const ouvre = await banc.pointer(client, `${PILULE_MODE}?.closest('button')`);
      if (!juger("clic sur le sélecteur de modes", "cliqué", ouvre ? "cliqué" : "bouton introuvable", ouvre)) return resultats;
      await banc.releverTextes(client, "menu des modes", ".mode-switcher-list");
      const choisi = await banc.pointer(client, itemMode("Debug"));
      const pris = !!choisi && await attendreCondition(client, `${modeLu(DOC_AGENT)} === 'Debug'`, DELAI_FAIT_MS);
      if (!juger("je choisis le mode « Debug »", "Debug", String(await client.evaluer(modeLu(DOC_AGENT))), pris)) return resultats;
    }
    const temoin = join(espace.dossier, VERIF.temoin);
    const question = "kua-scenario:conv-debug DEBUG-DEMANDE Vérifie le total.";
    if (!await partir(client, juger, question)) return resultats;
    // Debug garde la règle d'origine du moteur (« demander ») : dans le bac fermé, une commande ordinaire part sans carte
    // et le fil dit pourquoi (M12c-c, KUA.md). La carte sur une règle écrite est jugée par agent-accord et agent-refus.
    const suite = () => requetes(espace, "DEBUG-DEMANDE").some((r) => r.resultats_outils >= 1);
    const vu = await attendreValeur(async () => (await client.evaluer(CARTE_LA) ? "carte" : suite() ? "sans carte" : null), DELAI_REPONSE_MS);
    const consigne = textesRecus(requetes(espace, "DEBUG-DEMANDE")[0], "system").includes(CONSIGNE_DEBUG);
    juger(LIGNES_TEMOIN["agent-mode-debug"][0], CONSIGNE_DEBUG, consigne ? "présentes" : "absentes", consigne);
    if (!juger("la commande part sans me demander", "aucune carte, résultat rendu",
      vu === "carte" ? "carte d'accord" : vu ? "aucune carte, résultat rendu" : "ni carte ni résultat", vu === "sans carte")) return resultats;
    await reponseVue(client, juger, question, "DEBUG-BANC");
    const dit = !!await attendreCondition(client, `!!${FIL}?.textContent.includes(${JSON.stringify(RAISON_PROTECTION)})`, DELAI_FAIT_MS);
    juger("le fil dit pourquoi elle est partie sans demander", RAISON_PROTECTION, dit ? RAISON_PROTECTION : "raison absente", dit);
    juger("la commande a tourné (disque)", VERIF.temoin, existsSync(temoin) ? "créé" : "absent", existsSync(temoin));
    const recu = resultatsOutils(espace, "DEBUG-DEMANDE");
    juger("son résultat revient au faux modèle", VERIF.code, recu.slice(0, 200) || "aucun résultat", recu.includes(VERIF.code));
    await banc.imageDe(etat, contexte.options, "debug");
    return resultats;
  }

  const SANS_ACCORD = { permission: { edit: "allow", bash: "allow" } };
  for (const temoin of [false, true]) {
    const modes = {
      "agent-envoi-immediat": { mesure: mesurerEnvoi, preparer: (espace) => poserProjet(espace, { [TOTAL.nom]: TOTAL.avant }) },
      "agent-envoyer-maintenant": { mesure: mesurerEnvoyerMaintenant, preparer: (espace) => poserProjet(espace, { [TOTAL.nom]: TOTAL.avant }) },
      "agent-regles-personnelles": { mesure: mesurerReglesPerso, preparer: (espace) => poserReglesPersonnelles(espace, temoin) },
      "agent-recherche-code": { mesure: mesurerRecherche, preparer: (espace) => poserRecherche(espace, temoin) },
      "agent-mcp": { mesure: mesurerMcp, preparer: (espace) => poserMcp(espace, temoin) },
      // Les commandes gardent la règle d'origine du moteur : aucune règle « bash » écrite ici.
      "agent-mode-debug": { mesure: mesurerDebug, preparer: poserDebug, moteur: { permission: { edit: "allow" } } },
    };
    for (const [nom, { mesure, preparer, moteur = SANS_ACCORD }] of Object.entries(modes)) {
      const mode = temoin ? `${nom}-temoin` : nom;
      banc.MODES.push(mode);
      banc.MODES_AGENT[mode] = { delaiMs: banc.delaiMs, langue: "fr", temoin, preparer, moteur };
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
