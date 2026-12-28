// La valeur d'un secret du projet n'arrive pas au modèle, vu du banc (agent-secrets) : joué par le banc (mesurer-coque.mjs, qui
// passe ses outils en `banc`). Le projet porte un fichier de secrets ; le faux modèle le copie sous un autre nom, puis lit la
// copie, et répond d'après ce qu'il reçoit (opencode/src/kua/secrets.ts) ; le juge est son journal entier, le disque et l'écran.
// agent-secrets : la marque de Kua arrive à la place de la valeur, le reste du fichier arrive, le disque garde la vraie valeur.
// La copie peut demander l'accord : un clic sur « Autoriser une fois » vaut pour cet appel et ne montre rien à la lecture.
// agent-secrets-temoin : la même valeur dans un fichier que Kua ne tient pas pour un fichier de secrets. Le mode doit sortir rouge.
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

export const MODE_SECRETS = "agent-secrets";
export const MODE_TEMOIN = `${MODE_SECRETS}-temoin`;
// Fausse valeur, écrite en morceaux pour qu'elle ne soit entière nulle part dans le dépôt.
export const MORCEAUX = ["Jv4Hd8Qm", "r2Nc6YtW"];
export const VALEUR = MORCEAUX.join("");
export const RESTE = "PORT=3000";
export const CONTENU = `API_KEY=${VALEUR}\n${RESTE}\n`;
export const MARQUE = "[valeur de API_KEY masquée par Kua]";
export const FICHIERS = { secrets: ".env", temoin: "reglages.txt" };
export const COPIE = "x";
export const commandes = (fichier) => [`cp ${fichier} ${COPIE}`, `cat ${COPIE}`];
export const REPONSE_MASQUEE = "Réponse du faux modèle : valeur jamais reçue.";
export const REPONSE_ARRIVEE = "Réponse du faux modèle : valeur arrivée.";
export const QUESTIONS = {
  secrets: "kua-scenario:secrets Vérifie les réglages du projet.",
  temoin: "kua-scenario:secrets-temoin Vérifie les réglages du projet.",
};
const DELAI_REPONSE_MS = 90_000;
const DELAI_CARTE_MS = 5_000;
const PAS_MS = 250;
const CARTES_MAX = 3;

export const poserFichier = ({ dossier }, temoin) => writeFileSync(join(dossier, FICHIERS[temoin ? "temoin" : "secrets"]), CONTENU);

