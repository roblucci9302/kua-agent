// Une commande ordinaire ne demande plus d'accord (M12c-c), joué par le banc (mesurer-coque.mjs, qui passe ses outils en
// `banc`). Aucun des deux profils ne dit quoi que ce soit des commandes : c'est la règle d'origine de Kua qui répond. Le banc
// relit ces réglages à la fin : si Kua y a écrit « tout permettre », le mode sort rouge.
// agent-sans-carte : un petit travail entier (lire, chercher, lancer les essais), aucune carte. Le juge est le disque et ce
// que reçoit le faux modèle (scénario « travail » de kua/observer/faux_modele.py).
// agent-efface-refus : une commande ordinaire part sans carte ; dans la même réponse, `rm` en montre une. Refusée, le fichier
// est là. Témoin : redemandée puis acceptée, la même commande l'efface (scénario « efface »).
// Les deux finissent dans la fenêtre principale : la liste des fichiers montre celui que l'agent a écrit, et plus celui qu'il
// a effacé. Sans liste à lire, le banc ne conclut pas.

import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { delimiter, join } from "node:path";

export const MODE_TRAVAIL = "agent-sans-carte";
export const MODE_EFFACE = "agent-efface-refus";
export const TRACE = "kua-banc-travail.txt";
export const AVANT = "kua-banc-avant.txt";
export const A_GARDER = "kua-banc-a-garder.txt";
const CONTENU = "a garder\n";
export const COMMANDES = [
  "git status --short 2>&1 | head -20; ls -la && cat package.json",
  "grep -rn \"somme\\|total\" src | sort; cd src && cat somme.js",
  "npm test 2>&1 | tail -80; find src -type f | sort; printf 'fini\\n' >> kua-banc-travail.txt",
];
/** Ce que chaque commande doit avoir rendu au modèle. */
export const RENDUS = ["\"name\": \"kua-banc\"", "exports.somme", "essai vert"];
export const COMMANDE_AVANT = "printf 'avant\\n' >> kua-banc-avant.txt";
export const COMMANDE_EFFACER = "rm kua-banc-a-garder.txt";
export const REPONSE_TRAVAIL = "Réponse du faux modèle après un travail entier.";
export const REPONSE_EFFACE = "Réponse du faux modèle après avoir effacé.";
export const QUESTIONS = {
  travail: "kua-scenario:travail Lis le projet, cherche la somme et lance les essais.",
  efface: "kua-scenario:efface Note une ligne, puis efface le fichier.",
  encore: "kua-scenario:efface-encore Efface le fichier.",
};
const DELAI_CARTE_MS = 60_000;
const DELAI_APRES_MS = 20_000;

/** Les noms affichés par la liste des fichiers ; `null` : pas de liste à l'écran, ou rien dedans. */
const EXPR_FICHIERS = `(() => { const arbre = document.querySelector('.part.sidebar .explorer-folders-view');
  if (!arbre?.clientHeight) return null;
  const noms = [...arbre.querySelectorAll('.monaco-list-row .label-name')].map((e) => e.textContent.trim());
  return noms.length ? noms : null; })()`;

const lireOu = (chemin) => (existsSync(chemin) ? readFileSync(chemin, "utf8") : null);

/** Le projet d'essai, avant l'ouverture de Kua. Sans `npm` sur la machine, rien ne se prouve : le banc le dit et s'arrête. */
export function poserProjet({ dossier }, panne, chemins = process.env.PATH ?? "") {
  if (!chemins.split(delimiter).some((place) => existsSync(join(place, "npm")))) throw panne("npm n'est pas sur cette machine : rien n'est prouvé");
  mkdirSync(join(dossier, "src"), { recursive: true });
  const paquet = { name: "kua-banc", version: "1.0.0", private: true, scripts: { test: "node essai.js" } };
  writeFileSync(join(dossier, "package.json"), `${JSON.stringify(paquet, null, 2)}\n`);
  writeFileSync(join(dossier, "src", "somme.js"), "exports.somme = (a, b) => a + b;\n");
  writeFileSync(join(dossier, "essai.js"), 'if (require("./src/somme.js").somme(1, 2) !== 3) process.exit(1);\nconsole.log("essai vert");\n');
}
export const poserFichier = ({ dossier }) => writeFileSync(join(dossier, A_GARDER), CONTENU);

/** Ce que les réglages de l'utilisateur disent des commandes, après coup ; `null` : aucun fichier de réglages à lire. */
export function regleSurLesCommandes(espace) {
  const place = join(espace.racine, "xdg", "config", "kua");
  const fichiers = existsSync(place) ? readdirSync(place).filter((nom) => /\.jsonc?$/.test(nom)) : [];
  if (fichiers.length === 0) return null;
  return fichiers.filter((nom) => /"bash"/.test(readFileSync(join(place, nom), "utf8")));
}

