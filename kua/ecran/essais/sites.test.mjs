// La carte d'une commande qui demande un site, vue du banc (agent-sites) : les jugements et leurs cas rouges, le parcours avec
// un faux Kua, et ce que le banc recopie d'ailleurs. Kua n'est jamais lancé.
// Usage : node --test kua/ecran/essais/sites.test.mjs
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, mock, test } from "node:test";

import * as banc from "../mesurer-coque.mjs";
import { COMMANDE, DESCRIPTION, FICHIER, installerSites, MODE_SITES, MODE_TEMOIN, SITE, TEXTES } from "../sites.mjs";
import { MODES_REFUS } from "../verifier-ecran.mjs";

const lire = (chemin) => readFileSync(new URL(`../../../${chemin}`, import.meta.url), "utf8");
const jetables = [];
after(() => { for (const dossier of jetables) rmSync(dossier, { recursive: true, force: true }); });
function enSilence(agir) {
  const ecrit = mock.method(console, "log", () => {});
  return Promise.resolve(agir()).finally(() => ecrit.mock.restore());
}
const vert = (lignes) => enSilence(async () => (await lignes()).every(Boolean));

const BOUTONS = ["Autoriser une fois", "Refuser"];
const carte = {
  titre: TEXTES.fr.titre, avertissement: TEXTES.fr.avertissement, commande: COMMANDE, raison: `${TEXTES.fr.description} ${DESCRIPTION}`,
  boutons: BOUTONS, tous: BOUTONS, regles: 0, cachees: [], defilement: false,
};
const demande = { envoi: banc.ENVOYEE, carte, sites: [`${TEXTES.fr.site} ${SITE}`], ecrit: false };
const refus = { clique: "Refuser", voulu: "Refuser", retiree: true, repos: true, ecrit: false };

for (const [quoi, juger, bon, rouges] of [
  ["carte", (vu) => banc.jugerCarteSites(vu, "fr"), demande, {
    "aucune carte ne paraît": { carte: null, sites: [] },
    "le titre est celui des fichiers personnels": { carte: { ...carte, titre: "Laisser cette commande lire tes fichiers personnels ?" } },
    "l'avertissement manque": { carte: { ...carte, avertissement: null } },
    "le site n'est pas nommé": { sites: [] },
    "un second site paraît": { sites: [...demande.sites, `${TEXTES.fr.site} autre.example`] },
    "la commande est tronquée": { carte: { ...carte, commande: COMMANDE.slice(0, 20) } },
    "la description n'est pas dite comme celle de l'agent": { carte: { ...carte, raison: DESCRIPTION } },
    "elle propose « toujours »": { carte: { ...carte, tous: [...BOUTONS, "Toujours autoriser"] } },
    "elle montre une règle": { carte: { ...carte, regles: 1 } },
    "une partie est couverte": { carte: { ...carte, cachees: ["bouton 2"] } },
    "la commande part avant le clic": { ecrit: true },
    "la question n'est pas partie": { envoi: "composeur encore plein" },
  }],
  ["refus", (vu) => banc.jugerRefusSites(vu), refus, {
    "la commande part quand même": { ecrit: true },
    "le clic n'a pas eu lieu": { clique: null },
    "la carte reste": { retiree: false },
    "l'agent reste occupé": { repos: false },
  }],
]) {
  test(`${quoi} : vert quand tout est comme attendu`, async () => assert.ok(await vert(() => juger(bon))));
  for (const [nom, defauts] of Object.entries(rouges))
    test(`${quoi} : rouge si ${nom}`, async () => assert.ok(!await vert(() => juger({ ...bon, ...defauts }))));
}

/** Un faux Kua : il écrit le témoin comme la commande, et montre la carte. */
function fauxKua({ sansCarte = false, partMalgreLeRefus = false } = {}) {
  const dossier = mkdtempSync(join(tmpdir(), "kua-essai-sites-"));
  jetables.push(dossier);
  const partir = () => writeFileSync(join(dossier, FICHIER), "fini\n");
  const outils = installerSites({
    MODES: [], MODES_AGENT: {}, MESURES: {}, ENVOYEE: banc.ENVOYEE, BOUTONS: { fr: BOUTONS }, ICONES_ENVOI: ["send"],
    OUTILS_PAGE: "", DOC_AGENT: "null", SELECTEUR_CARTE: "carte",
    ligne: (_nom, _attendu, _obtenu, juste) => juste,
    envoyerQuestion: async () => { if (sansCarte) partir(); return banc.ENVOYEE; },
    attendreCarte: async () => (sansCarte ? null : carte),
    cliquerBoutonCarte: async (_client, rang) => { if (rang === 0 || partMalgreLeRefus) partir(); return BOUTONS[rang]; },
    attendreCondition: async () => true,
    imageDe: async () => {},
  });
  const contexte = { etat: { clientAgent: { evaluer: async () => demande.sites } }, espace: { dossier }, options: {} };
  return () => outils.refuser(contexte, "fr");
}

test("le parcours : vert quand la carte retient la commande, rouge si elle ne paraît pas ou si la commande part malgré le refus", async () => {
  assert.ok(await vert(fauxKua()));
  assert.ok(!await vert(fauxKua({ sansCarte: true })));
  assert.ok(!await vert(fauxKua({ partMalgreLeRefus: true })));
});

test("les textes sont ceux du faux modèle et de la carte", () => {
  const modele = lire("kua/observer/faux_modele.py");
  for (const texte of [COMMANDE, SITE, DESCRIPTION]) assert.ok(modele.includes(JSON.stringify(texte)), texte);
  const textes = lire("packages/kilo-vscode/webview-ui/src/kua/textes.ts");
  for (const langue of Object.values(TEXTES)) for (const texte of Object.values(langue)) assert.ok(textes.includes(`"${texte}"`), texte);
  assert.ok(lire("packages/kilo-vscode/webview-ui/src/kua/sortie.tsx").includes('data-kua="sortie-site"'));
});

test("les modes : les commandes permises d'avance, le refus compte, et leurs scénarios", () => {
  for (const mode of [MODE_SITES, MODE_TEMOIN]) {
    assert.ok(banc.MODES.includes(mode));
    assert.deepEqual(banc.MODES_AGENT[mode].moteur, { permission: { edit: "allow", bash: "allow" } });
  }
  assert.deepEqual([MODE_SITES, MODE_TEMOIN].map((mode) => MODES_REFUS.includes(mode)), [true, false]);
  for (const [fichier, voulues] of [
    ["sites", [["agent-fil", false], [MODE_SITES, true]]],
    ["temoin-sites", [["agent-refus", true], [MODE_TEMOIN, false]]],
  ]) {
    const { etapes } = JSON.parse(lire(`kua/ecran/scenarios/${fichier}.json`));
    assert.deepEqual(etapes.map((e) => [e.mode, e.refus ?? false]), voulues);
  }
});
