// Couture : lireCredit (credit.mjs), devant une réponse posée ici. Aucun réseau, aucune clé.
// Usage : node --test kua/vrai-modele/essais/credit.test.mjs
import assert from "node:assert/strict";
import { test } from "node:test";

import { lireCredit } from "../credit.mjs";

const CLE = "cle-d-essai";
const BON = { limit: 10.7, limit_remaining: 9.25, limit_reset: null, usage: 1.45 };
const repondre = (data, statut = 200) => async () => new Response(JSON.stringify({ data }), { status: statut });
const lire = (appeler, reste = {}) => lireCredit({ adresse: "https://exemple.test/v1", cle: CLE, limiteMax: 10.7, plafond: 2, appeler, ...reste });
const erreur = (nom, code) => Object.assign(new Error(`${CLE} dans un message`), { name: nom, ...(code ? { cause: { code } } : {}) });

test("crédit : une clé limitée, avec de quoi payer le lancement, laisse partir et dit ce qui reste", async () => {
  const appels = [];
  const lu = await lire((adresse, options) => { appels.push([adresse, options.headers.authorization, options.redirect]); return repondre(BON)(); });
  assert.deepEqual(lu, { verdict: "bon", limiteDollars: 10.7, resteDollars: 9.25 });
  assert.deepEqual(appels, [["https://exemple.test/v1/key", `Bearer ${CLE}`, "manual"]]);
  // À la limite : il reste juste le plafond.
  assert.equal((await lire(repondre({ ...BON, limit_remaining: 2 }))).verdict, "bon");
});

test("crédit : sans limite, limite trop haute ou qui se recharge, reste trop court, clé refusée : rien ne part", async () => {
  for (const [data, raison] of [
    [{ ...BON, limit: null, limit_remaining: null }, /aucune limite.*10,7 \$/],
    [{ ...BON, limit: 10.71 }, /10,71 \$/],
    [{ ...BON, limit_reset: "monthly" }, /recharge/],
    [{ ...BON, limit_remaining: 1.99 }, /reste 1,99 \$/],
    [{ ...BON, limit_remaining: -0.01 }, /reste -0,01 \$/],
  ]) {
    const lu = await lire(repondre(data));
    assert.equal(lu.verdict, "refuse", JSON.stringify(data));
    assert.match(lu.raison, raison);
  }
  for (const statut of [401, 403]) assert.equal((await lire(repondre(BON, statut))).verdict, "refuse");
  // Une limite permise oubliée dans les données ferme aussi.
  assert.equal((await lire(repondre(BON), { limiteMax: undefined })).verdict, "refuse");
});

test("crédit : une réserve à garder sur la clé compte en plus du plafond du lancement", async () => {
  const reste = (dollars) => lire(repondre({ ...BON, limit_remaining: dollars }), { plafond: 1, plancher: 3.79 });
  assert.equal((await reste(4.79)).verdict, "bon");
  const refus = await reste(4.78);
  assert.equal(refus.verdict, "refuse");
  assert.match(refus.raison, /reste 4,78 \$.*3,79 \$/);
  // Une réserve illisible ferme aussi.
  assert.equal((await lire(repondre(BON), { plafond: 1, plancher: Number.NaN })).verdict, "refuse");
});

test("crédit : réponse illisible, incomplète ou absurde, panne, redirection, réseau coupé : pas pu vérifier, et la clé n'est pas dite", async () => {
  const texte = (corps, options) => async () => new Response(corps, options);
  const sans = (champ) => { const { [champ]: _, ...reste } = BON; return repondre(reste); };
  const cas = [
    texte("<html>"), texte(""), texte("null"), repondre(undefined), repondre("x"), sans("limit"), sans("limit_remaining"), sans("limit_reset"),
    repondre({ ...BON, limit: "10" }), repondre({ ...BON, limit_remaining: null }), repondre({ ...BON, limit_remaining: 11 }),
    repondre(BON, 500), repondre(BON, 429), texte(null, { status: 302, headers: { location: "https://ailleurs.test" } }),
    async () => { throw erreur("TypeError", "ENOTFOUND"); },
    async () => { throw erreur("TimeoutError"); },
    // Coupé pendant la lecture.
    async () => new Response(new ReadableStream({ start: (flux) => flux.error(erreur("TypeError", "ECONNRESET")) })),
  ];
  for (const [rang, appeler] of cas.entries()) {
    const lu = await lire(appeler);
    assert.equal(lu.verdict, "pas-verifie", `cas ${rang}`);
    assert.ok(lu.raison.length > 0 && !lu.raison.includes(CLE), `cas ${rang}`);
  }
});

test("crédit : un fournisseur muet n'est pas attendu sans fin", async () => {
  const muet = (_, { signal }) => new Promise((_fin, echec) => { signal.addEventListener("abort", () => echec(signal.reason)); });
  // Le minuteur du délai ne retient pas Node à lui seul : ce battement le garde en vie.
  const battement = setInterval(() => undefined, 1_000);
  try {
    assert.equal((await lire(muet, { delaiMs: 20 })).verdict, "pas-verifie");
  } finally {
    clearInterval(battement);
  }
});
