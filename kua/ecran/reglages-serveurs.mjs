// La page « Serveurs MCP » des Réglages de l'agent, jouée par le banc (mesurer-coque.mjs, qui passe ses outils en `banc`,
// avec ceux de reglages-agent.mjs en `pages`).
// agent-reglages-serveurs, en français, sur un profil et un projet jetables, en deux lancements :
//   « casse » : un fichier de réglages du projet au JSON cassé ; la page s'ouvre et montre les autres serveurs ;
//   « parcours » : le serveur de l'utilisateur (son kilo.jsonc) se modifie et s'enregistre là seulement, sa référence
//   {env:…} restée telle quelle ; celui de l'ancien .kilo/mcp.json du projet est en lecture seule, avec « Ouvrir le
//   fichier » ; éteint puis rallumé, il reste là et rien de sa définition n'est écrit chez l'utilisateur. Enfin, son
//   kilo.jsonc s'abîme pendant que Kua tourne : après « Recharger », l'avis le dit, le serveur modifié plus tôt reste là, et
//   le composeur montre toujours le même modèle.
// -temoin : le serveur « du projet » est défini chez l'utilisateur ; le même parcours doit sortir rouge.

import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join, relative, sep } from "node:path";

import { enAnglais, feuilles, lireJsonc } from "./reglages-agent.mjs";

export const MODE = "agent-reglages-serveurs";
export const MODE_TEMOIN = `${MODE}-temoin`;
export const PASSAGES = ["casse", "parcours"];

export const MIEN = "kua-banc-a-moi";
export const DU_PROJET = "kua-banc-du-projet";
export const MARQUE_PROJET = "--kua-banc-projet";
export const ANCIEN = "--kua-banc-ancien";
export const NOUVEAU = "--kua-banc-nouveau";
export const CLE = "KUA_BANC_REF";
export const REFERENCE = "{env:KUA_BANC_FACTICE}";
const ABSENTE = "kua-banc-commande-absente"; // son démarrage ne compte pas
const SCRIPT = "kua-banc-serveur.mjs";
export const UTILISATEUR = { mcp: { [MIEN]: { type: "local", command: [ABSENTE, ANCIEN], environment: { [CLE]: REFERENCE } } } };
// Le témoin : le même serveur « du projet », écrit chez l'utilisateur. Chemin relatif au dossier ouvert.
export const UTILISATEUR_TEMOIN = { mcp: { ...UTILISATEUR.mcp, [DU_PROJET]: { type: "local", command: [process.execPath, SCRIPT, MARQUE_PROJET] } } };

export const ANCIEN_FICHIER = join(".kilo", "mcp.json");
export const FICHIER_CASSE = join(".kilo", "kilo.jsonc");
export const TEXTE_CASSE = '{ "mcp": { "kua-banc-casse": { "type": "local",\n';

// Un serveur MCP inoffensif : il répond à l'ouverture et n'offre aucun outil.
export const SERVEUR_MINI = `// Serveur MCP du banc d'essai de Kua : aucun outil.
let reste = "";
process.stdin.on("data", (morceau) => {
  reste += morceau;
  for (let fin = reste.indexOf("\\n"); fin >= 0; fin = reste.indexOf("\\n")) {
    const ligne = reste.slice(0, fin);
    reste = reste.slice(fin + 1);
    let demande;
    try { demande = JSON.parse(ligne); } catch { continue; }
    if (demande.id === undefined) continue;
    const result = demande.method === "initialize"
      ? { protocolVersion: demande.params.protocolVersion, capabilities: { tools: {} }, serverInfo: { name: "kua-banc", version: "1" } }
      : demande.method === "tools/list" ? { tools: [] } : {};
    process.stdout.write(JSON.stringify({ jsonrpc: "2.0", id: demande.id, result }) + "\\n");
  }
});
`;

export function preparerProjet(espace, { casse = false, temoin = false } = {}) {
  const script = join(espace.dossier, SCRIPT);
  writeFileSync(script, SERVEUR_MINI);
  mkdirSync(join(espace.dossier, ".kilo"), { recursive: true });
  if (!temoin) {
    const serveurs = { mcpServers: { [DU_PROJET]: { command: process.execPath, args: [script, MARQUE_PROJET] } } };
    writeFileSync(join(espace.dossier, ANCIEN_FICHIER), `${JSON.stringify(serveurs, null, 2)}\n`);
  }
  if (casse) writeFileSync(join(espace.dossier, FICHIER_CASSE), TEXTE_CASSE);
}

// --- Les fichiers de réglages sur le disque ------------------------------------------------------------------------------

const FICHIER_DE_REGLAGES = /^(kilo|opencode|config|mcp|mcp_settings)\.jsonc?$/;
// Le projet, et les deux dossiers jetables où le moteur lit ceux de l'utilisateur.
const RACINES = ["essai", join("xdg", "config"), "home"];
const CHEZ_L_UTILISATEUR = [`xdg/config/`, "home/"];

