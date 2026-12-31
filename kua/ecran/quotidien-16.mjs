// Relire une demande de fusion dans Kua, joué par le banc (mesurer-coque.mjs, qui passe ses outils en `banc`) : je charge les
// fichiers de la demande, je lis le changement, je commente une ligne et j'approuve, par de vrais clics, chez un faux GitHub.
// Témoin « -temoin » : le faux GitHub accepte les envois et n'enregistre rien ; la dernière ligne, et elle seule, DOIT sortir
// rouge. Un geste impossible : « pas pu vérifier », jamais rouge.

import { COPIE, CONFLIT, poserConflit } from "./quotidien-8.mjs";
import { DEMANDE, etatEcran, git, poserFauxGh } from "./quotidien-10.mjs";

const NOM = "agent-relire-demande";
export const LIGNES_TEMOIN = { [NOM]: ["mon commentaire et mon accord arrivent chez GitHub, au bon endroit"] };

const DELAI_REPONSE_MS = 90_000;
const DELAI_FAIT_MS = 30_000;

export const COMMENTAIRE = "RELECTURE-BANC Pourquoi 2 et pas 3 ?";
const AVANT = CONFLIT.depart.trim();
const APRES = CONFLIT.copie.trim();

/** Ce que le faux GitHub a enregistré, toujours dans les mêmes mots. */
export function etatRelecture(relectures) {
  const commentaires = relectures.filter((r) => r.genre === "commentaire")
    .map((r) => `${r.fichier} ligne ${r.ligne} (${r.cote === "RIGHT" ? "après" : "avant"}) « ${r.corps} »`);
  const avis = relectures.filter((r) => r.genre === "avis").map((r) => (r.avis === "APPROVE" ? "approuvé" : r.avis));
  return `commentaire : ${commentaires.join(", ") || "aucun"} ; avis : ${avis.join(", ") || "aucun"}`;
}
export const RELECTURE_REUSSIE = etatRelecture([
  { genre: "commentaire", fichier: CONFLIT.nom, ligne: 1, cote: "RIGHT", corps: COMMENTAIRE }, { genre: "avis", avis: "APPROVE" }]);

/** Les lignes retirées et ajoutées que montre l'écran, dans les mots du fichier. */
export const etatChangement = (vu) => `avant : ${vu?.avant ?? "rien"} ; après : ${vu?.apres ?? "rien"}`;
export const CHANGEMENT = etatChangement({ avant: AVANT, apres: APRES });