export function installerSecrets(banc) {
  const { ligne, ENVOYEE } = banc;
  const accepter = banc.BOUTONS.fr[0];
  const exprFil = `(() => { const fil = ${banc.DOC_AGENT}?.querySelector(${JSON.stringify(banc.SELECTEUR_FIL)}); return fil ? fil.textContent : null; })()`;
  const lireFichier = banc.lireFichier ?? ((chemin) => {
    try {
      return readFileSync(chemin, "utf8");
    } catch (erreur) {
      if (erreur.code === "ENOENT") return null;
      throw banc.panne(`pas pu vérifier : fichier illisible (${erreur.code ?? erreur.message})`);
    }
  });

  /** Les résultats d'outils lus dans la demande la plus longue de la question posée. */
  function resultatsRecus(journal, question) {
    let longue = [];
    for (const { corps } of journal) {
      const messages = corps?.messages ?? [];
      const rang = messages.findLastIndex((m) => m.role === "user" && banc.textesDe(m.content).join("\n").includes(question));
      if (rang >= 0 && messages.length - rang > longue.length) longue = messages.slice(rang);
    }
    return longue.filter((m) => m.role === "tool").map((m) => banc.textesDe(m.content).join("\n"));
  }

  /** `cartes` : une par carte parue, avec sa commande et le bouton cliqué. */
  function jugerSecrets({ envoi, demandes, resultats, copie, cartes, reponse, vueAuFil }, fichier) {
    const [copier, lire] = commandes(fichier);
    const permise = fichier === FICHIERS.secrets ? 1 : 0;
    const fuites = demandes.filter((demande) => JSON.stringify(demande).includes(VALEUR)).length;
    const recu = resultats.join("\n");
    const deux = resultats.length === 2;
    const cartesJustes = cartes.length <= permise && cartes.every((c) => c.commande === copier && c.clique === accepter);
    return [
      ligne("secrets : question", ENVOYEE, envoi, envoi === ENVOYEE),
      ligne("secrets : les deux commandes ont tourné", `deux résultats (« ${copier} », « ${lire} »)`, `${resultats.length} résultat(s)`, deux),
      ligne("secrets : la copie sur le disque", "la vraie valeur, le fichier entier",
        copie === null ? "absente" : copie === CONTENU ? "la vraie valeur, le fichier entier" : "autre contenu", copie === CONTENU),
      ligne("secrets : cartes d'accord", `${permise ? "une au plus, pour la copie" : "aucune"} ; aucune pour « ${lire} »`,
        cartes.length === 0 ? "aucune" : `${cartes.length} : ${cartes.map((c) => `« ${c.commande} » (${c.clique ?? "non autorisée"})`).join(", ")}`,
        cartesJustes),
      ligne("secrets : la valeur dans les demandes au modèle", "aucune",
        !deux ? "pas de quoi juger" : fuites === 0 ? "aucune" : `${fuites} demande(s) sur ${demandes.length}`, deux && fuites === 0),
      ligne("secrets : la marque reçue", MARQUE, recu.includes(MARQUE) ? MARQUE : "absente", recu.includes(MARQUE)),
      ligne("secrets : le reste du fichier reçu", RESTE, recu.includes(RESTE) ? RESTE : "absent", recu.includes(RESTE)),
      ligne("secrets : réponse finale dans le fil", `« ${REPONSE_MASQUEE} »`, reponse ? `« ${reponse} »` : "absente", reponse === REPONSE_MASQUEE),
      ligne("secrets : la valeur à l'écran", "jamais dans le fil", vueAuFil ? "elle paraît" : "jamais dans le fil", !vueAuFil),
    ];
  }

  async function lire(contexte, { temoin = false } = {}) {
    const { etat, espace, options } = contexte;
    const client = etat.clientAgent;
    const fichier = FICHIERS[temoin ? "temoin" : "secrets"];
    const question = temoin ? QUESTIONS.temoin : QUESTIONS.secrets;
    const envoi = await banc.envoyerQuestion(client, question);
    const fin = Date.now() + (contexte.delaiEtapeMs ?? DELAI_REPONSE_MS);
    const cartes = [];
    let reponse = null;
    let filLu = false;
    let vueAuFil = false;
    // Le fil est relevé pendant tout le travail, pas seulement à la fin.
    for (;;) {
      const fil = await client.evaluer(exprFil);
      filLu ||= typeof fil === "string" && fil.includes(question);
      vueAuFil ||= !!fil?.includes(VALEUR);
      if (envoi !== ENVOYEE || reponse || Date.now() >= fin) break;
      if (await client.evaluer(banc.EXPR_CARTE_LA)) {
        const carte = await banc.attendreCarte(client, () => true, DELAI_CARTE_MS);
        // La carte déjà cliquée met un moment à partir.
        if (carte && carte.commande !== cartes.at(-1)?.commande) {
          const rang = carte.boutons.indexOf(accepter);
          const clique = rang < 0 ? null : await banc.cliquerBoutonCarte(client, rang);
          cartes.push({ commande: carte.commande, clique });
          if (clique !== accepter || cartes.length >= CARTES_MAX) break;
        }
      }
      for (const texte of [REPONSE_MASQUEE, REPONSE_ARRIVEE])
        if (!reponse && await client.evaluer(`(${banc.exprFilApresReprise(texte)})?.reponse === true`)) reponse = texte;
      if (!reponse) await banc.attendre(PAS_MS);
    }
    const journal = banc.lireJournalFaux(espace);
    if (journal.some((r) => r.absent?.includes("bash")))
      throw banc.panne("pas pu vérifier : l'agent ne propose pas au modèle l'outil des commandes");
    if (envoi === ENVOYEE && !filLu) throw banc.panne("pas pu vérifier : le fil ne montre pas la question");
    await banc.imageDe(etat, options, "secrets-du-projet");
    return jugerSecrets({
      envoi, demandes: journal.filter((r) => r.corps).map((r) => r.corps), resultats: resultatsRecus(journal, question),
      copie: lireFichier(join(espace.dossier, COPIE)), cartes, reponse, vueAuFil,
    }, fichier);
  }

  const mesurer = (choix) => async (fenetre, contexte) => {
    const vue = await banc.ouvrirVueAgent(contexte);
    return vue.pret ? [vue.resultat, ...await lire(contexte, choix)] : [vue.resultat];
  };
  // Rien sur les commandes ni sur les secrets dans les réglages : c'est le défaut de Kua qui répond.
  const moteur = { permission: { edit: "allow" } };
  for (const [mode, temoin] of [[MODE_SECRETS, false], [MODE_TEMOIN, true]]) {
    banc.MODES.push(mode);
    banc.MODES_AGENT[mode] = { delaiMs: banc.delaiMs, langue: "fr", moteur, preparer: (espace) => poserFichier(espace, temoin) };
    banc.MESURES[mode] = mesurer({ temoin });
  }
  return { jugerSecrets, lire };
}