/** Chemin (depuis l'espace jetable, avec des « / ») → contenu, pour chaque fichier de réglages présent. */
export function lireReglages(racine) {
  const lus = {};
  const parcourir = (dossier) => {
    for (const entree of readdirSync(dossier, { withFileTypes: true })) {
      if (entree.name === "node_modules" || entree.name === ".git") continue;
      const chemin = join(dossier, entree.name);
      if (entree.isDirectory()) parcourir(chemin);
      else if (FICHIER_DE_REGLAGES.test(entree.name)) lus[relative(racine, chemin).split(sep).join("/")] = readFileSync(chemin, "utf8");
    }
  };
  for (const dossier of RACINES.map((r) => join(racine, r))) if (existsSync(dossier)) parcourir(dossier);
  return lus;
}

const lu = (texte) => { try { return lireJsonc(texte ?? ""); } catch { return null; } };
const changes = (avant, apres) => [...new Set([...Object.keys(avant), ...Object.keys(apres)])].filter((c) => avant[c] !== apres[c]);
const chezLui = (chemin) => CHEZ_L_UTILISATEUR.some((debut) => chemin.startsWith(debut));
const verdict = (nom, attendu, obtenu, ok) => ({ nom, attendu, obtenu, ok });

// --- Les jugements -------------------------------------------------------------------------------------------------------

export function jugerListe(noms, attendus = [MIEN, DU_PROJET]) {
  return attendus.map((nom) => verdict(`la liste montre « ${nom} »`, "oui", noms.includes(nom) ? "oui" : "non", noms.includes(nom)));
}

/** `avant`, `apres` : lireReglages autour de l'enregistrement ; `fichier` : le chemin du kilo.jsonc de l'utilisateur. */
export function jugerEnregistrement(avant, apres, fichier) {
  const [a, b] = [avant, apres].map((r) => lu(r[fichier]));
  if (!a || !b) return [verdict("le fichier de l'utilisateur", "lisible", `${fichier} illisible`, false)];
  const commande = JSON.stringify(b.mcp?.[MIEN]?.command);
  const voulue = JSON.stringify([ABSENTE, NOUVEAU]);
  const reference = b.mcp?.[MIEN]?.environment?.[CLE];
  const [fa, fb] = [a, b].map(({ $schema: _schema, ...reste }) => new Map(feuilles(reste)));
  const bouges = [...new Set([...fa.keys(), ...fb.keys()])].filter((c) => fa.get(c) !== fb.get(c) && c !== `mcp.${MIEN}.command`);
  const ailleurs = changes(avant, apres).filter((c) => c !== fichier);
  return [
    verdict("l'argument changé est dans son fichier", voulue, commande ?? "absente", commande === voulue),
    verdict("la référence {env:…} est restée telle quelle", `« ${REFERENCE} »`, reference === undefined ? "absente" : `« ${reference} »`, reference === REFERENCE),
    verdict("rien d'autre n'a bougé dans son fichier", "rien", bouges.map((c) => `${c} : ${fa.get(c) ?? "absent"} → ${fb.get(c) ?? "absent"}`).join(" ; ") || "rien", bouges.length === 0),
    verdict("aucun autre fichier de réglages n'a changé", "aucun", ailleurs.join(", ") || "aucun", ailleurs.length === 0),
  ];
}

/** La page d'un serveur du projet : `vue` vient d'exprVue ; `retraitListe` : le bouton de retrait de sa ligne est inactif. */
export function jugerLectureSeule(vue, retraitListe) {
  if (!vue) return [verdict("page du serveur du projet", "ouverte", "introuvable", false)];
  const fichier = ANCIEN_FICHIER.split(sep).join("/");
  const phrase = !!vue.phrase && vue.phrase.startsWith(`Ce réglage est défini dans ${fichier} `);
  return [
    verdict("phrase claire avec le chemin depuis le projet", `« Ce réglage est défini dans ${fichier} »`, vue.phrase ? `« ${vue.phrase} »` : "aucune", phrase),
    verdict("le chemin complet au survol", `/…/${fichier}`, vue.survol || "aucun", !!vue.survol && vue.survol.startsWith("/") && vue.survol.endsWith(`/${fichier}`)),
    verdict("tous les champs sont grisés", "aucun champ actif", `${vue.actifs} actif(s) sur ${vue.champs}`, vue.champs > 0 && vue.actifs === 0),
    verdict("la définition du projet est montrée", MARQUE_PROJET, vue.valeurs.join(" | ") || "rien", vue.valeurs.some((v) => v.includes(MARQUE_PROJET))),
    verdict("pas de bouton de retrait sur sa page", "aucun", `${vue.retraits}`, vue.retraits === 0),
    verdict("pas de retrait depuis la liste", "bouton inactif", retraitListe === true ? "inactif" : retraitListe === false ? "actif" : "introuvable", retraitListe === true),
    verdict("bouton « Ouvrir le fichier »", "présent", vue.ouvrir ? "présent" : "absent", vue.ouvrir),
  ];
}

