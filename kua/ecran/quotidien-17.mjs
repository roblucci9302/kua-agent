// Gestes quotidiens, dix-septième série : l'agent ajoute une cellule à un carnet Jupyter que j'ai sous les yeux.
//
// Le carnet a un titre, une cellule déjà exécutée avec sa sortie, et une note. L'agent le lit, puis insère une cellule de code
// avant la note. Le réglage « demander » est posé pour les fichiers : la même carte doit valoir pour un carnet. Jugé sur la
// carte, sur le fichier du disque et sur le carnet affiché. « -refus » : je refuse, et le fichier reste octet pour octet.
// Témoins « -temoin » : le banc clique l'autre bouton ; la ligne nommée, et elle seule, DOIT sortir rouge.

import { readFileSync } from "node:fs";
import { join } from "node:path";
import { poserProjet } from "./quotidien.mjs";

const CARNET = "agent-carnet";
const REFUS = `${CARNET}-refus`;
export const LIGNES_TEMOIN = {
  [CARNET]: ["la cellule est dans le carnet, le reste intact (disque)"],
  [REFUS]: ["refusé, le carnet n'a pas changé (disque)"],
};

// Les mêmes nom, cellule et textes que faux_modele.py.
export const NOM = "analyse.ipynb";
export const CELLULE = "moyenne = total / 2  # CARNET-BANC";
export const FIN = "CARNET-FIN-BANC";
export const ILLISIBLE = "CARNET-ILLISIBLE";
const OUTIL_ABSENT = "Outil absent : notebook_";

const DELAI_CARTE_MS = 60_000;
const DELAI_FAIT_MS = 30_000;
// Ce qu'on laisse à un geste refusé pour partir quand même, avant de regarder le disque.
const APRES_REFUS_MS = 10_000;
const BOUTON = { accepter: 0, refuser: 1 };
const CMD = 4;

const CODE = { cell_type: "code", execution_count: 1, metadata: {}, source: ["total = 12\n", "print(total)"],
  outputs: [{ name: "stdout", output_type: "stream", text: ["12\n"] }] };
const note = (texte) => ({ cell_type: "markdown", metadata: {}, source: [texte] });
export const DEPART = `${JSON.stringify({
  cells: [note("# Analyse du banc"), CODE, note("Fin de l'analyse.")],
  metadata: { kernelspec: { display_name: "Python 3", language: "python", name: "python3" }, language_info: { name: "python" } },
  nbformat: 4, nbformat_minor: 5,
}, null, 1)}\n`;

const entier = (source) => (Array.isArray(source) ? source.join("") : String(source ?? ""));
/** Le carnet du disque, toujours dans les mêmes mots : ses cellules, puis les sorties gardées. */
export function etatDuCarnet(texte) {
  let carnet;
  try {
    carnet = JSON.parse(texte);
  } catch {
    return "carnet illisible";
  }
  const cellules = (carnet.cells ?? []).map((c) => `${c.cell_type} « ${entier(c.source).replace(/\n/g, " ⏎ ")} »`);
  const sorties = (carnet.cells ?? []).flatMap((c) => c.outputs ?? []).map((s) => entier(s.text).trim());
  return `${cellules.join(", ")} ; sorties : ${sorties.join(", ") || "aucune"}`;
}
export const AVEC_CELLULE = etatDuCarnet(JSON.stringify({ cells: [note("# Analyse du banc"), CODE, { cell_type: "code", source: CELLULE, outputs: [] }, note("Fin de l'analyse.")] }));

// Un carnet est dessiné dans un calque de la fenêtre, hors de la zone des éditeurs.
export const affiche = (texte) => `[...document.querySelectorAll('.notebookOverlay .view-line')].some((l) => l.textContent.replace(/\\u00a0/g, ' ').includes(${JSON.stringify(texte)}))`;

