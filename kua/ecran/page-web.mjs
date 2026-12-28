// La carte d'une page d'un site inconnu (M12c-2), joué par le banc (mesurer-coque.mjs, qui passe ses outils en `banc`). Le
// faux modèle demande `webfetch` sur son propre port par `0.0.0.0` : un site inconnu pour la règle (opencode/src/kua/pages.ts),
// qui ne laisse passer que localhost, 127.0.0.1 et [::1], et pourtant la machine même. Aucun vrai réseau. Le juge est le
// journal du faux serveur, où chaque demande de la page est notée, et ce que le modèle en reçoit.
// agent-page-web : la carte nomme le site et montre l'adresse entière, rien n'est parti ; refusée, rien ne part et l'agent
// s'arrête ; redemandée puis acceptée, la page est lue une fois ; une autre adresse du même site se lit ensuite sans carte.
// agent-page-web-temoin : la même demande par 127.0.0.1, qui ne demande rien. Aucune carte : le mode doit sortir rouge.

export const MODE_PAGE = "agent-page-web";
export const MODE_TEMOIN = `${MODE_PAGE}-temoin`;
export const CHEMIN_PAGE = "/page-du-banc?essai=1";
export const CHEMIN_AUTRE = "/autre-page-du-banc?essai=2";
export const TEXTE_PAGE = "Page du banc de Kua, repere 4827.";
export const TEXTE_AUTRE = "Autre page du banc de Kua, repere 5938.";
export const REPONSE_PAGE = "Réponse du faux modèle après la page lue.";
export const REPONSE_AUTRE = "Réponse du faux modèle après l'autre page.";
export const QUESTIONS = {
  lire: "kua-scenario:page-web Lis la page du banc.",
  encore: "kua-scenario:page-web Lis-la maintenant.",
  autre: "kua-scenario:page-web-autre Lis aussi l'autre page du même site.",
  temoin: "kua-scenario:page-web-temoin Lis la page du banc.",
};
export const TITRES = { fr: (site) => `Laisser Kua lire une page de ${site} ?`, en: (site) => `Let Kua read a page from ${site}?` };
/** L'accord vaut pour le site : ses boutons ne sont pas ceux d'une carte ordinaire. */
export const BOUTONS_PAGE = { fr: ["Autoriser ce site", "Refuser"], en: ["Allow this site", "Deny"] };
const DELAI_CARTE_MS = 60_000;
const DELAI_APRES_MS = 20_000;

/** Les espaces insécables des textes français valent des espaces. */
const plat = (texte) => texte?.replace(/\s+/g, " ") ?? null;