/** `ouvert` : l'onglet actif de l'éditeur et son texte (exprEditeur). */
export function jugerFichierOuvert(ouvert) {
  const nom = ouvert?.nom ?? "aucun onglet";
  const bon = nom === "mcp.json" && ouvert.texte.includes(MARQUE_PROJET) && ouvert.texte.includes(DU_PROJET);
  return [verdict("« Ouvrir le fichier » ouvre le fichier du projet", `mcp.json, avec ${DU_PROJET}`,
    bon ? `mcp.json, avec ${DU_PROJET}` : `${nom}${nom === "mcp.json" ? ", un autre contenu" : ""}`, bon)];
}

export function jugerBascule(moment, rangee, allume) {
  const mot = (v) => (v ? "allumé" : "éteint");
  return [
    verdict(`${moment} : le serveur du projet est toujours là`, "oui", rangee ? "oui" : "non", !!rangee),
    verdict(`${moment} : interrupteur`, mot(allume), rangee ? mot(rangee.allume) : "introuvable", rangee?.allume === allume),
  ];
}

/** Rien de la définition du serveur du projet chez l'utilisateur ; au plus son `enabled`. */
export function jugerRienChezLui(reglages) {
  const siens = Object.entries(reglages).filter(([chemin]) => chezLui(chemin));
  const fautes = siens.flatMap(([chemin, texte]) => {
    const contenu = lu(texte);
    if (!contenu) return [`${chemin} illisible`];
    const ecrit = contenu.mcp?.[DU_PROJET] ?? contenu.mcp?.servers?.[DU_PROJET] ?? {};
    const cles = Object.keys(ecrit).filter((c) => c !== "enabled");
    return cles.length || texte.includes(MARQUE_PROJET) || texte.includes(SCRIPT) ? [`${chemin} : ${cles.join(", ") || "sa commande"}`] : [];
  });
  return [verdict("rien de sa définition n'est chez l'utilisateur", "rien", siens.length === 0 ? "aucun fichier lu" : fautes.join(" ; ") || "rien",
    siens.length > 0 && fautes.length === 0)];
}

export function jugerInchange(avant, apres, chemin, nom) {
  const pareil = avant[chemin] !== undefined && avant[chemin] === apres[chemin];
  return [verdict(nom, "inchangé", pareil ? "inchangé" : apres[chemin] === undefined ? "absent" : "changé", pareil)];
}

/** Après « Enregistrer » : ce qui devait être écrit l'est, et l'écran a reçu la réponse. */
export function jugerEcriture(nom, ecrit, barrePartie) {
  return [
    verdict(nom, "oui", ecrit ? "oui" : "non", !!ecrit),
    verdict("barre d'enregistrement partie", "oui", barrePartie ? "oui" : "toujours là", !!barrePartie),
  ];
}

/** `avis` : les notifications à l'écran (exprAvis), quand un fichier de réglages du projet est cassé. */
export function jugerAvisCasse(avis) {
  const fichier = FICHIER_CASSE.split(sep).join("/");
  const lui = avis.find((un) => un.texte.includes(fichier) && un.texte.includes("Recharger"));
  const recopie = avis.some((un) => un.texte.includes("kua-banc-casse"));
  return [
    verdict("l'avis nomme le fichier et dit de recharger", `${fichier}, « Recharger »`, lui?.texte ?? (avis.map((un) => un.texte).join(" | ") || "aucun avis"), !!lui),
    verdict("bouton « Ouvrir le fichier » sur l'avis", "présent", lui?.boutons.join(", ") || "aucun", !!lui?.boutons.includes("Ouvrir le fichier")),
    verdict("l'avis ne recopie pas le fichier", "non", recopie ? "oui" : "non", !recopie),
  ];
}

/** Le même texte, sans sa dernière accolade : mal écrit, et tout le reste encore dedans. */
export const abimer = (texte) => texte.slice(0, texte.lastIndexOf("}"));

/** `avis` : les notifications à l'écran, après « Recharger » ; `fichier` : le kilo.jsonc de l'utilisateur, abîmé. */
export function jugerAvisAbime(avis, fichier) {
  const nom = fichier.split("/").slice(-2).join("/");
  const lui = avis.find((un) => [nom, "dernière version correcte", "ne s'appliquent pas"].every((mot) => un.texte.includes(mot)));
  const recopie = avis.some((un) => [MIEN, NOUVEAU, CLE].some((mot) => un.texte.includes(mot)));
  return [
    verdict("l'avis dit que la dernière version correcte sert", `${nom}, « dernière version correcte »`, lui?.texte ?? (avis.map((un) => un.texte).join(" | ") || "aucun avis"), !!lui),
    verdict("bouton « Ouvrir le fichier » sur cet avis", "présent", lui?.boutons.join(", ") || "aucun", !!lui?.boutons.includes("Ouvrir le fichier")),
    verdict("cet avis ne recopie pas le fichier", "non", recopie ? "oui" : "non", !recopie),
  ];
}

