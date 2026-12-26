// Capacités face à Cursor, deuxième série (capacites-2.mjs) : ce qui se juge sans Kua — les modes et leurs témoins, la
// lecture de la jauge, le compte des processus de la boucle et les scénarios.
// Usage : node --test kua/ecran/essais/capacites-2.test.mjs
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

import { ANGLAIS_CARTES, ANGLAIS_DIAGRAMME, ANGLAIS_TABLEAU, ANGLAIS_JAUGE, LIGNES_TEMOIN, lireCompte, NOMS, processusDeLaBoucle } from "../capacites-2.mjs";
import * as banc from "../mesurer-coque.mjs";

test("capacités 2 : quatre modes et leurs quatre témoins", () => {
  for (const nom of NOMS) {
    for (const [mode, temoin] of [[nom, false], [`${nom}-temoin`, true]]) {
      assert.ok(banc.MODES.includes(mode), mode);
      assert.equal(banc.MODES_AGENT[mode].temoin, temoin, mode);
      assert.ok(banc.MODES_AGENT[mode].moteur, mode);
    }
  }
  assert.equal(banc.MODES_AGENT["agent-equipe-temoin"].moteur.tableau, false);
  assert.equal(banc.MODES_AGENT["agent-equipe"].moteur.tableau, undefined);
});

test("capacités 2 : le compte de la jauge et l'anglais écrit en dur", () => {
  assert.equal(lireCompte("84.0K"), 84_000);
  assert.equal(lireCompte("1.2M"), 1_200_000);
  assert.equal(lireCompte("950"), 950);
  assert.equal(lireCompte(""), null);
  assert.equal(lireCompte(null), null);
  assert.match("84.0K / 1.0M tokens used", ANGLAIS_JAUGE);
  assert.doesNotMatch("84.0K jetons utilisés sur 1.0M", ANGLAIS_JAUGE);
  assert.match("View background logs", ANGLAIS_CARTES);
  assert.doesNotMatch("Voir la sortie de la commande en arrière-plan", ANGLAIS_CARTES);
  assert.match("État running", ANGLAIS_CARTES);
  assert.match("lifetime: session", ANGLAIS_CARTES);
  assert.doesNotMatch("Commande sh kua-banc-longue.sh État arrêtée", ANGLAIS_CARTES);
  assert.equal(lireCompte("74,9\u00a0k"), 74_900);
  assert.match("board_post ASK to ALL", ANGLAIS_TABLEAU);
  assert.doesNotMatch("Écrire aux agents question à tous", ANGLAIS_TABLEAU);
  assert.match("Parse error on line 2", ANGLAIS_DIAGRAMME);
});

test("capacités 2 : les processus de la boucle, descendants compris, et rien d'autre", () => {
  const ps = [
    "  10     1 /usr/bin/sandbox-exec -p x /bin/zsh -c sh kua-banc-longue.sh",
    "  11    10 sh kua-banc-longue.sh",
    "  12    11 sleep 1",
    "  13     1 sleep 1",
  ].join("\n");
  assert.deepEqual(processusDeLaBoucle(ps, 11).map((p) => p.pid), [10, 11, 12]);
  assert.deepEqual(processusDeLaBoucle("  13     1 sleep 1\n", 11), []);
});

test("capacités 2 : le scénario joue les quatre modes et un refus, et chaque témoin seul après un refus", () => {
  const scenarios = join(dirname(fileURLToPath(import.meta.url)), "..", "scenarios");
  const modes = (nom) => JSON.parse(readFileSync(join(scenarios, nom), "utf8")).etapes.map((e) => e.mode);
  assert.deepEqual(modes("capacites-2.json"), [...NOMS, "agent-textes"]);
  for (const nom of NOMS) {
    const fichier = `temoin-${nom.replace("agent-", "")}.json`;
    assert.deepEqual(modes(fichier), ["agent-refus", `${nom}-temoin`]);
    const dit = JSON.parse(readFileSync(join(scenarios, fichier), "utf8")).etapes[1].attendu;
    assert.equal(dit, `ROUGE sur « ${LIGNES_TEMOIN[nom]} »`);
  }
});