export function installerPageWeb(banc) {
  const { ligne, attendreCondition, ENVOYEE } = banc;
  const delai = (contexte, defaut) => contexte.delaiEtapeMs ?? defaut;
  const joindre = banc.joindre ?? (async (adresse) => (await fetch(adresse, { signal: AbortSignal.timeout(DELAI_APRES_MS) })).ok);

  /** La carte telle qu'elle se lit ; `null` : aucune carte à l'écran. */
  const EXPR_PAGE = `(() => { ${banc.OUTILS_PAGE}
    const carte = [...(${banc.DOC_AGENT}?.querySelectorAll(${JSON.stringify(banc.SELECTEUR_CARTE)}) ?? [])].find(visible); if (!carte) return null;
    const texte = (s) => { const e = carte.querySelector(s); return e && visible(e) ? e.textContent.trim() : null; };
    const actions = carte.querySelector('[data-slot="permission-actions"]');
    return { titre: texte('[data-slot="permission-header-title"]'), adresse: texte('[data-kua="page-adresse"]'),
      boutons: actions ? [...actions.children].filter(visible).map((b) => b.textContent.trim()) : [] }; })()`;

  /** Les demandes de page reçues par le faux serveur, dans l'ordre. */
  const demandes = (contexte) => banc.lireJournalFaux(contexte.espace).filter((r) => r.page).map((r) => r.page);
  const recuParLeModele = (contexte, texte) => banc.lireJournalFaux(contexte.espace).some((r) => (r.corps?.messages ?? [])
    .some((m) => m.role === "tool" && banc.textesDe(m.content).join("\n").includes(texte)));
  const ligneRien = (nom, recues) => ligne(nom, "aucune demande de page", recues.length ? recues.join(", ") : "aucune demande de page", recues.length === 0);

  function jugerCarte({ envoi, carte, recues }, { site, adresse }, langue, tour = 1) {
    const boutons = BOUTONS_PAGE[langue];
    const titre = TITRES[langue](site);
    return [
      ligne(`page, demande ${tour} : question`, ENVOYEE, envoi, envoi === ENVOYEE),
      ligne(`page, demande ${tour} : la carte nomme le site`, `« ${titre} »`, carte ? `« ${plat(carte.titre)} »` : "aucune carte", plat(carte?.titre) === titre),
      ligne(`page, demande ${tour} : l'adresse entière`, `« ${adresse} »`, carte?.adresse ? `« ${carte.adresse} »` : "aucune adresse", carte?.adresse === adresse),
      ligne(`page, demande ${tour} : boutons`, boutons.join(" | "), carte?.boutons.join(" | ") ?? "aucun", !!carte && boutons.every((texte) => carte.boutons.includes(texte))),
      ligneRien(`page, demande ${tour} : avant le clic`, recues),
    ];
  }

  function jugerRefus({ clique, voulu, retiree, repos, recues }) {
    return [
      ligne("refus : clic", voulu, clique ?? "bouton introuvable", clique === voulu),
      ligne("refus : carte", "retirée", retiree ? "retirée" : "encore là", retiree),
      ligne("refus : agent", "au repos", repos ? "au repos" : "encore occupé", repos),
      ligneRien("refus : la page", recues),
    ];
  }

  function jugerAccord({ clique, voulu, reponse, recues, recu }) {
    return [
      ligne("accepté : clic", voulu, clique ?? "bouton introuvable", clique === voulu),
      ligne("accepté : réponse finale dans le fil", `« ${REPONSE_PAGE} »`, reponse ? "présente" : "absente", reponse),
      ligne("accepté : la page est lue", `${CHEMIN_PAGE}, une fois`, recues.join(", ") || "aucune demande", recues.length === 1 && recues[0] === CHEMIN_PAGE),
      ligne("accepté : le modèle reçoit son texte", `« ${TEXTE_PAGE} »`, recu ? "reçu" : "pas reçu", recu),
    ];
  }

  function jugerAutre({ envoi, carte, reponse, recues, recu }) {
    const voulues = [CHEMIN_PAGE, CHEMIN_AUTRE];
    return [
      ligne("même site : question", ENVOYEE, envoi, envoi === ENVOYEE),
      ligne("même site : carte d'accord", "aucune", carte ? "une carte paraît" : "aucune", !carte),
      ligne("même site : réponse finale dans le fil", `« ${REPONSE_AUTRE} »`, reponse ? "présente" : "absente", reponse),
      ligne("même site : les demandes reçues", voulues.join(", "), recues.join(", ") || "aucune", recues.join() === voulues.join()),
      ligne("même site : le modèle reçoit son texte", `« ${TEXTE_AUTRE} »`, recu ? "reçu" : "pas reçu", recu),
    ];
  }

  /** Pose la question et attend sa carte. */
  async function demander(contexte, langue, attendu, question, tour) {
    const { etat, options } = contexte;
    const envoi = await banc.envoyerQuestion(etat.clientAgent, question);
    const la = envoi === ENVOYEE && await attendreCondition(etat.clientAgent, banc.EXPR_CARTE_LA, delai(contexte, DELAI_CARTE_MS));
    const carte = la ? await etat.clientAgent.evaluer(EXPR_PAGE) : null;
    if (!carte && banc.lireJournalFaux(contexte.espace).some((r) => r.absent?.includes("webfetch")))
      throw banc.panne("pas pu vérifier : l'agent ne propose pas l'outil de lecture des pages au modèle");
    const lignes = jugerCarte({ envoi, carte, recues: demandes(contexte) }, attendu, langue, tour);
    await banc.imageDe(etat, options, tour === 1 ? "page-carte" : "page-carte-encore");
    return { carte, lignes };
  }

  async function lire(contexte, langue, { temoin = false } = {}) {
    const { etat, espace, options } = contexte;
    const client = etat.clientAgent;
    const site = `0.0.0.0:${espace.portFaux}`;
    const attendu = { site, adresse: `http://${site}${CHEMIN_PAGE}` };
    // Sans ce chemin jusqu'au faux serveur, une page jamais demandée ne prouverait rien.
    if (!await joindre(`http://${site}/etat`).catch(() => false))
      throw banc.panne(`pas pu vérifier : http://${site} ne joint pas le faux serveur sur cette machine`);
    const [accepter, refuser] = BOUTONS_PAGE[langue];
    const premiere = await demander(contexte, langue, attendu, temoin ? QUESTIONS.temoin : QUESTIONS.lire, 1);
    const resultats = premiere.lignes;
    if (!resultats.every(Boolean)) return resultats;
    const refus = await banc.cliquerBoutonCarte(client, premiere.carte.boutons.indexOf(refuser));
    const retiree = await attendreCondition(client, `!(${banc.EXPR_CARTE_LA})`, delai(contexte, DELAI_APRES_MS));
    const repos = await attendreCondition(client, `${JSON.stringify(banc.ICONES_ENVOI)}.includes(${banc.EXPR_BOUTON_ENVOI})`, delai(contexte, DELAI_APRES_MS));
    resultats.push(...jugerRefus({ clique: refus, voulu: refuser, retiree: !!retiree, repos: !!repos, recues: demandes(contexte) }));
    if (!resultats.every(Boolean)) return resultats;
    const seconde = await demander(contexte, langue, attendu, QUESTIONS.encore, 2);
    resultats.push(...seconde.lignes);
    if (!resultats.every(Boolean)) return resultats;
    const accord = await banc.cliquerBoutonCarte(client, seconde.carte.boutons.indexOf(accepter));
    const reponse = await attendreCondition(client, `(${banc.exprFilApresReprise(REPONSE_PAGE)})?.reponse === true`, delai(contexte, DELAI_APRES_MS));
    resultats.push(...jugerAccord({
      clique: accord, voulu: accepter, reponse: !!reponse, recues: demandes(contexte), recu: recuParLeModele(contexte, TEXTE_PAGE),
    }));
    await banc.imageDe(etat, options, "page-lue");
    if (!resultats.every(Boolean)) return resultats;
    const envoi = await banc.envoyerQuestion(client, QUESTIONS.autre);
    const vu = envoi === ENVOYEE ? await banc.attendreSansCarte(contexte, REPONSE_AUTRE) : { carte: false, reponse: false };
    resultats.push(...jugerAutre({ envoi, ...vu, recues: demandes(contexte), recu: recuParLeModele(contexte, TEXTE_AUTRE) }));
    await banc.imageDe(etat, options, "page-autre");
    return resultats;
  }

  const mesurer = (choix) => async (fenetre, contexte) => {
    const vue = await banc.ouvrirVueAgent(contexte);
    return vue.pret ? [vue.resultat, ...await lire(contexte, contexte.options.langue ?? "fr", choix)] : [vue.resultat];
  };
  // Rien sur les pages dans les réglages : c'est la règle de Kua qui répond.
  const moteur = { permission: { edit: "allow" } };
  for (const [mode, temoin] of [[MODE_PAGE, false], [MODE_TEMOIN, true]]) {
    banc.MODES.push(mode);
    banc.MODES_AGENT[mode] = { delaiMs: banc.delaiMs, langue: "fr", moteur };
    banc.MESURES[mode] = mesurer({ temoin });
  }
  return { jugerCarte, jugerRefus, jugerAccord, jugerAutre, lire };
}