/** La page du serveur de l'utilisateur, relue quand son fichier est abîmé : l'argument enregistré plus tôt, et où corriger. */
export function jugerEnVigueur(vue, fichier) {
  const valeurs = vue?.valeurs ?? [];
  const nom = fichier.split("/").slice(-2).join("/");
  const mene = !!vue?.ouvrir && !!vue.phrase?.startsWith("Ce réglage est défini dans ") && vue.phrase.includes(nom);
  return [verdict("fichier abîmé : le dernier réglage enregistré reste en vigueur", NOUVEAU, valeurs.join(" | ") || "page introuvable ou vide", valeurs.includes(NOUVEAU)),
    verdict("la page du serveur nomme le fichier abîmé, et l'ouvre", `${nom}, avec « Ouvrir le fichier »`, vue?.phrase || "aucune phrase", mene)];
}

/** `avant`, `apres` : le modèle que montre le composeur (exprModele) autour de « Recharger » ; `annonces` : ceux du serveur. */
export function jugerModele(avant, apres, annonces) {
  const connu = annonces.includes(avant);
  return [verdict("le composeur montre le même modèle après « Recharger »", connu ? avant : `un modèle du serveur : ${annonces.join(", ")}`,
    connu ? (apres ?? "composeur illisible") : `avant « Recharger » : ${avant ?? "composeur illisible"}`, connu && apres === avant)];
}

// --- Les expressions jouées dans la page ---------------------------------------------------------------------------------

const RACINE = '[data-component="tabs"][data-variant="settings"]';
const debut = (doc, outils) => `${outils}
  const doc = ${doc}; const racine = doc && doc.querySelector(${JSON.stringify(RACINE)});
  const panneau = racine ? [...racine.querySelectorAll('[data-slot="tabs-content"]')].find(visible) : null;
  const net = (t) => (t ?? '').replace(/\\s+/g, ' ').trim();`;

// La ligne d'un serveur dans la liste : le premier bloc, autour de son nom, qui porte un bouton de retrait.
const rangee = (nom) => `(() => { const panneau = [...d.querySelectorAll('${RACINE} [data-slot="tabs-content"]')].find(visible);
  const titre = panneau && [...panneau.querySelectorAll('div')].find((e) => !e.children.length && e.textContent.trim() === ${JSON.stringify(nom)});
  let r = titre; while (r && r !== panneau && !r.querySelector('[data-icon="close"]')) r = r.parentElement;
  return r && r !== panneau ? r : null; })()`;

export const exprRangee = (doc, outils, nom) => `(() => { ${debut(doc, outils)}
  const d = doc; const r = d && ${rangee(nom)}; if (!r) return null;
  const interrupteur = r.querySelector('input[role="switch"]');
  const retrait = r.querySelector('[data-icon="close"]');
  return { allume: interrupteur ? !!interrupteur.checked : null, retraitInactif: retrait.disabled === true, texte: net(r.textContent) };
})()`;

export const exprVue = (doc, outils) => `(() => { ${debut(doc, outils)}
  if (!panneau || !panneau.querySelector('[data-icon="arrow-left"]')) return null;
  const carte = panneau.querySelector('[data-kua="serveur-lecture"]');
  const champs = [...panneau.querySelectorAll('input, textarea')].filter(visible);
  const actifs = champs.filter((c) => c.disabled !== true && !c.closest('fieldset[disabled]'));
  const phrase = carte && carte.querySelector('p');
  return { phrase: phrase ? net(phrase.textContent) : '', survol: phrase ? phrase.title : '', champs: champs.length, actifs: actifs.length,
    valeurs: champs.map((c) => c.value ?? '').filter(Boolean),
    retraits: [...panneau.querySelectorAll('[data-icon="close"]')].filter(visible).length,
    ouvrir: !!carte && [...carte.querySelectorAll('button')].some((b) => net(b.textContent) === 'Ouvrir le fichier'),
    texte: net(panneau.textContent) };
})()`;

// Le modèle que montre le composeur, dans la vue de l'agent.
export const exprModele = (doc, outils) => `(() => { ${outils}
  const lui = [...(${doc}?.querySelectorAll('.prompt-selector[data-part="model"] .model-selector-trigger-label') ?? [])].find(visible);
  return lui ? lui.textContent.trim() : null;
})()`;

