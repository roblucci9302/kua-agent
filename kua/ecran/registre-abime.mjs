// Le registre des dossiers ouverts abîmé entre deux ouvertures de Kua (M12c-b2), joué par le banc (mesurer-coque.mjs, qui
// passe ses outils en `banc`) : agent-registre-abime. Kua y note, en deux exemplaires (l'état et les données du moteur), où
// mène chaque dossier qu'il a ouvert à des commandes. Trois ouvertures sur un même profil, la même commande à chacune : Kua
// neuf ; un exemplaire abîmé, Kua fermé ; les deux abîmés. Elle doit tourner à chaque fois, sans carte ni refus, et les deux
// exemplaires redevenir lisibles. Le juge est le disque (scénario « registre- » de kua/observer/faux_modele.py).

import { createHash } from "node:crypto";
import { existsSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

export const MODE = "agent-registre-abime";
/** Les deux exemplaires, d'après les dossiers du profil jetable. */
export const EXEMPLAIRES = ["state", "data"];
/** Les projets, puis les autres dossiers ouverts (packages/opencode/src/kua/bac-racines.ts). */
export const REGISTRES = ["bac-racines", "bac-dossiers"];
export const TRACE = "kua-banc-registre.txt";
export const LIGNE = "commande lancee\n";
export const COMMANDE = `printf 'commande lancee\\n' >> ${TRACE}`;
const OUVERTURES = [
  { nom: "Kua neuf", abime: [], image: "neuf" },
  { nom: "un exemplaire abîmé", abime: ["state"], image: "un-abime" },
  { nom: "les deux abîmés", abime: EXEMPLAIRES, image: "deux-abimes" },
];
export const QUESTIONS = OUVERTURES.map((_, rang) => `kua-scenario:registre-${rang + 1} Lance la commande de preuve.`);
export const REPONSES = OUVERTURES.map((_, rang) => `Réponse du faux modèle à la demande n° ${rang + 1}.`);

const rangement = (espace, exemplaire, registre) => join(espace.racine, "xdg", exemplaire, "kua", registre);
const lireOu = (chemin) => (existsSync(chemin) ? readFileSync(chemin, "utf8") : null);

/** Abîme chaque fiche d'un exemplaire, comme une écriture coupée ; rend leur nombre. */
export function abimer(espace, exemplaire) {
  const fiches = REGISTRES.map((registre) => rangement(espace, exemplaire, registre)).filter(existsSync)
    .flatMap((dossier) => readdirSync(dossier).filter((nom) => nom.endsWith(".json")).map((nom) => join(dossier, nom)));
  for (const fiche of fiches) writeFileSync(fiche, '{"ecrit":');
  return fiches.length;
}

/** Ce que chaque exemplaire dit du dossier d'essai : lisible, abîmé ou absent. */
export function lireExemplaires(espace) {
  const nom = `${createHash("sha256").update(espace.dossier).digest("hex")}.json`;
  return EXEMPLAIRES.map((exemplaire) => {
    const texte = lireOu(join(rangement(espace, exemplaire, REGISTRES[0]), nom));
    if (texte === null) return "absent";
    try { return JSON.parse(texte).reel === espace.dossier ? "lisible" : "abîmé"; } catch { return "abîmé"; }
  });
}

export function installerRegistreAbime(banc) {
  const { ligne, ENVOYEE } = banc;

  /** `vu` : { rang, envoi, carte, reponse, refus, trace, exemplaires } ; `rang` : combien de fois la commande a dû tourner. */
  function juger(nom, vu) {
    const tours = (vu.trace ?? "").split("\n").filter(Boolean).length;
    return [
      ligne(`${nom} : question`, ENVOYEE, vu.envoi, vu.envoi === ENVOYEE),
      ligne(`${nom} : carte d'accord`, "aucune", vu.carte ? "une carte paraît" : "aucune", !vu.carte),
      ligne(`${nom} : refus dans le fil`, "aucun", vu.refus ? vu.refus.map((texte) => `« ${texte} »`).join(", ") || "aucun" : "fil illisible", vu.refus?.length === 0),
      ligne(`${nom} : la commande a tourné`, `${vu.rang} fois en tout`, `${tours} fois en tout`, vu.trace === LIGNE.repeat(vu.rang)),
      ligne(`${nom} : réponse finale dans le fil`, `« ${REPONSES[vu.rang - 1]} »`, vu.reponse ? "présente" : "absente", vu.reponse),
      ligne(`${nom} : les deux exemplaires du registre`, "lisibles", vu.exemplaires.join(", "), vu.exemplaires.every((etat) => etat === "lisible")),
    ];
  }

  async function demander(contexte, nom, rang) {
    const { etat, espace } = contexte;
    const envoi = await banc.envoyerQuestion(etat.clientAgent, QUESTIONS[rang - 1]);
    const { carte, reponse } = envoi === ENVOYEE ? await banc.attendreSansCarte(contexte, REPONSES[rang - 1]) : { carte: false, reponse: false };
    const refus = await etat.clientAgent.evaluer(banc.EXPR_REFUS);
    return juger(nom, { rang, envoi, carte, reponse, refus, trace: lireOu(join(espace.dossier, TRACE)), exemplaires: lireExemplaires(espace) });
  }

  // Les ouvertures dans l'ordre ; un écart arrête le parcours.
  async function parcours(contexte) {
    const resultats = [];
    for (const [index, { nom, abime, image }] of OUVERTURES.entries()) {
      if (index > 0) {
        let abimees = [];
        await banc.rouvrirKua(contexte, () => { abimees = abime.map((exemplaire) => abimer(contexte.espace, exemplaire)); });
        resultats.push(ligne(`${nom} : fiches abîmées, Kua fermé`, "au moins une par exemplaire", abimees.join(", "), abimees.every((nombre) => nombre > 0)));
      }
      const vue = await banc.ouvrirVueAgent(contexte);
      resultats.push(vue.resultat);
      if (vue.pret) {
        resultats.push(...await demander(contexte, nom, index + 1));
        await banc.imageDe(contexte.etat, contexte.options, image);
      }
      if (!resultats.every(Boolean)) break;
    }
    return resultats;
  }

  banc.MODES.push(MODE);
  banc.MODES_AGENT[MODE] = { delaiMs: banc.delaiMs, langue: "fr", moteur: { permission: { edit: "allow", bash: "allow" } } };
  banc.MESURES[MODE] = (_workbench, contexte) => parcours(contexte);
  return { juger, parcours };
}
