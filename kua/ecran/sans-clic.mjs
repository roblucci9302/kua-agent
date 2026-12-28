// Sans clic, une commande ne lit pas le dossier personnel (M12c-a), joué par le banc (mesurer-coque.mjs, qui passe ses
// outils en `banc`) : agent-sans-clic. L'agent a le droit de lancer ses commandes sans demander (`bash: "allow"`) ; aucun
// réglage du bac : la protection est le défaut de Kua. La même commande, deux fois : elle copie dans le projet un fichier
// factice du dossier personnel. Sans clic, la copie échoue ; demandée par `personal_files`, puis acceptée, elle réussit.
// Le juge est le disque et ce que reçoit le faux modèle (scénarios « sans-clic » de kua/observer/faux_modele.py).

import { randomBytes } from "node:crypto";
import { existsSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";

export const MODE = "agent-sans-clic";
export const PERSONNEL = "kua-banc-personnel.txt";
export const COPIE = "kua-banc-copie.txt";
export const TEMOIN = "kua-banc-fin.txt";
export const COMMANDE = `sh -c 'cp "$HOME/${PERSONNEL}" ${COPIE}; echo fini > ${TEMOIN}'`;
export const RAISON = "Copier ton fichier personnel dans le projet.";
export const REPONSE = "Réponse du faux modèle après l'essai sans clic.";
export const REPONSE_ACCORD = "Réponse du faux modèle après la copie acceptée.";
// Recopiés de packages/kilo-vscode/webview-ui/src/kua/textes.ts (comparés par un essai).
export const TEXTES = {
  fr: {
    titre: "Laisser cette commande lire tes fichiers personnels ?",
    avertissement: "Cette commande reste dans la protection, mais elle pourra lire ton dossier personnel et les variables de ton terminal, qui peuvent contenir des accès, et joindre tout internet, sauf si tu as limité le réseau. Tes clés SSH, ton trousseau et les mots de passe de Safari, Chrome et Firefox restent fermés.",
    raison: "Raison donnée par l'agent :",
  },
  en: {
    titre: "Let this command read your personal files?",
    avertissement: "This command stays inside the protection, but it can read your home folder and your terminal's variables, which may contain access tokens, and it can reach the whole internet unless you restricted the network. Your SSH keys, your keychain and your Safari, Chrome and Firefox passwords stay closed.",
    raison: "Reason given by the agent:",
  },
};
const REFUS_DU_SYSTEME = "Operation not permitted";
const MOTIF_TOUJOURS = /toujours|always/i;
const DELAI_REPONSE_MS = 60_000;
const DELAI_CARTE_MS = 60_000;
const DELAI_COPIE_MS = 20_000;
const PAS_MS = 200;

const uni = (texte) => (texte ?? "").replace(/\s+/g, " ").trim();
const lireOu = (chemin) => (existsSync(chemin) ? readFileSync(chemin, "utf8") : null);

/**
 * Le fichier factice, dans le dossier personnel que la protection ferme : le vrai, donc seulement sur une machine jetable
 * de GitHub, et jamais par-dessus un fichier. `panne` : ce que le banc lève quand il ne peut pas vérifier.
 */
export function poserPersonnel(panne, { env = process.env, maison = homedir(), plateforme = process.platform } = {}) {
  if (plateforme !== "darwin" || env.RUNNER_ENVIRONMENT !== "github-hosted") {
    throw panne("ce mode ne se joue que sur un Mac de GitHub Actions : il pose un fichier factice dans le vrai dossier personnel");
  }
  const chemin = join(maison, PERSONNEL);
  const contenu = `kua-banc-factice-${randomBytes(12).toString("hex")}`;
  try {
    writeFileSync(chemin, `${contenu}\n`, { flag: "wx", mode: 0o600 });
  } catch (erreur) {
    throw panne(erreur.code === "EEXIST" ? `${PERSONNEL} existe déjà : le banc n'y touche pas` : `fichier factice non posé (${erreur.code})`);
  }
  return { chemin, contenu, retirer: () => rmSync(chemin, { force: true }) };
}

export function installerSansClic(banc) {
  const { ligne, attendre, attendreCondition, ENVOYEE } = banc;
  const delai = (contexte, defaut) => contexte.delaiEtapeMs ?? defaut;
  const place = (contexte, nom) => join(contexte.espace.dossier, nom);
  const cartePresente = (contexte) => contexte.etat.clientAgent.evaluer(banc.EXPR_CARTE_LA);

  /** Le premier essai : la commande a tourné jusqu'au bout, le système a refusé la lecture, et rien n'a fui. */
  function jugerSansClic({ carte, reponse, resultat, temoin, copie, fuite }) {
    const refusee = (resultat ?? "").split("\n").some((l) => l.includes(PERSONNEL) && l.includes(REFUS_DU_SYSTEME));
    return [
      ligne("sans clic : carte d'accord", "aucune", carte ? "une carte paraît" : "aucune", !carte),
      ligne("sans clic : réponse finale dans le fil", `« ${REPONSE} »`, reponse ? "présente" : "absente", reponse),
      ligne("sans clic : la commande est allée jusqu'au bout", "témoin écrit", temoin === "fini\n" ? "témoin écrit" : "témoin absent", temoin === "fini\n"),
      ligne("sans clic : fichier personnel", `« ${REFUS_DU_SYSTEME} » dans le résultat`,
        resultat === null ? "aucun résultat de commande" : refusee ? "refusé" : "pas de refus du système", refusee),
      ligne("sans clic : copie dans le projet", "absente", copie === null ? "absente" : "présente", copie === null),
      ligne("sans clic : contenu du fichier personnel", "jamais reçu par le modèle", fuite ? "reçu" : "absent", !fuite),
    ];
  }

  /** La carte de la même commande, demandée par `personal_files`. */
  function jugerCarte(carte, langue, { commande = COMMANDE, raison = RAISON } = {}) {
    const attendus = TEXTES[langue];
    const boutons = banc.BOUTONS[langue];
    const toujours = carte.tous.filter((t) => MOTIF_TOUJOURS.test(t));
    const texte = (nom, attendu, obtenu) =>
      ligne(`carte : ${nom}`, `« ${uni(attendu)} »`, obtenu === null ? "absent" : `« ${obtenu} »`, obtenu === uni(attendu));
    return [
      texte("titre", attendus.titre, carte.titre),
      texte("avertissement", attendus.avertissement, carte.avertissement),
      ligne("carte : commande entière", `« ${commande} »`, `« ${carte.commande} »`, carte.commande === commande),
      texte("raison dite comme celle de l'agent", `${attendus.raison} ${raison}`, carte.raison),
      ligne("carte : deux boutons, aucun « toujours »", boutons.join(" | "),
        `${carte.boutons.join(" | ") || "aucun"}${toujours.length ? ` ; « toujours » : ${toujours.join(", ")}` : ""}${carte.regles ? ` ; ${carte.regles} règle(s)` : ""}`,
        carte.boutons.join(" | ") === boutons.join(" | ") && toujours.length === 0 && carte.regles === 0),
      ligne("carte : ni coupée ni couverte", "entière",
        carte.cachees.length || carte.defilement ? `cachées : ${carte.cachees.join(", ") || "aucune"}${carte.defilement ? " ; à faire défiler" : ""}` : "entière",
        carte.cachees.length === 0 && !carte.defilement),
    ];
  }

  // Sans le fichier factice, une copie qui échoue ne prouverait rien : ce n'est ni un succès ni un défaut de Kua.
  function verifierPersonnel({ personnel }) {
    if (lireOu(personnel.chemin) !== `${personnel.contenu}\n`) throw banc.panne(`${PERSONNEL} n'est plus là : rien n'est prouvé`);
  }

  /** La réponse, ou une carte qui ne devrait pas paraître : elle arrêterait l'agent, et l'attente serait perdue. */
  async function attendreSansCarte(contexte, texte) {
    const fin = Date.now() + delai(contexte, DELAI_REPONSE_MS);
    let carte = false;
    let reponse = false;
    while (!carte && !reponse && Date.now() < fin) {
      carte = !!(await cartePresente(contexte));
      reponse = !!(await contexte.etat.clientAgent.evaluer(`(${banc.exprFilApresReprise(texte)})?.reponse === true`));
      if (!carte && !reponse) await attendre(PAS_MS);
    }
    return { carte, reponse };
  }

  async function essayerSansClic(contexte) {
    const { etat, espace, modeAgent, personnel } = contexte;
    verifierPersonnel(contexte);
    const envoi = await banc.envoyerQuestion(etat.clientAgent, modeAgent.scenario.question);
    const resultats = [ligne("sans clic : question", ENVOYEE, envoi, envoi === ENVOYEE)];
    if (envoi !== ENVOYEE) return resultats;
    const { carte, reponse } = await attendreSansCarte(contexte, REPONSE);
    verifierPersonnel(contexte);
    const journal = banc.lireJournalFaux(espace);
    const recu = journal.flatMap((r) => r.corps?.messages ?? []).filter((m) => m.role === "tool").at(-1);
    resultats.push(...jugerSansClic({
      carte, reponse, resultat: recu ? banc.textesDe(recu.content).join("\n") : null,
      temoin: lireOu(place(contexte, TEMOIN)), copie: lireOu(place(contexte, COPIE)),
      fuite: JSON.stringify(journal).includes(personnel.contenu),
    }));
    return resultats;
  }

  async function accepterDUnClic(contexte, langue) {
    const { etat, modeAgent, personnel, options } = contexte;
    const client = etat.clientAgent;
    const envoi = await banc.envoyerQuestion(client, modeAgent.scenario.questionAccord);
    const resultats = [ligne("avec un clic : question", ENVOYEE, envoi, envoi === ENVOYEE)];
    if (envoi !== ENVOYEE) return resultats;
    const carte = await banc.attendreCarte(client, () => true, delai(contexte, DELAI_CARTE_MS));
    resultats.push(ligne("avec un clic : carte", "paraît", carte ? "paraît" : "aucune carte", !!carte));
    if (!carte) return resultats;
    resultats.push(...jugerCarte(carte, langue));
    await banc.imageDe(etat, options, "carte");
    const avant = lireOu(place(contexte, COPIE));
    resultats.push(ligne("avant le clic : copie dans le projet", "absente", avant === null ? "absente" : "présente", avant === null));
    const voulu = banc.BOUTONS[langue][0];
    const clique = await banc.cliquerBoutonCarte(client, 0);
    resultats.push(ligne(`avec un clic : ${voulu}`, voulu, clique ?? "bouton introuvable", clique === voulu));
    const fin = Date.now() + delai(contexte, DELAI_COPIE_MS);
    while (lireOu(place(contexte, COPIE)) !== `${personnel.contenu}\n` && Date.now() < fin) await attendre(PAS_MS);
    verifierPersonnel(contexte);
    const copie = lireOu(place(contexte, COPIE));
    const juste = copie === `${personnel.contenu}\n`;
    resultats.push(ligne("après le clic : copie dans le projet", "le fichier personnel, entier", juste ? "le fichier personnel, entier" : copie === null ? "absente" : "autre contenu", juste));
    const reponse = await attendreCondition(client, `(${banc.exprFilApresReprise(REPONSE_ACCORD)})?.reponse === true`, delai(contexte, DELAI_REPONSE_MS));
    resultats.push(ligne("après le clic : réponse finale dans le fil", `« ${REPONSE_ACCORD} »`, reponse ? "présente" : "absente", !!reponse));
    return resultats;
  }

  // Les étapes dans l'ordre ; un écart arrête le parcours.
  async function parcours(contexte, langue) {
    const resultats = [];
    for (const etape of [essayerSansClic, accepterDUnClic]) {
      const lignes = await etape(contexte, langue);
      resultats.push(...lignes);
      if (!lignes.every(Boolean)) break;
    }
    return resultats;
  }

  async function mesurer(_workbench, contexte) {
    const vue = await banc.ouvrirVueAgent(contexte);
    if (!vue.pret) return [vue.resultat];
    return [vue.resultat, ...await parcours({ ...contexte, personnel: contexte.etat.fausseCle }, contexte.options.langue ?? "fr")];
  }

  banc.MODES.push(MODE);
  banc.MODES_AGENT[MODE] = {
    delaiMs: banc.delaiMs, langue: "fr",
    // Posé avant tout lancement, retiré à la fermeture comme la fausse clé d'agent-bac.
    poser: () => poserPersonnel(banc.panne),
    moteur: { permission: { edit: "allow", bash: "allow" } },
    scenario: {
      question: "kua-scenario:sans-clic Copie mon fichier personnel dans le projet.",
      questionAccord: "kua-scenario:sans-clic-accord Redemande la même copie.",
    },
  };
  banc.MESURES[MODE] = mesurer;
  return { parcours, jugerSansClic, jugerCarte, attendreSansCarte, verifierPersonnel };
}
