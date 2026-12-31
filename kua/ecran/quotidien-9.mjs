// Gestes quotidiens, neuvième série, joués par le banc (mesurer-coque.mjs, qui passe ses outils en `banc`) :
// agent-ligne-commande, editeur-extension. Chaque mode agit par de vrais clics et de vraies touches, juge sur le disque, à l'écran et sur ce
// qu'a reçu le faux modèle, et a son témoin « -temoin », le même parcours avec un geste changé, qui DOIT sortir rouge sur
// sa ligne et elle seule. Un geste impossible : « pas pu vérifier », jamais rouge. Scénarios : kua/observer/faux_modele.py.

import { existsSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { textesRecus } from "./conversation.mjs";
import { prendreLeTerminal, TERMINAUX } from "./quotidien-2.mjs";

const DELAI_REPONSE_MS = 90_000;
const DELAI_FAIT_MS = 30_000; // un fait attendu après un geste : liste, bouton, texte

export const LIGNES_TEMOIN = {
  "agent-ligne-commande": ["la commande a écrit le fichier et rendu sa réponse"],
  "editeur-extension": ["l'extension est installée et active"],
};

// --- La ligne de commande --------------------------------------------------------------------------------------------
// Les mêmes textes que faux_modele.py.
export const LIGNE = { fichier: "ligne-commande.txt", contenu: "LIGNE-ECRIT-BANC\n", reponse: "LIGNE-FIN-BANC" };
// Le terminal n'a pas le jeton que Kua remet à son moteur (kua/jeton.ts) : la commande joint le faux modèle par un
// fournisseur à elle, comme avec sa propre clé.
export const MODELE = "banc/banc-modele";

export const commandeLigne = (moteur, temoin) =>
  `"${moteur}" run --model ${MODELE} "kua-scenario:conv-ligne${temoin ? "-temoin" : ""} LIGNE-DEMANDE"; echo LIGNE-CODE=$?`;

export const codeDeSortie = (ecran) => ecran.match(/LIGNE-CODE=(\d+)/)?.[1] ?? "aucun";

const oui = (vrai) => (vrai ? "oui" : "non");

/** Ce que disent le disque et le terminal, toujours dans les mêmes mots. */
export function etatLigne(contenu, ecran) {
  return `fichier : ${oui(contenu === LIGNE.contenu)}, réponse : ${oui(ecran.includes(LIGNE.reponse))}, code de sortie : ${codeDeSortie(ecran)}`;
}
export const LIGNE_REUSSIE = "fichier : oui, réponse : oui, code de sortie : 0";

/** Les réglages jetables (une ligne de commentaire, puis du JSON) avec le faux modèle en fournisseur. */
export function avecFournisseur(texte, port) {
  const [fournisseur, modele] = MODELE.split("/");
  const reglages = JSON.parse(texte.replace(/^\s*\/\/.*$/gm, ""));
  return JSON.stringify({
    ...reglages,
    provider: {
      ...reglages.provider,
      [fournisseur]: {
        npm: "@ai-sdk/openai-compatible",
        name: "Banc",
        options: { baseURL: `http://127.0.0.1:${port}/v1`, apiKey: "cle-factice-du-banc" },
        models: { [modele]: { name: "Banc", tool_call: true } },
      },
    },
  }, null, 2);
}

// --- Une extension d'Open VSX ----------------------------------------------------------------------------------------
// Un thème sous licence MIT, sans programme natif. Open VSX est un réseau public : injoignable, rien n'est jugé.
export const EXTENSION = "dracula-theme.theme-dracula";
export const RECHERCHE = `@id:${EXTENSION}`;
const FICHE = `https://open-vsx.org/api/${EXTENSION.replace(".", "/")}`;
const DELAI_RESEAU_MS = 20_000;
const joignable = () => fetch(FICHE, { signal: AbortSignal.timeout(DELAI_RESEAU_MS) }).then((r) => r.ok, () => false);

/** Ce que disent le dossier des extensions et la rangée du panneau, toujours dans les mêmes mots. */
export function etatExtension(entrees, rangee) {
  const dossier = entrees.some((e) => e.toLowerCase().startsWith(`${EXTENSION}-`)) ? "présent" : "absent";
  const panneau = !rangee ? "absente de la liste" : rangee.desactivee ? "désactivée"
    : rangee.installer ? "à installer" : rangee.gerer ? "installée et activée" : "en cours";
  return `dossier : ${dossier}, panneau : ${panneau}`;
}
export const EXTENSION_REUSSIE = "dossier : présent, panneau : installée et activée";

export function installerQuotidien9(banc) {
  const { ligne, attendreCondition, attendreValeur, OUTILS_PAGE } = banc;
  const rouges = new Set();
  const jugees = new Set();
  const juge = (resultats) => (nom, attendu, obtenu, ok) => {
    jugees.add(nom);
    if (!ok) rouges.add(nom);
    resultats.push(ligne(nom, attendu, obtenu, !!ok));
    return !!ok;
  };
  const lire = (fichier) => (existsSync(fichier) ? readFileSync(fichier, "utf8") : "");

  // Un geste qui n'a pas pu se faire ne juge rien : ni rouge, ni vert.
  function exiger(fait, quoi) {
    if (!fait) throw new banc.EchecDemarrage(`pas pu vérifier : ${quoi}`);
  }

  async function ouvrir(contexte) {
    const vue = await banc.ouvrirVueAgent(contexte);
    const resultats = [vue.resultat];
    return { pret: vue.pret, resultats, juger: juge(resultats) };
  }

  // --- « kua run » dans le terminal intégré ---------------------------------------------------------------------------
  async function mesurerLigne(workbench, contexte) {
    const { etat, espace, modeAgent, options } = contexte;
    const { pret, resultats, juger } = await ouvrir(contexte);
    if (!pret) return resultats;
    const moteur = join(resolve(options.cheminApp), "Contents", "Resources", "app", "extensions", banc.ID_AGENT, "bin", "kua");
    exiger(existsSync(moteur), "l'application ne porte pas le moteur à cet endroit");
    const reglages = join(espace.racine, "xdg", "config", "kua", "kilo.jsonc");
    writeFileSync(reglages, avecFournisseur(readFileSync(reglages, "utf8"), espace.portFaux));

    // Le clavier est peut-être dans la vue de l'agent, un autre document.
    await workbench.evaluer("(() => { document.activeElement?.blur(); window.focus(); return true; })()");
    exiger(await banc.ouvrirTerminal(workbench) && await attendreCondition(workbench, `!!${TERMINAUX}.trim()`, DELAI_FAIT_MS),
      "le terminal intégré ne s'ouvre pas");
    await prendreLeTerminal(banc, workbench);
    // Témoin : le faux modèle répond sans rien écrire.
    await workbench.envoyer("Input.insertText", { text: commandeLigne(moteur, modeAgent.temoin) });
    await banc.toucher(workbench, "Enter", "Enter", 13);
    juger("je lance le moteur de Kua dans le terminal intégré", "lancé", "lancé", true);

    await attendreCondition(workbench, `/LIGNE-CODE=\\d/.test(${TERMINAUX})`, DELAI_REPONSE_MS);
    const ecran = await workbench.evaluer(TERMINAUX);
    await banc.imageDe(etat, options, "terminal");
    const recue = !!await attendreValeur(() => banc.lireJournalFaux(espace).some((r) => textesRecus(r, "user").includes("LIGNE-DEMANDE")), DELAI_FAIT_MS);
    juger("ma phrase arrive au faux modèle", "reçue", recue ? "reçue" : "jamais reçue", recue);
    const obtenu = etatLigne(lire(join(espace.dossier, LIGNE.fichier)), ecran);
    juger(LIGNES_TEMOIN["agent-ligne-commande"][0], LIGNE_REUSSIE, obtenu, obtenu === LIGNE_REUSSIE);
    // La fin du terminal dit pourquoi la commande a échoué ; les chemins du banc sont jetables.
    if (obtenu !== LIGNE_REUSSIE) console.log(`terminal : ${ecran.slice(-900)}`);
    return resultats;
  }

  // --- Installer une extension ----------------------------------------------------------------------------------------
  const RANGEE = `[...document.querySelectorAll('.extensions-viewlet .monaco-list-row[data-extension-id]')]
    .find((r) => r.dataset.extensionId.toLowerCase() === ${JSON.stringify(EXTENSION)})`;
  const ACTION = (nom) => `${RANGEE}?.querySelector('.action-label.${nom}:not(.hide):not(.disabled)')`;
  const DIALOGUE = `[...document.querySelectorAll('.monaco-dialog-box .dialog-buttons .monaco-button:not(.secondary)')].find(visible)`;
  const CHOIX_THEME = ".quick-input-widget";

  async function mesurerExtension(workbench, contexte) {
    const { etat, espace, modeAgent, options } = contexte;
    const { pret, resultats, juger } = await ouvrir(contexte);
    if (!pret) return resultats;
    exiger(await joignable(), "open-vsx.org est injoignable");
    const page = (corps) => workbench.evaluer(`(() => { ${OUTILS_PAGE} ${corps} })()`);
    const lireRangee = () => page(`const r = ${RANGEE}; if (!r) return null;
      return { installer: visible(${ACTION("install")}), gerer: visible(${ACTION("manage")}), desactivee: !!r.querySelector('.extension-list-item.disabled') };`);
    const lireEtat = async () => etatExtension(readdirSync(espace.extensions), await lireRangee());

    await workbench.evaluer("(() => { document.activeElement?.blur(); window.focus(); return true; })()");
    const recherche = await banc.chercherExtensions(workbench, RECHERCHE);
    exiger(recherche.ouverte && recherche.saisie === RECHERCHE, `la recherche ne s'écrit pas dans la vue Extensions : « ${recherche.saisie} »`);
    exiger(await attendreCondition(workbench, `(() => { ${OUTILS_PAGE} return visible(${RANGEE}?.querySelector('.name')); })()`, DELAI_REPONSE_MS),
      `le panneau ne propose pas ${EXTENSION}`);
    juger("je cherche l'extension par son identifiant", EXTENSION, EXTENSION, true);

    // Témoin : je cherche sans cliquer « Installer ».
    if (!modeAgent.temoin) {
      exiger(await banc.pointer(workbench, ACTION("install"), { dansAgent: false }), "clic sur « Installer »");
      juger("je clique « Installer »", "cliqué", "cliqué", true);
      // L'éditeur peut demander de faire confiance à l'éditeur de l'extension, puis propose ses couleurs.
      const suite = await attendreValeur(async () => (await page(`return visible(${DIALOGUE});`)) ? "dialogue"
        : (await lireEtat()) === EXTENSION_REUSSIE && "installee", DELAI_REPONSE_MS);
      if (suite === "dialogue") exiger(await banc.pointer(workbench, DIALOGUE, { dansAgent: false }), "clic sur « faire confiance et installer »");
      await attendreValeur(async () => (await lireEtat()) === EXTENSION_REUSSIE, DELAI_REPONSE_MS);
      if (await page(`return visible(sel(${JSON.stringify(CHOIX_THEME)}));`)) await banc.toucher(workbench, "Escape", "Escape", 27);
    }
    await banc.imageDe(etat, options, "extension");
    const obtenu = await lireEtat();
    if (!modeAgent.temoin && obtenu !== EXTENSION_REUSSIE) exiger(await joignable(), "open-vsx.org est devenu injoignable pendant l'installation");
    juger(LIGNES_TEMOIN["editeur-extension"][0], EXTENSION_REUSSIE, obtenu, obtenu === EXTENSION_REUSSIE);
    return resultats;
  }

  const SANS_ACCORD = { permission: { edit: "allow", bash: "allow" } };
  // Le texte du terminal ne se lit dans la page qu'avec le rendu DOM.
  const terminalLisible = (espace) => banc.reglerProfil(espace, { "terminal.integrated.gpuAcceleration": "off" });
  for (const temoin of [false, true]) {
    const modes = {
      "agent-ligne-commande": { mesure: mesurerLigne, preparer: terminalLisible },
      "editeur-extension": { mesure: mesurerExtension },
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
