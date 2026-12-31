// Gestes quotidiens, sixième série : ce qui se juge sans Kua. Les modes et leurs témoins, les projets posés, les textes
// partagés avec le faux modèle, les scénarios. Usage : node --test kua/ecran/essais/quotidien-6.test.mjs
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath, pathToFileURL } from "node:url";

import * as banc from "../mesurer-coque.mjs";
import * as q6 from "../quotidien-6.mjs";

const NOMS = ["agent-objectif", "agent-memoire", "agent-reveil", "agent-deux-ia", "agent-crochet"];
const ICI = dirname(fileURLToPath(import.meta.url));
const lire = (...chemin) => readFileSync(join(...chemin), "utf8");

async function avecEspace(essai) {
  const espace = banc.preparerEspace(null, null);
  try {
    await essai(espace);
  } finally {
    rmSync(espace.racine, { recursive: true, force: true });
  }
}

test("quotidien 6 : cinq modes, leurs témoins et la ligne que chacun doit mettre en écart", () => {
  assert.deepEqual(Object.keys(q6.LIGNES_TEMOIN), NOMS);
  const source = lire(ICI, "..", "quotidien-6.mjs");
  for (const nom of NOMS) {
    for (const [mode, temoin] of [[nom, false], [`${nom}-temoin`, true]]) {
      assert.ok(banc.MODES.includes(mode), mode);
      assert.equal(banc.MODES_AGENT[mode].temoin, temoin, mode);
    }
    assert.ok(source.includes(`(LIGNES_TEMOIN["${nom}"][0]`), nom);
  }
});

for (const temoin of [false, true]) {
  test(`quotidien 6 : le crochet écrit son témoin${temoin ? " (témoin : rangé dans le projet)" : ""}`, () => avecEspace(async (espace) => {
    q6.poserCrochet(espace, temoin);
    const perso = join(espace.racine, "xdg", "config", "kua", "plugin", q6.CROCHET.nom);
    const projet = join(espace.dossier, ".kilo", "plugin", q6.CROCHET.nom);
    assert.equal(existsSync(perso), !temoin);
    assert.equal(existsSync(projet), temoin);
    // Importé depuis une copie « .mjs » : hors du moteur, rien ne dit qu'un « .js » est un module.
    const copie = join(espace.racine, "crochet.mjs");
    writeFileSync(copie, readFileSync(temoin ? projet : perso));
    const { CrochetBanc } = await import(pathToFileURL(copie).href);
    await (await CrochetBanc())["tool.execute.before"]({ tool: "read" }, {});
    assert.equal(lire(espace.racine, q6.CROCHET.temoin), "read\n");
  }));
}

test("quotidien 6 : la mémoire se lit sur le disque, absente comme présente", () => avecEspace((espace) => {
  assert.deepEqual(q6.fichiersMemoire(espace), []);
  const dossier = join(espace.racine, "xdg", "data", "kua", "memory", "essai-0", "sessions");
  mkdirSync(dossier, { recursive: true });
  writeFileSync(join(dossier, "a.md"), q6.FAIT_MEMOIRE);
  assert.deepEqual(q6.fichiersMemoire(espace), [[join(dossier, "a.md"), q6.FAIT_MEMOIRE]]);
}));

test("quotidien 6 : le faux modèle et le banc disent les mêmes mots", () => {
  const faux = lire(ICI, "..", "..", "observer", "faux_modele.py");
  for (const mot of [q6.FAIT_MEMOIRE, q6.OBJECTIF.fichier, q6.OBJECTIF.contenu, q6.REVEIL.fichier, q6.REVEIL.contenu, q6.DEUX_IA.fichier, q6.DEUX_IA.marque])
    assert.ok(faux.includes(mot), mot);
});

test("quotidien 6 : les deux modèles comparés sont ceux de Qwen dans la passerelle", () => {
  const racine = join(ICI, "..", "..", "..");
  const chemin = join(racine, "kua", "passerelle", "modeles.json");
  // La copie de travail est partielle : le fichier absent du disque se lit dans git.
  const texte = existsSync(chemin) ? lire(chemin) : execFileSync("git", ["-C", racine, "show", "HEAD:kua/passerelle/modeles.json"], { encoding: "utf8" });
  const qwen = JSON.parse(texte).modeles.filter((m) => m.fournisseur === "qwen").map(({ id, nom }) => ({ id, nom }));
  assert.deepEqual(qwen, q6.MODELES);
});

test("quotidien 6 : les scénarios jouent les cinq modes, et un témoin chacun", () => {
  const modes = (nom) => JSON.parse(lire(ICI, "..", "scenarios", `${nom}.json`)).etapes.map((e) => e.mode);
  assert.deepEqual(modes("quotidien-6"), [NOMS[0], NOMS[1], "agent-refus"]);
  assert.deepEqual(modes("quotidien-6-suite"), [NOMS[2], NOMS[4], "agent-refus"]);
  assert.deepEqual(modes("quotidien-6-gestionnaire"), [NOMS[3], "agent-refus"]);
  for (const nom of NOMS) assert.deepEqual(modes(`temoin-quotidien-6-${nom.slice("agent-".length)}`), [`${nom}-temoin`, "agent-refus"]);
});

// Une fausse saisie avec son menu « / » : la première Entrée pose la commande proposée, la suivante envoie.
test("quotidien 6 : « /memory on » passe par le menu « / », pose puis envoi", () => avecEspace(async (espace) => {
  const saisie = { value: "", menu: null, focus() {}, select() {} };
  const d = { querySelector: (s) => (s === "saisie" ? saisie : s.startsWith(".slash-command-item--active") && saisie.menu ? { textContent: saisie.menu } : null) };
  const lire = (expr) => new Function("d", `return ${expr}`)(d);
  const entree = () => {
    saisie.value = saisie.menu ? `${saisie.menu} ` : "";
    saisie.menu = null;
  };
  const client = { evaluer: async (expr) => lire(expr), envoyer: async (_methode, { text }) => Object.assign(saisie, { value: text, menu: text }) };
  const faux = {
    MODES: [], MODES_AGENT: {}, MESURES: {}, delaiMs: 0, ENVOYEE: "envoyée", DOC_AGENT: "d", SELECTEUR_FIL: "fil",
    SELECTEUR_CARTE: "carte", SELECTEUR_COMPOSEUR: "saisie",
    ligne: (nom, attendu, obtenu, ok) => ({ nom, ok }),
    ouvrirVueAgent: async () => ({ pret: true, resultat: { nom: "vue", ok: true } }),
    attendreCondition: async (_client, expr) => !!lire(expr),
    attendreValeur: async (valeur) => valeur(),
    toucher: async () => entree(),
    releverTextes: async () => {},
  };
  q6.installerQuotidien6(faux);
  const lignes = await faux.MESURES["agent-memoire"](null, { etat: { clientAgent: client }, espace, modeAgent: {}, options: {} });
  // Rien n'écrit sur ce faux disque : seule la ligne du disque est en écart, les trois gestes passent avant elle.
  assert.deepEqual(lignes.map((l) => [l.nom, l.ok]), [
    ["vue", true],
    ["le menu « / » propose « /memory on »", true],
    ["Entrée pose « /memory on » dans la saisie", true],
    ["Entrée envoie « /memory on »", true],
    ["« /memory on » allume la mémoire du projet (disque)", false],
  ]);
}));