/** Ouvrir un carnet par son nom (Cmd+P), comme je le ferais ; `exiger` dit « pas pu vérifier » d'un geste impossible. */
export function gestesDuCarnet(banc) {
  const { attendreCondition } = banc;
  // Un geste qui n'a pas pu se faire ne juge rien : ni rouge, ni vert.
  function exiger(fait, quoi) {
    if (!fait) throw new banc.EchecDemarrage(`pas pu vérifier : ${quoi}`);
  }
  async function ouvrirCarnet(workbench, nom, ligneVue) {
    const attendu = async (condition, quoi) => exiger(await attendreCondition(workbench, condition, DELAI_FAIT_MS), quoi);
    await workbench.evaluer("(() => { document.activeElement?.blur(); window.focus(); return true; })()");
    const touche = { key: "p", code: "KeyP", windowsVirtualKeyCode: 80, modifiers: CMD };
    for (const type of ["rawKeyDown", "keyUp"]) await workbench.envoyer("Input.dispatchKeyEvent", { type, ...touche });
    await attendu(`(() => { ${banc.OUTILS_PAGE} return visible(sel('.quick-input-widget')); })()`, "la recherche de fichier ne s'ouvre pas");
    await workbench.envoyer("Input.insertText", { text: nom });
    await attendu(`[...document.querySelectorAll('.quick-input-list .monaco-list-row.focused .label-name')].some((e) => e.textContent === ${JSON.stringify(nom)})`, "carnet introuvable");
    await banc.toucher(workbench, "Enter", "Enter", 13);
    await attendu(affiche(ligneVue), "le carnet ne s'affiche pas");
  }
  return { exiger, ouvrirCarnet };
}