export function installerQuotidien16(banc) {
  const { ligne, attendreCondition, attendreValeur, DOC_AGENT } = banc;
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

  const faux = new WeakMap();
  const BADGE = `${COPIE}?.querySelector('.am-pr-badge')`;
  const FICHIERS = `d.querySelector('[data-component="pr-files"]')`;
  const RACINE = `${FICHIERS}?.querySelector('[data-slot="review-file-diff"] diffs-container')?.shadowRoot`;
  const NUMERO = `${RACINE}?.querySelector('[data-column-number="1"][data-line-type="change-addition"]')`;
  const LIGNE = `${FICHIERS}?.querySelector('.am-pr-comment-composer[data-action="line"]')`;
  const AVIS = `${FICHIERS}?.querySelector('.am-pr-comment-composer[data-action="review"]')`;

  async function mesurer(_workbench, contexte) {
    const { etat, espace, modeAgent, options } = contexte;
    const vue = await banc.ouvrirVueAgent(contexte);
    const resultats = [vue.resultat];
    if (!vue.pret) return resultats;
    const juger = juge(resultats);
    resultats.push(await banc.ouvrirGestionnaire(contexte));
    if (!resultats.every(Boolean)) return resultats;
    const { panneau, present, clic } = banc.copies.gestes(etat);
    const gh = faux.get(espace);
    const dans = (trouver) => `(() => { const d = ${DOC_AGENT}; return d && (${trouver}); })()`;
    const lireTexte = (trouver) => panneau.evaluer(dans(`${trouver}?.textContent.replace(/\\s+/g, " ").trim() ?? null`));
    const erreur = () => lireTexte(`${FICHIERS}?.querySelector('[role="alert"]')`);

    const copie = await banc.copies.copieEnregistree(contexte, juger, "conflit");
    exiger(await attendreValeur(() => gh.journal().length > 0, DELAI_FAIT_MS), "l'application n'interroge pas le faux « gh »");
    gh.declarer({ branche: git(copie, "rev-parse", "--abbrev-ref", "HEAD"), tete: git(copie, "rev-parse", "HEAD"),
      base: git(espace.dossier, "rev-parse", "origin/main"), relecteur: true, sourd: modeAgent.temoin });

    try {
      const pastille = () => panneau.evaluer(dans(`${BADGE}?.className ?? null`));
      const ouverte = await attendreValeur(async () => etatEcran(await pastille()) === "ouverte", DELAI_REPONSE_MS);
      exiger(ouverte, "la demande de fusion ne paraît pas sur la copie de travail");
      await clic("la pastille de la demande", BADGE);
      exiger(await present(`d.querySelector('.am-pr-panel-title')?.textContent.includes(${JSON.stringify(DEMANDE.titre)})`), "la demande ne s'ouvre pas");

      await clic("« Charger les fichiers de la PR »", `${FICHIERS}?.querySelector('[data-action="load-files"]:not([disabled])')`);
      const lireChangement = () => panneau.evaluer(dans(`(() => { const r = ${RACINE}; if (!r) return null;
        const texte = (genre) => r.querySelector('[data-line="1"][data-line-type="' + genre + '"]')?.textContent.trim() ?? null;
        return { avant: texte('change-deletion'), apres: texte('change-addition') }; })()`));
      const changement = async () => etatChangement(await lireChangement());
      await attendreValeur(async () => (await changement()) === CHANGEMENT || (await erreur()), DELAI_REPONSE_MS);
      const vu = await changement();
      await banc.releverTextes(panneau, "fichiers de la demande", '[data-component="pr-files"]');
      await banc.imageDe(etat, options, "fichiers");
      if (!juger("je lis dans Kua ce que la demande change", CHANGEMENT, (await erreur()) ?? vu, vu === CHANGEMENT)) return resultats;

      await clic("le numéro de la ligne changée", NUMERO);
      exiger(await present(`${LIGNE}?.querySelector('textarea')`), "la saisie d'un commentaire ne s'ouvre pas");
      await clic("la saisie du commentaire", `${LIGNE}?.querySelector('textarea')`);
      await panneau.envoyer("Input.insertText", { text: COMMENTAIRE });
      exiger(await present(`${LIGNE}?.querySelector('textarea')?.value === ${JSON.stringify(COMMENTAIRE)}`), "mon commentaire n'est pas dans la saisie");
      await banc.imageDe(etat, options, "commentaire");
      await clic("l'envoi du commentaire", `${LIGNE}?.querySelector('[data-action="submit"]:not([disabled])')`);
      // La saisie se ferme quand GitHub a confirmé ; une erreur la garde ouverte.
      const parti = !!await attendreCondition(panneau, dans(`${FICHIERS} && !${LIGNE}`), DELAI_REPONSE_MS);
      if (!juger("mon commentaire est envoyé", "envoyé", parti ? "envoyé" : (await erreur()) ?? "toujours dans la saisie", parti)) return resultats;

      await clic("« Approuver »", `${AVIS}?.querySelector('[data-action="review-approve"]:not([disabled])')`);
      await clic("l'envoi de mon avis", `${AVIS}?.querySelector('[data-action="submit"]:not([disabled])')`);
      const dit = await attendreValeur(() => lireTexte(`${AVIS}?.querySelector('[role="status"]')`), DELAI_REPONSE_MS);
      juger("mon avis est envoyé, et Kua le dit", "Révision envoyée.", dit || (await erreur()) || "rien", dit === "Révision envoyée.");
      const obtenu = etatRelecture(gh.relectures());
      juger(LIGNES_TEMOIN[NOM][0], RELECTURE_REUSSIE, obtenu, obtenu === RELECTURE_REUSSIE);
      await banc.imageDe(etat, options, "approuvee");
      return resultats;
    } finally {
      for (const { args, code } of gh.journal().filter((l) => l.refus || l.code)) console.log(`faux gh, refusé (${code}) : ${args.join(" ").slice(0, 160)}`);
    }
  }

  const SANS_ACCORD = { permission: { edit: "allow", bash: "allow" } };
  for (const temoin of [false, true]) {
    const mode = temoin ? `${NOM}-temoin` : NOM;
    const mesure = banc.copies?.montrerArret(mesurer) ?? mesurer;
    const profil = { delaiMs: banc.delaiMs, langue: "fr", temoin, moteur: SANS_ACCORD };
    profil.preparer = (espace) => {
      poserConflit(espace);
      const gh = poserFauxGh(espace.racine);
      faux.set(espace, gh);
      profil.moteur = { ...SANS_ACCORD, environnement: gh.environnement };
    };
    banc.MODES.push(mode);
    banc.MODES_AGENT[mode] = profil;
    banc.MESURES[mode] = !temoin ? mesure : async (workbench, contexte) => {
      rouges.clear();
      jugees.clear();
      const resultats = await mesure(workbench, contexte);
      const [attendue] = LIGNES_TEMOIN[NOM];
      if (!jugees.has(attendue)) throw new banc.EchecDemarrage(`pas pu vérifier : le témoin n'a pas fait son geste (${[...rouges].join(" ; ")})`);
      const prouve = rouges.has(attendue) && rouges.size === 1;
      console.log(`témoin : « ${attendue} » ${prouve ? "seule en écart, comme voulu" : `PAS seule en écart (${[...rouges].join(" ; ") || "rien"}) : ce témoin ne prouve rien`}`);
      return prouve ? resultats : resultats.map(() => true);
    };
  }
}
