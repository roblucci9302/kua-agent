// Couture : le programme kua/vrai-modele/passerelle.mjs, lancé comme en séance devant le faux fournisseur, sur cette machine.
// Usage : node --test kua/vrai-modele/essais/passerelle.test.mjs
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { createHash, randomBytes } from "node:crypto";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

import { obtenirJeton } from "../../ecran/mesurer-coque.mjs";
import { FOURNISSEURS } from "../../passerelle/fournisseurs.ts";
import { TABLE, coutReel } from "../../passerelle/prix.ts";
import { creerFaux } from "../faux-anthropic.mjs";
import { DONNEES, choisir } from "../lancement.mjs";
import { formeDe, magasinDuLancement, preparerReglages, suivre } from "../passerelle.mjs";
import { TACHES } from "../taches.mjs";

const PROGRAMME = join(dirname(fileURLToPath(import.meta.url)), "..", "passerelle.mjs");
const CLE = `essai-${randomBytes(30).toString("base64url")}`;
const LOCAL = "http://127.0.0.1:1";
const MODELE = choisir("faux").modele.id;
const REGLAGES = { KUA_BANC_MODELE: "faux", KUA_PASSERELLE_PORT: "0", KUA_ADRESSE_PUBLIQUE: LOCAL, KUA_SECRET_ADMIN: "s".repeat(40), KUA_SERVICE_COMPTES: "faux", KUA_PLAFOND_JOUR_DOLLARS: "0.5", KUA_PLAFOND_COMPTE_DOLLARS: "0.5" };

const plafonner = (dollars) => ({ KUA_PLAFOND_JOUR_DOLLARS: String(dollars), KUA_PLAFOND_COMPTE_DOLLARS: String(dollars) });

test("réglages : le modèle choisi seul, et son plafond au plus, sinon rien ne démarre", () => {
  for (const nom of ["faux", ...Object.keys(DONNEES.choix)]) {
    const { modele, plafondDollars } = choisir(nom);
    const reglages = { ...REGLAGES, KUA_BANC_MODELE: nom, KUA_AMONT_ANTHROPIC: LOCAL, ...plafonner(plafondDollars) };
    const lue = preparerReglages(reglages, CLE);
    assert.deepEqual([lue.table, lue.reglages.plafonds.global], [[modele], plafondDollars * 1e9]);
    for (const [variable, valeur] of [["KUA_PLAFOND_JOUR_DOLLARS", String(plafondDollars + 0.01)], ["KUA_PLAFOND_COMPTE_DOLLARS", undefined], ["KUA_PLAFOND_JOUR_DOLLARS", "0"], ["KUA_PLAFOND_JOUR_DOLLARS", "x"]]) {
      assert.throws(() => preparerReglages({ ...reglages, [variable]: valeur }, CLE), new RegExp(variable), `${nom} ${valeur}`);
    }
  }
  assert.throws(() => preparerReglages({ ...REGLAGES, KUA_BANC_MODELE: undefined, KUA_AMONT_ANTHROPIC: LOCAL }, CLE), /modèle inconnu/);
});

test("réglages : le vrai fournisseur seulement s'il est demandé, un faux seulement sur cette machine", () => {
  assert.equal(preparerReglages({ ...REGLAGES, KUA_BANC_MODELE: "haiku", KUA_VRAI_MODELE: "oui" }, CLE).reglages.fournisseurs.anthropic.adresse, FOURNISSEURS.anthropic.adresse);
  assert.throws(() => preparerReglages({ ...REGLAGES, KUA_VRAI_MODELE: "oui" }, CLE), /faux/);
  assert.throws(() => preparerReglages(REGLAGES, CLE), /KUA_VRAI_MODELE/);
  assert.throws(() => preparerReglages({ ...REGLAGES, KUA_VRAI_MODELE: "oui", KUA_AMONT_ANTHROPIC: LOCAL }, CLE), /KUA_VRAI_MODELE/);
  assert.throws(() => preparerReglages({ ...REGLAGES, KUA_AMONT_ANTHROPIC: "https://exemple.test" }, CLE), /cette machine/);
});

test("réglages : une clé donnée par l'environnement, ou absente, est refusée", () => {
  assert.throws(() => preparerReglages({ ...REGLAGES, KUA_AMONT_ANTHROPIC: LOCAL, KUA_CLE_ANTHROPIC: CLE }, CLE), /entrée standard/);
  assert.throws(() => preparerReglages({ ...REGLAGES, KUA_AMONT_ANTHROPIC: LOCAL }, ""), /aucune clé/);
});

test("plafond : il vaut pour tout le lancement, même à cheval sur deux jours", async () => {
  const magasin = magasinDuLancement([]);
  const demande = (jour, compte = "a") => ({ compte, jour, fournisseur: "anthropic", modele: MODELE, montant: 300, plafonds: { compte: 500, global: 500 }, simultanees: 9, instant: 0, echeance: 1 });
  assert.equal((await magasin.reserver(demande("2027-05-04"))).accordee, true);
  assert.deepEqual(await magasin.reserver(demande("2027-05-05")), { accordee: false, motif: "compte" });
  assert.deepEqual(await magasin.reserver(demande("2027-05-05", "b")), { accordee: false, motif: "global" });
});

