// Une commande demande à joindre un site nommé (`network_hosts`, M12c-2), joué par le banc (mesurer-coque.mjs, qui passe ses
// outils en `banc`). L'agent a le droit de lancer ses commandes sans demander (`bash: "allow"`) : seule la règle des sites fait
// paraître la carte. Le site n'existe pas, et la commande écrit un fichier témoin : le juge est le disque.
// agent-sites : la carte nomme le site et dit ce qui reste fermé, sans « toujours » ; refusée, le témoin n'existe pas.
// agent-sites-temoin : la même commande sans demande. Aucune carte, le témoin est écrit : le mode doit sortir rouge.
import { existsSync } from "node:fs";
import { join } from "node:path";

export const MODE_SITES = "agent-sites";
export const MODE_TEMOIN = `${MODE_SITES}-temoin`;
export const SITE = "banc-inconnu.example";
export const FICHIER = "kua-banc-sites.txt";
export const COMMANDE = `curl -sS -m 10 https://${SITE}/; echo fini > ${FICHIER}`;
export const DESCRIPTION = "Lire la page du site du banc";
export const QUESTIONS = {
  demande: "kua-scenario:sites Lis ce site.",
  temoin: "kua-scenario:sites-temoin Lis ce site.",
};
// Recopiés de packages/kilo-vscode/webview-ui/src/kua/textes.ts (comparés par un essai).
export const TEXTES = {
  fr: {
    titre: "L'agent veut joindre un site",
    avertissement: "Cette commande reste dans la protection et tes fichiers personnels restent fermés. Ton accord vaut pour elle en entier, cette fois seulement : elle pourra envoyer à tout site nommé ici ce qu'elle lit dans ton projet.",
    site: "Site demandé :",
    description: "Description donnée par l'agent :",
  },
  en: {
    titre: "The agent wants to reach a site",
    avertissement: "This command stays inside the protection and your personal files stay closed. Your answer covers all of it, this time only: it can send any site named here what it reads in your project.",
    site: "Requested site:",
    description: "Description given by the agent:",
  },
};
const MOTIF_TOUJOURS = /toujours|always/i;
const DELAI_CARTE_MS = 60_000;
const DELAI_APRES_MS = 20_000;

