// Capacités face à Cursor (agent-commandes, agent-copie, versions) : ce qui se juge sans Kua — les verdicts sur le texte
// reçu et sur le fichier exporté, les modes et leurs témoins, et le dépôt d'essai, dont le distant du témoin refuse
// vraiment l'envoi (vrai git, dossiers jetables, rien hors de la machine).
// Usage : node --test kua/ecran/essais/capacites.test.mjs
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync, rmSync } from "node:fs";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

import * as banc from "../mesurer-coque.mjs";

const NOMS = ["agent-commandes", "agent-copie", "versions"];
const git = (dossier, ...args) => execFileSync("git", ["-C", dossier, ...args], { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim();

test("capacités : trois modes et leurs trois témoins", () => {
  for (const nom of NOMS) {
    for (const [mode, temoin] of [[nom, false], [`${nom}-temoin`, true]]) {
      assert.ok(banc.MODES.includes(mode), mode);
      assert.equal(banc.MODES_AGENT[mode].temoin, temoin, mode);
      assert.ok(banc.MODES_AGENT[mode].moteur, mode);
    }
  }
});

test("capacités : le verdict sur le texte reçu voit ce qui manque et ce qui est en trop", () => {
  const requete = { corps: { messages: [{ role: "system", content: "x" }, { role: "user", content: [{ type: "text", text: "UN" }] }, { role: "user", content: "TROIS" }] } };
  const textes = banc.messagesRecus(requete);
  assert.deepEqual(textes, ["UN", "TROIS"]);
  assert.deepEqual(banc.jugerDemande(textes, ["UN", "TROIS"], ["DEUX"]), { manquants: [], intrus: [] });
  assert.deepEqual(banc.jugerDemande(textes, ["DEUX"], ["UN"]), { manquants: ["DEUX"], intrus: ["UN"] });
});

test("capacités : un fichier exporté incomplet est refusé", () => {
  const reponse = "Réponse du banc d'essai de Kua.";
  const complet = ["## Utilisateur", "COPIE-UN premier message", "## Assistant", reponse, "## Utilisateur", "COPIE-DEUX deuxième message", "## Assistant", reponse].join("\n");
  assert.deepEqual(banc.manquantsExport(complet), []);
  assert.ok(banc.manquantsExport(complet.replace("COPIE-DEUX", "")).includes("deuxième message"));
  assert.equal(banc.manquantsExport("").length, 5);
});

for (const temoin of [false, true]) {
  test(`capacités : le dépôt d'essai, distant ${temoin ? "qui refuse (témoin)" : "qui accepte"}`, () => {
    const espace = banc.preparerEspace(null, null);
    try {
      banc.preparerDepot(espace, temoin);
      assert.equal(git(espace.dossier, "status", "--porcelain"), "M exemple.ts");
      assert.match(readFileSync(espace.fichier, "utf8"), /modifié par le banc/);
      git(espace.dossier, "commit", "-q", "-am", "essai");
      const pousser = () => git(espace.dossier, "push", "-q");
      if (temoin) assert.throws(pousser);
      else pousser();
      assert.equal(git(espace.distant, "log", "main", "--format=%s").split("\n").includes("essai"), !temoin);
    } finally {
      rmSync(espace.racine, { recursive: true, force: true });
    }
  });
}

test("capacités : les scénarios jouent les trois modes, et chaque témoin seul", () => {
  const scenarios = join(dirname(fileURLToPath(import.meta.url)), "..", "scenarios");
  const modes = (nom) => JSON.parse(readFileSync(join(scenarios, nom), "utf8")).etapes.map((e) => e.mode);
  assert.deepEqual(modes("capacites.json"), [...NOMS, "agent-refus"]);
  // Le compte rendu s'arrête à la première étape rouge : un témoin par scénario, en dernier.
  for (const nom of NOMS) assert.deepEqual(modes(`temoin-${nom.replace("agent-", "")}.json`), ["agent-refus", `${nom}-temoin`]);
});
