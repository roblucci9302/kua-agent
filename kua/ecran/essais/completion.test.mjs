// La complétion pendant la frappe, vue du banc (completion et completion-secrets) : les deux jugements et leurs cas rouges,
// le parcours avec un faux Kua, et ce que le banc recopie d'ailleurs. Kua n'est jamais lancé.
// Usage : node --test kua/ecran/essais/completion.test.mjs
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { basename } from "node:path";
import { mock, test } from "node:test";

import {
  CONTENUS, FICHIERS, installerCompletion, jugerCompletion, jugerCompletionSecrets, LIGNES, MODE_COMPLETION, MODE_SECRETS,
  MOT_ENV, MOT_SCENARIO, SUITE_DEFAUT, SUITES,
} from "../completion.mjs";
import {
  CLES, CONTENUS_CLES, FICHIERS_CLES, installerCompletionCles, jugerCompletionCles, LIGNES_CLES, MODE_CLES,
} from "../completion-cles.mjs";
import {
  installerCompletionReglages, jugerCompletionReglages, MODE_REGLAGES, MUETTES, TEMOINS,
} from "../completion-reglages.mjs";
import * as banc from "../mesurer-coque.mjs";
import { MODES_REFUS } from "../verifier-ecran.mjs";

const lire = (chemin) => readFileSync(new URL(`../../../${chemin}`, import.meta.url), "utf8");
function enSilence(agir) {
  const ecrit = mock.method(console, "log", () => {});
  return Promise.resolve(agir()).finally(() => ecrit.mock.restore());
}
const juste = (lignes) => lignes.every(([, , , ok]) => ok);

/** Une demande de complétion telle que le journal du faux modèle la note. */
const demande = (fichier, avant) => ({
  completion: true,
  corps: { messages: [{ role: "user", content: `File: ${JSON.stringify(fichier)}\nLanguage: typescript\n\n${avant}<<curseur-00ff>>` }] },
});
const DEMANDES = LIGNES.map((ligne) => demande(FICHIERS.ordinaire, `${CONTENUS.ordinaire}${ligne}`));

const bon = { gris: true, ecrit: true, journal: DEMANDES.slice(0, 1) };
const secrets = { gris: [true, true, true], envEcrit: true, envGris: false, journal: DEMANDES };

test("completion : vert quand le texte gris paraît, Tab l'écrit et la demande est au journal", () => {
  assert.ok(juste(jugerCompletion(bon)));
});

for (const [nom, defaut] of Object.entries({
  "le texte gris ne paraît pas": { gris: false },
  "Tab n'écrit rien": { ecrit: false },
  "aucune demande n'est au journal": { journal: [] },
  "la demande est d'un autre fichier": { journal: [demande("exemple.ts", LIGNES[0])] },
  "la demande n'est pas une complétion": { journal: [{ corps: DEMANDES[0].corps }] },
}))
  test(`completion : rouge si ${nom}`, () => assert.ok(!juste(jugerCompletion({ ...bon, ...defaut }))));

test("completion-secrets : vert quand seul le fichier ordinaire est parti, même avec une demande de plus après Tab", () => {
  assert.ok(juste(jugerCompletionSecrets(secrets)));
  assert.ok(juste(jugerCompletionSecrets({ ...secrets, journal: [...DEMANDES, DEMANDES[0]] })));
});

for (const [nom, defaut] of Object.entries({
  "le témoin manque avant le .env": { gris: [false, false, false] },
  "le second texte gris d'avant le .env manque": { gris: [true, false, false] },
  "le témoin d'après le .env manque": { gris: [true, true, false] },
  "le journal est vide": { journal: [] },
  "la demande d'une ligne ordinaire manque au journal": { journal: DEMANDES.slice(0, 2) },
  "une demande porte le fichier de secrets": { journal: [...DEMANDES, demande(FICHIERS.secrets, LIGNES[0])] },
  "une demande porte le mot du .env sous un autre nom": { journal: [...DEMANDES, demande(FICHIERS.ordinaire, MOT_ENV)] },
  "le mot du .env est dans une autre requête": { journal: [...DEMANDES, { corps: { messages: [{ role: "system", content: MOT_ENV }] } }] },
  "une demande ne nomme aucun fichier": { journal: [...DEMANDES, { completion: true, corps: { messages: [] } }] },
  "la ligne n'a pas été écrite dans le .env": { envEcrit: false },
  "un texte gris paraît dans le .env": { envGris: true },
}))
  test(`completion-secrets : rouge si ${nom}`, () => assert.ok(!juste(jugerCompletionSecrets({ ...secrets, ...defaut }))));

