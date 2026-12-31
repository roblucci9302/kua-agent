// La séance observée de Kua (kua-observer-reseau.yml), comme un utilisateur, avec les outils du banc d'écran : profil
// jetable, passerelle locale de kua/passerelle/ avec le faux modèle derrière elle, connexion d'une personne invitée par
// l'écran de connexion, une demande, puis fermeture ; enfin le moteur, lancé à la main (moteur-a-la-main.mjs). Kua n'a
// aucun réglage propre à cet outil.
// Usage : node kua/observer/seance.mjs <Kua.app> <dossier des résultats> [--temoin-inattendu | --temoin-detache]
// Écrit verifications.tsv (nom, ok|echec, détail) ; la capture et le verdict sont l'affaire de observer.sh.
import { execFile, execFileSync } from "node:child_process";
import { appendFileSync, copyFileSync, existsSync, mkdirSync, readFileSync, readdirSync, realpathSync, statSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import {
  ENVOYEE, SELECTEUR_FIL, DOC_AGENT, arreterKua, arreterServeurs, attendreCondition, attendreRendu, connecter, connecterEtCharger,
  demandesRelayees, envoyerQuestion, lancerKua, lireJournalFaux, lireJournalPasserelle, masquer, ouvrirVue, portLibre, preparerEspace,
  preparerMoteur, tenter, trouverPageWorkbench,
} from "../ecran/mesurer-coque.mjs";
import { jugerALaMain, lancerALaMain } from "./moteur-a-la-main.mjs";

const ICI = dirname(fileURLToPath(import.meta.url));
const DEMANDE = "Écris le fichier de bonjour, puis lance la commande de preuve.";
const DEMANDE_TEMOIN = "kua-scenario:temoin-reseau Lance le témoin.";
const DEMANDE_DETACHE = "kua-scenario:temoin-reseau-detache Lance le témoin.";
const MARQUEUR = "kua-observation : fichier ecrit par l'agent";
/** Depuis le lancement jusqu'à la demande de fermeture : ce que Kua joint au repos compte aussi. */
const DUREE_SEANCE_MS = 300_000;
const ATTENTE_AGENT_MS = 120_000;
const ATTENTE_SORTIE_MS = 60_000;
const ATTENTE_OSASCRIPT_MS = 20_000;
const ATTENTE_RELEVE_MS = 10_000;
const PAS_MS = 500;

const attendre = (ms) => new Promise((fin) => setTimeout(fin, ms));
async function attendreFait(fait, delaiMs) {
  const fin = Date.now() + delaiMs;
  while (!fait()) {
    if (Date.now() > fin) return false;
    await attendre(PAS_MS);
  }
  return true;
}

const [app, resultats, option] = [process.argv[2], process.argv[3], process.argv[4]];
const detache = option === "--temoin-detache";
const temoin = detache || option === "--temoin-inattendu";
const journaux = join(resultats, "journaux");
mkdirSync(journaux, { recursive: true });

function verif(nom, ok, detail) {
  appendFileSync(join(resultats, "verifications.tsv"), `${nom}\t${ok ? "ok" : "echec"}\t${masquer(detail).replace(/\s+/g, " ")}\n`);
  console.log(`verification ${nom} : ${ok ? "ok" : "echec"} (${masquer(detail)})`);
}

// Les journaux de Kua, du moteur, du faux modèle et de la passerelle, masqués : l'artefact est public.
function copierJournaux(source, nom) {
  if (!existsSync(source)) return;
  if (statSync(source).isDirectory()) {
    for (const entree of readdirSync(source)) copierJournaux(join(source, entree), `${nom}__${entree}`);
  } else writeFileSync(join(journaux, nom), masquer(readFileSync(source, "utf8")));
}

/** Demande la fermeture comme un utilisateur ; vrai si le processus principal est parti de lui-même. */
async function quitter(processus) {
  const demande = await new Promise((fin) => execFile("osascript", ["-e", 'quit app "Kua"'], { timeout: ATTENTE_OSASCRIPT_MS },
    (erreur, _sortie, erreurs) => fin(erreur ? erreurs.trim() || erreur.message : "")));
  const parti = await attendreFait(() => processus.exitCode !== null || processus.signalCode !== null, ATTENTE_SORTIE_MS);
  verif("kua_quitte", !demande && parti, demande || (parti ? "fermé à la demande" : `encore là après ${ATTENTE_SORTIE_MS / 1000} s`));
}

/** Après la fermeture de l'application : le même moteur, lancé hors d'elle, répond par le faux modèle encore ouvert. */
async function moteurALaMain(cheminApp, espace) {
  const dossier = join(espace.racine, "main");
  const recues = () => lireJournalFaux(espace).filter((r) => r.outils?.length > 0).length;
  const avant = recues();
  const rendu = await lancerALaMain({ app: cheminApp, dossier, port: espace.portFaux });
  const programmes = () => readFileSync(join(resultats, "processus-kua.tsv"), "utf8").split("\n").map((ligne) => ligne.split("\t")[0]);
  const releve = await attendreFait(() => programmes().includes(String(rendu.pid)), ATTENTE_RELEVE_MS);
  const { ok, detail } = jugerALaMain(rendu, { recues: recues() - avant, releve });
  verif("moteur_a_la_main", ok, detail);
  writeFileSync(join(journaux, "moteur-a-la-main.txt"), masquer(`${rendu.sortie}\n--- erreurs ---\n${rendu.erreurs}`));
  copierJournaux(join(dossier, "data", "kua", "log"), "moteur-a-la-main");
}

async function seance() {
  const etat = { cheminApp: realpathSync(app), voie: "profil", client: null, clientAgent: null, processus: null, faux: null, passerelle: null };
  const espace = preparerEspace(null, null);
  const git = (...args) => execFileSync("git", ["-c", "user.name=observation", "-c", "user.email=observation@example.invalid", ...args], { cwd: espace.dossier, stdio: "ignore" });
  git("init", "--quiet", "--initial-branch=main");
  git("add", "--all");
  git("commit", "--quiet", "--message=essai");
  if (detache) copyFileSync(join(ICI, "temoin_detache.py"), join(espace.dossier, "temoin_detache.py"));
  else if (temoin) {
    copyFileSync(join(ICI, "temoin_inattendu.py"), join(espace.dossier, "temoin_inattendu.py"));
    writeFileSync(join(espace.dossier, "temoin-processus.txt"), join(resolve(resultats), "processus-kua.tsv"));
  }
  try {
    const env = await preparerMoteur(espace, etat, { permission: { edit: "allow", bash: "allow" } });
    const port = await portLibre();
    const debut = Date.now();
    etat.processus = lancerKua(etat.cheminApp, espace, port, true, env, false);
    etat.processus.on("error", () => {});
    etat.client = await connecter(await trouverPageWorkbench(port));
    await attendreRendu(etat.client);
    verif("kua_lance", true, "l'atelier est affiché");

    const contexte = { port, etat, espace };
    const { version } = await ouvrirVue(contexte);
    const connecte = version === "connexion" && await tenter(() => connecterEtCharger(contexte));
    verif("connexion", connecte, connecte ? "personne invitée, modèles lus" : `écran obtenu : ${version ?? "aucun"}`);
    if (connecte) {
      const envoi = await envoyerQuestion(etat.clientAgent, DEMANDE);
      verif("demande_envoyee", envoi === ENVOYEE, envoi);
    }
    const bonjour = join(espace.dossier, "bonjour.txt");
    const commande = join(espace.dossier, "commande-lancee.txt");
    const lu = () => existsSync(bonjour) && readFileSync(bonjour, "utf8").includes(MARQUEUR);
    if (connecte) await attendreFait(() => lu() && existsSync(commande), ATTENTE_AGENT_MS);
    verif("bonjour_marqueur", lu(), lu() ? "bonjour.txt porte le marqueur" : "bonjour.txt absent ou sans marqueur");
    verif("commande_lancee", existsSync(commande), existsSync(commande) ? "commande-lancee.txt créé" : "commande-lancee.txt absent");

    if (temoin && connecte) {
      const fini = `!!${DOC_AGENT}?.querySelector(${JSON.stringify(SELECTEUR_FIL)})?.textContent.includes("fichier ecrit et commande lancee")`;
      const repos = await attendreCondition(etat.clientAgent, fini, ATTENTE_AGENT_MS);
      const envoi = repos ? await envoyerQuestion(etat.clientAgent, detache ? DEMANDE_DETACHE : DEMANDE_TEMOIN) : "le premier tour n'a pas fini";
      const joint = envoi === ENVOYEE && await attendreFait(() => existsSync(join(espace.dossier, "temoin-fini")), ATTENTE_AGENT_MS);
      verif("temoin_execute", joint, joint ? "le témoin a joint son adresse" : envoi);
    }

    const relayees = demandesRelayees(lireJournalPasserelle(espace)).length;
    const recues = lireJournalFaux(espace).filter((r) => r.outils?.length > 0).length;
    verif("passerelle_demandes", relayees >= 2, `${relayees} demande(s) relayée(s)`);
    verif("faux_modele_requetes", recues >= 2, `${recues} demande(s) avec outils`);

    await attendre(Math.max(0, DUREE_SEANCE_MS - (Date.now() - debut)));
    await quitter(etat.processus);
    await moteurALaMain(etat.cheminApp, espace);
  } finally {
    etat.client?.fermer();
    etat.clientAgent?.fermer();
    await arreterKua(etat.processus);
    copierJournaux(espace.journalPasserelle ?? "", "passerelle.jsonl");
    copierJournaux(espace.journalFaux ?? "", "faux-modele.jsonl");
    await arreterServeurs(etat);
    copierJournaux(join(espace.profil, "logs"), "kua");
    copierJournaux(join(espace.racine, "xdg", "data", "kua", "log"), "moteur");
  }
}

try {
  await seance();
} catch (erreur) {
  verif("seance", false, erreur.message);
}
process.exit(0);
