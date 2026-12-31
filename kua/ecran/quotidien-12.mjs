// Recherche sur le web, jouée par le banc (mesurer-coque.mjs, qui passe ses outils en `banc`) : le faux modèle demande
// `websearch`, le service est le VRAI (Parallel, puis Exa), gratuit et sans clé ; jugé sur la carte d'accord et sur ce
// que reçoit le faux modèle. Témoin « -temoin » : le même parcours, je refuse la carte ; la ligne des résultats, et elle
// seule, DOIT sortir rouge. Un geste impossible ou un service en panne : « pas pu vérifier », jamais rouge.

import { textesRecus } from "./conversation.mjs";

const RECHERCHE = "agent-recherche-web";
export const LIGNES_TEMOIN = { [RECHERCHE]: ["les résultats arrivent à l'agent"] };

const DELAI_CARTE_MS = 60_000;
// Deux services essayés l'un après l'autre, 25 s chacun au plus (tool/websearch.ts).
const DELAI_REPONSE_MS = 90_000;
const DELAI_RESEAU_MS = 20_000;

// Les mêmes textes que faux_modele.py. Une question banale : elle part chez un vrai service.
export const QUESTION = "Visual Studio Code release notes";
export const FIN_RECHERCHE = "RECHERCHE-FIN-BANC";
const DEMANDE_RECHERCHE = "RECHERCHE-DEMANDE";

// --- Le vrai service -------------------------------------------------------------------------------------------------
// Les adresses de tool/mcp-websearch.ts. Toute réponse sauf une panne ou une limite dit que le service est là.
const SERVICES = ["https://search.parallel.ai/mcp", "https://mcp.exa.ai/mcp"];
const repond = async (adresse) => {
  const { status } = await fetch(adresse, { signal: AbortSignal.timeout(DELAI_RESEAU_MS) });
  if (status >= 500 || status === 429) throw new Error(`${adresse} : ${status}`);
  return true;
};
export const joignable = () => Promise.any(SERVICES.map(repond)).catch(() => false);

// Les débuts des phrases que Kua rend au modèle sans résultat (kua/recherche.ts).
export const PHRASES_SERVICE = ["Web search is not answering right now", "No search results found. Please try a different query."];
const ADRESSE = /https:\/\//;
/** Le service n'a rien donné : ce n'est ni un succès ni un défaut de Kua. */
export const serviceEnPanne = (texte) => PHRASES_SERVICE.some((p) => texte.includes(p))
  || (!ADRESSE.test(texte) && /rate.?limit|\b429\b|request timed out/i.test(texte));

export const RESULTATS_RECUS = "un message avec une adresse https";
export const etatResultats = (texte) => (!texte ? "aucun message d'outil" : ADRESSE.test(texte) ? RESULTATS_RECUS : "un message sans adresse https");

const oui = (vrai) => (vrai ? "oui" : "non");
/** Ce que dit la carte d'accord, toujours dans les mêmes mots. */
export function carteVue(textes) {
  const tout = textes.join(" ");
  return `recherche web : ${oui(/recherche web/i.test(tout))}, ma question : ${oui(tout.includes(QUESTION))}`;
}
export const CARTE_MONTRE = "recherche web : oui, ma question : oui";

