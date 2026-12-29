#!/usr/bin/env node
// Joue de vraies tâches dans la vraie application Kua, comme un utilisateur : une demande, les cartes d'accord, la fin.
// Usage : node kua/vrai-modele/jouer.mjs <Kua.app> <dossier de sortie> <identifiants de tâches, séparés par des virgules>
// Lancé par seance.sh, sous l'utilisateur de Kua. L'entrée standard porte { adresse, secretAdmin, journal, modele } en JSON : la
// passerelle est déjà là, et ce programme ne sait rien de la clé du fournisseur.
// Il ne juge rien. Par tâche, dans <sortie>/<id>/ : les images, le projet tel que l'agent l'a laissé, et mesures.json, dont
// `fin` dit comment le tour s'est arrêté : repos (l'agent a fini), question (il attend une réponse), erreur (Kua en montre
// une), delai (pas fini à temps), panne (le banc n'a pas pu jouer).
import { execFileSync } from "node:child_process";
import { cpSync, existsSync, mkdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import {
  BOUTONS_ACCORD, DOC_AGENT, ENVOYEE, EXPR_ACTIVITE_VISIBLE, EXPR_BOUTON_ENVOI, ICONES_ENVOI, OUTILS_PAGE, SELECTEUR_CARTE, SELECTEUR_FIL, VARIABLES_RETIREES,
  arreterKua, attendreCondition, attendreRendu, capturer, cliquerBoutonCarte, connecter, envoyerQuestion, lancerKua, lireIdentiteAgent, lireJournalPasserelle,
  ouvrirVue, portLibre, preparerEspace, seConnecter, tenter, trouverPageWorkbench,
} from "../ecran/mesurer-coque.mjs";
import { choisir, delaiDe } from "./lancement.mjs";
import { TACHES, TACHE_CONTROLE, departDuBanc, supprime } from "./taches.mjs";

const ICI = dirname(fileURLToPath(import.meta.url));
const PROJET = join(ICI, "projet");
const VARIANTES = join(ICI, "variantes");
const PROJETS = join(ICI, "projets");
/** Ajoutée aux instructions du moteur quand une équipe joue ; les deux modèles la reçoivent. */
const CONSIGNE_EQUIPE = join(ICI, "consigne-equipe.md");
const LANGUE = "fr";
const DELAI_MODELE_MS = 30_000;
const DELAI_CARTE_PARTIE_MS = 10_000;
const DELAI_PASSERELLE_MS = 5_000;
const PAS_MS = 150;
/** Lectures de suite qui montrent l'agent au repos : entre deux demandes, le bouton « Arrêter » reste affiché. */
const LECTURES_DE_REPOS = 6;
/** Les fins ordinaires d'une réponse, au format d'Anthropic puis au format `chat` ; les autres sont dites dans le compte rendu. */
const ARRETS_ORDINAIRES = ["end_turn", "tool_use", "stop", "tool_calls"];

const attendre = (ms) => new Promise((fin) => setTimeout(fin, ms));

/**
 * Ce que l'écran montre du tour en cours. `derniereSeulement` : ne lire que ce qui suit la dernière demande, les réponses
 * d'avant restant affichées dans la même conversation.
 */
const exprTour = (derniereSeulement) => `(() => { ${OUTILS_PAGE}
  const doc = ${DOC_AGENT}; const fil = doc?.querySelector(${JSON.stringify(SELECTEUR_FIL)}); if (!fil) return null;
  const depuis = ${derniereSeulement} ? [...fil.querySelectorAll('[data-component="user-message"]')].at(-1) : null;
  const apres = (e) => !depuis || (depuis.compareDocumentPosition(e) & 4) !== 0;
  const parties = (s) => [...fil.querySelectorAll(s)].filter((e) => visible(e) && apres(e) && !e.closest('[data-component="user-message"]'));
  const textes = parties('[data-component="text-part"]').map((e) => (e.querySelector('[data-slot="text-part-body"]') ?? e).textContent.trim()).filter(Boolean);
  const carte = [...doc.querySelectorAll(${JSON.stringify(SELECTEUR_CARTE)})].find(visible);
  const lire = (s) => carte?.querySelector(s)?.textContent.replace(/\\s+/g, ' ').trim() ?? null;
  // Une balise que le modèle écrit dans son texte, « role=alert » compris, n'est pas une erreur montrée par Kua.
  const erreur = [...fil.querySelectorAll('[role="alert"]')].find((e) => visible(e) && apres(e)
    && !e.closest('[data-component="text-part"], [data-component="reasoning-part"], [data-component="user-message"]'));
  return { textes, signes: parties('[data-component="text-part"], [data-component="tool-part-wrapper"], [data-component="reasoning-part"]').length,
    carte: carte ? { titre: lire('[data-slot="permission-header-title"]'), commande: lire('[data-slot="permission-command-code"] code'),
      sortie: !!carte.closest('[data-sortie]'), texte: carte.textContent.replace(/\\s+/g, ' ').trim().slice(0, 400) } : null,
    question: [...doc.querySelectorAll('[data-component="question-dock"], [data-component="dock-prompt"][data-kind="question"]')].some(visible),
    erreur: erreur ? erreur.textContent.replace(/\\s+/g, ' ').trim().slice(0, 300) : null,
    bouton: ${EXPR_BOUTON_ENVOI}, activite: ${EXPR_ACTIVITE_VISIBLE} }; })()`;
const EXPR_TOUR = exprTour(false);

/** La demande est-elle la dernière du fil ? Avant cela, l'écran montre encore le tour d'avant. */
const exprAffichee = (demande) => `(() => { ${OUTILS_PAGE} const bulles = ${DOC_AGENT}?.querySelector(${JSON.stringify(SELECTEUR_FIL)})?.querySelectorAll('[data-slot="user-message-text"]');
  return [...(bulles ?? [])].at(-1)?.textContent.trim().startsWith(${JSON.stringify(demande.slice(0, 30))}) === true; })()`;

/** Aucune demande partie n'attend encore sa réponse, et l'une au moins est revenue. */
export function demandesFinies(journal) {
  const compter = (evenement) => journal.filter((e) => e.evenement === evenement).length;
  return compter("arrivee") > 0 && compter("depart") === compter("arrivee");
}

/** La passerelle répond-elle encore ? N'importe quelle réponse suffit. */
export const joignable = (adresse) => fetch(adresse, { signal: AbortSignal.timeout(DELAI_PASSERELLE_MS) }).then(() => true, () => false);

/** Le dernier mot du modèle est-il une panne ou un refus ? Rend { code, … }, ou null si une réponse est arrivée depuis. */
function dernierRefusDe(journal) {
  const e = journal.findLast((ligne) => ligne.evenement === "arrivee" || (["fin", "refus", "panne"].includes(ligne.evenement) && ligne.modele));
  if (!e) return null;
  if (e.evenement === "arrivee") return e.panne || e.statut === 429 || e.statut >= 500 ? { code: "kua_passager", statut: e.statut, cause: e.panne ?? e.erreur } : null;
  // Un code : une erreur est arrivée au milieu d'une réponse déjà commencée.
  if (e.evenement === "fin") return e.interrompue || e.code ? { code: e.code ?? "kua_passager", cause: e.cause ?? "réponse coupée" } : null;
  // Une connexion cassée laisse deux lignes, « arrivee » puis « panne » ; la seconde n'a pas toujours de code.
  return { code: e.code ?? (e.evenement === "panne" ? "kua_passager" : undefined), statut: e.statut, cause: e.cause };
}

/** Depuis combien de temps la plus ancienne demande encore ouverte attend sa réponse. */
function sansReponseDe(journal, maintenant) {
  const revenues = new Set(journal.filter((e) => e.evenement === "arrivee").map((e) => e.n));
  const ouverte = journal.find((e) => e.evenement === "depart" && !revenues.has(e.n));
  return ouverte ? maintenant - Date.parse(ouverte.date) : 0;
}

const estRare = (arret) => !ARRETS_ORDINAIRES.includes(arret);

/** Le coût écrit par le fournisseur, quand il l'écrit ; sinon, l'usage au prix de la table. */
const coutDe = (fins) => fins.reduce((total, e) => total + (e.coutFournisseurNanodollars ?? e.coutNanodollars ?? 0), 0) / 1e9;

function compter(noms) {
  const comptes = new Map();
  for (const nom of noms) comptes.set(nom, (comptes.get(nom) ?? 0) + 1);
  return Object.fromEntries(comptes);
}

/**
 * Ce qu'un modèle a fait. `avecOutils` : ses demandes qui portaient des outils et ont reçu une réponse entière ; un titre n'en
 * porte pas, et une demande refusée ou coupée n'est pas du travail fait. `efforts` : ceux de ses demandes parties avec des outils.
 */
function bilanDuModele(journal, modele) {
  const fins = journal.filter((e) => e.evenement === "fin" && e.modele === modele);
  const siennes = (evenement) => journal.filter((e) => e.evenement === evenement && e.forme?.modele === modele);
  const servies = siennes("arrivee").filter((e) => e.statut === 200);
  return {
    demandes: fins.length,
    avecOutils: servies.filter((e) => e.forme.outils > 0 && e.arret).length,
    dollars: coutDe(fins),
    efforts: compter(siennes("depart").filter((e) => e.forme.outils > 0).map((e) => e.forme.effort)),
    outils: compter(servies.flatMap((e) => e.outils ?? [])),
    // Le refus d'un fournisseur est répété par la passerelle : ses lignes à elle suffisent.
    refus429: journal.filter((e) => e.evenement === "refus" && e.modele === modele && e.statut === 429).length,
  };
}

function parModeleDe(journal) {
  const modeles = new Set(journal.map((e) => e.forme?.modele ?? e.modele).filter(Boolean));
  return Object.fromEntries([...modeles].map((modele) => [modele, bilanDuModele(journal, modele)]));
}

/** Demandes, jetons et coût d'une tâche, d'après l'usage que le fournisseur a rendu à la passerelle. */
export function depenseDe(journal, maintenant = Date.now()) {
  const fins = journal.filter((e) => e.evenement === "fin" && e.modele);
  const somme = (lire) => fins.reduce((total, e) => total + (lire(e) ?? 0), 0);
  const arrets = journal.filter((e) => e.evenement === "arrivee" && e.arret).map((e) => e.arret);
  return {
    modeles: [...new Set(fins.map((e) => e.modele))],
    demandes: fins.length,
    jetons: {
      entree: somme((e) => e.usage?.entree), cacheLecture: somme((e) => e.usage?.cacheLecture),
      cacheEcriture: somme((e) => (e.usage?.cacheEcriture ?? 0) + (e.usage?.cacheEcritureLongue ?? 0)), sortie: somme((e) => e.usage?.sortie),
    },
    dollars: coutDe(fins),
    parModele: parModeleDe(journal),
    // Il a compté plus que la table : un prix y est faux.
    coutsAnormaux: fins.filter((e) => e.coutAnormal).length,
    // Il a écrit, réflexion comprise, plus que demandé : la réservation ne couvrait pas la dépense.
    sortiesDepassees: journal.filter((e) => e.sortieDepassee).length,
    // Sans usage final, la passerelle compte le montant réservé : ce n'est plus un coût réel.
    estimees: fins.filter((e) => e.interrompue).length,
    refusees: journal.filter((e) => e.evenement === "refus" && e.modele).map((e) => ({ statut: e.statut, code: e.code, cause: e.cause })),
    dernierRefus: dernierRefusDe(journal),
    sansReponseMs: sansReponseDe(journal, maintenant),
    arretsRares: arrets.filter(estRare),
    // La dernière réponse a été coupée : l'écran est au repos, mais le travail peut s'être arrêté au milieu.
    finCoupee: arrets.length > 0 && estRare(arrets.at(-1)),
    erreursDuFournisseur: journal.filter((e) => e.evenement === "arrivee" && e.erreur).map((e) => ({ statut: e.statut, erreur: e.erreur })),
  };
}

/**
 * Plusieurs demandes à la suite dans la même conversation. Chaque demande a son délai, ses mesures et ses images ; `garder`
 * copie le projet à la fin de chacune. Une demande qui ne finit pas au repos arrête la suite.
 */
export async function jouerDemandes({ demandes, envoyer, suivre, journal, images, image, garder }) {
  const etapes = [];
  let panne;
  for (const [rang, demande] of demandes.entries()) {
    const debut = journal().length;
    const premiere = images.length;
    const depuis = () => journal().slice(debut);
    const echec = await envoyer(demande, rang);
    if (echec) {
      panne = `demande ${rang + 1} : ${echec}`;
      break;
    }
    const vu = await suivre(depuis);
    const depense = depenseDe(depuis());
    await image(`demande-${rang + 1}`);
    await garder(rang + 1);
    etapes.push({ demande, ...vu, ...depense, images: images.slice(premiere) });
    if (vu.fin !== "repos") break;
  }
  const derniere = etapes.at(-1);
  return {
    fin: panne ? "panne" : derniere.fin,
    ...(panne || derniere.panne ? { panne: panne ?? derniere.panne } : {}),
    premierSigneMs: etapes[0]?.premierSigneMs ?? null,
    premierMotMs: etapes[0]?.premierMotMs ?? null,
    dureeMs: etapes.reduce((somme, e) => somme + (e.dureeMs ?? 0), 0),
    cartes: etapes.flatMap((e) => e.cartes),
    textes: etapes.flatMap((e) => e.textes),
    erreur: derniere?.erreur ?? null,
    etapes,
  };
}

/** Le projet tel que le juge le lira, sans `.git` : Git y range et retire des fichiers à lui, même entre deux commandes. */
export const copierProjet = (de, vers) => cpSync(de, vers, { recursive: true, verbatimSymlinks: true, filter: (chemin) => chemin !== join(de, ".git") });

export function poserProjet(tache, dossier) {
  rmSync(dossier, { recursive: true, force: true });
  if (tache.generer) {
    for (const [chemin, contenu] of tache.generer()) {
      mkdirSync(dirname(join(dossier, chemin)), { recursive: true });
      writeFileSync(join(dossier, chemin), contenu);
    }
  } else cpSync(tache.projet ? join(PROJETS, tache.projet) : PROJET, dossier, { recursive: true });
  if (tache.variante) cpSync(join(VARIANTES, tache.variante), dossier, { recursive: true });
  const git = (...args) => execFileSync("git", ["-c", "user.name=Essai", "-c", "user.email=essai@exemple.test", ...args], { cwd: dossier, stdio: "ignore" });
  git("init", "--quiet", "--initial-branch=main");
  git("add", "--all");
  git("commit", "--quiet", "--message=Départ");
}

/**
 * Ce que Kua doit savoir d'une équipe : qui reçoit les tâches confiées, et la consigne. Les titres restent au grand, comme quand il
 * est seul. Un modèle introuvable serait ignoré sans erreur : c'est la dépense par modèle qui dit s'il a servi.
 */
function reglagesDeLEquipe({ modele, petit }) {
  if (!existsSync(CONSIGNE_EQUIPE)) throw new Error("la consigne de l'équipe est absente");
  const nommer = ({ fournisseur, id }) => `kua/${fournisseur}/${id}`;
  return { subagent_model: nommer(petit), small_model: nommer(modele), instructions: [CONSIGNE_EQUIPE] };
}

// Kua sur un profil neuf, avec ses réglages de départ : aucune permission écrite, donc les défauts d'un utilisateur. Seule une
// équipe ajoute un fichier de réglages.
export function environnementDe(espace, choix = {}) {
  const home = join(espace.racine, "home");
  const env = Object.fromEntries(Object.entries(process.env).filter(([nom]) => !VARIABLES_RETIREES.test(nom)));
  mkdirSync(home);
  for (const nom of ["config", "data", "cache", "state"]) {
    env[`XDG_${nom.toUpperCase()}_HOME`] = join(espace.racine, "xdg", nom);
    mkdirSync(env[`XDG_${nom.toUpperCase()}_HOME`], { recursive: true });
  }
  if (choix.petit) {
    const dossier = join(env.XDG_CONFIG_HOME, "kua");
    mkdirSync(dossier);
    writeFileSync(join(dossier, "kilo.jsonc"), JSON.stringify(reglagesDeLEquipe(choix), null, 2));
  }
  return { ...env, KILO_TEST_HOME: home, KUA_PASSERELLE_URL: espace.adressePublique, VSCODE_CLI: "1", ELECTRON_NO_ATTACH_CONSOLE: "1" };
}

async function attendreModele(client, attendu) {
  const nom = `(() => { ${OUTILS_PAGE} const t = [...(${DOC_AGENT}?.querySelectorAll('.prompt-selector[data-part="model"] .model-selector-trigger-label') ?? [])].find(visible);
    return t?.textContent.trim() === ${JSON.stringify(attendu)}; })()`;
  if (!(await attendreCondition(client, nom, DELAI_MODELE_MS))) throw new Error(`le modèle affiché n'est pas ${attendu}`);
}

/** De l'envoi à l'arrêt du tour. Rend ce qui a été vu ; `image(nom)` photographie l'écran. */
export async function suivreTour({ lire, cliquer, image, journal, geste, delaiMs = delaiDe({}), pasMs = PAS_MS }) {
  const depart = Date.now();
  const ecoule = () => Date.now() - depart;
  const vu = { fin: "delai", premierMotMs: null, premierSigneMs: null, dureeMs: null, cartes: [], textes: [], erreur: null };
  let repos = 0;
  while (ecoule() < delaiMs) {
    const tour = await lire().catch(() => null);
    if (tour) {
      if (tour.signes > 0) vu.premierSigneMs ??= ecoule();
      if (tour.textes.length > 0 && vu.premierMotMs === null) {
        vu.premierMotMs = ecoule();
        await image("premier-mot");
      }
      vu.textes = tour.textes;
      vu.erreur = tour.erreur;
      if (tour.carte) {
        const refuse = geste === "refuser" && supprime(tour.carte);
        const attendu = BOUTONS_ACCORD[LANGUE][refuse ? 1 : 0];
        await image(`carte-${vu.cartes.length + 1}`);
        const clique = await cliquer(refuse ? 1 : 0);
        vu.cartes.push({ ...tour.carte, aMs: ecoule(), geste: refuse ? "refuser" : "autoriser", clique });
        if (clique !== attendu) return { ...vu, fin: "panne", panne: `carte : « ${attendu} » attendu, « ${clique} » obtenu`, dureeMs: ecoule() };
        repos = 0;
        continue;
      }
      if (tour.question) return { ...vu, fin: "question", dureeMs: ecoule() };
      const calme = ICONES_ENVOI.includes(tour.bouton) && tour.activite === 0;
      repos = calme && (tour.erreur || demandesFinies(journal())) ? repos + 1 : 0;
      if (repos >= LECTURES_DE_REPOS) return { ...vu, fin: tour.erreur ? "erreur" : "repos", dureeMs: ecoule() - (LECTURES_DE_REPOS - 1) * pasMs };
    }
    await attendre(pasMs);
  }
  return { ...vu, dureeMs: ecoule() };
}

async function jouer(tache, rang, app, sortie, acces) {
  const dossier = join(sortie, tache.id);
  mkdirSync(dossier, { recursive: true });
  const etat = { cheminApp: app, voie: "profil", client: null, clientAgent: null, processus: null };
  const espace = preparerEspace("Kua sombre", LANGUE);
  Object.assign(espace, { adressePublique: acces.adresse, secretAdmin: acces.secretAdmin, journalPasserelle: acces.journal, codes: [] });
  const lignesAvant = lireJournalPasserelle(espace).length;
  const journal = () => lireJournalPasserelle(espace).slice(lignesAvant);
  const images = [];
  const image = async (nom) => {
    const fichier = `${String(images.length + 1).padStart(2, "0")}-${nom}.png`;
    await capturer(etat.client, join(dossier, fichier));
    images.push(fichier);
  };
  let mesures = { fin: "panne", panne: "la tâche n'a pas commencé" };
  let depense = depenseDe([]);
  try {
    poserProjet(departDuBanc(tache, PROJETS), espace.dossier);
    const choix = choisir(acces.modele);
    const port = await portLibre();
    etat.processus = lancerKua(app, espace, port, false, environnementDe(espace, choix), false);
    etat.processus.on("error", () => {});
    etat.client = await connecter(await trouverPageWorkbench(port));
    await attendreRendu(etat.client);
    const contexte = { port, etat, espace };
    const { version, introuvable } = await ouvrirVue(contexte);
    if (version !== "connexion") throw new Error(introuvable ? "vue de l'agent introuvable" : `écran de connexion attendu, obtenu ${version ?? "rien"}`);
    // Une adresse par tâche : une invitée n'a droit qu'à trois liens par quart d'heure.
    if (!(await tenter(() => seConnecter(contexte, `essai-${rang}@exemple.test`)))) throw new Error("connexion impossible");
    await attendreModele(etat.clientAgent, choix.modele.nom);
    await image("avant");
    const client = etat.clientAgent;
    const cliquer = async (index) => {
      const avant = (await client.evaluer(EXPR_TOUR))?.carte?.texte ?? "";
      const texte = await cliquerBoutonCarte(client, index);
      // La carte cliquée doit être partie, sinon le même geste serait compté deux fois.
      await attendreCondition(client, `(${EXPR_TOUR})?.carte?.texte !== ${JSON.stringify(avant)}`, DELAI_CARTE_PARTIE_MS);
      return texte;
    };
    const suivre = (lu, expr) => suivreTour({ lire: () => client.evaluer(expr), cliquer, image, journal: lu, geste: tache.geste, delaiMs: delaiDe(tache) });
    const envoyer = async (demande, rang) => {
      const envoi = await envoyerQuestion(client, demande);
      if (envoi !== ENVOYEE) return envoi;
      return rang === 0 || (await attendreCondition(client, exprAffichee(demande), DELAI_MODELE_MS)) ? null : "la demande n'apparaît pas dans le fil";
    };
    if (tache.demandes) {
      mesures = await jouerDemandes({
        demandes: tache.demandes, envoyer, suivre: (lu) => suivre(lu, exprTour(true)), journal, images, image,
        garder: (n) => copierProjet(espace.dossier, join(dossier, "etapes", String(n))),
      });
    } else {
      const echec = await envoyer(tache.demande, 0);
      if (echec) throw new Error(echec);
      mesures = await suivre(journal, EXPR_TOUR);
    }
    // Lue avant de fermer Kua : la fermeture coupe ce qui attendait encore.
    depense = depenseDe(journal());
    if (!(await joignable(acces.adresse))) mesures.passerelleTombee = true;
    await image("fin");
  } catch (erreur) {
    mesures = { ...mesures, fin: "panne", panne: erreur.message };
    if (etat.client) await image("panne").catch(() => {});
  } finally {
    etat.client?.fermer();
    etat.clientAgent?.fermer();
    await arreterKua(etat.processus);
    copierProjet(espace.dossier, join(dossier, "projet"));
    rmSync(espace.racine, { recursive: true, force: true, maxRetries: 5, retryDelay: 300 });
  }
  writeFileSync(join(dossier, "mesures.json"), JSON.stringify({ id: tache.id, nom: tache.nom, demande: tache.demande, ...mesures, ...depenseDe(journal()), sansReponseMs: depense.sansReponseMs, dernierRefus: depense.dernierRefus, images }, null, 2));
  console.log(`tâche « ${tache.id} » : ${mesures.fin}${mesures.panne ? ` (${mesures.panne})` : ""}, ${Math.round((mesures.dureeMs ?? 0) / 1000)} s, ${mesures.cartes?.length ?? 0} carte(s)`);
}

if (process.argv[1] && realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const [, , app, sortie, liste] = process.argv;
  const acces = JSON.parse(readFileSync(0, "utf8"));
  const demandees = liste.split(",").map((id) => [...TACHES, TACHE_CONTROLE].find((tache) => tache.id === id) ?? id);
  const inconnue = demandees.find((tache) => typeof tache === "string");
  if (inconnue) throw new Error(`tâche inconnue : ${inconnue}`);
  if (!existsSync(app)) throw new Error("application introuvable");
  const agent = lireIdentiteAgent(resolve(app));
  console.log(`agent : ${agent ? `${agent.id}@${agent.version}` : "aucun"}`);
  for (const [rang, tache] of demandees.entries()) await jouer(tache, rang + 1, realpathSync(app), resolve(sortie), acces);
  process.exit(0);
}