test("suivi : une demande est décrite sans un mot de son texte", () => {
  const corps = JSON.stringify({ model: MODELE, max_tokens: 9, tools: [{}], messages: [{ role: "user", content: [{ type: "text", text: "SECRET", cache_control: {} }] }] });
  assert.deepEqual(formeDe(corps), { octets: Buffer.byteLength(corps), messages: 1, outils: 1, sortieMax: 9, reflexion: "par défaut", effort: "par défaut", reperesDeCache: 1 });
});

test("suivi : un refus du fournisseur est noté avec sa raison et rendu tel quel ; une panne est notée puis relancée", async () => {
  const lignes = [];
  const corps = JSON.stringify({ messages: [] });
  const refus = JSON.stringify({ error: { type: "invalid_request_error", message: "champ refusé" } });
  const reponse = await suivre(async () => new Response(refus, { status: 400 }), (l) => lignes.push(l))("a", { body: corps });
  assert.deepEqual([reponse.status, await reponse.text()], [400, refus]);
  await assert.rejects(suivre(async () => { throw new TypeError("x"); }, (l) => lignes.push(l))("a", { body: corps }), TypeError);
  assert.deepEqual(lignes.map((l) => [l.evenement, l.statut, l.erreur ?? l.panne]), [["depart", undefined, undefined], ["arrivee", 400, "invalid_request_error : champ refusé"], ["depart", undefined, undefined], ["arrivee", undefined, "TypeError"]]);
});

async function avecPasserelle(jouer, reglages = REGLAGES) {
  const racine = mkdtempSync(join(tmpdir(), "kua-vrai-"));
  const echanges = join(racine, "echanges");
  mkdirSync(echanges);
  const faux = creerFaux();
  await new Promise((fin) => faux.listen(0, "127.0.0.1", fin));
  // Le lien d'une invitation porte l'adresse du serveur : son port est donc choisi avant lui.
  const port = await new Promise((fin) => { const s = creerFaux(); s.listen(0, "127.0.0.1", () => { const p = s.address().port; s.close(() => fin(p)); }); });
  const adresse = `http://127.0.0.1:${port}`;
  const env = { PATH: process.env.PATH, ...reglages, KUA_PASSERELLE_PORT: String(port), KUA_ADRESSE_PUBLIQUE: adresse, KUA_AMONT_ANTHROPIC: `http://127.0.0.1:${faux.address().port}` };
  const processus = spawn(process.execPath, ["--disable-sigusr1", PROGRAMME, echanges], { env, stdio: ["pipe", "pipe", "pipe"] });
  let journal = "";
  const pret = new Promise((fin, echec) => {
    for (const flux of [processus.stdout, processus.stderr]) flux.setEncoding("utf8").on("data", (bloc) => { journal += bloc; if (/^passerelle sur /m.test(journal)) fin(); });
    processus.on("exit", (code) => echec(new Error(`arrêtée (${code}) : ${journal}`)));
  });
  pret.catch(() => {});
  processus.stdin.end(CLE);
  const sortie = new Promise((fin) => { processus.on("exit", fin); });
  try {
    await pret;
    await jouer({ adresse, racine, echanges, processus, sortie, lire: () => journal });
  } finally {
    processus.kill("SIGKILL");
    faux.closeAllConnections();
    faux.close();
    rmSync(racine, { recursive: true, force: true });
  }
}

test("programme : Haiku répond par la passerelle, la dépense vient de l'usage du fournisseur, la clé n'est nulle part", async () => {
  await avecPasserelle(async ({ adresse, racine, echanges, processus, sortie, lire }) => {
    const jeton = await obtenirJeton({ adressePublique: adresse, secretAdmin: REGLAGES.KUA_SECRET_ADMIN, codes: [] }, "essai@exemple.test");
    const { modeles } = await (await fetch(`${adresse}/v1/modeles`, { headers: { authorization: `Bearer ${jeton}` } })).json();
    assert.deepEqual(modeles.map(({ modele }) => modele), [MODELE]);
    const demander = (model) => fetch(`${adresse}/v1/anthropic/messages`, {
      method: "POST", headers: { "x-api-key": jeton, "content-type": "application/json" },
      body: JSON.stringify({ model, max_tokens: 100, stream: true, tools: [{ name: "bash", input_schema: { type: "object" } }], messages: [{ role: "user", content: TACHES[3].demande }] }),
    });
    const recu = await (await demander(MODELE)).text();
    assert.match(recu, /find \. -maxdepth 2/);
    assert.equal((await demander("claude-sonnet-5-6")).status, 400);

    await attendreFins(lire, 1);
    const lignes = lire().split("\n").filter((l) => l.startsWith("{")).map((l) => JSON.parse(l));
    const fin = lignes.find((l) => l.evenement === "fin" && l.modele);
    assert.deepEqual(fin.usage, { entree: 1_200, cacheLecture: 9_000, cacheEcriture: 800, cacheEcritureLongue: 0, sortie: 60 });
    assert.equal(fin.coutNanodollars, 1_200 * 100 + 9_000 * 10 + 800 * 125 + 60 * 500);
    assert.deepEqual([lignes.find((l) => l.evenement === "arrivee").arret, lignes.filter((l) => l.evenement === "depart").length], ["tool_use", 1]);

    // Ce que le système montre d'elle : ses arguments et son environnement de départ.
    const vus = existsSync(`/proc/${processus.pid}/environ`)
      ? ["environ", "cmdline"].map((nom) => readFileSync(`/proc/${processus.pid}/${nom}`, "utf8")).join("\0") : processus.spawnargs.join(" ");
    assert.ok(!vus.includes(CLE) && !lire().includes(CLE));

    // Elle fouille elle-même les résultats, puis s'arrête.
    const resultats = join(racine, "resultats");
    mkdirSync(resultats);
    writeFileSync(join(resultats, "journal"), `x${createHash("sha256").update(CLE).digest("hex")} ${Buffer.from(CLE).toString("base64")}`);
    writeFileSync(join(echanges, "controler"), resultats);
    assert.equal(await sortie, 0);
    assert.equal(JSON.parse(readFileSync(join(echanges, "verdict.json"), "utf8")).statut, "trouvee");
  });
});

