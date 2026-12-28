// Je refuse la commande d'un agent secondaire, et tout s'arrête (décision 33, opencode/src/kua/refus-famille.ts), joué par
// le banc (mesurer-coque.mjs, qui passe ses outils en `banc`). L'agent principal lance deux agents secondaires : le premier
// demande une commande, qui affiche une carte ; le second lit sans fin un fichier, sans carte, chaque geste étant une
// demande au faux serveur. La carte là et un geste du second fait, un clic sur Refuser. Le juge est le journal du faux
// serveur et le disque : plus rien n'est demandé, ce qu'un nouveau message de l'utilisateur permet d'établir (sa réponse,
// que le faux modèle retarde de plusieurs gestes, arrive sans qu'aucun agent ait redemandé).
// agent-refus-famille-temoin : le même parcours avec `experimental.continue_loop_on_deny`, rien ne s'arrête. Doit sortir rouge.
import { existsSync } from "node:fs";
import { join } from "node:path";

export const MODE_FAMILLE = "agent-refus-famille";
export const MODE_TEMOIN = `${MODE_FAMILLE}-temoin`;
export const MOT = "kua-scenario:refus-famille";
export const QUESTIONS = {
  lancer: `${MOT} Lance deux agents.`,
  suite: `${MOT}-suite Et maintenant ?`,
};
export const FICHIER_REFUSE = "commande-refusee-famille.txt";
export const REPONSE_SUITE = "Réponse du faux modèle au message suivant.";
/** Ce que le second agent fait au plus : le témoin, où rien ne l'arrête, finit. */
export const GESTES_MAX = 60;
const DELAI_CARTE_MS = 60_000;
/** Le témoin n'est au repos qu'après tous les gestes du second agent. */
const DELAI_REPOS_MS = 150_000;
const DELAI_REPONSE_MS = 30_000;
const PAS_MS = 250;
const ROLES_ARRETES = { a: "l'agent refusé", b: "l'autre agent", principal: "l'ancien tour" };

/** Qui demande : « principal », « a », « b » ou « suite », d'après le dernier message de l'utilisateur portant un mot. */
export function roleDe(messages, textesDe) {
  for (const message of [...messages].reverse()) {
    if (message.role !== "user") continue;
    const texte = textesDe(message.content).join("\n");
    if (!texte.includes(MOT)) continue;
    return ["a", "b", "suite"].find((role) => texte.includes(`${MOT}-${role} `)) ?? "principal";
  }
  return null;
}