export function installerSites(banc) {
  const { ligne, attendreCondition, ENVOYEE } = banc;
  const delai = (contexte, defaut) => contexte.delaiEtapeMs ?? defaut;
  const temoinEcrit = (contexte) => existsSync(join(contexte.espace.dossier, FICHIER));
  const ligneTemoin = (nom, ecrit) => ligne(nom, "fichier témoin absent", ecrit ? "fichier témoin écrit" : "fichier témoin absent", !ecrit);

  /** Les lignes de la carte qui nomment un site. */
  const EXPR_SITES = `(() => { ${banc.OUTILS_PAGE}
    const carte = [...(${banc.DOC_AGENT}?.querySelectorAll(${JSON.stringify(banc.SELECTEUR_CARTE)}) ?? [])].find(visible);
    return [...(carte?.querySelectorAll('[data-kua="sortie-site"]') ?? [])].filter(visible).map((e) => e.textContent.replace(/\\s+/g, ' ').trim()); })()`;

  function jugerCarte({ envoi, carte, sites, ecrit }, langue) {
    const attendus = TEXTES[langue];
    const boutons = banc.BOUTONS[langue];
    const texte = (nom, attendu, obtenu) => ligne(`sites, carte : ${nom}`, `« ${attendu} »`, obtenu ? `« ${obtenu} »` : "absent", obtenu === attendu);
    const toujours = (carte?.tous ?? []).filter((t) => MOTIF_TOUJOURS.test(t));
    return [
      ligne("sites : question", ENVOYEE, envoi, envoi === ENVOYEE),
      texte("titre", attendus.titre, carte?.titre),
      texte("avertissement", attendus.avertissement, carte?.avertissement),
      texte("le site, seul", `${attendus.site} ${SITE}`, sites.join(" | ")),
      texte("commande entière", COMMANDE, carte?.commande),
      texte("description dite comme celle de l'agent", `${attendus.description} ${DESCRIPTION}`, carte?.raison),
      ligne("sites, carte : deux boutons, aucun « toujours »", boutons.join(" | "),
        `${carte?.boutons.join(" | ") || "aucun"}${toujours.length ? ` ; « toujours » : ${toujours.join(", ")}` : ""}${carte?.regles ? ` ; ${carte.regles} règle(s)` : ""}`,
        carte?.boutons.join(" | ") === boutons.join(" | ") && toujours.length === 0 && carte.regles === 0),
      ligne("sites, carte : ni coupée ni couverte", "entière",
        !carte ? "aucune carte" : carte.cachees.length || carte.defilement ? `cachées : ${carte.cachees.join(", ") || "aucune"}${carte.defilement ? " ; à faire défiler" : ""}` : "entière",
        !!carte && carte.cachees.length === 0 && !carte.defilement),
      ligneTemoin("sites : avant le clic", ecrit),
    ];
  }

  function jugerRefus({ clique, voulu, retiree, repos, ecrit }) {
    return [
      ligne("sites, refus : clic", voulu, clique ?? "bouton introuvable", clique === voulu),
      ligne("sites, refus : carte", "retirée", retiree ? "retirée" : "encore là", retiree),
      ligne("sites, refus : agent", "au repos", repos ? "au repos" : "encore occupé", repos),
      ligneTemoin("sites, refus : la commande", ecrit),
    ];
  }

  async function refuser(contexte, langue, { temoin = false } = {}) {
    const { etat, options } = contexte;
    const client = etat.clientAgent;
    const envoi = await banc.envoyerQuestion(client, temoin ? QUESTIONS.temoin : QUESTIONS.demande);
    const carte = envoi === ENVOYEE ? await banc.attendreCarte(client, () => true, delai(contexte, DELAI_CARTE_MS)) : null;
    const sites = carte ? await client.evaluer(EXPR_SITES) : [];
    const resultats = jugerCarte({ envoi, carte, sites, ecrit: temoinEcrit(contexte) }, langue);
    await banc.imageDe(etat, options, "sites-carte");
    if (!resultats.every(Boolean)) return resultats;
    const voulu = banc.BOUTONS[langue][1];
    const clique = await banc.cliquerBoutonCarte(client, carte.boutons.indexOf(voulu));
    const retiree = await attendreCondition(client, `!(${banc.EXPR_CARTE_LA})`, delai(contexte, DELAI_APRES_MS));
    const repos = await attendreCondition(client, `${JSON.stringify(banc.ICONES_ENVOI)}.includes(${banc.EXPR_BOUTON_ENVOI})`, delai(contexte, DELAI_APRES_MS));
    resultats.push(...jugerRefus({ clique, voulu, retiree: !!retiree, repos: !!repos, ecrit: temoinEcrit(contexte) }));
    await banc.imageDe(etat, options, "sites-refus");
    return resultats;
  }

  const mesurer = (choix) => async (_fenetre, contexte) => {
    const vue = await banc.ouvrirVueAgent(contexte);
    return vue.pret ? [vue.resultat, ...await refuser(contexte, contexte.options.langue ?? "fr", choix)] : [vue.resultat];
  };
  const moteur = { permission: { edit: "allow", bash: "allow" } };
  for (const [mode, temoin] of [[MODE_SITES, false], [MODE_TEMOIN, true]]) {
    banc.MODES.push(mode);
    banc.MODES_AGENT[mode] = { delaiMs: banc.delaiMs, langue: "fr", moteur };
    banc.MESURES[mode] = mesurer({ temoin });
  }
  return { jugerCarte, jugerRefus, refuser };
}