// [DEBUG-r3ch] trace provisoire : ce que la page du composeur reçoit, sans valeur de réglage, clé ni adresse.
const exprTracer = (doc) => `(() => { const doc = ${doc}; const w = doc.defaultView; const depart = Date.now(); const t = w.__r3ch = [];
  const noter = (x) => t.push((Date.now() - depart) + ' ' + x);
  const suivis = /^(providers|config|agents|connection|extensionDataReady|workspace|session(Created|Loaded|s)|agentBehaviour|kua|error|ready|draft|variants|recents)/;
  w.addEventListener('message', ({ data: m }) => { if (!m || !suivis.test(m.type || '')) return;
    if (m.type === 'providersLoaded') noter('providersLoaded ' + JSON.stringify({ modeles: Object.fromEntries(Object.entries(m.providers || {}).map(([k, v]) => [k, Object.keys(v.models || {}).length])),
      connected: m.connected, ready: m.ready, loadFailed: m.loadFailed, defaut: m.defaultSelection, org: m.organizationId === undefined ? 'absent' : m.organizationId === null ? 'nul' : 'posé', panne: !!m.kuaPanne, echecs: (m.failures || []).length }));
    else if (/^config/.test(m.type)) noter(m.type + ' ' + JSON.stringify({ model: (m.config || {}).model ?? null, cles: Object.keys(m.config || {}).length }));
    else if (m.type === 'agentsLoaded') noter('agentsLoaded ' + JSON.stringify({ nombre: (m.agents || []).length, defaut: m.defaultAgent }));
    else noter(m.type + (m.state ? ' ' + m.state : ''));
  });
  const lire = () => [...doc.querySelectorAll('.prompt-selector[data-part="model"] .model-selector-trigger-label')].map((e) => e.textContent.trim()).join('|');
  let avant = null; const voir = () => { const n = lire(); if (n !== avant) { avant = n; noter('AFFICHE ' + n); } };
  voir(); new w.MutationObserver(voir).observe(doc.body, { subtree: true, childList: true, characterData: true }); return true; })()`;
const exprTraceLue = (doc) => `(() => { const t = ${doc}.defaultView.__r3ch; return t.splice(0).join(' ;; ') || 'rien'; })()`;

// L'onglet actif de l'éditeur et son texte, dans la page du workbench.
export const exprEditeur = (outils) => `(() => { ${outils}
  const groupe = document.querySelector('.editor-group-container.active');
  const onglet = groupe && groupe.querySelector('.tab.active');
  if (!onglet) return null;
  const lignes = [...groupe.querySelectorAll('.view-lines')].filter(visible).map((e) => e.textContent).join(' ');
  return { nom: onglet.getAttribute('data-resource-name') ?? '', texte: lignes.replace(/\\s+/g, ' ') };
})()`;

// Les notifications de la page du workbench : leur texte et leurs boutons.
export const exprAvis = `[...document.querySelectorAll('.notification-list-item')].map((n) => ({
  texte: (n.querySelector('.notification-list-item-message')?.textContent ?? '').replace(/\\s+/g, ' ').trim(),
  boutons: [...n.querySelectorAll('.monaco-button')].map((b) => b.textContent.trim()).filter(Boolean),
}))`;

/**
 * Lit les avis, à l'écran ou dans la cloche : l'éditeur y range un avis au bout de 12 s, et une machine lente arrive après.
 * Pour un avis paru dès l'ouverture seulement ; celui qu'un geste vient de provoquer doit être à l'écran.
 */
export function avisOuCloche(lire, ouvrirCloche, bon) {
  let ouverte = false;
  return async () => {
    const vus = await lire();
    if (bon(vus) || ouverte) return vus;
    ouverte = !!(await ouvrirCloche()); // une seule fois : un second clic la refermerait
    return lire();
  };
}
// La cloche de la barre du bas ; l'identifiant est celui de VS Code (notificationsStatus.ts).
const CLOCHE = `d.querySelector('[id="status.notifications"] a')`;

// --- Le parcours ---------------------------------------------------------------------------------------------------------

const DELAI_LISTE_MS = 30_000;
const DELAI_ETAT_MS = 30_000;
const DELAI_ECRIT_MS = 20_000;
const DELAI_OUVERT_MS = 15_000;
const PAS_MS = 500;
// Sous le délai de garde d'une étape (verifier-ecran.mjs, 6 min), deux lancements compris.
const DELAI_GLOBAL_MS = 330_000;

