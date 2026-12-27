// Un clic du banc sait s'il a touché son but (kua/ecran/viser.mjs) : un fil qui défile pendant une réponse déplace le bouton
// entre la visée et le clic, et le parcours accusait Kua de n'avoir rien fait.
// Usage : node --test kua/ecran/essais/viser.test.mjs
import assert from "node:assert/strict";
import { test } from "node:test";

// Une page où la cible change de place (`places`, une par clic) et ne reçoit que les clics faits à sa place du moment.
async function jouer({ places, recoit = () => true, illisible = false, delaiMs = 1_000 }) {
  const { viser } = await import("../viser.mjs");
  const clics = [];
  const dits = [];
  let horloge = 0;
  let ici = places[0];
  let temoin = null;
  const rendu = await viser({
    lire: async () => ici,
    armer: async () => { temoin = null; },
    cliquer: async (point) => {
      clics.push(point.y);
      ici = places[Math.min(clics.length, places.length - 1)]; // elle bouge juste avant de recevoir le clic
      if (ici && ici.y === point.y && recoit()) temoin = { touche: true };
    },
    recu: async () => { if (illisible) throw new Error("page partie"); return temoin; },
    attendreValeur: async (lire) => (await lire()) ?? lire(),
    dire: (texte) => dits.push(texte),
    maintenant: () => (horloge += 100),
    delaiMs,
  });
  return { rendu, clics, dits };
}
const a = (y) => ({ x: 10, y });

test("viser : une cible immobile reçoit un seul clic", async () => {
  const { rendu, clics, dits } = await jouer({ places: [a(50)] });
  assert.deepEqual(dits, []);
  assert.deepEqual(clics, [50]);
  assert.deepEqual(rendu, { point: a(50), recu: { touche: true } });
});
test("viser : une cible qui a bougé avant de recevoir le clic est visée de nouveau", async () => {
  const { rendu, clics, dits } = await jouer({ places: [a(50), a(80)] });
  assert.deepEqual(dits, ["clic manqué : la cible a bougé de 30 px, visée de nouveau"]);
  assert.deepEqual(clics, [50, 80]);
  assert.equal(rendu.recu.touche, true);
});
test("viser : un clic sans effet sur une cible immobile n'est pas refait, c'est au parcours de juger", async () => {
  const { rendu, clics } = await jouer({ places: [a(50)], recoit: () => false });
  assert.deepEqual(clics, [50]);
  assert.equal(rendu.recu, null);
});
test("viser : reçu, le clic n'est jamais refait, même si la cible part ou bouge ensuite", async () => {
  const { viser } = await import("../viser.mjs");
  const clics = [];
  let ici = a(50);
  await viser({
    lire: async () => ici, armer: async () => {}, cliquer: async (point) => { clics.push(point.y); ici = a(80); },
    recu: async () => ({ touche: true }), attendreValeur: async (lire) => (await lire()) ?? lire(), delaiMs: 1_000,
  });
  assert.deepEqual(clics, [50]);
});
test("viser : la page partie avec le clic, il ne se refait pas", async () => {
  assert.deepEqual((await jouer({ places: [a(50), null], illisible: true })).clics, [50]);
});
test("viser : cible absente, aucun clic", async () => {
  assert.deepEqual(await jouer({ places: [null] }), { rendu: null, clics: [], dits: [] });
});
test("viser : une cible qui bouge sans arrêt donne « pas pu vérifier », jamais un défaut de Kua", async () => {
  await assert.rejects(jouer({ places: Array.from({ length: 99 }, (_, i) => a(i)) }), /pas pu vérifier : la cible bouge/);
});
test("viser : le clic est noté dans la page avant qu'elle le traite, et seulement sur la cible du moment", async () => {
  const { armer, RECU } = await import("../viser.mjs");
  const ecoutes = [];
  const bouton = { contains: (autre) => autre === "icone" };
  const document = { bouton, addEventListener: (nom, faire, options) => ecoutes.push({ nom, faire, options }) };
  const page = {};
  new Function("globalThis", "document", armer("document", "d.bouton", "'fil'"))(page, document);
  const lire = () => new Function("globalThis", `return ${RECU}`)(page);
  assert.equal(lire(), null);
  assert.deepEqual([ecoutes[0].nom, ecoutes[0].options], ["click", { capture: true, once: true }]);
  ecoutes[0].faire({ target: "icone" });
  assert.deepEqual(lire(), { touche: true, temoin: "fil" });
  ecoutes[0].faire({ target: "ailleurs" });
  assert.deepEqual(lire(), { touche: false, temoin: "fil" });
});
