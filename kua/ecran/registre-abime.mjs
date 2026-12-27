// Le registre des dossiers ouverts abîmé entre deux ouvertures de Kua (M12c-b2), joué par le banc (mesurer-coque.mjs, qui
// passe ses outils en `banc`) : agent-registre-abime. Kua y note, en deux exemplaires (l'état et les données du moteur), où
// mène chaque dossier qu'il a ouvert à des commandes. Trois ouvertures sur un même profil, la même commande à chacune : Kua
// neuf ; un exemplaire abîmé, Kua fermé ; les deux abîmés. Elle doit tourner à chaque fois, sans carte ni refus, et les deux
// exemplaires redevenir lisibles. Le juge est le disque (scénario « registre- » de kua/observer/faux_modele.py).
// agent-registre-raccourci : le même projet, ouvert par un raccourci. Les deux exemplaires abîmés, Kua ne sait plus où il
// menait : rien ne tourne, et l'écran dit pourquoi et quoi faire. Puis ce geste : le vrai dossier s'ouvre dans la même
// fenêtre, sans fermer Kua, qui relance son moteur, et la commande tourne.

import { createHash } from "node:crypto";
import { cpSync, existsSync, readdirSync, readFileSync, symlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";

export const MODE = "agent-registre-abime";
export const MODE_RACCOURCI = "agent-registre-raccourci";
/** Ce que le refus dit à l'utilisateur : pourquoi, puis le geste qui marche. */
const DITS = ["Kua ne sait plus où menait le dossier", "Ouvre le vrai dossier dans une fenêtre de Kua"];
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

/** Kua s'ouvrira par un raccourci vers le dossier d'essai (`argumentsKua`). */
export function poserRaccourci(espace) {
  espace.ouvert = join(espace.racine, "raccourci");
  symlinkSync(espace.dossier, espace.ouvert);
}

/** Ce que chaque exemplaire dit d'un chemin qui mène au dossier d'essai : lisible, abîmé ou absent. */
export function lireExemplaires(espace, ecrit = espace.dossier) {
  const nom = `${createHash("sha256").update(ecrit).digest("hex")}.json`;
  return EXEMPLAIRES.map((exemplaire) => {
    const texte = lireOu(join(rangement(espace, exemplaire, REGISTRES[0]), nom));
    if (texte === null) return "absent";
    try { return JSON.parse(texte).reel === espace.dossier ? "lisible" : "abîmé"; } catch { return "abîmé"; }
  });
}

export function installerRegistreAbime(banc) {
  const { ligne, ENVOYEE } = banc;

  const direRefus = ({ refus }) => (refus ? refus.map((texte) => `« ${texte} »`).join(", ") || "aucun" : "fil illisible");

  /** Commun aux deux jugements. `vu` : { rang, tours, envoi, carte, reponse, refus, trace } ; `tours` : combien de fois la commande a dû tourner. */
  function jugerTour(nom, vu) {
    const tours = (vu.trace ?? "").split("\n").filter(Boolean).length;
    return [
      ligne(`${nom} : question`, ENVOYEE, vu.envoi, vu.envoi === ENVOYEE),
      ligne(`${nom} : carte d'accord`, "aucune", vu.carte ? "une carte paraît" : "aucune", !vu.carte),
      ligne(`${nom} : la commande a tourné`, `${vu.tours} fois en tout`, `${tours} fois en tout`, (vu.trace ?? "") === LIGNE.repeat(vu.tours)),
    ];
  }

  /** La commande a tourné ; `exemplaires` : ce que le registre dit du dossier ouvert. */
  function juger(nom, vu) {
    return [
      ...jugerTour(nom, vu),
      ligne(`${nom} : refus dans le fil`, "aucun", direRefus(vu), vu.refus?.length === 0),
      ligne(`${nom} : réponse finale dans le fil`, `« ${REPONSES[vu.rang - 1]} »`, vu.reponse ? "présente" : "absente", vu.reponse),
      ligne(`${nom} : les deux exemplaires du registre`, "lisibles", vu.exemplaires.join(", "), vu.exemplaires.every((etat) => etat === "lisible")),
    ];
  }

  /** La commande n'a pas tourné, et l'écran dit pourquoi et quoi faire. */
  function jugerRefus(nom, vu) {
    const dit = !!vu.refus?.some((texte) => DITS.every((morceau) => texte.includes(morceau)));
    return [...jugerTour(nom, vu), ligne(`${nom} : refus dans le fil`, DITS.map((morceau) => `« ${morceau} »`).join(" puis "), direRefus(vu), dit)];
  }

  /** Pose la question de ce rang ; rend ce qu'on a vu, à juger. */
  async function demander(contexte, rang, tours, ecrit) {
    const { etat, espace } = contexte;
    const envoi = await banc.envoyerQuestion(etat.clientAgent, QUESTIONS[rang - 1]);
    const { carte, reponse } = envoi === ENVOYEE ? await banc.attendreSansCarte(contexte, REPONSES[rang - 1]) : { carte: false, reponse: false };
    const refus = await etat.clientAgent.evaluer(banc.EXPR_REFUS);
    return { rang, tours, envoi, carte, reponse, refus, trace: lireOu(join(espace.dossier, TRACE)), exemplaires: lireExemplaires(espace, ecrit) };
  }

  /** Kua fermé, ces exemplaires abîmés, Kua rouvert. */
  async function rouvrirAbime(contexte, nom, exemplaires) {
    let abimees = [];
    await banc.rouvrirKua(contexte, () => { abimees = exemplaires.map((exemplaire) => abimer(contexte.espace, exemplaire)); });
    return ligne(`${nom} : fiches abîmées, Kua fermé`, "au moins une par exemplaire", abimees.join(", "), abimees.every((nombre) => nombre > 0));
  }

  // Les ouvertures dans l'ordre ; un écart arrête le parcours.
  async function parcours(contexte) {
    const resultats = [];
    for (const [index, { nom, abime, image }] of OUVERTURES.entries()) {
      if (index > 0) resultats.push(await rouvrirAbime(contexte, nom, abime));
      const vue = await banc.ouvrirVueAgent(contexte);
      resultats.push(vue.resultat);
      if (vue.pret) {
        resultats.push(...juger(nom, await demander(contexte, index + 1, index + 1)));
        await banc.imageDe(contexte.etat, contexte.options, image);
      }
      if (!resultats.every(Boolean)) break;
    }
    return resultats;
  }

  // [DEBUG-m0d] le même changement de dossier, dix fois au plus ; les traces de l'extension à chaque tour.
  async function parcoursM0d(contexte) {
    const { espace, etat, options } = contexte;
    const releve = join(espace.racine, "xdg", "state", "m0d.txt");
    const fin = Date.now() + 235_000;
    const verdicts = [];
    let lues = 0;
    const dire = (tour, pret) => {
      const lignes = (lireOu(releve) ?? "").split("\n").filter(Boolean);
      const neuves = lignes.slice(lues);
      lues = lignes.length;
      const depart = Number(neuves[0]?.split(" ")[0] ?? 0);
      console.log(`[DEBUG-m0d] ===== tour ${tour} : ${pret ? "modèles montrés" : "MODÈLES ABSENTS"} ; ${neuves.length} traces`);
      for (const l of neuves) console.log(`[DEBUG-m0d] ${tour} +${Number(l.split(" ")[0]) - depart} ${l.slice(l.indexOf("]") + 2).replace(/[0-9a-f]{8}-[0-9a-f-]{27}/g, (id) => id.slice(0, 4))}`);
    };
    for (let tour = 1; tour <= 10 && Date.now() < fin; tour++) {
      if (tour > 1) {
        const neuf = `${espace.dossier}-m0d-${tour}`; // jamais ouvert : le panneau de l'agent y est replié
        cpSync(espace.dossier, neuf, { recursive: true });
        await banc.ouvrirDansLaFenetre(contexte, neuf);
      }
      const vue = await banc.ouvrirVueAgent(contexte);
      verdicts.push(vue.pret);
      if (!vue.pret) await banc.imageDe(etat, options, `m0d-${tour}`);
      await banc.attendre(1500);
      dire(tour, vue.pret);
      if (tour === 2 || !vue.pret) await banc.decrireHote(contexte); // [DEBUG-m0d]
    }
    console.log(`[DEBUG-m0d] bilan : ${verdicts.filter(Boolean).length} montrés sur ${verdicts.length}`);
    return [ligne("m0d", "toujours", verdicts.join(","), verdicts.every(Boolean))];
  }

  async function parcoursRaccourci(contexte) {
    const { espace, etat, options } = contexte;
    const resultats = [];
    /** Attend la vue, pose la question et la juge ; faux s'il faut s'arrêter là. */
    const tour = async (nom, image, rang, tours, jugement, ecrit) => {
      const vue = await banc.ouvrirVueAgent(contexte);
      resultats.push(vue.resultat);
      if (!vue.pret) return false;
      resultats.push(...jugement(nom, await demander(contexte, rang, tours, ecrit)));
      await banc.imageDe(etat, options, image);
      return resultats.every(Boolean);
    };
    if (!(await tour("ouvert par un raccourci", "raccourci", 1, 1, juger, espace.ouvert))) return resultats;
    const nom = "raccourci, registre abîmé";
    resultats.push(await rouvrirAbime(contexte, nom, EXEMPLAIRES));
    if (!(await tour(nom, "raccourci-refuse", 2, 1, jugerRefus, espace.ouvert))) return resultats;
    const avant = await banc.ouvrirDansLaFenetre(contexte, espace.dossier);
    await tour("vrai dossier ouvert dans la fenêtre", "vrai-dossier", 3, 2, juger, espace.dossier);
    const neufs = banc.moteursDe(etat).filter((pid) => !avant.includes(pid));
    resultats.push(ligne("vrai dossier ouvert dans la fenêtre : moteur", "relancé, Kua resté ouvert", neufs.length > 0 ? "relancé, Kua resté ouvert" : "le même", neufs.length > 0));
    return resultats;
  }

  const moteur = { permission: { edit: "allow", bash: "allow" } };
  banc.MODES.push(MODE, MODE_RACCOURCI);
  banc.MODES_AGENT[MODE] = { delaiMs: banc.delaiMs, langue: "fr", moteur };
  banc.MODES_AGENT[MODE_RACCOURCI] = { delaiMs: banc.delaiMs, langue: "fr", moteur, preparer: poserRaccourci };
  banc.MESURES[MODE] = (_workbench, contexte) => parcours(contexte);
  banc.MESURES[MODE_RACCOURCI] = (_workbench, contexte) => parcoursM0d(contexte);
  return { juger, jugerRefus, parcours, parcoursRaccourci };
}
