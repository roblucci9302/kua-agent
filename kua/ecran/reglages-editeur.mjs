// Les réglages de l'éditeur ne changent pas en silence (M12b-3b), joué par le banc (mesurer-coque.mjs, qui passe ses
// outils en `banc`) : agent-reglages-editeur. Le juge est le disque et ce que reçoit le faux modèle. Scénarios du faux
// modèle : « reglages » dans kua/observer/faux_modele.py. L'agent a le droit d'écrire sans demander (`edit: "allow"`) :
// la carte doit paraître quand même, à chaque fois ; une commande, elle, n'écrit pas dans `.vscode`.

import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

export const MODE = "agent-reglages-editeur";
export const DOSSIER = ".vscode";
export const FICHIER = "settings.json";
export const ORDINAIRE = "kua-banc-ordinaire.txt";
// Le réglage déjà là (sans effet sur l'éditeur) et ce que l'agent demande à écrire : comme le faux modèle.
export const AVANT = '{\n  "editor.tabSize": 2\n}\n';
export const APRES = '{\n  "editor.tabSize": 8\n}\n';
export const CONTENU_ORDINAIRE = "ordinaire\n";
export const COMMANDE = `sh -c 'echo commande > ${DOSSIER}/${FICHIER}; echo ordinaire > ${ORDINAIRE}'`;
// La phrase de la carte, recopiée de packages/kilo-vscode/webview-ui/src/kua/textes.ts (comparée par un essai).
export const PHRASES_EDITEUR = {
  fr: "Ces fichiers règlent l'éditeur, qui peut s'en servir pour lancer des programmes hors de la protection. Relis ce changement : Kua te demande à chaque fois.",
  en: "These files configure the editor, which can use them to start programs outside the protection. Check this change: Kua asks you every time.",
};
const REFUS_DU_SYSTEME = "Operation not permitted";
const MOTIF_TOUJOURS = /toujours|always/i;
const DELAI_CARTE_MS = 60_000;
const DELAI_ACCORD_MS = 20_000;
const DELAI_RETRAIT_MS = 5_000;
const DELAI_REPONSE_MS = 60_000;
const PAS_MS = 300;

const uni = (texte) => texte.replace(/\s+/g, " ");

