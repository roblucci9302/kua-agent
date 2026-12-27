// Après un refus (agent-refus), vu du banc : sous le refus, la phrase de Kua et « Une autre solution ». Le contrôle est joué
// sur un petit document ; Kua n'est jamais lancé.
// Usage : node --test kua/ecran/essais/agent-refus.test.mjs
import assert from "node:assert/strict";
import { mock, test } from "node:test";

import * as banc from "../mesurer-coque.mjs";
import { document, evaluer, h } from "./document.mjs";

const TEXTES = {
  fr: { phrase: "Cette commande n'a pas été lancée. Dis-moi quoi faire à la place, ou demande une autre solution.", bouton: "Une autre solution" },
  en: { phrase: "This command was not run. Tell me what to do instead, or ask for another solution.", bouton: "Another solution" },
};

async function jouer(langue, { phrase = TEXTES[langue].phrase, bouton = TEXTES[langue].bouton, zones = 1 } = {}) {
  const zone = () => h("div", { "data-kua": "apres-refus" }, h("p", {}, phrase),
    ...(bouton ? [h("button", { "data-kua": "autre-solution" }, bouton)] : []));
  const corps = h("body", {}, h("div", { class: "message-list" }, ...Array.from({ length: zones }, zone)));
  const client = { evaluer: async (expression) => evaluer(expression, document(corps)) };
  const ecrit = mock.method(console, "log", () => {});
  try {
    const rendu = await banc.lignesApresRefus(client, langue, 0);
    return rendu.length > 0 && rendu.every(Boolean);
  } finally { ecrit.mock.restore(); }
}

test("après un refus : la phrase et le bouton, dans la langue jouée", async () => {
  assert.equal(await jouer("fr"), true);
  assert.equal(await jouer("en"), true);
});

test("après un refus : rien, deux fois, une autre phrase ou aucun bouton : rouge", async () => {
  assert.equal(await jouer("fr", { zones: 0 }), false);
  assert.equal(await jouer("fr", { zones: 2 }), false);
  assert.equal(await jouer("fr", { phrase: "L'agent s'est arrêté là." }), false);
  assert.equal(await jouer("fr", { bouton: null }), false);
});