/** Le coût est noté juste après le dernier octet rendu : attendre ces lignes. Elles manquent toujours à la limite : l'essai les compte. */
async function attendreFins(lire, nombre) {
  const limite = Date.now() + 10_000;
  for (;;) {
    const fins = lire().split("\n").slice(0, -1).filter((l) => l.startsWith("{")).map((l) => JSON.parse(l)).filter((l) => l.evenement === "fin" && l.modele);
    if (fins.length >= nombre || Date.now() > limite) return fins;
    await new Promise((fin) => setTimeout(fin, 20));
  }
}

test("programme : chaque modèle du banc répond, seul servi, avec une demande que son fabricant accepte, et se règle à son prix", async () => {
  for (const nom of Object.keys(DONNEES.choix)) {
    const { modele, plafondDollars } = choisir(nom);
    await avecPasserelle(async ({ adresse, lire }) => {
      const jeton = await obtenirJeton({ adressePublique: adresse, secretAdmin: REGLAGES.KUA_SECRET_ADMIN, codes: [] }, "essai@exemple.test");
      const { modeles } = await (await fetch(`${adresse}/v1/modeles`, { headers: { authorization: `Bearer ${jeton}` } })).json();
      assert.deepEqual(modeles.map((annonce) => [annonce.modele, annonce.sortieMax]), [[modele.id, modele.sortieMax]]);
      const demander = (reste) => fetch(`${adresse}/v1/anthropic/messages`, {
        method: "POST", headers: { "x-api-key": jeton, "content-type": "application/json", "anthropic-beta": "thinking-binding-controls-2026-08-01" },
        body: JSON.stringify({ model: modele.id, max_tokens: 32_000, stream: true, tools: [{ name: "bash", input_schema: { type: "object" } }], messages: [{ role: "user", content: TACHES[3].demande }], ...reste }),
      });
      const refusees = { thinking: { type: "enabled", budget_tokens: 9_000, block_binding: { prefix_mismatch_behavior: "drop_block" } }, tool_choice: { type: "any" }, temperature: 0.3 };
      for (const reste of [{}, refusees, { thinking: { type: "disabled" } }]) {
        const reponse = await demander(reste);
        assert.deepEqual([reponse.status, /find \. -maxdepth 2/.test(await reponse.text())], [200, true], `${nom} ${JSON.stringify(reste)}`);
      }
      const fins = await attendreFins(lire, 3);
      assert.deepEqual(fins.map((l) => [l.modele, l.coutNanodollars]), Array(3).fill([modele.id, coutReel(modele, fins[0].usage)]));
      const autre = TABLE.find((voisin) => voisin.fournisseur === modele.fournisseur && voisin !== modele);
      assert.equal((await demander({ model: autre.id })).status, 400);
    }, { ...REGLAGES, KUA_BANC_MODELE: nom, ...plafonner(plafondDollars) });
  }
});

test("programme : sans plafond, il ne démarre pas", async () => {
  const { KUA_PLAFOND_JOUR_DOLLARS: _, ...sans } = REGLAGES;
  const processus = spawn(process.execPath, [PROGRAMME, tmpdir()], { env: { PATH: process.env.PATH, ...sans, KUA_AMONT_ANTHROPIC: LOCAL }, stdio: ["pipe", "pipe", "pipe"] });
  // S'il démarre quand même, l'essai est rouge sans attendre.
  processus.stdout.once("data", () => processus.kill("SIGKILL"));
  let erreurs = "";
  processus.stderr.setEncoding("utf8").on("data", (bloc) => { erreurs += bloc; });
  processus.stdin.end(CLE);
  assert.equal(await new Promise((fin) => { processus.on("close", fin); }), 1);
  assert.match(erreurs, /KUA_PLAFOND_JOUR_DOLLARS/);
  assert.ok(!erreurs.includes(CLE));
});