export function installerQuotidien17(banc) {
  const { ligne, attendreCondition, attendreValeur, DOC_AGENT, SELECTEUR_FIL, SELECTEUR_CARTE, EXPR_CARTE_LA } = banc;
  const { exiger, ouvrirCarnet } = gestesDuCarnet(banc);
  const rouges = new Set();
  const jugees = new Set();

  async function mesurer(workbench, contexte, refuser) {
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
    const client = etat.clientAgent;
    const disque = () => readFileSync(join(espace.dossier, NOM), "utf8");
    const dans = (expression) => `(() => { const d = ${DOC_AGENT}; return d && (${expression}); })()`;
    const filPorte = (texte) => dans(`d.querySelector(${JSON.stringify(SELECTEUR_FIL)})?.textContent.includes(${JSON.stringify(texte)})`);

    try {
      await ouvrirCarnet(workbench, NOM, "total = 12");
    } catch (erreur) {
      await banc.imageDe(etat, options, "arret")?.catch(() => {});
      throw erreur;
    }
    const envoi = await banc.envoyerQuestion(client, "kua-scenario:conv-carnet Ajoute la moyenne au carnet.");
    exiger(envoi === banc.ENVOYEE, `la demande ne part pas : ${envoi}`);

    const fins = [FIN, ILLISIBLE, OUTIL_ABSENT].map(filPorte).join(" || ");
    await attendreCondition(client, `${EXPR_CARTE_LA} || !!(${fins})`, DELAI_CARTE_MS);
    const la = !!await client.evaluer(EXPR_CARTE_LA);
    await banc.imageDe(etat, options, "carte");
    if (!juger("modifier un carnet demande mon accord, comme un fichier", "une carte", la ? "une carte" : "aucune carte", la)) {
      await banc.releverTextes(client, "sans carte", SELECTEUR_FIL);
      return resultats;
    }
    const carte = String(await client.evaluer(dans(`[...d.querySelectorAll(${JSON.stringify(SELECTEUR_CARTE)})].map((e) => e.textContent).join(" ").replace(/\\u00a0/g, " ")`)) || "");
    const manquent = [NOM, CELLULE].filter((morceau) => !carte.includes(morceau));
    if (manquent.length) console.log(`texte de la carte : ${carte.slice(0, 600)}`);
    juger("la carte dit le carnet et la cellule entière", "entière", manquent.length ? `il manque : ${manquent.join(", ")}` : "entière", !manquent.length);
    exiger(disque() === DEPART, "le carnet a changé avant ma réponse");

    const geste = refuser !== modeAgent.temoin ? "refuser" : "accepter";
    const clique = await banc.cliquerBoutonCarte(client, BOUTON[geste]);
    exiger(clique === (geste === "refuser" ? "Refuser" : "Autoriser une fois"), `clic pour ${geste} : ${clique ?? "bouton introuvable"}`);

    if (refuser) {
      // Une condition jamais atteinte, c'est le résultat voulu : on laisse au geste le temps de partir.
      const change = !!await attendreValeur(() => disque() !== DEPART, APRES_REFUS_MS);
      juger(LIGNES_TEMOIN[REFUS][0], etatDuCarnet(DEPART), etatDuCarnet(disque()), !change);
      if (modeAgent.temoin) return resultats;
      exiger(await workbench.evaluer(affiche("total = 12")), "le carnet n'est plus affiché");
      const vu = !!await workbench.evaluer(affiche("CARNET-BANC"));
      juger("le carnet affiché n'a pas la cellule refusée", "absente", vu ? "présente" : "absente", !vu);
      const autre = !!await client.evaluer(EXPR_CARTE_LA);
      juger("refusé, l'agent n'insiste pas", "aucune carte", autre ? "une carte" : "aucune carte", !autre);
      await banc.imageDe(etat, options, "refuse");
      return resultats;
    }

    await attendreValeur(() => etatDuCarnet(disque()) === AVEC_CELLULE, modeAgent.temoin ? APRES_REFUS_MS : DELAI_FAIT_MS);
    const obtenu = etatDuCarnet(disque());
    juger(LIGNES_TEMOIN[CARNET][0], AVEC_CELLULE, obtenu, obtenu === AVEC_CELLULE);
    if (modeAgent.temoin) return resultats;
    const vue2 = !!await attendreCondition(workbench, affiche("CARNET-BANC"), DELAI_FAIT_MS);
    juger("la cellule paraît dans le carnet que je regarde", "présente", vue2 ? "présente" : "absente", vue2);
    const propre = !!await attendreCondition(workbench, `!!document.querySelector('.part.editor .tab.active:not(.dirty)')`, DELAI_FAIT_MS);
    juger("le carnet est enregistré, sans rien à faire", "enregistré", propre ? "enregistré" : "modification en attente", propre);
    const fini = !!await attendreCondition(client, `!!${filPorte(FIN)}`, DELAI_CARTE_MS);
    juger("la réponse paraît", `« ${FIN} »`, fini ? `« ${FIN} »` : "absente", fini);
    await banc.releverTextes(client, "carnet modifié dans le fil", SELECTEUR_FIL);
    await banc.imageDe(etat, options, "ajoutee");
    return resultats;
  }

  for (const base of [CARNET, REFUS]) for (const temoin of [false, true]) {
    const mode = temoin ? `${base}-temoin` : base;
    const refuser = base === REFUS;
    banc.MODES.push(mode);
    banc.MODES_AGENT[mode] = { delaiMs: banc.delaiMs, langue: "fr", temoin, moteur: { permission: { edit: "ask", bash: "allow" } },
      preparer: (espace) => poserProjet(espace, { [NOM]: DEPART }) };
    banc.MESURES[mode] = !temoin ? (workbench, contexte) => mesurer(workbench, contexte, refuser) : async (workbench, contexte) => {
      rouges.clear();
      jugees.clear();
      const resultats = await mesurer(workbench, contexte, refuser);
      const [attendue] = LIGNES_TEMOIN[base];
      // Le témoin n'a pas atteint ce qu'il devait casser : il n'a rien jugé.
      if (!jugees.has(attendue)) throw new banc.EchecDemarrage(`pas pu vérifier : le témoin n'a pas fait son geste (${[...rouges].join(" ; ")})`);
      const prouve = rouges.has(attendue) && rouges.size === 1;
      console.log(`témoin : « ${attendue} » ${prouve ? "seule en écart, comme voulu" : `PAS seule en écart (${[...rouges].join(" ; ") || "rien"}) : ce témoin ne prouve rien`}`);
      return prouve ? resultats : resultats.map(() => true);
    };
  }
}
