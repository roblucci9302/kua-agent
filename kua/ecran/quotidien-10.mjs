// Gestes quotidiens, dixième série, joués par le banc (mesurer-coque.mjs, qui passe ses outils en `banc`) :
// agent-reprise-raccourcis-extensions, agent-demande-de-fusion. Chaque mode agit par de vrais clics et de vraies touches,
// juge sur le disque, à l'écran et sur ce qu'a reçu le faux `gh`, et a son témoin « -temoin », le même parcours avec une
// chose changée, qui DOIT sortir rouge sur sa ligne et elle seule. Un geste impossible : « pas pu vérifier », jamais rouge.

import { execFileSync } from "node:child_process";
import { chmodSync, existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { delimiter, join } from "node:path";
import { fileURLToPath } from "node:url";
import { DEMANDE } from "./faux-gh.mjs";
import { COPIE, CONFLIT, poserConflit } from "./quotidien-8.mjs";
import { EXTENSION, joignable } from "./quotidien-9.mjs";

export { DEMANDE };

const DELAI_REPONSE_MS = 90_000;
const DELAI_FAIT_MS = 30_000; // un fait attendu après un geste : liste, bouton, texte

export const LIGNES_TEMOIN = {
  "agent-reprise-raccourcis-extensions": ["mon raccourci et mon extension sont dans Kua"],
  "agent-demande-de-fusion": ["le geste arrive chez GitHub, et l'écran montre le nouvel état"],
};

// --- Reprendre un raccourci et une extension -------------------------------------------------------------------------
// Une touche que ni l'éditeur ni Kua n'emploient, vers un effet qui se voit : la palette de commandes.
export const RACCOURCI = { key: "ctrl+alt+cmd+9", command: "workbench.action.showCommands" };
const TOUCHE = { key: "9", code: "Digit9", windowsVirtualKeyCode: 57, modifiers: 7 }; // Alt, Ctrl et Cmd
export const SOURCES = { "keybindings.json": `${JSON.stringify([RACCOURCI], null, 2)}\n` };
const [EDITEUR, NOM] = EXTENSION.split(".");
export const MANIFESTE = { publisher: EDITEUR, name: NOM, version: "2.25.1", engines: { vscode: "^1.0.0" } };
export const DOSSIER_EXTENSION = `${EXTENSION}-${MANIFESTE.version}`;
const FINI = "Reprise terminée.";

export function attenduReprise(temoin) {
  const extensions = temoin ? 0 : 1;
  return {
    parties: ["Raccourcis : 1", ...(temoin ? [] : ["Extensions : 1"])],
    message: `${FINI} Réglages : 0, raccourcis : 1, extraits : 0, extensions : ${extensions}. Laissés : 0.`,
  };
}

/** Ce que disent le fichier des raccourcis de Kua et son dossier d'extensions, toujours dans les mêmes mots. */
export function etatReprise(raccourcis, entrees) {
  const ecrit = !!raccourcis?.includes(RACCOURCI.key) && raccourcis.includes(RACCOURCI.command);
  const la = entrees.some((e) => e.toLowerCase().startsWith(`${EXTENSION}-`));
  return `raccourci : ${ecrit ? "écrit" : "absent"}, extension : ${la ? "présente" : "absente"}`;
}
export const REPRISE_REUSSIE = "raccourci : écrit, extension : présente";

// --- La demande de fusion, chez un faux GitHub -----------------------------------------------------------------------
const FAUX_GH = fileURLToPath(new URL("./faux-gh.mjs", import.meta.url));
const citer = (chemin) => `'${chemin.replaceAll("'", "'\\''")}'`;

const lireLignes = (fichier) =>
  existsSync(fichier) ? readFileSync(fichier, "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l)) : [];

/** Le faux `gh` et tout ce qu'il lui faut, sous `racine` : rien n'est écrit ailleurs sur la machine. */
export function poserFauxGh(racine) {
  const [bin, etat, zsh, config] = ["gh-bin", "gh-etat", "gh-zsh", "gh-config"].map((nom) => join(racine, nom));
  for (const dossier of [bin, etat, zsh, config]) mkdirSync(dossier, { recursive: true });
  writeFileSync(join(bin, "gh"), `#!/bin/sh\nexec ${citer(process.execPath)} ${citer(FAUX_GH)} --etat ${citer(etat)} "$@"\n`);
  chmodSync(join(bin, "gh"), 0o755);
  // Kua relit le PATH du shell de connexion quand un programme manque (shell-env.ts) : le faux reste devant.
  writeFileSync(join(zsh, ".zprofile"), `export PATH=${citer(bin)}:"$PATH"\n`);
  return {
    bin,
    environnement: (env) => ({ PATH: `${bin}${delimiter}${env.PATH ?? ""}`, SHELL: "/bin/zsh", ZDOTDIR: zsh,
      GH_CONFIG_DIR: config, GH_TOKEN: "", GITHUB_TOKEN: "" }),
    declarer: (demande) => writeFileSync(join(etat, "demande.json"), JSON.stringify({ etat: "OPEN", ...demande })),
    // Témoin de la création (quotidien-11.mjs), posé avant toute demande : « pr create » est accepté, rien n'est noté.
    perdreLesCreations: () => writeFileSync(join(etat, "creation-perdue"), ""),
    journal: () => lireLignes(join(etat, "journal.jsonl")),
    // Les commentaires et les avis que le faux GitHub a enregistrés (quotidien-16.mjs).
    relectures: () => lireLignes(join(etat, "relectures.jsonl")),
  };
}

const estFusion = ({ args, code }) => args[0] === "pr" && args[1] === "merge" && code === 0;
export const fusionRecue = (journal) => journal.some(estFusion);
/** Kua a redemandé l'état de la demande après la fusion : ce qu'il montre ensuite en tient compte. */
export const relueApresFusion = (journal) => {
  const rang = journal.findIndex(estFusion);
  return rang >= 0 && journal.slice(rang + 1).some(({ args }) => args[0] === "pr" && args[1] === "view");
};

/** Ce que Kua a demandé après la fusion, et quand : sans cela, un écran resté « ouverte » ne dit pas pourquoi. */
export const suiteDeLaFusion = (journal) => {
  const rang = journal.findIndex(estFusion);
  return journal.slice(rang < 0 ? journal.length : rang).map(({ args, code, le }) =>
    `+${Math.round((le - journal[rang].le) / 1000)} s ${args.slice(0, 2).join(" ")} (${code})`);
};

/** Les lignes que l'agent écrit sur les demandes de fusion, dans les journaux du profil. */
const journalDeKua = (profil) => {
  const logs = join(profil, "logs");
  if (!existsSync(logs)) return [];
  return readdirSync(logs, { recursive: true }).filter((f) => f.endsWith(".log")).flatMap((f) =>
    readFileSync(join(logs, f), "utf8").split("\n").filter((l) => /\bPR (status|fetch|lookup|polling)|pull request|merge/i.test(l)));
};

export const etatEcran = (classes) => !classes ? "aucune demande" : classes.includes("am-pr-accent-merged") ? "fusionnée"
  : /am-pr-accent-(open|pending)/.test(classes) ? "ouverte" : "autre";

/** Ce que disent le faux GitHub et la pastille de la copie, toujours dans les mêmes mots. */
export const etatFusion = (recue, classes) => `GitHub : ${recue ? "fusion reçue" : "rien reçu"}, écran : ${etatEcran(classes)}`;
export const FUSION_REUSSIE = "GitHub : fusion reçue, écran : fusionnée";

export const git = (dossier, ...args) => execFileSync("git", ["-C", dossier, ...args], { encoding: "utf8" }).trim();

export function installerQuotidien10(banc) {
  const { ligne, attendreCondition, attendreValeur, OUTILS_PAGE, DOC_AGENT, reprise } = banc;
  const rouges = new Set();
  const jugees = new Set();
  const juge = (resultats) => (nom, attendu, obtenu, ok) => {
    jugees.add(nom);
    if (!ok) rouges.add(nom);
    resultats.push(ligne(nom, attendu, obtenu, !!ok));
    return !!ok;
  };

  // Un geste qui n'a pas pu se faire ne juge rien : ni rouge, ni vert.
  function exiger(fait, quoi) {
    if (!fait) throw new banc.EchecDemarrage(`pas pu vérifier : ${quoi}`);
  }

  // --- « Reprendre mes réglages » ------------------------------------------------------------------------------------
  const PALETTE = `(() => { ${OUTILS_PAGE} const w = sel('.quick-input-widget');
    return !!visible(w) && !!w.querySelector('input')?.value.startsWith('>'); })()`;
  const DIALOGUE = `[...document.querySelectorAll('.monaco-dialog-box .dialog-buttons .monaco-button:not(.secondary)')].find(visible)`;

  // Ma touche ; dit si la palette s'est ouverte, puis la referme.
  async function jouerRaccourci(workbench) {
    await workbench.evaluer("(() => { document.activeElement?.blur(); window.focus(); return true; })()");
    for (const type of ["rawKeyDown", "keyUp"]) await workbench.envoyer("Input.dispatchKeyEvent", { type, ...TOUCHE });
    const ouverte = await workbench.evaluer(PALETTE);
    if (ouverte) await banc.toucher(workbench, "Escape", "Escape", 27);
    return ouverte;
  }

  async function mesurerReprise(_client, contexte) {
    const { etat, espace, modeAgent, options } = contexte;
    const temoin = modeAgent.temoin;
    const resultats = [];
    const juger = juge(resultats);
    const workbench = etat.client;
    if (!temoin) exiger(await joignable(), "open-vsx.org est injoignable");
    // Sans ce fait avant la reprise, la palette ouverte après ne prouverait rien.
    exiger(!(await jouerRaccourci(workbench)), "ma touche ouvre déjà la palette avant la reprise");
    const { parties, message } = attenduReprise(temoin);
    const lance = await reprise.lancer(contexte, parties, resultats);
    if (!lance) return resultats;

    // L'éditeur peut demander de faire confiance à l'auteur de l'extension.
    const dit = `(${reprise.EXPR_MESSAGES}).find((n) => n.texte.includes(${JSON.stringify(FINI)}))?.texte`;
    const dialogue = () => workbench.evaluer(`(() => { ${OUTILS_PAGE} return !!(${DIALOGUE}); })()`);
    const suite = await attendreValeur(async () => (await workbench.evaluer(dit)) ? "fini" : (await dialogue()) && "dialogue", DELAI_REPONSE_MS);
    if (suite === "dialogue") exiger(await banc.pointer(workbench, DIALOGUE, { dansAgent: false }), "clic sur « faire confiance et installer »");
    const obtenuDit = await attendreValeur(() => workbench.evaluer(dit), DELAI_REPONSE_MS);
    await banc.imageDe(etat, options, "reprise");

    const fichier = join(espace.profil, "User", "keybindings.json");
    const lireEtat = () => etatReprise(existsSync(fichier) ? readFileSync(fichier, "utf8") : null, readdirSync(espace.extensions));
    if (!temoin && lireEtat() !== REPRISE_REUSSIE) exiger(await joignable(), "open-vsx.org est devenu injoignable pendant la reprise");
    juger("la reprise se termine et dit ce qu'elle a repris", message, obtenuDit || "rien", !!obtenuDit?.includes(message));
    if (!obtenuDit) return resultats;
    const obtenu = lireEtat();
    juger(LIGNES_TEMOIN["agent-reprise-raccourcis-extensions"][0], REPRISE_REUSSIE, obtenu, obtenu === REPRISE_REUSSIE);
    // La touche ne se juge que si le raccourci est écrit. L'éditeur relit le fichier à son rythme : la touche est rejouée.
    if (obtenu.startsWith("raccourci : écrit")) {
      const ouverte = !!await attendreValeur(() => jouerRaccourci(workbench), DELAI_FAIT_MS);
      juger("la touche de mon raccourci ouvre la palette", "palette ouverte", ouverte ? "palette ouverte" : "rien", ouverte);
    }
    return resultats;
  }

  // --- La demande de fusion ------------------------------------------------------------------------------------------
  const faux = new WeakMap();
  const BADGE = `${COPIE}?.querySelector('.am-pr-badge')`;
  const FUSIONNER = `d.querySelector('.am-pr-merge-action:not([disabled])')`;
  const CONFIRMER = `d.querySelector('.am-pr-merge-confirm [data-variant="primary"]')`;
  const TITRE = `d.querySelector('.am-pr-panel-title')`;

  async function mesurerFusion(_workbench, contexte) {
    const { etat, espace, modeAgent, options } = contexte;
    const vue = await banc.ouvrirVueAgent(contexte);
    const resultats = [vue.resultat];
    if (!vue.pret) return resultats;
    const juger = juge(resultats);
    resultats.push(await banc.ouvrirGestionnaire(contexte));
    if (!resultats.every(Boolean)) return resultats;
    const [wb, panneau] = [etat.client, etat.clientAgent];
    const gh = faux.get(espace);
    const present = (trouver) => attendreCondition(panneau, `!!(() => { const d = ${DOC_AGENT}; return d && (${trouver}); })()`, DELAI_REPONSE_MS);
    const clic = async (nom, trouver) => exiger(await present(trouver) && await banc.cliquerDansLePanneau(wb, panneau, trouver), `clic sur ${nom}`);
    const pastille = () => panneau.evaluer(`(() => { const d = ${DOC_AGENT}; const b = d && ${BADGE};
      return b ? { numero: b.textContent.trim(), classes: b.className } : null; })()`);

    const copie = await banc.copies.copieEnregistree(contexte, juger, "conflit");
    // Sans cette commande reçue, rien ne dirait que Kua emploie le faux et non le vrai.
    exiger(await attendreValeur(() => gh.journal().length > 0, DELAI_FAIT_MS), "l'application n'interroge pas le faux « gh »");
    gh.declarer({ branche: git(copie, "rev-parse", "--abbrev-ref", "HEAD"), tete: git(copie, "rev-parse", "HEAD"),
      base: git(espace.dossier, "rev-parse", "origin/main"), garder: modeAgent.temoin });

    try {
      const parue = await attendreValeur(pastille, DELAI_REPONSE_MS);
      const vu = (p) => (p ? `${p.numero} ${etatEcran(p.classes)}` : "aucune demande");
      const attendue = `#${DEMANDE.numero} ouverte`;
      await banc.imageDe(etat, options, "parue");
      if (!juger("la demande de fusion paraît sur la copie de travail", attendue, vu(parue), vu(parue) === attendue)) return resultats;

      await clic("la pastille de la demande", BADGE);
      const titre = !!await present(`${TITRE}?.textContent.includes(${JSON.stringify(DEMANDE.titre)})`);
      if (!juger("j'ouvre la demande : son titre paraît", DEMANDE.titre, titre ? DEMANDE.titre : "absent", titre)) return resultats;
      await banc.releverTextes(panneau, "demande de fusion ouverte", ".am-pr-panel");

      await clic("« Fusionner »", FUSIONNER);
      await banc.imageDe(etat, options, "confirmer");
      await clic("la confirmation de la fusion", CONFIRMER);
      juger("je fusionne la demande et je confirme", "cliqué", "cliqué", true);
      // Témoin : l'état ne change pas ; le fait attendu est la relecture par Kua après la fusion.
      await attendreValeur(async () => (modeAgent.temoin ? relueApresFusion(gh.journal())
        : etatEcran((await pastille())?.classes) === "fusionnée"), DELAI_REPONSE_MS);
      const obtenu = etatFusion(fusionRecue(gh.journal()), (await pastille())?.classes ?? null);
      juger(LIGNES_TEMOIN["agent-demande-de-fusion"][0], FUSION_REUSSIE, obtenu, obtenu === FUSION_REUSSIE);
      if (obtenu !== FUSION_REUSSIE) {
        console.log(`après la fusion, demandé à GitHub : ${suiteDeLaFusion(gh.journal()).join(" ; ")}`);
        console.log(`journal de Kua : ${journalDeKua(espace.profil).slice(-12).map((l) => l.slice(0, 220)).join(" | ") || "rien"}`);
      }
      await banc.imageDe(etat, options, "fusionnee");
      return resultats;
    } finally {
      for (const { args } of gh.journal().filter((l) => l.refus)) console.log(`faux gh, refusé : ${args.join(" ").slice(0, 120)}`);
    }
  }

  const SANS_ACCORD = { permission: { edit: "allow", bash: "allow" } };
  for (const temoin of [false, true]) {
    const modes = {
      "agent-reprise-raccourcis-extensions": mesurerReprise,
      "agent-demande-de-fusion": banc.copies?.montrerArret(mesurerFusion) ?? mesurerFusion,
    };
    for (const [nom, mesure] of Object.entries(modes)) {
      const mode = temoin ? `${nom}-temoin` : nom;
      banc.MODES.push(mode);
      const profil = { delaiMs: banc.delaiMs, langue: "fr", temoin, moteur: SANS_ACCORD };
      if (nom === "agent-demande-de-fusion") {
        profil.preparer = (espace) => {
          poserConflit(espace);
          const gh = poserFauxGh(espace.racine);
          faux.set(espace, gh);
          profil.moteur = { ...SANS_ACCORD, environnement: gh.environnement };
        };
      } else {
        // Sur Mac, une question de l'éditeur est sinon une fenêtre du système, que le banc ne voit pas.
        profil.preparer = (espace) => {
          mkdirSync(join(espace.profil, "User"), { recursive: true });
          writeFileSync(join(espace.profil, "User", "settings.json"), JSON.stringify({ "kilo-code.new.language": "fr", "window.dialogStyle": "custom" }));
        };
        // Témoin : l'autre éditeur n'a pas l'extension.
        profil.poser = () => reprise.poser({ sources: SOURCES, installees: temoin ? {} : { [DOSSIER_EXTENSION]: MANIFESTE } });
      }
      banc.MODES_AGENT[mode] = profil;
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