export function installerQuotidien12(banc) {
  const { ligne, attendreCondition, DOC_AGENT, SELECTEUR_FIL, SELECTEUR_CARTE, EXPR_CARTE_LA } = banc;
  const rouges = new Set();
  const jugees = new Set();
  const juge = (resultats) => (nom, attendu, obtenu, ok) => {
    jugees.add(nom);
    if (!ok) rouges.add(nom);
    resultats.push(ligne(nom, attendu, obtenu, !!ok));
    return !!ok;
  };

  // Un geste qui n'a pas pu se faire ne juge rien : ni rouge, ni vert.
  function exiger(fait, quoi) {
    if (!fait) throw new banc.EchecDemarrage(`pas pu vérifier : ${quoi}`);
  }

  const FIL = `${DOC_AGENT}?.querySelector(${JSON.stringify(SELECTEUR_FIL)})`;

  async function mesurerRecherche(_workbench, contexte) {
    const { etat, espace, modeAgent, options } = contexte;
    const vue = await banc.ouvrirVueAgent(contexte);
    const resultats = [vue.resultat];
    if (!vue.pret) return resultats;
    const juger = juge(resultats);
    exiger(await joignable(), "aucun service de recherche ne répond");
    const client = etat.clientAgent;
    const recues = () => banc.lireJournalFaux(espace).filter((r) => r.outils?.length && textesRecus(r, "user").includes(DEMANDE_RECHERCHE));
    const recuDeLOutil = () => recues().map((r) => textesRecus(r, "tool")).findLast(Boolean) ?? "";

    const envoi = await banc.envoyerQuestion(client, `kua-scenario:conv-recherche ${DEMANDE_RECHERCHE} Cherche sur le web.`);
    exiger(envoi === banc.ENVOYEE, `la demande ne part pas : ${envoi}`);
    const carte = !!await attendreCondition(client, EXPR_CARTE_LA, DELAI_CARTE_MS);
    exiger(recues().length, "la demande n'arrive pas au faux modèle");
    const textes = carte ? await banc.releverTextes(client, "carte d'accord", SELECTEUR_CARTE) : [];
    await banc.imageDe(etat, options, "carte");
    const montre = carteVue(textes ?? []);
    if (!juger("Kua montre qu'il cherche sur le web, avec ma question", CARTE_MONTRE, carte ? montre : "aucune carte", montre === CARTE_MONTRE)) return resultats;

    const voulu = modeAgent.temoin ? "Refuser" : "Autoriser une fois";
    const clique = await banc.cliquerBoutonCarte(client, modeAgent.temoin ? 1 : 0);
    exiger(clique === voulu, `clic sur « ${voulu} » : ${clique ?? "bouton introuvable"}`);
    const fini = !!await attendreCondition(client, `!!${FIL}?.textContent.includes(${JSON.stringify(FIN_RECHERCHE)})`, DELAI_REPONSE_MS);
    const recu = recuDeLOutil();
    exiger(!serviceEnPanne(recu), `le service de recherche n'a rien rendu : ${recu.slice(0, 160)}`);
    const obtenu = etatResultats(recu);
    juger(LIGNES_TEMOIN[RECHERCHE][0], RESULTATS_RECUS, obtenu, obtenu === RESULTATS_RECUS);
    juger("la réponse paraît", `« ${FIN_RECHERCHE} »`, fini ? `« ${FIN_RECHERCHE} »` : "absente", fini);
    if (obtenu !== RESULTATS_RECUS) console.log(`retour de l'outil : ${recu.slice(0, 300)}`);
    await banc.releverTextes(client, "recherche dans le fil", SELECTEUR_FIL);
    await banc.imageDe(etat, options, "reponse");
    return resultats;
  }

  // La règle « demander » montre la carte ; l'agent continue après un refus, pour que le témoin ne change que mon clic.
  const DEMANDER = {
    permission: { edit: "allow", bash: "allow", websearch: "ask" },
    reglages: { experimental: { continue_loop_on_deny: true } },
  };
  const modes = { [RECHERCHE]: { mesure: mesurerRecherche, moteur: DEMANDER } };
  for (const temoin of [false, true]) {
    for (const [nom, { mesure, moteur }] of Object.entries(modes)) {
      const mode = temoin ? `${nom}-temoin` : nom;
      banc.MODES.push(mode);
      banc.MODES_AGENT[mode] = { delaiMs: banc.delaiMs, langue: "fr", temoin, moteur };
      banc.MESURES[mode] = !temoin ? mesure : async (workbench, contexte) => {
        rouges.clear();
        jugees.clear();
        const resultats = await mesure(workbench, contexte);
        const attendues = LIGNES_TEMOIN[nom];
        // Le témoin n'a pas atteint ce qu'il devait casser : il n'a rien jugé.
        if (!attendues.every((l) => jugees.has(l))) throw new banc.EchecDemarrage(`pas pu vérifier : le témoin n'a pas fait son geste (${[...rouges].join(" ; ")})`);
        // Le témoin ne prouve que si la ligne nommée, et elle seule, est en écart.
        const prouve = attendues.every((l) => rouges.has(l)) && rouges.size === attendues.length;
        console.log(`témoin : ${attendues.map((l) => `« ${l} »`).join(", ")} ${prouve ? "seule en écart, comme voulu" : `PAS seule en écart (${[...rouges].join(" ; ") || "rien"}) : ce témoin ne prouve rien`}`);
        return prouve ? resultats : resultats.map(() => true);
      };
    }
  }
}