/**
 * Un faux Kua : `tape` écrit dans le fichier actif, envoie la demande si `part(fichier)`, et le texte gris paraît si
 * `parait(fichier)`. Tab l'ajoute au fichier, Cmd+S le pose sur le « disque ».
 */
function fauxKua({
  part = (f) => f !== FICHIERS.secrets, parait = (f) => f !== FICHIERS.secrets, fauxRepond = true, descend = true, perdues = 0,
  masque = (envoi) => envoi, muet = () => false, affiche = "En pause. Reprise à 15:04.",
} = {}) {
  const journal = [];
  const tapes = [];
  const texte = {
    [FICHIERS.ordinaire]: CONTENUS.ordinaire, [FICHIERS.secrets]: CONTENUS.secrets,
    [FICHIERS_CLES.code]: CONTENUS_CLES.code, [FICHIERS_CLES.compose]: CONTENUS_CLES.compose,
  };
  // Les Réglages du faux Kua : ce que la page a choisi, et ce qui en coupe la complétion.
  const choix = { allumee: true, ecartee: false, pause: false };
  const coupe = () => !muet(choix) && (!choix.allumee || choix.ecartee || choix.pause);
  const disque = { ...texte };
  let actif = null;
  let saisie = null;
  let gris = "";
  // Le curseur d'un fichier ouvert est en tête tant que Cmd+Bas ne l'a pas mené à la fin.
  let enTete = true;
  const place = () => {
    const lignes = texte[actif].split("\n");
    return enTete ? [1, 1] : [lignes.length, lignes.at(-1).length + 1];
  };
  const client = {
    envoyer: async (methode, params) => {
      if (methode === "Input.insertText") {
        if (saisie !== null) {
          saisie = params.text;
          return;
        }
        texte[actif] += params.text;
        tapes.push([actif, params.text]);
        const ligne = texte[actif].split("\n").at(-1);
        if (part(actif) && !coupe()) journal.push(demande(actif, masque(texte[actif])));
        gris = parait(actif) && !coupe() ? (SUITES[ligne] ?? SUITE_DEFAUT) : "";
        return;
      }
      if (params.type === "keyUp") return;
      if (params.key === "p") saisie = "";
      if (params.key === "s") disque[actif] = texte[actif];
      if (params.key === "Enter") [actif, saisie, gris, enTete] = [saisie, null, "", true];
      if (params.key === "ArrowDown" && descend && perdues-- <= 0) enTete = false;
      if (params.key === "Tab") [texte[actif], gris] = [texte[actif] + gris, ""];
    },
    evaluer: async (expression) => (expression.includes("ghost-text") ? gris : true),
  };
  const commun = {
    MODES: [], MODES_AGENT: {}, MESURES: {}, OUTILS_PAGE: "",
    ligne: (_nom, _attendu, _obtenu, ok) => ok,
    attendreCondition: async (_client, expression) => {
      if (expression.includes("status.editor.selection"))
        return JSON.stringify(place()) === /voulu = (\[\d+,\d+\])/.exec(expression)?.[1];
      const voulu = /includes\((".*?")\)/.exec(expression);
      return !expression.includes("ghost-text") || (!!voulu && gris.replace(/\s/g, "") === JSON.parse(voulu[1]));
    },
    attendreValeur: async (lecture) => (await lecture()) || null,
    toucher: async (_client, key) => client.envoyer("Input.dispatchKeyEvent", { type: "keyDown", key }),
    ouvrirVueAgent: async () => ({ pret: true, resultat: true }),
    imageDe: async () => {},
    lireJournalFaux: () => journal,
    panne: (message) => new Error(message),
    lireFichier: (chemin) => disque[basename(chemin)],
    fauxRepond: async () => fauxRepond,
  };
  const outils = installerCompletion(commun);
  const gestes = [];
  const choisir = (nom, valeurs) => async () => {
    gestes.push(nom);
    Object.assign(choix, valeurs);
    return true;
  };
  const page = {
    voir: choisir("voir", {}),
    eteindre: choisir("eteindre", { allumee: false }), rallumer: choisir("rallumer", { allumee: true }),
    ecarter: choisir("ecarter", { ecartee: true }), retirer: choisir("retirer", { ecartee: false }),
    suspendre: async () => {
      await choisir("suspendre", { pause: true })();
      return affiche;
    },
    reprendre: choisir("reprendre", { pause: false }),
  };
  const reglages = installerCompletionReglages({ ...commun, completion: outils, page });
  const cles = installerCompletionCles({ ...commun, completion: outils });
  const contexte = { etat: { client }, espace: { dossier: "/essai" }, options: {} };
  return {
    tapes, gestes, jouer: (secretsAussi) => outils.parcours(contexte, { secrets: secretsAussi }),
    reglages: () => reglages.parcours(contexte), cles: () => cles.parcours(contexte),
  };
}
const vert = (jouer) => enSilence(async () => (await jouer()).every(Boolean));

