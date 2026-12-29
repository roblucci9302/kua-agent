// kua_change: fichier propre à Kua (banc public). La fausse IA au format « chat », celui du chemin payé. Couture : creerFausseIA, sur
// un port de cette machine. Usage : node --test ./essais/fausse-ia.test.mjs, depuis kua/banc-public.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

import { creerFausseIA } from "../fausse-ia.mjs";

const CONSIGNE = readFileSync(new URL("../exercice/instruction.md", import.meta.url), "utf8").trim();
const OUTILS = [{ type: "function", function: { name: "write", parameters: { type: "object" } } }];
const DEMANDE = [{ role: "system", content: "You are Kua, a coding agent." }, { role: "user", content: [{ type: "text", text: `Consigne : ${CONSIGNE}` }] }];
const SUITE = [...DEMANDE, { role: "assistant", content: null, tool_calls: [{ id: "a" }] }, { role: "tool", tool_call_id: "a", content: "ok" }];

async function avec(mode, jouer) {
  const serveur = creerFausseIA(mode);
  await new Promise((pret) => serveur.listen(0, "127.0.0.1", pret));
  const adresse = `http://127.0.0.1:${serveur.address().port}`;
  const demander = async (messages, tools) => {
    const reponse = await fetch(`${adresse}/chat/completions`, { method: "POST", body: JSON.stringify({ model: "m", stream: true, messages, tools }) });
    const texte = await reponse.text();
    if (!reponse.ok) return { statut: reponse.status, erreur: JSON.parse(texte).error.message };
    const donnees = texte.split("\n").filter((ligne) => ligne.startsWith("data: ")).map((ligne) => ligne.slice(6));
    assert.equal(donnees.pop(), "[DONE]");
    const recus = donnees.map((un) => JSON.parse(un));
    const deltas = recus.flatMap(({ choices }) => choices.map(({ delta }) => delta));
    return {
      statut: 200, texte: deltas.map(({ content }) => content ?? "").join(""), appel: deltas.flatMap(({ tool_calls: a }) => a ?? [])[0]?.function,
      arret: recus.flatMap(({ choices }) => choices.map((un) => un.finish_reason)).filter(Boolean), usage: recus.at(-1).usage,
    };
  };
  try {
    await jouer({ adresse, demander });
  } finally {
    serveur.closeAllConnections();
    serveur.close();
  }
}

test("chat : elle fait écrire le fichier, puis finit, et écrit son coût à chaque réponse", async () => {
  for (const [mode, contenu] of [["bon", "bonjour de kua\n"], ["mauvais", "au revoir\n"]]) {
    await avec(mode, async ({ demander }) => {
      const premiere = await demander(DEMANDE, OUTILS);
      assert.deepEqual([premiere.appel.name, JSON.parse(premiere.appel.arguments)], ["write", { filePath: "/app/bonjour.txt", content: contenu }]);
      assert.deepEqual(premiere.arret, ["tool_calls"]);
      const seconde = await demander(SUITE, OUTILS);
      assert.deepEqual([seconde.appel, seconde.texte, seconde.arret], [undefined, "Fini.", ["stop"]]);
      for (const { usage } of [premiere, seconde]) assert.ok(usage.cost > 0 && usage.prompt_tokens > 0 && usage.completion_tokens > 0);
    });
  }
});

test("chat : le titre, sans outil, reçoit un texte ; une demande inconnue, ou une panne voulue, une erreur", async () => {
  await avec("bon", async ({ adresse, demander }) => {
    assert.equal((await demander(DEMANDE)).texte, "Fichier de bonjour");
    assert.equal((await demander([{ role: "user", content: "autre chose" }], OUTILS)).statut, 400);
    // Un moteur privé des consignes de Kua ne serait pas Kua : l'exercice d'exemple échoue.
    assert.match((await demander([{ role: "system", content: "You are Kilo." }, ...DEMANDE.slice(1)], OUTILS)).erreur, /consignes de Kua/);
    assert.equal((await demander(DEMANDE, [{ type: "function", function: { name: "bash" } }])).statut, 400);
    assert.equal((await fetch(`${adresse}/ailleurs`)).status, 400);
  });
  await avec("panne", async ({ demander }) => assert.match((await demander(DEMANDE, OUTILS)).erreur, /panne voulue/));
});

test("chat : le crédit de la clé se lit comme chez OpenRouter, avec sa limite", async () => {
  await avec("bon", async ({ adresse }) => {
    const { data } = await (await fetch(`${adresse}/key`)).json();
    assert.deepEqual([data.limit_reset, data.limit > data.limit_remaining, data.limit <= 10.7], [null, true, true]);
  });
});