export function installerReglagesServeurs(banc) {
  const { ligne, attendre, pointer, OUTILS_PAGE, DOC_AGENT, pages } = banc;
  const juger = (lignes) => lignes.map((l) => ligne(l.nom, l.attendu, l.obtenu, l.ok));
  const image = (contexte, nom) => banc.imageDe(contexte.etat, contexte.options, nom);
  const rangeeDe = (client, nom) => client.evaluer(exprRangee(DOC_AGENT, OUTILS_PAGE, nom));
  const vueDe = (client) => client.evaluer(exprVue(DOC_AGENT, OUTILS_PAGE));

  // Un fait attendu : la dernière lecture est rendue, qu'elle convienne ou non.
  async function jusqua(lire, bon, delaiMs) {
    const fin = Date.now() + delaiMs;
    let vu = await lire();
    while (!bon(vu) && Date.now() < fin) {
      await attendre(PAS_MS);
      vu = await lire();
    }
    return vu;
  }

  async function regarder(contexte, client, nom) {
    const vu = await pages.lectureStable(client);
    if (vu?.deborde.length) console.log(`À lire (${nom}) : sort du panneau : ${vu.deborde.join(" | ")}`);
    if (vu?.coupes.length) console.log(`À lire (${nom}) : texte coupé : ${vu.coupes.join(" | ")}`);
    const anglais = enAnglais(vu?.textes ?? []);
    if (anglais.length) console.log(`À lire (${nom}) : en anglais : ${anglais.map((t) => `« ${t.slice(0, 140)} »`).join(" | ")}`);
    await image(contexte, nom);
  }

  // La liste des serveurs, d'où que l'on vienne : Réglages ramenés devant, page du comportement, sous-page MCP.
  async function allerALaListe(client) {
    if (!(await pages.allerA(client, "agentBehaviour"))) return false;
    if (await vueDe(client)) await pointer(client, `[...d.querySelectorAll('[data-icon="arrow-left"]')].find(visible)`);
    return !!(await pointer(client, `[...d.querySelectorAll('${RACINE} [data-slot="tabs-content"] button')].find((b) => visible(b) && b.textContent.trim() === 'Serveurs MCP')`));
  }

  async function nomsListes(client) {
    const lire = async () => (await Promise.all([MIEN, DU_PROJET].map(async (nom) => (await rangeeDe(client, nom)) && nom))).filter(Boolean);
    return jusqua(lire, (noms) => noms.length === 2, DELAI_LISTE_MS);
  }

  async function ouvrirServeur(client, nom) {
    const clique = await pointer(client, `(() => { const r = ${rangee(nom)}; return r && [...r.querySelectorAll('[data-icon="chevron-right"]')].at(-1); })()`);
    return clique ? jusqua(() => vueDe(client), (v) => !!v && v.texte.includes(nom), DELAI_ETAT_MS) : null;
  }

  async function enregistrer(client, nom, ecrit) {
    const clique = await pointer(client, pages.CLIC_ENREGISTRER);
    const bouton = ligne("bouton « Enregistrer »", "cliqué", clique ? "cliqué" : "introuvable", !!clique);
    if (!clique) return [bouton];
    const lu = await jusqua(async () => ecrit(), Boolean, DELAI_ECRIT_MS);
    // La barre d'enregistrement partie : l'écran a reçu la réponse.
    const partie = await jusqua(() => client.evaluer(`!${DOC_AGENT}?.querySelector('.settings-save-bar')`), Boolean, DELAI_ECRIT_MS);
    return [bouton, ...juger(jugerEcriture(nom, lu, partie))];
  }

  async function monServeur(contexte, client, fichier) {
    const { espace } = contexte;
    const vue = await ouvrirServeur(client, MIEN);
    const resultats = [ligne("serveur à moi : champs modifiables", "tous actifs, aucune phrase de lecture seule",
      !vue ? "page introuvable" : `${vue.actifs} actif(s) sur ${vue.champs}${vue.phrase ? `, « ${vue.phrase} »` : ""}`,
      !!vue && vue.champs > 0 && vue.actifs === vue.champs && !vue.phrase)];
    if (!vue) return resultats;
    const montre = /KUA_BANC_REF=\S*?(?=value|Retour|$|\s)/.exec(vue.texte)?.[0];
    console.log(`À lire (serveur à moi) : la page montre la variable ainsi : « ${montre ?? "absente"} »`);
    await regarder(contexte, client, "serveurs-mien-avant");
    const avant = lireReglages(espace.racine);
    const pret = await client.evaluer(`(() => { const d = ${DOC_AGENT}; const t = d && [...d.querySelectorAll('textarea')].find((e) => e.value === ${JSON.stringify(ANCIEN)});
      if (!t) return false; t.scrollIntoView({ block: 'center' }); t.focus(); t.select(); return true; })()`);
    if (pret) await client.envoyer("Input.insertText", { text: NOUVEAU });
    resultats.push(ligne("serveur à moi : argument changé à l'écran", NOUVEAU, pret ? NOUVEAU : "champ introuvable", pret));
    if (!pret) return resultats;
    await attendre(PAS_MS);
    resultats.push(...await enregistrer(client, "l'argument changé écrit dans son fichier", () => lireReglages(espace.racine)[fichier]?.includes(NOUVEAU)));
    await regarder(contexte, client, "serveurs-mien-apres");
    return [...resultats, ...juger(jugerEnregistrement(avant, lireReglages(espace.racine), fichier))];
  }

  async function lectureSeule(contexte, client) {
    const retrait = (await rangeeDe(client, DU_PROJET))?.retraitInactif ?? null;
    const vue = await ouvrirServeur(client, DU_PROJET);
    await regarder(contexte, client, "serveurs-projet-lecture");
    const resultats = juger(jugerLectureSeule(vue, retrait));
    if (!vue?.ouvrir) return resultats;
    const editeur = () => contexte.etat.client.evaluer(exprEditeur(OUTILS_PAGE));
    const avant = await editeur();
    resultats.push(ligne("témoin : le fichier du projet n'est pas déjà ouvert", "non", avant?.nom === "mcp.json" ? "oui" : "non", avant?.nom !== "mcp.json"));
    await pointer(client, `[...d.querySelectorAll('[data-kua="serveur-lecture"] button')].find((b) => b.textContent.trim() === 'Ouvrir le fichier')`);
    const ouvert = await jusqua(editeur, (e) => e?.nom === "mcp.json" && e.texte.includes(MARQUE_PROJET), DELAI_OUVERT_MS);
    await image(contexte, "serveurs-projet-ouvert");
    resultats.push(...juger(jugerFichierOuvert(ouvert)));
    // Le fichier est passé devant : la roue dentée ramène les Réglages.
    await pointer(contexte.etat.client, "d.querySelector('.part.auxiliarybar .action-label.codicon-settings-gear')", { dansAgent: false });
    await jusqua(editeur, (e) => e?.nom !== "mcp.json", DELAI_OUVERT_MS);
    return resultats;
  }

  async function eteindreRallumer(contexte, client) {
    const { espace } = contexte;
    const avant = lireReglages(espace.racine);
    const resultats = [];
    const etat = (allume) => jusqua(() => rangeeDe(client, DU_PROJET), (r) => r?.allume === allume, DELAI_ETAT_MS);
    const ecrit = (allume) => () => Object.entries(lireReglages(espace.racine)).some(([chemin, texte]) =>
      !chezLui(chemin) && lu(texte)?.mcp?.[DU_PROJET]?.enabled === allume);
    const depart = await etat(true);
    if (depart && !depart.allume) console.log(`À lire (serveur du projet) : sa ligne dit « ${depart.texte} »`);
    resultats.push(...juger(jugerBascule("au départ", depart, true)));
    await regarder(contexte, client, "serveurs-liste");
    if (!depart?.allume) return resultats;
    for (const [moment, allume, nom] of [["éteint", false, "serveurs-projet-eteint"], ["rallumé", true, "serveurs-projet-rallume"]]) {
      const clique = await pointer(client, `(() => { const r = ${rangee(DU_PROJET)}; return r && r.querySelector('[data-slot="switch-control"]'); })()`);
      resultats.push(ligne(`${moment} : interrupteur cliqué`, "oui", clique ? "oui" : "introuvable", !!clique));
      if (!clique) break;
      resultats.push(...await enregistrer(client, "« enabled » écrit dans le fichier du projet", ecrit(allume)));
      // Le moteur repart après l'enregistrement : la liste est relue, puis l'état attendu.
      await allerALaListe(client);
      const vu = await etat(allume);
      await regarder(contexte, client, nom);
      resultats.push(...juger(jugerBascule(moment, vu, allume)));
      const reglages = lireReglages(espace.racine);
      console.log(`${moment} : fichiers changés depuis le départ : ${changes(avant, reglages).map((c) => `${c} = ${reglages[c]?.replace(/\s+/g, " ")}`).join(" ; ") || "aucun"}`);
      resultats.push(...juger(jugerRienChezLui(reglages)));
    }
    return [...resultats, ...juger(jugerInchange(avant, lireReglages(espace.racine), `essai/${ANCIEN_FICHIER.split(sep).join("/")}`, "le mcp.json du projet"))];
  }

  // Kua tourne et a lu le fichier correct ; il s'abîme, comme après une retouche à la main.
  async function abimerLeMien(contexte, client, fichier) {
    const { espace } = contexte;
    const modele = () => contexte.etat.clientAgent.evaluer(exprModele(DOC_AGENT, OUTILS_PAGE));
    const modeleAvant = await modele();
    // [DEBUG-r3ch] trace provisoire, retirée avant la fin : types, heures et comptes seulement.
    const page = contexte.etat.clientAgent;
    const pause = (ms) => new Promise((r) => setTimeout(r, ms));
    const trace = [];
    const relever = async (nom) => trace.push(ligne(`[DEBUG-r3ch] ${nom}`, "trace", await page.evaluer(exprTraceLue(DOC_AGENT)), true));
    await page.evaluer(exprTracer(DOC_AGENT));
    const bouton = `[...d.querySelectorAll('button')].find((b) => visible(b) && b.textContent.trim() === 'Recharger')`;
    for (const tour of [1, 2]) {
      await pointer(client, bouton);
      await pause(15_000);
      await relever(`fichier sain, tour ${tour}`);
    }
    const texte = abimer(readFileSync(banc.configuration(espace), "utf8"));
    writeFileSync(banc.configuration(espace), texte);
    const clique = await pointer(client, `[...d.querySelectorAll('button')].find((b) => visible(b) && b.textContent.trim() === 'Recharger')`);
    const resultats = [ligne("fichier abîmé : « Recharger »", "cliqué", clique ? "cliqué" : "introuvable", !!clique)];
    if (!clique) return resultats;
    const avis = await jusqua(() => contexte.etat.client.evaluer(exprAvis), (vus) => jugerAvisAbime(vus, fichier)[0].ok, DELAI_ETAT_MS);
    resultats.push(...juger(jugerAvisAbime(avis, fichier)));
    await image(contexte, "serveurs-mien-abime");
    await allerALaListe(client);
    await nomsListes(client);
    resultats.push(...juger(jugerEnVigueur(await ouvrirServeur(client, MIEN), fichier)));
    // Lu en dernier : l'avis et les serveurs viennent du moteur redémarré.
    await relever("fichier abîmé");
    resultats.push(...trace);
    const modeleApres = await jusqua(modele, (nom) => nom === modeleAvant, DELAI_ETAT_MS);
    resultats.push(...juger(jugerModele(modeleAvant, modeleApres, banc.MODELES_ANNONCES)));
    return [...resultats, ...juger(jugerInchange({ [fichier]: texte }, lireReglages(espace.racine), fichier, "le fichier abîmé de l'utilisateur"))];
  }

  async function parcours(contexte, client) {
    const { espace, passage } = contexte;
    const resultats = [];
    const la = await allerALaListe(client);
    resultats.push(ligne("page « Serveurs MCP »", "ouverte", la ? "ouverte" : "introuvable", la));
    if (!la) return resultats;
    resultats.push(...juger(jugerListe(await nomsListes(client))));
    if (passage === "casse") {
      const casse = `essai/${FICHIER_CASSE.split(sep).join("/")}`;
      await regarder(contexte, client, "serveurs-fichier-casse");
      const paru = (vus) => vus.some((un) => un.texte.includes("Recharger"));
      const lire = avisOuCloche(() => contexte.etat.client.evaluer(exprAvis), () => pointer(contexte.etat.client, CLOCHE, { dansAgent: false }), paru);
      const avis = await jusqua(lire, paru, DELAI_OUVERT_MS);
      resultats.push(...juger(jugerAvisCasse(avis)));
      resultats.push(...juger(jugerInchange({ [casse]: TEXTE_CASSE }, lireReglages(espace.racine), casse, "le fichier cassé")));
      return resultats;
    }
    const fichier = relative(espace.racine, banc.configuration(espace)).split(sep).join("/");
    resultats.push(...await monServeur(contexte, client, fichier));
    await allerALaListe(client);
    await nomsListes(client);
    resultats.push(...await lectureSeule(contexte, client));
    await allerALaListe(client);
    await nomsListes(client);
    resultats.push(...await eteindreRallumer(contexte, client));
    return [...resultats, ...await abimerLeMien(contexte, client, fichier)];
  }

  const mesure = async (_workbench, contexte) => {
    const vue = await banc.ouvrirVueAgent(contexte);
    if (!vue.pret) return [vue.resultat];
    const client = await pages.ouvrirReglages(contexte);
    if (!client) return [vue.resultat, false];
    try {
      return [vue.resultat, ...await parcours(contexte, client)];
    } finally {
      client.fermer();
    }
  };

  const permission = { edit: "allow", bash: "allow" };
  // Un lancement après l'autre, un profil neuf chacun : le premier est celui du fichier cassé.
  let lancements = 0;
  banc.MODES.push(MODE, MODE_TEMOIN);
  banc.MODES_AGENT[MODE] = { delaiMs: DELAI_GLOBAL_MS, langue: "fr", passages: PASSAGES, moteur: { permission, reglages: UTILISATEUR },
    preparer: (espace) => preparerProjet(espace, { casse: lancements++ === 0 }) };
  banc.MODES_AGENT[MODE_TEMOIN] = { delaiMs: DELAI_GLOBAL_MS, langue: "fr", moteur: { permission, reglages: UTILISATEUR_TEMOIN },
    preparer: (espace) => preparerProjet(espace, { temoin: true }) };
  banc.MESURES[MODE] = mesure;
  banc.MESURES[MODE_TEMOIN] = mesure;
}