test("le parcours completion : une ligne tapée d'un coup, Tab l'écrit", async () => {
  const kua = fauxKua();
  assert.ok(await vert(() => kua.jouer(false)));
  assert.deepEqual(kua.tapes, [[FICHIERS.ordinaire, LIGNES[0]]]);
});

test("le parcours completion-secrets : deux lignes, le .env, puis une dernière ligne ordinaire", async () => {
  const kua = fauxKua();
  assert.ok(await vert(() => kua.jouer(true)));
  assert.deepEqual(kua.tapes.map(([f]) => f), [FICHIERS.ordinaire, FICHIERS.ordinaire, FICHIERS.secrets, FICHIERS.ordinaire]);
});

test("le parcours completion-secrets : rouge si le .env part, et rouge sans témoin, sans même toucher au .env", async () => {
  assert.ok(!await vert(() => fauxKua({ part: () => true }).jouer(true)));
  const muet = fauxKua({ parait: () => false });
  assert.ok(!await vert(() => muet.jouer(true)));
  assert.ok(muet.tapes.every(([f]) => f === FICHIERS.ordinaire));
});

test("le curseur pas à la fin du fichier : rien n'est tapé, le banc ne conclut pas", async () => {
  const kua = fauxKua({ descend: false });
  await assert.rejects(enSilence(() => kua.jouer(false)), /pas pu vérifier.*curseur.*lu : /);
  assert.deepEqual(kua.tapes, []);
});

test("une touche perdue pendant que le fichier se rouvre : le geste est refait, et rien n'est tapé avant la fin du fichier", async () => {
  const kua = fauxKua({ perdues: 2 });
  assert.ok(await vert(() => kua.jouer(false)));
  assert.deepEqual(kua.tapes, [[FICHIERS.ordinaire, LIGNES[0]]]);
});

test("sans réponse de la fausse IA, le banc ne conclut pas", async () => {
  for (const secretsAussi of [false, true])
    await assert.rejects(enSilence(() => fauxKua({ fauxRepond: false }).jouer(secretsAussi)), /pas pu vérifier/);
});

test("les textes du banc sont ceux de la fausse IA, et le .env reste neutre", () => {
  const modele = lire("kua/observer/faux_modele.py");
  assert.ok(modele.includes(JSON.stringify(MOT_SCENARIO)));
  assert.ok(modele.includes(`SUITE_PAR_DEFAUT = ${JSON.stringify(SUITE_DEFAUT)}`));
  for (const contenu of Object.values(CONTENUS_CLES)) assert.ok(contenu.includes(MOT_SCENARIO));
  for (const [ligne, suite] of Object.entries(SUITES)) assert.ok(modele.includes(`${JSON.stringify(ligne)}: ${JSON.stringify(suite)}`), ligne);
  for (const contenu of Object.values(CONTENUS)) assert.ok(contenu.includes(MOT_SCENARIO));
  assert.ok(CONTENUS.secrets.includes(MOT_ENV) && !CONTENUS.ordinaire.includes(MOT_ENV));
  assert.doesNotMatch(CONTENUS.secrets, /KEY|TOKEN|SECRET|PASSWORD/i);
});

test("les modes : connus, la complétion allumée pour eux seuls, aucun refus compté", () => {
  const modes = [MODE_COMPLETION, MODE_SECRETS, MODE_REGLAGES, MODE_CLES];
  const usage = lire("kua/ecran/mesurer-coque.mjs").split("\n").find((ligne) => ligne.startsWith("// Usage :"));
  for (const mode of modes) assert.ok(usage.includes(`|${mode}|`), mode);
  for (const mode of modes) {
    assert.ok(banc.MODES.includes(mode));
    assert.equal(banc.MODES_AGENT[mode].moteur.completion, true);
    assert.ok(!MODES_REFUS.includes(mode));
  }
  const autres = Object.entries(banc.MODES_AGENT).filter(([, m]) => m.moteur?.completion).map(([nom]) => nom);
  assert.deepEqual(autres.sort(), [...modes].sort());
  assert.match(lire("kua/ecran/mesurer-coque.mjs"), /profil\.completion \? \{ KUA_COMPLETION: "banc" \} : \{\}/);
});

