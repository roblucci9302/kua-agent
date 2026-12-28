// L'agent voit l'erreur de code qu'il vient d'écrire, puis la corrige (M12b-3c), joué par le banc (mesurer-coque.mjs, qui passe
// ses outils en `banc`). Le faux modèle lit un fichier du projet (le vérificateur se prépare), écrit un fichier neuf, jamais
// ouvert, avec une faute de type, le réécrit encore fautif tant que le retour de l'outil ne porte pas l'erreur (à froid, la
// première réponse peut manquer), puis le corrige. Il décide d'après ce qu'il reçoit (opencode/src/kua/erreurs-de-code.ts) ;
// le juge est son journal, le disque et l'écran.
// agent-erreurs-de-code : l'erreur exacte arrive avec sa ligne et son fichier ; corrigée, le retour n'en dit plus rien ; aucune
// carte, aucun onglet pour ce fichier.
// agent-erreurs-de-code-temoin : le même texte dans un .txt, que Kua ne vérifie pas. Le mode doit sortir rouge.
import { readFileSync } from "node:fs";
import { join } from "node:path";

export const MODE_ERREURS = "agent-erreurs-de-code";
export const MODE_TEMOIN = `${MODE_ERREURS}-temoin`;
export const NOM_FICHIER = "erreurs-du-banc";
export const MESSAGE_ERREUR = "Type 'string' is not assignable to type 'number'.";
const ENTETE = "// kua-banc : une faute de type\nexport const total: number = ";
export const CONTENUS = { douze: `${ENTETE}"douze"\n`, treize: `${ENTETE}"treize"\n`, corrige: `${ENTETE}12\n` };
export const TENTATIVES_MAX = 20;
export const REPONSE_CORRIGEE = "Réponse du faux modèle après la faute corrigée.";
export const REPONSE_JAMAIS = "Réponse du faux modèle : erreur jamais reçue.";
export const QUESTIONS = {
  ecrire: "kua-scenario:erreurs-de-code Écris le total.",
  temoin: "kua-scenario:erreurs-de-code-temoin Écris le total.",
};
/** La faute est à la deuxième ligne, sur le nom `total`. */
const PLACE = "ERROR [2:14]";
const DELAI_REPONSE_MS = 150_000;
const PAS_MS = 250;
/** Le fichier du projet que Kua ouvre au lancement : le voir prouve que la barre d'onglets se lit. */
const ONGLET_TEMOIN = "exemple.ts";
const EXPR_ONGLETS = `[...document.querySelectorAll('.part.editor .tabs-container .tab')].map((t) => (t.getAttribute('aria-label') ?? '') + ' ' + t.innerText)`;

