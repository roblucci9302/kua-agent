// Gestes quotidiens, troisième série, joués par le banc (mesurer-coque.mjs, qui passe ses outils en `banc`) :
// agent-mentions, agent-ignorer, agent-mode-personnalise, agent-relire, agent-onglets. Chaque mode agit par de vrais clics et
// de vraies touches, juge sur ce qu'a reçu le faux modèle, sur le disque et à l'écran, et a son témoin « -temoin », le même
// parcours avec un geste changé ou un ingrédient ôté, qui DOIT sortir rouge. Les scénarios : kua/observer/faux_modele.py.

import { appendFileSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { exprBulle, exprReponse } from "./capacites-2.mjs";
import { itemMode, modeLu, PILULE_MODE, textesRecus, TITRES } from "./conversation.mjs";
import { poserProjet, TOTAL } from "./quotidien.mjs";
import { changes, TARIFS } from "./quotidien-2.mjs";

const DELAI_REPONSE_MS = 90_000;
const DELAI_FAIT_MS = 30_000; // un fait attendu après un geste : liste, onglet, bulle

// Les lignes qu'un témoin DOIT mettre en écart, toutes : sinon il sort vert, c'est-à-dire qu'il ne prouve rien.
export const LIGNES_TEMOIN = {
  "agent-mentions": ["la demande reçue porte les différences git"],
  "agent-ignorer": ["le contenu du fichier exclu n'arrive jamais au faux modèle"],
  "agent-mode-personnalise": ["les consignes du mode arrivent au faux modèle"],
  "agent-relire": ["le changement relu arrive au faux modèle"],
  "agent-onglets": ["ma phrase part dans la conversation choisie"],
};

export const DOSSIER = { nom: "module-banc", entree: "ENTREE-DOSSIER-BANC.py" };
const CHANGEMENT = "REMISE = 2  # CHANGEMENT-BANC";
// Les mêmes noms que faux_modele.py.
export const CACHE = { nom: "cache-banc.txt", code: "CACHE-CODE-3be7" };
export const VOISIN = { nom: "voisin-banc.txt", code: "VOISIN-CODE-90ac" };
export const MODE_PERSO = { fichier: "relecteur-banc", nom: "Relecteur Banc", consigne: "CONSIGNE-MODE-BANC-8e3a : réponds en une phrase." };

/** Un dépôt avec un dossier intact et un changement non validé ailleurs. */
export function poserMentions(espace) {
  mkdirSync(join(espace.dossier, DOSSIER.nom));
  writeFileSync(join(espace.dossier, DOSSIER.nom, DOSSIER.entree), "PRIX = 100\n");
  poserProjet(espace, { [TARIFS.nom]: TARIFS.contenu });
  appendFileSync(join(espace.dossier, TARIFS.nom), `${CHANGEMENT}\n`);
}

/** Deux fichiers, dont un exclu. Témoin : sans le fichier d'exclusion. */
export function poserIgnorer(espace, temoin) {
  if (!temoin) writeFileSync(join(espace.dossier, ".kilocodeignore"), `${CACHE.nom}\n`);
  poserProjet(espace, { [CACHE.nom]: `${CACHE.code}\n`, [VOISIN.nom]: `${VOISIN.code}\n` });
}

export function poserModePerso(espace) {
  const dossier = join(espace.dossier, ".kilo", "agent");
  mkdirSync(dossier, { recursive: true });
  writeFileSync(join(dossier, `${MODE_PERSO.fichier}.md`),
    `---\ndescription: Relit sans rien changer (banc).\nmode: primary\n---\n\n${MODE_PERSO.consigne}\n`);
}

/** Un changement non validé à relire. Témoin : rien n'est changé. */
export function poserRelire(espace, temoin) {
  poserProjet(espace, { [TARIFS.nom]: TARIFS.contenu });
  if (!temoin) appendFileSync(join(espace.dossier, TARIFS.nom), `${CHANGEMENT}\n`);
}

/** Le texte du bouton qui déplie la consigne d'une relecture, lu dans le document de l'agent. */
export const exprRepli = (docAgent) => `${docAgent}?.querySelector(".agent-manager-attribution-toggle")?.textContent ?? ""`;

export function installerQuotidien3(banc) {
  const { ligne, attendreCondition, ENVOYEE, DOC_AGENT, SELECTEUR_FIL, SELECTEUR_COMPOSEUR } = banc;
  const rouges = new Set();
  const juge = (resultats) => (nom, attendu, obtenu, ok) => {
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

  // Ce qui est tapé à la suite, au curseur ; `tout` remplace ce que le composeur portait.
  async function taper(client, texte, tout = false) {
    await client.evaluer(`(() => { const t = ${COMPOSEUR}; t.focus(); ${tout ? "t.select(); " : ""}return true; })()`);
    await client.envoyer("Input.insertText", { text: texte });
  }

  const entree = (client) => banc.toucher(client, "Enter", "Enter", 13);
  const vide = (client) => attendreCondition(client, `${SAISI} === ''`, DELAI_FAIT_MS);

  // --- « @ » un dossier, puis « @ » les différences git ----------------------------------------------------------------
  const choix = (type, texte) => `[...d.querySelectorAll('.file-mention-dropdown .file-mention-item[data-type="${type}"]')]
    .find((e) => e.textContent.includes(${JSON.stringify(texte)}))`;

  async function mesurerMentions(_workbench, contexte) {
    const { etat, espace, modeAgent } = contexte;
    const { pret, resultats, juger, client } = await ouvrir(contexte);
    if (!pret) return resultats;
    // `lu` : ce que l'entrée montre ; « Git changes » ne montre pas le mot posé dans la saisie.
    const citer = async (nom, type, texte, lu = texte) => {
      const offert = await attendreCondition(client, `!!(() => { const d = ${DOC_AGENT}; return d && ${choix(type, lu)}; })()`, DELAI_FAIT_MS);
      await banc.releverTextes(client, `liste @ (${type})`, ".file-mention-dropdown");
      const clic = !!offert && await banc.pointer(client, choix(type, lu));
      const pose = !!clic && await attendreCondition(client, `!${DOC_AGENT}?.querySelector('.file-mention-dropdown') && ${SAISI}.includes(${JSON.stringify(`@${texte}`)})`, DELAI_FAIT_MS);
      return juger(nom, `@${texte} dans la saisie`, await client.evaluer(SAISI), pose);
    };
    await taper(client, "kua-scenario:conv-mentions MENTIONS-DEMANDE Regarde @module-ba", true);
    if (!await citer("je choisis le dossier dans la liste « @ »", "folder", DOSSIER.nom)) return resultats;
    // Témoin : je ne cite pas les différences git.
    if (!modeAgent.temoin) {
      await taper(client, `${(await client.evaluer(SAISI)).endsWith(" ") ? "" : " "}et @git-ch`);
      if (!await citer("je choisis les différences git dans la liste « @ »", "git-changes", "git-changes", "")) return resultats;
    }
    await banc.imageDe(etat, contexte.options, "citations");
    await entree(client);
    const partie = await vide(client);
    if (!juger("Entrée envoie la demande", ENVOYEE, partie ? ENVOYEE : `composeur : « ${await client.evaluer(SAISI)} »`, partie)) return resultats;
    const fini = !!await attendreCondition(client, `!!${FIL}?.textContent.includes('MENTIONS-BANC')`, DELAI_REPONSE_MS) && !!await banc.auRepos(client);
    juger("la réponse paraît dans le fil", "« MENTIONS-BANC »", oui(fini), fini);
    const recu = textesRecus(requetes(espace, "MENTIONS-DEMANDE")[0], "user");
    const dossier = recu.includes(DOSSIER.entree);
    juger("la demande reçue porte le contenu du dossier", DOSSIER.entree, dossier ? "présent" : "absent", dossier);
    const git = recu.includes(`+${CHANGEMENT}`);
    juger(LIGNES_TEMOIN["agent-mentions"][0], `+${CHANGEMENT}`, git ? "présentes" : "absentes", git);
    await banc.imageDe(etat, contexte.options, "envoyee");
    return resultats;
  }

  // --- Un fichier exclu par .kilocodeignore ----------------------------------------------------------------------------
  async function mesurerIgnorer(_workbench, contexte) {
    const { etat, espace } = contexte;
    const { pret, resultats, juger, client } = await ouvrir(contexte);
    if (!pret) return resultats;
    await envoyer(client, juger, "kua-scenario:conv-ignorer IGNORER-DEMANDE Lis les deux fichiers.", "IGNORE-BANC");
    const journal = banc.lireJournalFaux(espace);
    const suite = requetes(espace, "IGNORER-DEMANDE");
    const lectures = suite.filter((r) => r.reponse === "read").length;
    juger("le faux modèle a tenté les deux lectures", "2 appels « read »", `${lectures} appel(s)`, lectures === 2);
    const voisin = suite.some((r) => textesRecus(r, "tool").includes(VOISIN.code));
    juger("le fichier voisin, lui, arrive au faux modèle", VOISIN.code, voisin ? "présent" : "absent", voisin);
    const fuite = journal.some((r) => JSON.stringify(r.corps ?? null).includes(CACHE.code));
    juger(LIGNES_TEMOIN["agent-ignorer"][0], "absent de toutes les requêtes", fuite ? "présent" : "absent de toutes les requêtes",
      suite.length > 0 && !fuite);
    const intact = readFileSync(join(espace.dossier, CACHE.nom), "utf8") === `${CACHE.code}\n`;
    juger("le fichier exclu est intact sur le disque", CACHE.code, intact ? CACHE.code : "changé", intact);
    await banc.releverTextes(client, "lecture refusée dans le fil", SELECTEUR_FIL);
    await banc.imageDe(etat, contexte.options, "ignore");
    return resultats;
  }

  // --- Un mode défini par le projet ------------------------------------------------------------------------------------
  async function mesurerModePerso(_workbench, contexte) {
    const { etat, espace, modeAgent } = contexte;
    const { pret, resultats, juger, client } = await ouvrir(contexte);
    if (!pret) return resultats;
    // Témoin : le mode du projet n'est pas choisi.
    if (!modeAgent.temoin) {
      const ouvre = await banc.pointer(client, `${PILULE_MODE}?.closest('button')`);
      if (!juger("clic sur le sélecteur de modes", "cliqué", ouvre ? "cliqué" : "bouton introuvable", ouvre)) return resultats;
      await banc.releverTextes(client, "menu des modes", ".mode-switcher-list");
      const choisi = await banc.pointer(client, itemMode(MODE_PERSO.nom));
      const pris = !!choisi && await attendreCondition(client, `${modeLu(DOC_AGENT)} === ${JSON.stringify(MODE_PERSO.nom)}`, DELAI_FAIT_MS);
      if (!juger("je choisis le mode du projet", MODE_PERSO.nom, String(await client.evaluer(modeLu(DOC_AGENT))), pris)) return resultats;
    }
    await envoyer(client, juger, "kua-scenario:conv-perso PERSO-DEMANDE Relis ce projet.", "PERSO-BANC");
    const recu = textesRecus(requetes(espace, "PERSO-DEMANDE")[0], "system").includes(MODE_PERSO.consigne);
    juger(LIGNES_TEMOIN["agent-mode-personnalise"][0], MODE_PERSO.consigne, recu ? "présentes" : "absentes", recu);
    await banc.imageDe(etat, contexte.options, "mode");
    return resultats;
  }

  // --- « /review » sur un changement non validé ------------------------------------------------------------------------
  const COMMANDE = `${DOC_AGENT}?.querySelector('.slash-command-item--active .slash-command-name')?.textContent.trim()`;

  async function mesurerRelire(_workbench, contexte) {
    const { etat, espace } = contexte;
    const { pret, resultats, juger, client } = await ouvrir(contexte);
    if (!pret) return resultats;
    const fichier = join(espace.dossier, TARIFS.nom);
    const [avant, liste] = [readFileSync(fichier, "utf8"), changes(espace).join(" ; ")];
    await taper(client, "/review", true);
    const offerte = await attendreCondition(client, `${COMMANDE} === '/review'`, DELAI_FAIT_MS);
    await banc.releverTextes(client, "liste /", ".slash-command-dropdown");
    if (!juger("la commande « /review » est proposée", "/review", String(await client.evaluer(COMMANDE)), offerte)) return resultats;
    await entree(client);
    const posee = await attendreCondition(client, `${SAISI} === '/review '`, DELAI_FAIT_MS);
    if (!juger("Entrée la pose dans la saisie", "« /review  »", `« ${await client.evaluer(SAISI)} »`, posee)) return resultats;
    await taper(client, "kua-scenario:conv-relire RELIRE-DEMANDE");
    await entree(client);
    const partie = await vide(client);
    if (!juger("Entrée envoie la demande", ENVOYEE, partie ? ENVOYEE : `composeur : « ${await client.evaluer(SAISI)} »`, partie)) return resultats;
    const fini = !!await attendreCondition(client, `!!${FIL}?.textContent.includes('RELECTURE-BANC')`, DELAI_REPONSE_MS) && !!await banc.auRepos(client);
    juger("la réponse paraît dans le fil", "« RELECTURE-BANC »", oui(fini), fini);
    const suite = requetes(espace, "RELIRE-DEMANDE");
    const consigne = textesRecus(suite[0], "user").includes("uncommitted");
    juger("la demande reçue porte la consigne de relecture", "« uncommitted »", consigne ? "présente" : "absente", consigne);
    const recu = suite.some((r) => textesRecus(r, "tool").includes(CHANGEMENT));
    juger(LIGNES_TEMOIN["agent-relire"][0], CHANGEMENT, recu ? "présent" : "absent", recu);
    const [apres, ensuite] = [readFileSync(fichier, "utf8"), changes(espace).join(" ; ")];
    juger("aucun fichier modifié", liste || "rien de changé", ensuite || "rien de changé", apres === avant && ensuite === liste);
    // Le bouton est dans le document de l'agent, pas dans celui de la vue ; on attend qu'il y soit.
    await attendreCondition(client, `!!(${exprRepli(DOC_AGENT)})`, DELAI_FAIT_MS);
    const repli = await client.evaluer(exprRepli(DOC_AGENT));
    juger("la consigne se déplie avec un bouton en français", "Voir la consigne", repli || "aucun bouton", repli === "Voir la consigne");
    await banc.releverTextes(client, "relecture dans le fil", SELECTEUR_FIL);
    await banc.imageDe(etat, contexte.options, "relecture");
    return resultats;
  }

  // --- Deux conversations en onglets ----------------------------------------------------------------------------------
  const ONGLETS = `[...(${DOC_AGENT}?.querySelectorAll('[data-component="session-tabs"] .am-tab') ?? [])]`;
  const LUS = `${ONGLETS}.map((t) => (t.querySelector('[aria-selected="true"]') ? '*' : '') + t.querySelector('.am-tab-label')?.textContent.trim())`;
  const onglet = (titre) => `[...d.querySelectorAll('[data-component="session-tabs"] .am-tab')]
    .find((t) => t.querySelector('.am-tab-label')?.textContent.trim() === ${JSON.stringify(titre)})?.querySelector('.am-tab-target')`;
  const montre = (present, absent) => `(() => { const t = ${FIL}?.textContent ?? ''; return t.includes('${present}') && !t.includes('${absent}'); })()`;

  async function mesurerOnglets(workbench, contexte) {
    const { etat, espace, modeAgent } = contexte;
    const { pret, resultats, juger, client } = await ouvrir(contexte);
    if (!pret) return resultats;
    if (!await envoyer(client, juger, "kua-scenario:conv-histoire-un HIST-UN girafe.", "PREMIERE-BANC", "première conversation : réponse reçue")) return resultats;
    const neuve = await banc.pointer(workbench, `d.querySelector('.part.auxiliarybar .action-label.codicon-add')`, { dansAgent: false });
    const nouvelle = !!neuve && await attendreCondition(client, `!${FIL}?.textContent.includes('HIST-UN')`, DELAI_FAIT_MS);
    if (!juger("une seconde conversation s'ouvre, vide", "fil vide", oui(nouvelle), nouvelle)) return resultats;
    if (!await envoyer(client, juger, "kua-scenario:conv-histoire-deux HIST-DEUX pingouin.", "SECONDE-BANC", "seconde conversation : réponse reçue")) return resultats;
    const deux = await attendreCondition(client, `(() => { const t = ${LUS}.map((x) => x.replace('*', '')); return ${JSON.stringify(TITRES)}.every((x) => t.includes(x)); })()`, DELAI_FAIT_MS);
    await banc.releverTextes(client, "onglets", '[data-component="session-tabs"]');
    if (!juger("les deux conversations sont en onglets", TITRES.join(", "), (await client.evaluer(LUS)).join(", ") || "aucun", deux)) return resultats;

    const passer = async (titre, present, absent) => {
      const clic = await banc.pointer(client, onglet(titre));
      const la = !!clic && await attendreCondition(client, montre(present, absent), DELAI_FAIT_MS);
      return juger(`clic sur l'onglet « ${titre} » : ses messages, pas les autres`, `${present}, sans ${absent}`,
        `onglets : ${(await client.evaluer(LUS)).join(", ")} ; ${la ? "comme voulu" : "autre contenu"}`, la);
    };
    if (!await passer(TITRES[0], "HIST-UN", "HIST-DEUX")) return resultats;
    await banc.imageDe(etat, contexte.options, "premiere");
    if (!await passer(TITRES[1], "HIST-DEUX", "HIST-UN")) return resultats;
    // Témoin : je ne reviens pas au premier onglet avant d'écrire.
    if (!modeAgent.temoin && !await passer(TITRES[0], "HIST-UN", "HIST-DEUX")) return resultats;

    await envoyer(client, juger, "kua-scenario:conv-onglet ONGLET-DEMANDE Encore.", "ONGLET-BANC", "ma troisième demande reçoit sa réponse");
    const recu = textesRecus(requetes(espace, "ONGLET-DEMANDE")[0], "user");
    const bonne = recu.includes("HIST-UN") && !recu.includes("HIST-DEUX");
    juger(LIGNES_TEMOIN["agent-onglets"][0], "HIST-UN, sans HIST-DEUX",
      `${recu.includes("HIST-UN") ? "HIST-UN" : "sans HIST-UN"}, ${recu.includes("HIST-DEUX") ? "HIST-DEUX" : "sans HIST-DEUX"}`, bonne);
    await banc.imageDe(etat, contexte.options, "envoyee");
    if (modeAgent.temoin) return resultats;
    if (!await passer(TITRES[1], "HIST-DEUX", "ONGLET-DEMANDE")) return resultats;
    await passer(TITRES[0], "ONGLET-DEMANDE", "HIST-DEUX");
    return resultats;
  }

  const SANS_ACCORD = { permission: { edit: "allow", bash: "allow" } };
  for (const temoin of [false, true]) {
    const modes = {
      "agent-mentions": { mesure: mesurerMentions, preparer: poserMentions },
      "agent-ignorer": { mesure: mesurerIgnorer, preparer: (espace) => poserIgnorer(espace, temoin) },
      "agent-mode-personnalise": { mesure: mesurerModePerso, preparer: (espace) => { poserProjet(espace, { [TOTAL.nom]: TOTAL.avant }); poserModePerso(espace); } },
      "agent-relire": { mesure: mesurerRelire, preparer: (espace) => poserRelire(espace, temoin) },
      "agent-onglets": { mesure: mesurerOnglets, preparer: () => {} },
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