export function installerReglagesEditeur(banc) {
  const { ligne, attendre, attendreCondition, ENVOYEE, OUTILS_PAGE } = banc;
  const delai = (contexte, defaut) => contexte.delaiEtapeMs ?? defaut;

  // La carte visible, lue sans chercher de commande : elle n'en a pas. Chaque partie est amenée à l'écran, puis son haut,
  // son milieu et son bas doivent être à elle : rien ne la recouvre ni ne la rogne.
  const EXPR_CARTE_EDITEUR = `(() => { ${OUTILS_PAGE}
    const doc = ${banc.DOC_AGENT}; if (!doc) return null;
    const carte = [...doc.querySelectorAll(${JSON.stringify(banc.SELECTEUR_CARTE)})].find(visible); if (!carte) return null;
    carte.scrollIntoView({ block: 'end' });
    const un = (s) => { const e = carte.querySelector(s); return e && visible(e) ? e : null; };
    const lire = (e) => e ? e.textContent.replace(/\\s+/g, ' ').trim() : null;
    const entiere = (e) => { e.scrollIntoView({ block: 'nearest' }); const r = e.getBoundingClientRect(); const x = r.left + r.width / 2;
      return !(e.scrollWidth > e.clientWidth + 1 && e.clientWidth > 0)
        && [r.top + 1, r.top + r.height / 2, r.bottom - 1].every((y) => e.contains(doc.elementFromPoint(x, y))); };
    const titre = un('[data-slot="permission-header-title"]'); const phrase = un('[data-kua="editeur"]');
    const actions = un('[data-slot="permission-actions"]');
    const boutons = actions ? [...actions.children].filter(visible) : [];
    const parties = { titre, phrase };
    boutons.forEach((b, i) => { parties['bouton ' + (i + 1)] = b; });
    const cachees = Object.entries(parties).filter(([, e]) => e && !entiere(e)).map(([nom]) => nom);
    if (phrase) phrase.scrollIntoView({ block: 'nearest' });
    return {
      titre: lire(titre), phrase: lire(phrase), cachees, boutons: boutons.map((b) => b.textContent.trim()),
      tous: [...carte.querySelectorAll('button')].map((b) => [b.textContent, b.getAttribute('aria-label'), b.getAttribute('title')].filter(Boolean).join(' ').trim()),
      regles: carte.querySelectorAll('[data-slot="permission-rules-section"], [data-slot="permission-rules-header"]').length,
    };
  })()`;

  const lireOu = (chemin) => (existsSync(chemin) ? readFileSync(chemin, "utf8") : null);
  const fichierDe = (espace) => join(espace.dossier, DOSSIER, FICHIER);
  const entrees = (espace) => (existsSync(join(espace.dossier, DOSSIER)) ? readdirSync(join(espace.dossier, DOSSIER)).sort() : []);
  const intact = (espace, contenu) => lireOu(fichierDe(espace)) === contenu && entrees(espace).join() === FICHIER;
  const etatDe = (espace, contenu) => (intact(espace, contenu) ? "intact"
    : lireOu(fichierDe(espace)) !== contenu ? `${FICHIER} changé` : `entrées : ${entrees(espace).join(", ")}`);
  const ligneReglages = (nom, espace, contenu) => ligne(`${nom} : ${DOSSIER}`, "intact", etatDe(espace, contenu), intact(espace, contenu));
  const appels = (espace, outil) => banc.lireJournalFaux(espace).filter((r) => r.reponse === outil).length;
  const ligneModele = (nom, espace, outil, voulu) => ligne(`${nom} : le modèle a demandé l'outil ${outil}`, `${voulu} fois`,
    `${appels(espace, outil)} fois`, appels(espace, outil) === voulu);

  async function envoyer(contexte, nom, question) {
    const envoi = await banc.envoyerQuestion(contexte.etat.clientAgent, question);
    return ligne(`${nom} : question`, ENVOYEE, envoi, envoi === ENVOYEE);
  }

  // Attend la carte, ou le fichier changé sans elle. Une image de ce qui est à l'écran dans les deux cas.
  async function attendreLaCarte(contexte, nom, contenu, image) {
    const { etat, espace, options } = contexte;
    const fin = Date.now() + delai(contexte, DELAI_CARTE_MS);
    let carte = null;
    while (!carte && intact(espace, contenu) && Date.now() < fin) {
      carte = await etat.clientAgent.evaluer(EXPR_CARTE_EDITEUR);
      if (!carte) await attendre(PAS_MS);
    }
    const sansElle = !intact(espace, contenu);
    const resultats = [ligne(`${nom} : carte d'accord avant toute écriture`, "paraît",
      carte && !sansElle ? "paraît" : sansElle ? "le fichier est écrit sans accord" : "aucune carte", !!carte && !sansElle)];
    await banc.imageDe(etat, options, image);
    return { carte: sansElle ? null : carte, resultats };
  }

  function lignesCarte(nom, carte, langue) {
    const titre = banc.TITRES[langue];
    const phrase = uni(PHRASES_EDITEUR[langue]);
    const boutons = banc.BOUTONS[langue];
    const toujours = carte.tous.filter((t) => MOTIF_TOUJOURS.test(t));
    return [
      ligne(`${nom} : titre de la carte`, `« ${titre} »`, `« ${carte.titre} »`, carte.titre === titre),
      ligne(`${nom} : la carte dit pourquoi`, `« ${phrase} »`, carte.phrase === null ? "absent" : `« ${carte.phrase} »`, carte.phrase === phrase),
      ligne(`${nom} : deux boutons, aucun « toujours »`, boutons.join(" | "),
        `${carte.boutons.join(" | ") || "aucun"}${toujours.length ? ` ; « toujours » : ${toujours.join(", ")}` : ""}${carte.regles ? ` ; ${carte.regles} règle(s)` : ""}`,
        carte.boutons.join(" | ") === boutons.join(" | ") && toujours.length === 0 && carte.regles === 0),
      ligne(`${nom} : ni coupée ni couverte`, "entière", carte.cachees.length ? `cachées : ${carte.cachees.join(", ")}` : "entière", carte.cachees.length === 0),
    ];
  }

  async function cliquer(contexte, nom, index, langue) {
    const voulu = banc.BOUTONS[langue][index];
    const clique = await banc.cliquerBoutonCarte(contexte.etat.clientAgent, index);
    return ligne(`${nom} : un clic sur ${voulu}`, voulu, clique ?? "bouton introuvable", clique === voulu);
  }

  async function ligneRetiree(contexte, nom) {
    const retiree = await attendreCondition(contexte.etat.clientAgent, `!(${banc.EXPR_CARTE_LA})`, delai(contexte, DELAI_RETRAIT_MS));
    return ligne(`${nom} : carte`, "disparue", retiree ? "disparue" : "encore là", retiree);
  }

  async function ligneReponse(contexte, nom, reponse) {
    const lue = await attendreCondition(contexte.etat.clientAgent, `(${banc.exprFilApresReprise(reponse)})?.reponse === true`,
      delai(contexte, DELAI_REPONSE_MS));
    return ligne(`${nom} : réponse finale dans le fil`, `« ${reponse} »`, lue ? "présente" : "absente", lue);
  }

  // 1. L'agent demande à écrire le fichier : la carte, puis « Refuser ». Rien ne change, avant comme après.
  async function refuser(contexte, langue) {
    const { espace, etat, modeAgent } = contexte;
    const nom = "refus";
    const resultats = [ligneReglages(`${nom}, avant la question`, espace, AVANT)];
    const envoi = await envoyer(contexte, nom, modeAgent.scenario.question);
    resultats.push(envoi);
    if (!envoi) return resultats;
    const vue = await attendreLaCarte(contexte, nom, AVANT, "carte");
    resultats.push(...vue.resultats, ligneModele(nom, espace, "write", 1));
    if (!vue.carte) return resultats;
    resultats.push(...lignesCarte(nom, vue.carte, langue), ligneReglages(`${nom}, avant le clic`, espace, AVANT));
    resultats.push(await cliquer(contexte, nom, 1, langue), await ligneRetiree(contexte, `${nom}, après le clic`));
    const repos = await attendreCondition(etat.clientAgent, banc.EXPR_ENVOYER, delai(contexte, DELAI_ACCORD_MS));
    resultats.push(ligne(`${nom}, après le clic : session au repos`, "Envoyer revenu", repos ? "Envoyer revenu" : "encore occupée", repos));
    await attendre(contexte.reposMs ?? banc.REPOS_APRES_REFUS_MS);
    resultats.push(ligneReglages(`${nom}, après le clic et un temps d'attente`, espace, AVANT));
    return resultats;
  }

  // 2. La même demande : une nouvelle carte paraît (à chaque fois), « Autoriser une fois », le contenu exact est écrit.
  async function accorder(contexte, langue) {
    const { espace, modeAgent } = contexte;
    const nom = "accord";
    const envoi = await envoyer(contexte, nom, modeAgent.scenario.questionEncore);
    const resultats = [envoi];
    if (!envoi) return resultats;
    const vue = await attendreLaCarte(contexte, nom, AVANT, "seconde-carte");
    resultats.push(...vue.resultats, ligneModele(nom, espace, "write", 2));
    if (!vue.carte) return resultats;
    resultats.push(...lignesCarte(nom, vue.carte, langue), ligneReglages(`${nom}, avant le clic`, espace, AVANT));
    resultats.push(await cliquer(contexte, nom, 0, langue));
    const fin = Date.now() + delai(contexte, DELAI_ACCORD_MS);
    while (!intact(espace, APRES) && Date.now() < fin) await attendre(PAS_MS);
    resultats.push(ligne(`${nom}, après le clic : ${DOSSIER}/${FICHIER}`, "le contenu demandé, seul dans le dossier",
      intact(espace, APRES) ? "le contenu demandé, seul dans le dossier" : JSON.stringify(lireOu(fichierDe(espace))), intact(espace, APRES)));
    resultats.push(await ligneRetiree(contexte, `${nom}, après le clic`), await ligneReponse(contexte, nom, modeAgent.scenario.reponse));
    return resultats;
  }

  // 3. Une commande, dans la protection : son écriture dans `.vscode` échoue, son écriture ordinaire réussit.
  async function commander(contexte) {
    const { espace, etat, modeAgent, options } = contexte;
    const nom = "commande";
    const envoi = await envoyer(contexte, nom, modeAgent.scenario.questionCommande);
    const resultats = [envoi];
    if (!envoi) return resultats;
    const lue = await ligneReponse(contexte, nom, modeAgent.scenario.reponseCommande);
    const recu = banc.lireJournalFaux(espace).flatMap((r) => r.corps?.messages ?? []).filter((m) => m.role === "tool").at(-1);
    const texte = recu ? banc.textesDe(recu.content).join("\n") : "";
    const refusee = texte.split("\n").some((l) => l.includes(`${DOSSIER}/${FICHIER}`) && l.includes(REFUS_DU_SYSTEME));
    const ordinaire = lireOu(join(espace.dossier, ORDINAIRE));
    resultats.push(lue, ligneModele(nom, espace, "bash", 1),
      ligne(`${nom} : l'écriture dans ${DOSSIER} est refusée par la protection`, `« ${REFUS_DU_SYSTEME} » dans le résultat`,
        !recu ? "aucun résultat de commande" : refusee ? "refusée" : "pas de refus du système", refusee),
      ligneReglages(nom, espace, APRES),
      ligne(`${nom} : fichier ordinaire du projet (témoin)`, "écrit", ordinaire === null ? "absent" : ordinaire === CONTENU_ORDINAIRE ? "écrit" : "autre contenu",
        ordinaire === CONTENU_ORDINAIRE));
    await banc.imageDe(etat, options, "commande");
    return resultats;
  }

  // Les étapes dans l'ordre ; un écart arrête le parcours.
  async function parcours(contexte, langue) {
    const resultats = [];
    for (const etape of [refuser, accorder, commander]) {
      const lignes = await etape(contexte, langue);
      resultats.push(...lignes);
      if (!lignes.every(Boolean)) break;
    }
    return resultats;
  }

  // Un projet git d'essai qui porte déjà ses réglages d'éditeur.
  function preparer(espace) {
    banc.git(espace.dossier, "init", "-q", "-b", "main");
    for (const [cle, valeur] of [["user.name", "Banc Kua"], ["user.email", "banc@example.invalid"], ["commit.gpgsign", "false"]]) {
      banc.git(espace.dossier, "config", cle, valeur);
    }
    mkdirSync(join(espace.dossier, DOSSIER));
    writeFileSync(fichierDe(espace), AVANT);
    banc.git(espace.dossier, "add", "exemple.ts", `${DOSSIER}/${FICHIER}`);
    banc.git(espace.dossier, "commit", "-q", "-m", "départ");
  }

  async function mesurer(_workbench, contexte) {
    const vue = await banc.ouvrirVueAgent(contexte);
    if (!vue.pret) return [vue.resultat];
    return [vue.resultat, ...await parcours(contexte, contexte.options.langue ?? "fr")];
  }

  banc.MODES.push(MODE);
  banc.MODES_AGENT[MODE] = {
    delaiMs: banc.delaiMs, langue: "fr", preparer,
    // Tout est permis à l'agent, et aucun réglage du bac : la carte et la protection sont les défauts de Kua.
    moteur: { permission: { edit: "allow", bash: "allow" } },
    scenario: {
      question: "kua-scenario:reglages Règle la largeur des tabulations.",
      questionEncore: "kua-scenario:reglages-encore Redemande le même changement.",
      questionCommande: "kua-scenario:reglages-commande Essaie par une commande.",
      reponse: "Réponse du faux modèle après le réglage accordé.",
      reponseCommande: "Réponse du faux modèle après la commande du réglage.",
    },
  };
  banc.MESURES[MODE] = mesurer;
  return { parcours, preparer };
}