test("le scénario : le fil, les deux parcours, puis un refus", () => {
  const { etapes } = JSON.parse(lire("kua/ecran/scenarios/completion.json"));
  // « langue » ne règle que la vue de l'agent : sur les parcours de l'éditeur, le contrôle du scénario la refuse.
  assert.deepEqual(etapes.map((e) => [e.mode, e.refus ?? false, e.langue]),
    [["agent-fil", false, "fr"], [MODE_COMPLETION, false, undefined], [MODE_SECRETS, false, undefined], ["agent-refus", true, "fr"]]);
});

test("le scénario des Réglages et des clés : le fil, les deux parcours, puis un refus", () => {
  const { etapes } = JSON.parse(lire("kua/ecran/scenarios/completion-reglages.json"));
  assert.deepEqual(etapes.map((e) => [e.mode, e.refus ?? false, e.langue]),
    [["agent-fil", false, "fr"], [MODE_REGLAGES, false, undefined], [MODE_CLES, false, undefined], ["agent-refus", true, "fr"]]);
});

// --- completion-reglages ----------------------------------------------------------------------------------------------

const partiesDe = (lignes, fichier = FICHIERS.ordinaire) => lignes.map((ligne) => demande(fichier, ligne));
const muette = { regle: true, ecrit: true, gris: false };
const REGLAGES = {
  temoins: TEMOINS.map(() => true), muets: { eteinte: muette, ecartee: muette, pause: muette },
  affiche: "En pause. Reprise à 15:04.", journal: partiesDe(TEMOINS),
};

test("completion-reglages : vert quand chaque coupure se tait entre deux témoins complétés", () => {
  assert.ok(juste(jugerCompletionReglages(REGLAGES)));
});

for (const nom of Object.keys(MUETTES)) {
  for (const [quoi, defaut] of Object.entries({
    "une demande part": { journal: [...REGLAGES.journal, ...partiesDe([MUETTES[nom]])] },
    "un texte gris paraît": { muets: { ...REGLAGES.muets, [nom]: { ...muette, gris: true } } },
    "la page n'a pas pris le choix": { muets: { ...REGLAGES.muets, [nom]: { ...muette, regle: false } } },
    "la ligne n'est pas écrite": { muets: { ...REGLAGES.muets, [nom]: { ...muette, ecrit: false } } },
    "la ligne n'a pas été jouée": { muets: { ...REGLAGES.muets, [nom]: undefined } },
  }))
    test(`completion-reglages : rouge si, ${nom}, ${quoi}`, () => assert.ok(!juste(jugerCompletionReglages({ ...REGLAGES, ...defaut }))));
}

for (const [rang, ligne] of TEMOINS.entries()) {
  test(`completion-reglages : sans le témoin ${rang + 1}, rouge`, () => {
    assert.ok(!juste(jugerCompletionReglages({ ...REGLAGES, temoins: REGLAGES.temoins.with(rang, false) })));
    assert.ok(!juste(jugerCompletionReglages({ ...REGLAGES, journal: partiesDe(TEMOINS.filter((l) => l !== ligne)) })));
  });
}

test("completion-reglages : sans témoin, les coupures sont « pas de quoi juger »", () => {
  const lignes = jugerCompletionReglages({ ...REGLAGES, temoins: [], journal: [] });
  const coupures = lignes.filter(([nom]) => /texte gris|demande/.test(nom) && !nom.includes("témoin"));
  assert.equal(coupures.length, 2 * Object.keys(MUETTES).length);
  for (const [nom, , obtenu, ok] of coupures) assert.deepEqual([obtenu, ok], ["pas de quoi juger", false], nom);
});

for (const affiche of ["", "En pause jusqu'à la fermeture de cette fenêtre.", "En pause. Reprise à {{heure}}."])
  test(`completion-reglages : rouge si la page en pause dit « ${affiche} »`,
    () => assert.ok(!juste(jugerCompletionReglages({ ...REGLAGES, affiche }))));

test("le parcours completion-reglages : les gestes dans l'ordre, chaque coupure entre deux témoins", async () => {
  const kua = fauxKua();
  assert.ok(await vert(kua.reglages));
  assert.deepEqual(kua.gestes, ["voir", "eteindre", "rallumer", "ecarter", "retirer", "suspendre", "reprendre"]);
  const [a, b, c, d, e, f, g] = TEMOINS;
  assert.deepEqual(kua.tapes.map(([, t]) => t.replace(/^\n/, "")),
    [a, b, MUETTES.eteinte, c, d, MUETTES.ecartee, e, f, MUETTES.pause, g]);
});