export function installerErreursDeCode(banc) {
  const { ligne, ENVOYEE } = banc;
  const lireFichier = banc.lireFichier ?? ((chemin) => {
    try {
      return readFileSync(chemin, "utf8");
    } catch (erreur) {
      if (erreur.code === "ENOENT") return null;
      throw banc.panne(`pas pu vérifier : fichier illisible (${erreur.code ?? erreur.message})`);
    }
  });

  /** Les retours des écritures, lus dans la demande la plus longue de la question posée ; le premier retour est la lecture. */
  function ecrituresRecues(contexte, question) {
    let longue = [];
    for (const { corps } of banc.lireJournalFaux(contexte.espace)) {
      const messages = corps?.messages ?? [];
      const rang = messages.findLastIndex((m) => m.role === "user" && banc.textesDe(m.content).join("\n").includes(question));
      if (rang >= 0 && messages.length - rang > longue.length) longue = messages.slice(rang);
    }
    return longue.filter((m) => m.role === "tool").slice(1).map((m) => banc.textesDe(m.content).join("\n"));
  }

  function jugerErreurs({ envoi, ecritures, disque, carte, reponse, onglet }, fichier) {
    const rang = ecritures.findIndex((texte) => texte.includes(MESSAGE_ERREUR));
    const recue = rang >= 0 ? ecritures[rang] : null;
    const exacte = !!recue && recue.includes(`${PLACE} ${MESSAGE_ERREUR}`) && recue.includes(`/${fichier}">`);
    const tentatives = rang >= 0 ? rang + 1 : ecritures.length;
    const correction = rang >= 0 ? ecritures[rang + 1] : undefined;
    const propre = !!correction && correction.includes("Wrote file successfully.") && !/ERROR|Not checked/.test(correction);
    return [
      ligne("erreurs : question", ENVOYEE, envoi, envoi === ENVOYEE),
      ligne("erreurs : l'agent reçoit la faute", `« ${PLACE} ${MESSAGE_ERREUR} » dans ${fichier}`,
        exacte ? "reçue" : recue ? `reçue autrement : ${JSON.stringify(recue)}` : "jamais reçue", exacte),
      ligne("erreurs : tentatives avant de la recevoir", `au plus ${TENTATIVES_MAX}`, rang >= 0 ? String(tentatives) : `${tentatives}, sans la recevoir`,
        rang >= 0 && tentatives <= TENTATIVES_MAX),
      ligne("erreurs : après la correction", "ni ERROR ni Not checked",
        correction === undefined ? "aucune correction" : propre ? "rien" : JSON.stringify(correction), propre),
      ligne("erreurs : le fichier sur le disque", JSON.stringify(CONTENUS.corrige), disque === null ? "absent" : JSON.stringify(disque), disque === CONTENUS.corrige),
      ligne("erreurs : carte d'accord", "aucune", carte ? "une carte paraît" : "aucune", !carte),
      ligne("erreurs : réponse finale dans le fil", `« ${REPONSE_CORRIGEE} »`, reponse ? `« ${reponse} »` : "absente", reponse === REPONSE_CORRIGEE),
      ligne("erreurs : onglet du fichier", "jamais", onglet ? "un onglet paraît" : "jamais", !onglet),
    ];
  }

  async function lire(fenetre, contexte, { temoin = false } = {}) {
    const { etat, espace, options } = contexte;
    const client = etat.clientAgent;
    const fichier = `${NOM_FICHIER}.${temoin ? "txt" : "ts"}`;
    const question = temoin ? QUESTIONS.temoin : QUESTIONS.ecrire;
    const envoi = await banc.envoyerQuestion(client, question);
    const fin = Date.now() + (contexte.delaiEtapeMs ?? DELAI_REPONSE_MS);
    let carte = false;
    let reponse = null;
    let onglet = false;
    let barreLue = false;
    // Les onglets sont relevés pendant tout le travail, pas seulement à la fin.
    for (;;) {
      const onglets = await fenetre.evaluer(EXPR_ONGLETS);
      barreLue ||= onglets.some((nom) => nom.includes(ONGLET_TEMOIN));
      onglet ||= onglets.some((nom) => nom.includes(NOM_FICHIER));
      if (envoi !== ENVOYEE || carte || reponse || Date.now() >= fin) break;
      carte = !!(await client.evaluer(banc.EXPR_CARTE_LA));
      for (const texte of [REPONSE_CORRIGEE, REPONSE_JAMAIS])
        if (!reponse && await client.evaluer(`(${banc.exprFilApresReprise(texte)})?.reponse === true`)) reponse = texte;
      if (!carte && !reponse) await banc.attendre(PAS_MS);
    }
    if (banc.lireJournalFaux(espace).some((r) => r.absent?.includes("write") || r.absent?.includes("read")))
      throw banc.panne("pas pu vérifier : l'agent ne propose pas au modèle les outils de lecture et d'écriture");
    if (!barreLue) throw banc.panne(`pas pu vérifier : la barre d'onglets ne montre pas ${ONGLET_TEMOIN}`);
    await banc.imageDe(etat, options, "erreurs-de-code");
    return jugerErreurs({
      envoi, ecritures: ecrituresRecues(contexte, question), disque: lireFichier(join(espace.dossier, fichier)), carte, reponse, onglet,
    }, fichier);
  }

  const mesurer = (choix) => async (fenetre, contexte) => {
    const vue = await banc.ouvrirVueAgent(contexte);
    return vue.pret ? [vue.resultat, ...await lire(fenetre, contexte, choix)] : [vue.resultat];
  };
  // Rien sur la vérification dans les réglages : c'est le défaut de Kua qui répond.
  const moteur = { permission: { edit: "allow" } };
  for (const [mode, temoin] of [[MODE_ERREURS, false], [MODE_TEMOIN, true]]) {
    banc.MODES.push(mode);
    banc.MODES_AGENT[mode] = { delaiMs: banc.delaiMs, langue: "fr", moteur };
    banc.MESURES[mode] = mesurer({ temoin });
  }
  return { jugerErreurs, lire };
}
