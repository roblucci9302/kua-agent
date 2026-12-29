// La complétion pendant la frappe, vue du banc (completion et completion-secrets) : les deux jugements et leurs cas rouges,
// le parcours avec un faux Kua, et ce que le banc recopie d'ailleurs. Kua n'est jamais lancé.
// Usage : node --test kua/ecran/essais/completion.test.mjs
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { basename } from "node:path";
import { mock, test } from "node:test";

import {
  CONTENUS, FICHIERS, installerCompletion, jugerCompletion, jugerCompletionSecrets, LIGNES, MODE_COMPLETION, MODE_SECRETS,
  MOT_ENV, MOT_SCENARIO, SUITES,
} from "../completion.mjs";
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
  part = (f) => f !== FICHIERS.secrets, parait = (f) => f !== FICHIERS.secrets, fauxRepond = true, descend = true,
} = {}) {
  const journal = [];
  const tapes = [];
  const texte = { [FICHIERS.ordinaire]: CONTENUS.ordinaire, [FICHIERS.secrets]: CONTENUS.secrets };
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
        if (part(actif)) journal.push(demande(actif, texte[actif]));
        gris = parait(actif) ? (SUITES[ligne] ?? "") : "";
        return;
      }
      if (params.type === "keyUp") return;
      if (params.key === "p") saisie = "";
      if (params.key === "s") disque[actif] = texte[actif];
      if (params.key === "Enter") [actif, saisie, gris, enTete] = [saisie, null, "", true];
      if (params.key === "ArrowDown" && descend) enTete = false;
      if (params.key === "Tab") [texte[actif], gris] = [texte[actif] + gris, ""];
    },
    evaluer: async (expression) => (expression.includes("ghost-text") ? gris : true),
  };
  const outils = installerCompletion({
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
  });
  const contexte = { etat: { client }, espace: { dossier: "/essai" }, options: {} };
  return { tapes, jouer: (secretsAussi) => outils.parcours(contexte, { secrets: secretsAussi }) };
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
  await assert.rejects(enSilence(() => kua.jouer(false)), /pas pu vérifier.*curseur/);
  assert.deepEqual(kua.tapes, []);
});

test("sans réponse de la fausse IA, le banc ne conclut pas", async () => {
  for (const secretsAussi of [false, true])
    await assert.rejects(enSilence(() => fauxKua({ fauxRepond: false }).jouer(secretsAussi)), /pas pu vérifier/);
});

test("les textes du banc sont ceux de la fausse IA, et le .env reste neutre", () => {
  const modele = lire("kua/observer/faux_modele.py");
  assert.ok(modele.includes(JSON.stringify(MOT_SCENARIO)));
  for (const [ligne, suite] of Object.entries(SUITES)) assert.ok(modele.includes(`${JSON.stringify(ligne)}: ${JSON.stringify(suite)}`), ligne);
  for (const contenu of Object.values(CONTENUS)) assert.ok(contenu.includes(MOT_SCENARIO));
  assert.ok(CONTENUS.secrets.includes(MOT_ENV) && !CONTENUS.ordinaire.includes(MOT_ENV));
  assert.doesNotMatch(CONTENUS.secrets, /KEY|TOKEN|SECRET|PASSWORD/i);
});

test("les modes : connus, la complétion allumée pour eux seuls, aucun refus compté", () => {
  for (const mode of [MODE_COMPLETION, MODE_SECRETS]) {
    assert.ok(banc.MODES.includes(mode));
    assert.equal(banc.MODES_AGENT[mode].moteur.completion, true);
    assert.ok(!MODES_REFUS.includes(mode));
  }
  const autres = Object.entries(banc.MODES_AGENT).filter(([, m]) => m.moteur?.completion).map(([nom]) => nom);
  assert.deepEqual(autres.sort(), [MODE_COMPLETION, MODE_SECRETS]);
  assert.match(lire("kua/ecran/mesurer-coque.mjs"), /profil\.completion \? \{ KUA_COMPLETION: "banc" \} : \{\}/);
});

test("le scénario : le fil, les deux parcours, puis un refus", () => {
  const { etapes } = JSON.parse(lire("kua/ecran/scenarios/completion.json"));
  // « langue » ne règle que la vue de l'agent : sur les parcours de l'éditeur, le contrôle du scénario la refuse.
  assert.deepEqual(etapes.map((e) => [e.mode, e.refus ?? false, e.langue]),
    [["agent-fil", false, "fr"], [MODE_COMPLETION, false, undefined], [MODE_SECRETS, false, undefined], ["agent-refus", true, "fr"]]);
});