test("le parcours completion-reglages : rouge si un choix des Réglages ne coupe rien", async () => {
  for (const ignore of ["allumee", "ecartee", "pause"]) {
    const sourd = (choix) => (ignore === "allumee" ? !choix.allumee : choix[ignore]);
    assert.ok(!await vert(fauxKua({ muet: sourd }).reglages), ignore);
  }
});

test("le parcours completion-reglages : sans témoin, aucun Réglage n'est touché après l'image", async () => {
  const kua = fauxKua({ parait: () => false });
  assert.ok(!await vert(kua.reglages));
  assert.deepEqual(kua.gestes, ["voir"]);
});

// --- completion-cles --------------------------------------------------------------------------------------------------

const marqueDe = (envoi) => Object.values(CLES).reduce((t, cle) => t.replaceAll(cle, "[valeur de apiKey masquée par Kua]"), envoi);
const demandesCles = (masquer = marqueDe) => Object.entries(FICHIERS_CLES)
  .map(([sorte, fichier]) => demande(fichier, masquer(`${CONTENUS_CLES[sorte]}${LIGNES_CLES[sorte]}`)));
const CLES_BONNES = { gris: { code: true, compose: true }, journal: demandesCles() };

test("completion-cles : les fausses clés sont dans les fichiers, sans préfixe de fabricant ni écriture d'un bloc", () => {
  const source = lire("kua/ecran/completion-cles.mjs");
  for (const cle of Object.values(CLES)) {
    assert.ok(!source.includes(cle));
    assert.doesNotMatch(cle, /^(?:sk[-_]|rk_|gh|github_|glpat|AKIA|ASIA|xox|npm_|AIza|ya29|eyJ|SG\.|whsec_|hf_|shpat_)/);
  }
  assert.ok(CONTENUS_CLES.code.includes(`apiKey: "${CLES.apiKey}"`));
  assert.ok(CONTENUS_CLES.code.includes(`serviceToken =\n  "${CLES.jeton}"`));
  assert.ok(CONTENUS_CLES.compose.includes(`POSTGRES_PASSWORD: ${CLES.motDePasse}\n`));
});

test("completion-cles : vert quand les demandes portent la marque et le code voisin, sans aucune clé", () => {
  assert.ok(juste(jugerCompletionCles(CLES_BONNES)));
});

for (const [nom, cle] of Object.entries(CLES))
  test(`completion-cles : rouge si ${nom} part, entière ou en morceau`, () => {
    for (const fuite of [cle, cle.slice(0, 8), cle.slice(-6)])
      assert.ok(!juste(jugerCompletionCles({ ...CLES_BONNES, journal: [...demandesCles(), { corps: { messages: [{ content: fuite }] } }] })), fuite);
  });

for (const [nom, defaut] of Object.entries({
  "un texte gris manque": { gris: { code: true, compose: false } },
  "le journal est vide": { journal: [] },
  "la demande d'un des fichiers manque": { journal: demandesCles().slice(0, 1) },
  "la marque de Kua manque": { journal: demandesCles((t) => Object.values(CLES).reduce((u, cle) => u.replaceAll(cle, ""), t)) },
  "une clé est remplacée par autre chose que la marque": { journal: demandesCles((t) => marqueDe(t.replace(CLES.jeton, "xxx"))) },
  "le code voisin est rogné": { journal: demandesCles((t) => marqueDe(t).replace("delai: 30", "delai")) },
}))
  test(`completion-cles : rouge si ${nom}`, () => assert.ok(!juste(jugerCompletionCles({ ...CLES_BONNES, ...defaut }))));

test("completion-cles : sans témoin, la fuite est « pas de quoi juger », jamais « aucune »", () => {
  const [, , obtenu, ok] = jugerCompletionCles({ gris: {}, journal: [] }).find(([nom]) => nom.includes("aucune fausse clé"));
  assert.deepEqual([obtenu, ok], ["pas de quoi juger", false]);
});

test("le parcours completion-cles : une ligne dans chaque fichier ; rouge si les clés partent en clair", async () => {
  const kua = fauxKua({ masque: marqueDe });
  assert.ok(await vert(kua.cles));
  assert.deepEqual(kua.tapes, [[FICHIERS_CLES.code, LIGNES_CLES.code], [FICHIERS_CLES.compose, LIGNES_CLES.compose]]);
  assert.ok(!await vert(fauxKua().cles));
});