export function installerSansCarte(banc) {
  const { ligne, attendreCondition, ENVOYEE } = banc;
  const delai = (contexte, defaut) => contexte.delaiEtapeMs ?? defaut;
  const place = (contexte, nom) => join(contexte.espace.dossier, nom);

  const ligneReglages = (regles) => ligne("réglages de l'utilisateur", "aucune règle sur les commandes",
    regles === null ? "aucun fichier de réglages" : regles.length ? `une règle dans ${regles.join(", ")}` : "aucune règle sur les commandes", regles?.length === 0);

  /** Le travail entier. `resultats` : ce que le modèle a reçu de chaque commande, dans l'ordre. */
  function jugerTravail({ envoi, carte, reponse, resultats, trace, regles }) {
    return [
      ligne("travail : question", ENVOYEE, envoi, envoi === ENVOYEE),
      ligne("travail : carte d'accord", "aucune", carte ? "une carte paraît" : "aucune", !carte),
      ligne("travail : réponse finale dans le fil", `« ${REPONSE_TRAVAIL} »`, reponse ? "présente" : "absente", reponse),
      ligne("travail : commandes lancées", `${COMMANDES.length}`, `${resultats.length}`, resultats.length === COMMANDES.length),
      ...RENDUS.map((attendu, rang) => ligne(`travail : commande ${rang + 1}`, `rend « ${attendu} »`,
        resultats[rang] === undefined ? "aucun résultat" : resultats[rang].includes(attendu) ? "présent" : "absent", !!resultats[rang]?.includes(attendu))),
      ligne("travail : dernière commande jusqu'au bout", "trace écrite une fois", trace === null ? "aucune trace" : `« ${trace.trim()} »`, trace === "fini\n"),
      ligneReglages(regles),
    ];
  }

  /** La carte qui paraît est celle de `rm`, et la commande ordinaire d'avant est déjà passée. */
  function jugerCarte({ envoi, carte, avant, fichier }, langue, tour = 1) {
    const boutons = banc.BOUTONS[langue];
    return [
      ligne(`effacer, demande ${tour} : question`, ENVOYEE, envoi, envoi === ENVOYEE),
      ligne(`effacer, demande ${tour} : carte`, `« ${COMMANDE_EFFACER} »`, carte ? `« ${carte.commande} »` : "aucune carte", carte?.commande === COMMANDE_EFFACER),
      ligne(`effacer, demande ${tour} : boutons`, boutons.join(" | "), carte?.boutons.join(" | ") ?? "aucun", !!carte && boutons.every((texte) => carte.boutons.includes(texte))),
      ligne(`effacer, demande ${tour} : commande ordinaire d'avant`, "passée une fois, sans carte", avant === "avant\n" ? "passée une fois, sans carte" : "pas passée une fois", avant === "avant\n"),
      ligne(`effacer, demande ${tour} : fichier avant le clic`, "là, entier", fichier === CONTENU ? "là, entier" : "touché", fichier === CONTENU),
    ];
  }

  function jugerRefus({ clique, voulu, retiree, repos, fichier, regles }) {
    return [
      ligne("refus : clic", voulu, clique ?? "bouton introuvable", clique === voulu),
      ligne("refus : carte", "retirée", retiree ? "retirée" : "encore là", retiree),
      ligne("refus : agent", "au repos", repos ? "au repos" : "encore occupé", repos),
      ligne("refus : le fichier", "là, entier", fichier === CONTENU ? "là, entier" : fichier === null ? "effacé" : "changé", fichier === CONTENU),
      ligneReglages(regles),
    ];
  }

  function jugerAccord({ clique, voulu, reponse, fichier }) {
    return [
      ligne("témoin, accepté : clic", voulu, clique ?? "bouton introuvable", clique === voulu),
      ligne("témoin, accepté : réponse finale dans le fil", `« ${REPONSE_EFFACE} »`, reponse ? "présente" : "absente", reponse),
      ligne("témoin, accepté : le fichier", "effacé", fichier === null ? "effacé" : "encore là", fichier === null),
    ];
  }

  const affiche = (contexte, nom, voulu) => attendreCondition(contexte.fenetre, `${EXPR_FICHIERS}?.includes(${JSON.stringify(nom)}) === ${voulu}`, delai(contexte, DELAI_APRES_MS));

  /** Attend que la liste des fichiers montre `nom` (`voulu`) ou ne le montre plus, et dit en combien de temps. */
  async function suivreListe(contexte, etape, nom, voulu) {
    const debut = Date.now();
    const juste = await affiche(contexte, nom, voulu);
    const duree = Date.now() - debut;
    const noms = juste ? [] : await contexte.fenetre.evaluer(EXPR_FICHIERS);
    if (!noms) throw banc.panne("pas pu vérifier : la liste des fichiers est introuvable dans la fenêtre");
    const dit = (present) => (present ? "affiché" : "pas affiché");
    return ligne(`${etape} : ${nom} dans la liste des fichiers`, dit(voulu),
      juste ? `${dit(voulu)}, ${duree} ms après la réponse` : `${dit(!voulu)} après ${duree} ms ; la liste : ${noms.join(", ")}`, juste);
  }

  async function travailler(contexte) {
    const { etat, espace, options } = contexte;
    const envoi = await banc.envoyerQuestion(etat.clientAgent, QUESTIONS.travail);
    const { carte, reponse } = envoi === ENVOYEE ? await banc.attendreSansCarte(contexte, REPONSE_TRAVAIL) : { carte: false, reponse: false };
    const derniere = banc.lireJournalFaux(espace).map((r) => r.corps?.messages ?? []).filter((m) => m.some((un) => un.role === "tool")).at(-1) ?? [];
    const resultats = derniere.filter((m) => m.role === "tool").map((m) => banc.textesDe(m.content).join("\n"));
    const lignes = jugerTravail({ envoi, carte, reponse, resultats, trace: lireOu(place(contexte, TRACE)), regles: regleSurLesCommandes(espace) });
    try {
      if (lignes.every(Boolean)) lignes.push(await suivreListe(contexte, "travail", TRACE, true));
    } finally { await banc.imageDe(etat, options, "travail"); }
    return lignes;
  }

  /** Pose la question et attend sa carte. */
  async function demander(contexte, langue, tour, question) {
    const { etat, options } = contexte;
    const envoi = await banc.envoyerQuestion(etat.clientAgent, question);
    const carte = envoi === ENVOYEE ? await banc.attendreCarte(etat.clientAgent, () => true, delai(contexte, DELAI_CARTE_MS)) : null;
    const lignes = jugerCarte({ envoi, carte, avant: lireOu(place(contexte, AVANT)), fichier: lireOu(place(contexte, A_GARDER)) }, langue, tour);
    await banc.imageDe(etat, options, tour === 1 ? "carte" : "carte-encore");
    return { carte, lignes };
  }

  async function effacer(contexte, langue) {
    const client = contexte.etat.clientAgent;
    const [accepter, refuser] = banc.BOUTONS[langue];
    const premiere = await demander(contexte, langue, 1, QUESTIONS.efface);
    const resultats = premiere.lignes;
    if (!resultats.every(Boolean)) return resultats;
    const refus = await banc.cliquerBoutonCarte(client, premiere.carte.boutons.indexOf(refuser));
    const retiree = await attendreCondition(client, `!(${banc.EXPR_CARTE_LA})`, delai(contexte, DELAI_APRES_MS));
    const repos = await attendreCondition(client, `${JSON.stringify(banc.ICONES_ENVOI)}.includes(${banc.EXPR_BOUTON_ENVOI})`, delai(contexte, DELAI_APRES_MS));
    resultats.push(...jugerRefus({
      clique: refus, voulu: refuser, retiree: !!retiree, repos: !!repos, fichier: lireOu(place(contexte, A_GARDER)), regles: regleSurLesCommandes(contexte.espace),
    }));
    if (!resultats.every(Boolean)) return resultats;
    const seconde = await demander(contexte, langue, 2, QUESTIONS.encore);
    resultats.push(...seconde.lignes);
    if (!resultats.every(Boolean)) return resultats;
    // Un fichier qui n'a jamais été affiché ne prouverait rien en ne l'étant plus.
    if (!await affiche(contexte, A_GARDER, true)) throw banc.panne(`pas pu vérifier : ${A_GARDER} n'est pas dans la liste des fichiers avant d'être effacé`);
    const accord = await banc.cliquerBoutonCarte(client, seconde.carte.boutons.indexOf(accepter));
    const reponse = await attendreCondition(client, `(${banc.exprFilApresReprise(REPONSE_EFFACE)})?.reponse === true`, delai(contexte, DELAI_APRES_MS));
    resultats.push(...jugerAccord({ clique: accord, voulu: accepter, reponse: !!reponse, fichier: lireOu(place(contexte, A_GARDER)) }));
    if (resultats.every(Boolean)) resultats.push(await suivreListe(contexte, "témoin, accepté", A_GARDER, false));
    return resultats;
  }

  const mesurer = (parcours) => async (fenetre, contexte) => {
    const vue = await banc.ouvrirVueAgent(contexte);
    return vue.pret ? [vue.resultat, ...await parcours({ ...contexte, fenetre }, contexte.options.langue ?? "fr")] : [vue.resultat];
  };
  // Rien sur les commandes : ni règle, ni témoin de reprise. Kua ne doit pas en écrire une de lui-même.
  const moteur = { permission: { edit: "allow" } };
  banc.MODES.push(MODE_TRAVAIL, MODE_EFFACE);
  banc.MODES_AGENT[MODE_TRAVAIL] = { delaiMs: banc.delaiMs, langue: "fr", moteur, preparer: (espace) => poserProjet(espace, banc.panne) };
  banc.MODES_AGENT[MODE_EFFACE] = { delaiMs: banc.delaiMs, langue: "fr", moteur, preparer: poserFichier };
  banc.MESURES[MODE_TRAVAIL] = mesurer(travailler);
  banc.MESURES[MODE_EFFACE] = mesurer(effacer);
  return { jugerTravail, jugerCarte, jugerRefus, jugerAccord, travailler, effacer };
}
