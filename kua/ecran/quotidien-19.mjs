// Gestes quotidiens, dix-neuvième série : un carnet que je n'avais pas enregistré, Kua fermé puis rouvert.
//
// J'écris une ligne dans un carnet sans l'enregistrer, je ferme Kua, je le rouvre : l'éditeur me rend ma ligne, toujours pas
// enregistrée. L'agent ajoute alors une cellule : elle paraît, mais rien ne s'enregistre à ma place. Jugé sur le disque.
// Témoin « -temoin » : je n'écris rien ; le carnet est propre, l'agent l'enregistre, et la ligne nommée DOIT sortir rouge.

import { readFileSync } from "node:fs";
import { join } from "node:path";
import { poserProjet } from "./quotidien.mjs";
import { affiche, DEPART, etatDuCarnet, FIN, gestesDuCarnet, ILLISIBLE, NOM } from "./quotidien-17.mjs";

const MODE = "agent-carnet-rouvert";
export const LIGNE_TEMOIN = "ma ligne n'est pas enregistrée à ma place (disque)";
export const MIENNE = "# A-MOI-BANC ";
const CASSE = "Outil absent : notebook_";

const DELAI_FAIT_MS = 30_000;
const DELAI_FIN_MS = 60_000;
// Ce qu'on laisse à un enregistrement de trop pour arriver, une fois la réponse parue.
const APRES_FIN_MS = 5_000;
const ONGLET = ".part.editor .tab.active";

export function installerQuotidien19(banc) {
  const { ligne, attendreCondition, attendreValeur, DOC_AGENT, SELECTEUR_FIL } = banc;
  const { exiger, ouvrirCarnet } = gestesDuCarnet(banc);

  async function mesurer(workbench, contexte) {
    const { etat, espace, modeAgent, options } = contexte;
    const disque = () => readFileSync(join(espace.dossier, NOM), "utf8");
    // Le moteur doit tourner avant la fermeture : c'est lui qui dit que Kua s'est vraiment arrêté.
    const avant = await banc.ouvrirVueAgent(contexte);
    if (!avant.pret) return [avant.resultat];

    await ouvrirCarnet(workbench, NOM, "total = 12");
    if (!modeAgent.temoin) {
      const code = `[...document.querySelectorAll('.notebookOverlay .view-line')].find((l) => l.textContent.replace(/\\u00a0/g, ' ').includes("total = 12"))`;
      exiger(await banc.pointer(workbench, code, { dansAgent: false }), "la cellule ne se clique pas");
      exiger(await attendreCondition(workbench, "!!document.activeElement?.closest('.notebookOverlay')", DELAI_FAIT_MS), "la cellule ne prend pas le clavier");
      await workbench.envoyer("Input.insertText", { text: MIENNE });
      exiger(await attendreCondition(workbench, `${affiche(MIENNE.trim())} && !!document.querySelector('${ONGLET}.dirty')`, DELAI_FAIT_MS), "ma ligne n'est pas dans le carnet, non enregistrée");
    }
    exiger(disque() === DEPART, "le carnet a été enregistré avant la fermeture");

    await banc.rouvrirKua(contexte, () => {});
    const rouvert = etat.client;
    // Le banc rouvre Kua avec son fichier d'essai, qui passe devant : le carnet modifié est l'onglet d'à côté. Seulement
    // consulté (témoin), il a cédé sa place à ce fichier, comme le veut l'éditeur : je l'ouvre de nouveau.
    const onglet = `[...document.querySelectorAll('.part.editor .tab')].find((t) => t.textContent.includes(${JSON.stringify(NOM)}))`;
    if (modeAgent.temoin) await ouvrirCarnet(rouvert, NOM, "total = 12");
    else {
      exiger(await attendreCondition(rouvert, `!!${onglet}`, DELAI_FAIT_MS), "l'onglet du carnet n'est pas rouvert");
      exiger(await banc.pointer(rouvert, onglet, { dansAgent: false }), "l'onglet du carnet ne se clique pas");
    }
    exiger(await attendreCondition(rouvert, affiche(modeAgent.temoin ? "total = 12" : MIENNE.trim()), DELAI_FAIT_MS), "le carnet n'est pas rouvert tel que je l'ai laissé");
    if (!modeAgent.temoin) exiger(await attendreCondition(rouvert, `!!document.querySelector('${ONGLET}.dirty')`, DELAI_FAIT_MS), "le carnet rouvert n'est pas marqué modifié");
    await banc.imageDe(etat, options, "rouvert");

    const vue = await banc.ouvrirVueAgent(contexte);
    const resultats = [vue.resultat];
    if (!vue.pret) return resultats;
    const client = etat.clientAgent;
    const envoi = await banc.envoyerQuestion(client, "kua-scenario:conv-carnet Ajoute la moyenne au carnet.");
    exiger(envoi === banc.ENVOYEE, `la demande ne part pas : ${envoi}`);
    const filPorte = (texte) => `!!(() => { const d = ${DOC_AGENT}; return d?.querySelector(${JSON.stringify(SELECTEUR_FIL)})?.textContent.includes(${JSON.stringify(texte)}); })()`;
    await attendreCondition(client, [FIN, ILLISIBLE, CASSE].map(filPorte).join(" || "), DELAI_FIN_MS);
    exiger(await client.evaluer(filPorte(FIN)), "l'agent n'a pas fini son geste");
    exiger(await attendreCondition(rouvert, affiche("CARNET-BANC"), DELAI_FAIT_MS), "la cellule de l'agent ne paraît pas dans le carnet");

    // Une condition jamais atteinte, c'est le résultat voulu : on laisse à l'enregistrement de trop le temps d'arriver.
    const enregistre = !!await attendreValeur(() => disque() !== DEPART, APRES_FIN_MS);
    resultats.push(ligne(LIGNE_TEMOIN, etatDuCarnet(DEPART), etatDuCarnet(disque()), !enregistre));
    if (!modeAgent.temoin) {
      const attend = !!await rouvert.evaluer(`${affiche(MIENNE.trim())} && !!document.querySelector('${ONGLET}.dirty')`);
      resultats.push(ligne("ma ligne est toujours là, à moi de l'enregistrer", "affichée, non enregistrée", attend ? "affichée, non enregistrée" : "absente, ou enregistrée", attend));
      await banc.releverTextes(client, "carnet rouvert, modifié par l'agent", SELECTEUR_FIL);
    }
    await banc.imageDe(etat, options, "modifie");
    return resultats;
  }

  for (const temoin of [false, true]) {
    const mode = temoin ? `${MODE}-temoin` : MODE;
    banc.MODES.push(mode);
    banc.MODES_AGENT[mode] = { delaiMs: banc.delaiMs, langue: "fr", temoin, moteur: { permission: { edit: "allow", bash: "allow" } },
      preparer: (espace) => poserProjet(espace, { [NOM]: DEPART }) };
    banc.MESURES[mode] = async (workbench, contexte) => {
      try {
        return await mesurer(workbench, contexte);
      } catch (erreur) {
        await banc.imageDe(contexte.etat, contexte.options, "arret")?.catch(() => {});
        throw erreur;
      }
    };
  }
}