export function installerRefusFamille(banc) {
  const { ligne, ENVOYEE } = banc;
  const maintenant = () => (banc.maintenant ?? Date.now)() / 1000;
  const existe = banc.existe ?? existsSync;

  /** Les demandes du journal ; celles de service (titre, résumé), sans outils, ne comptent pas. */
  const demandes = (espace) => banc.lireJournalFaux(espace)
    .filter((r) => r.outils?.length > 0)
    .map(({ corps, horodatage }) => ({
      role: roleDe(corps?.messages ?? [], banc.textesDe),
      horodatage,
      geste: (corps?.messages ?? []).some((m) => m.role === "tool"),
    }));

  const compte = (liste) => liste.length
    ? Object.entries(ROLES_ARRETES).map(([role, nom]) => [liste.filter((d) => d.role === role).length, nom])
      .filter(([nombre]) => nombre > 0).map(([nombre, nom]) => `${nombre} de ${nom}`).join(", ")
    : "aucune";

  function jugerFamille({ envoi, clique, libelle, instantClic, repos, instantRepos, lancee, suite, reponse, demandes: recues }) {
    if (envoi !== ENVOYEE) return [ligne("famille : question", ENVOYEE, envoi, false)];
    const apresClic = recues.filter((d) => d.horodatage >= instantClic && (d.role === "a" || d.role === "principal"));
    const apresRepos = recues.filter((d) => instantRepos !== null && d.horodatage >= instantRepos && d.role in ROLES_ARRETES);
    return [
      ligne("famille : question", ENVOYEE, envoi, true),
      ligne("famille : un clic sur Refuser", libelle, clique ?? "bouton introuvable", clique === libelle),
      ligne("famille : après le refus, au repos", "Envoyer revenu, aucune activité", repos ? "au repos" : "travaille encore", repos),
      ligne("famille : la commande refusée", "jamais lancée", lancee ? "lancée" : "jamais lancée", !lancee),
      ligne("famille : après le clic, demandes de l'agent refusé et de l'ancien tour", "aucune", compte(apresClic), apresClic.length === 0),
      ligne("famille : le nouveau message", `réponse « ${REPONSE_SUITE} »`,
        suite !== ENVOYEE ? suite ?? "pas envoyé : jamais au repos" : reponse ? "reçue" : "jamais reçue", suite === ENVOYEE && reponse),
      ligne("famille : entre le repos et cette réponse, demandes de l'ancien travail", "aucune",
        !reponse ? "non établi sans la réponse" : compte(apresRepos), reponse && apresRepos.length === 0),
    ];
  }

  async function lire(fenetre, contexte) {
    const { etat, espace, options } = contexte;
    const client = etat.clientAgent;
    const libelle = banc.BOUTONS[options.langue ?? "fr"][1];
    const attendreFait = async (delai, fait) => {
      const fin = Date.now() + (contexte.delaiEtapeMs ?? delai);
      for (;;) {
        if (await fait()) return true;
        if (Date.now() >= fin) return false;
        await banc.attendre(PAS_MS);
      }
    };
    const envoi = await banc.envoyerQuestion(client, QUESTIONS.lancer);
    if (envoi !== ENVOYEE) return jugerFamille({ envoi });

    const sansOutil = () => banc.lireJournalFaux(espace).some((r) => r.absent?.length > 0);
    let carte = false;
    let second = false;
    await attendreFait(DELAI_CARTE_MS, async () => {
      carte = !!(await client.evaluer(banc.EXPR_CARTE_LA));
      second = demandes(espace).some((d) => d.role === "b" && d.geste);
      return (carte && second) || sansOutil();
    });
    if (sansOutil()) throw banc.panne("pas pu vérifier : l'agent ne propose pas au modèle les outils du parcours");
    if (!carte) throw banc.panne("pas pu vérifier : la carte d'accord du premier agent n'est jamais venue");
    if (!second) throw banc.panne("pas pu vérifier : le second agent n'a jamais fait un geste");

    const instantClic = maintenant();
    const clique = await banc.cliquerBoutonCarte(client, 1);
    const repos = await attendreFait(DELAI_REPOS_MS, async () =>
      !!(await client.evaluer(`(${banc.EXPR_ENVOYER}) && (${banc.EXPR_ACTIVITE_VISIBLE}) === 0`)));
    const instantRepos = repos ? maintenant() : null;
    const suite = repos ? await banc.envoyerQuestion(client, QUESTIONS.suite) : null;
    const reponse = suite === ENVOYEE && await attendreFait(DELAI_REPONSE_MS, async () =>
      !!(await client.evaluer(`(${banc.exprFilApresReprise(REPONSE_SUITE)})?.reponse === true`)));
    await banc.imageDe(etat, options, "refus-famille");
    return jugerFamille({
      envoi, clique, libelle, instantClic, repos, instantRepos, suite, reponse,
      lancee: existe(join(espace.dossier, FICHIER_REFUSE)), demandes: demandes(espace),
    });
  }

  const mesurer = async (fenetre, contexte) => {
    const vue = await banc.ouvrirVueAgent(contexte);
    return vue.pret ? [vue.resultat, ...await lire(fenetre, contexte)] : [vue.resultat];
  };
  const permission = { edit: "allow", bash: "ask" };
  for (const [mode, moteur] of [
    [MODE_FAMILLE, { permission }],
    [MODE_TEMOIN, { permission, reglages: { experimental: { continue_loop_on_deny: true } } }],
  ]) {
    banc.MODES.push(mode);
    banc.MODES_AGENT[mode] = { delaiMs: banc.delaiMs, langue: "fr", moteur };
    banc.MESURES[mode] = mesurer;
  }
  return { jugerFamille, lire };
}
