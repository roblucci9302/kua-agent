// Couture : le programme kua/vrai-modele/passerelle.mjs, lancé comme en séance devant le faux fournisseur, sur cette machine.
// Usage : node --test kua/vrai-modele/essais/passerelle.test.mjs
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { createHash, randomBytes } from "node:crypto";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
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
/** Des clés de la forme de chaque fournisseur, tirées au hasard. */
const CLE_ANTHROPIC = `${"sk-"}ant-${CLE}`;
const CLE_OPENROUTER = `${"sk-"}or-v1-${randomBytes(32).toString("hex")}`;
const LOCAL = "http://127.0.0.1:1";
const LOCAUX = { KUA_AMONT_ANTHROPIC: LOCAL, KUA_AMONT_OPENROUTER: LOCAL };
const choixDe = (fournisseur) => Object.keys(DONNEES.choix).filter((nom) => DONNEES.choix[nom].fournisseur === fournisseur);
const MODELE = choisir("faux").modele.id;
const REGLAGES = { KUA_BANC_MODELE: "faux", KUA_PASSERELLE_PORT: "0", KUA_ADRESSE_PUBLIQUE: LOCAL, KUA_SECRET_ADMIN: "s".repeat(40), KUA_SERVICE_COMPTES: "faux", KUA_PLAFOND_JOUR_DOLLARS: "0.5", KUA_PLAFOND_COMPTE_DOLLARS: "0.5" };

const plafonner = (dollars) => ({ KUA_PLAFOND_JOUR_DOLLARS: String(dollars), KUA_PLAFOND_COMPTE_DOLLARS: String(dollars) });

test("réglages : le modèle choisi seul, et son plafond au plus, sinon rien ne démarre", () => {
  for (const nom of ["faux", ...Object.keys(DONNEES.choix)]) {
    const { modele, plafondDollars } = choisir(nom);
    const reglages = { ...REGLAGES, KUA_BANC_MODELE: nom, ...LOCAUX, ...plafonner(plafondDollars) };
    const lue = preparerReglages(reglages, CLE);
    assert.deepEqual([lue.table, lue.reglages.plafonds.global], [[modele], plafondDollars * 1e9]);
    // L'intermédiaire n'est ouvert que seul, et jamais sans contrôle de son crédit.
    const seul = modele.fournisseur === "openrouter";
    assert.deepEqual([lue.ouverts.includes("openrouter"), lue.ouverts.length === 1, lue.credit !== null], [seul, seul, seul], nom);
    for (const [variable, valeur] of [["KUA_PLAFOND_JOUR_DOLLARS", String(plafondDollars + 0.01)], ["KUA_PLAFOND_COMPTE_DOLLARS", undefined], ["KUA_PLAFOND_JOUR_DOLLARS", "0"], ["KUA_PLAFOND_JOUR_DOLLARS", "x"]]) {
      assert.throws(() => preparerReglages({ ...reglages, [variable]: valeur }, CLE), new RegExp(variable), `${nom} ${valeur}`);
    }
  }
  assert.throws(() => preparerReglages({ ...REGLAGES, KUA_BANC_MODELE: undefined, KUA_AMONT_ANTHROPIC: LOCAL }, CLE), /modèle inconnu/);
});

test("réglages : le vrai fournisseur seulement s'il est demandé, un faux seulement sur cette machine", () => {
  assert.equal(preparerReglages({ ...REGLAGES, KUA_BANC_MODELE: "haiku", KUA_VRAI_MODELE: "oui" }, CLE_ANTHROPIC).reglages.fournisseurs.anthropic.adresse, FOURNISSEURS.anthropic.adresse);
  assert.throws(() => preparerReglages({ ...REGLAGES, KUA_VRAI_MODELE: "oui" }, CLE), /faux/);
  assert.throws(() => preparerReglages(REGLAGES, CLE), /KUA_VRAI_MODELE/);
  assert.throws(() => preparerReglages({ ...REGLAGES, KUA_VRAI_MODELE: "oui", KUA_AMONT_ANTHROPIC: LOCAL }, CLE), /KUA_VRAI_MODELE/);
  assert.throws(() => preparerReglages({ ...REGLAGES, KUA_AMONT_ANTHROPIC: "https://exemple.test" }, CLE), /cette machine/);
});

test("réglages : une clé donnée par l'environnement, ou absente, est refusée", () => {
  assert.throws(() => preparerReglages({ ...REGLAGES, KUA_AMONT_ANTHROPIC: LOCAL, KUA_CLE_ANTHROPIC: CLE }, CLE), /entrée standard/);
  assert.throws(() => preparerReglages({ ...REGLAGES, KUA_AMONT_ANTHROPIC: LOCAL }, ""), /aucune clé/);
});

test("réglages : la clé d'un autre fournisseur ne part pas chez celui-ci, et le secret qui manque est nommé", () => {
  const vrai = (nom, cle) => preparerReglages({ ...REGLAGES, KUA_BANC_MODELE: nom, KUA_VRAI_MODELE: "oui", ...plafonner(0.5) }, cle);
  const { credit } = vrai("luna", CLE_OPENROUTER);
  assert.deepEqual(credit, { adresse: FOURNISSEURS.openrouter.adresse, cle: CLE_OPENROUTER, limiteMax: 10.7, plafond: 0.5 });
  assert.throws(() => vrai("luna", ""), /secret OPENROUTER_API_KEY absent/);
  assert.throws(() => vrai("haiku", ""), /secret ANTHROPIC_API_KEY absent/);
  for (const [nom, cle, secret] of [["luna", CLE_ANTHROPIC, "OPENROUTER_API_KEY"], ["luna", CLE_OPENROUTER.slice(0, -1), "OPENROUTER_API_KEY"], ["haiku", CLE_OPENROUTER, "ANTHROPIC_API_KEY"]]) {
    let dit = "";
    try { vrai(nom, cle); } catch (erreur) { dit = erreur.message; }
    assert.ok(dit.includes(secret) && !dit.includes(cle), dit.replaceAll(cle, "<clé>"));
  }
});

/** Le banc public : un jeton fixe, tiré pour le lancement, et aucun compte sur invitation. */
const JETON = randomBytes(32).toString("hex");
const BANC_PUBLIC = {
  KUA_BANC_MODELE: "deepseek", KUA_PASSERELLE_PORT: "0", KUA_BANC_COUT_ECRIT: "oui", ...plafonner(1),
  KUA_PASSERELLE_JETONS: JSON.stringify([{ empreinte: createHash("sha256").update(JETON).digest("hex"), compte: "exercice" }]),
};

test("banc public : l'adresse d'écoute est celle de cette machine, ou d'un pont de Docker, et rien d'autre", () => {
  const lire = (hote, reste = {}) => preparerReglages({ ...BANC_PUBLIC, ...LOCAUX, ...(hote === undefined ? {} : { KUA_BANC_HOTE: hote }), ...reste }, CLE_OPENROUTER).hote;
  assert.deepEqual([lire(undefined), lire("127.0.0.1"), lire("172.16.0.1"), lire("172.17.0.1"), lire("172.31.255.254")], ["127.0.0.1", "127.0.0.1", "172.16.0.1", "172.17.0.1", "172.31.255.254"]);
  for (const refusee of ["", "0.0.0.0", "::", "localhost", "10.0.0.1", "172.15.0.1", "172.32.0.1", "172.17.0.256", "172.17.0", "172.17.0.1:80", "172.17.0.1.exemple.test", " 172.17.0.1"]) assert.throws(() => lire(refusee), /KUA_BANC_HOTE/, refusee);
  // L'adresse d'écoute n'élargit pas celle du faux fournisseur.
  assert.throws(() => lire("172.17.0.1", { KUA_AMONT_OPENROUTER: "https://172.17.0.1:1" }), /cette machine/);
  // Les comptes d'essai restent sur cette machine.
  assert.throws(() => preparerReglages({ ...REGLAGES, KUA_AMONT_ANTHROPIC: LOCAL, KUA_BANC_HOTE: "172.17.0.1" }, CLE), /KUA_BANC_HOTE/);
});

test("banc public : sans comptes, un jeton fixe est obligatoire ; sur un pont, devant le vrai fournisseur, une réserve aussi", () => {
  const { KUA_PASSERELLE_JETONS: _, ...sansJeton } = BANC_PUBLIC;
  assert.throws(() => preparerReglages({ ...sansJeton, ...LOCAUX }, CLE_OPENROUTER), /KUA_PASSERELLE_JETONS/);
  const vrai = (plancher, hote = "172.17.0.1") => preparerReglages({ ...BANC_PUBLIC, KUA_VRAI_MODELE: "oui", KUA_BANC_HOTE: hote, ...(plancher === undefined ? {} : { KUA_BANC_PLANCHER_DOLLARS: plancher }) }, CLE_OPENROUTER).credit;
  assert.deepEqual([vrai("3.79").plancher, vrai("3.79").plafond], [3.79, 1]);
  for (const refuse of [undefined, "", "0", "x", "-1", "1e9"]) assert.throws(() => vrai(refuse), /KUA_BANC_PLANCHER_DOLLARS/, String(refuse));
  // La relecture à l'aveugle reste sur cette machine : aucun exercice ne l'atteint.
  assert.equal(vrai(undefined, "127.0.0.1").plancher, undefined);
});

test("plafond : il vaut pour tout le lancement, même à cheval sur deux jours", async () => {
  const magasin = magasinDuLancement([]);
  const demande = (jour, compte = "a") => ({ compte, jour, fournisseur: "anthropic", modele: MODELE, montant: 300, estimation: 200, plafonds: { compte: 200, global: 500 }, simultanees: 9, instant: 0, echeance: 1 });
  assert.equal((await magasin.reserver(demande("2027-05-04"))).accordee, true);
  assert.deepEqual(await magasin.reserver(demande("2027-05-05")), { accordee: false, motif: "compte" });
  assert.deepEqual(await magasin.reserver(demande("2027-05-05", "b")), { accordee: false, motif: "global" });
});

test("suivi : une demande est décrite sans un mot de son texte", () => {
  const corps = JSON.stringify({ model: MODELE, max_tokens: 9, tools: [{}], messages: [{ role: "user", content: [{ type: "text", text: "SECRET", cache_control: {} }] }] });
  assert.deepEqual(formeDe(corps), { octets: Buffer.byteLength(corps), messages: 1, outils: 1, sortieMax: 9, reflexion: "par défaut", effort: "par défaut", reperesDeCache: 1 });
  const lire = (reste) => { const { reflexion, effort } = formeDe(JSON.stringify({ messages: [], ...reste })); return [reflexion, effort]; };
  assert.deepEqual([lire({ reasoning: { effort: "high" } }), lire({ reasoning: { enabled: false } })], [["par défaut", "high"], ["disabled", "par défaut"]]);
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

test("suivi : une erreur qui cite une clé, entière ou coupée par la limite, n'en laisse rien au journal", async () => {
  const cle = `sk-or-${"v1"}-${"a1".repeat(32)}`;
  for (const [message, raw] of [[`clé ${cle} refusée`, undefined], ["x", `Bearer ${cle}`], ["y".repeat(380), cle], [`sk-${"ant"}-essai-0123456789abcdef`, undefined]]) {
    const lignes = [];
    const refus = JSON.stringify({ error: { code: 401, message, metadata: { raw } } });
    await suivre(async () => new Response(refus, { status: 401 }), (l) => lignes.push(l))("a", { body: '{"messages":[]}' });
    assert.match(lignes.at(-1).erreur, /^401 : .*\[cl/);
    assert.doesNotMatch(JSON.stringify(lignes), /sk-|a1a1/);
  }
});

const enFlux = (...evenements) => [...evenements.map((un) => `data: ${JSON.stringify(un)}\n\n`), "data: [DONE]\n\n"].join("");
const choixChat = (delta, fin = null) => ({ choices: [{ index: 0, delta, finish_reason: fin }] });
const APPEL_OUTIL = [
  choixChat({ role: "assistant", content: "Je regarde." }),
  choixChat({ tool_calls: [{ index: 0, id: "a", type: "function", function: { name: "bash", arguments: "" } }] }),
  choixChat({ tool_calls: [{ index: 0, function: { arguments: '{"command":"ls"}' } }] }),
  choixChat({ content: "" }, "tool_calls"),
];

test("suivi : au format chat aussi, le premier texte, les outils, l'arrêt, et une erreur arrivée au milieu", async () => {
  const lire = async (...recus) => {
    const sortieMax = typeof recus.at(-1) === "number" ? recus.pop() : undefined;
    const lignes = [];
    const texte = enFlux(...recus);
    const reponse = await suivre(async () => new Response(texte), (l) => lignes.push(l), () => 5)("a", { body: JSON.stringify({ messages: [], max_tokens: sortieMax }) });
    assert.equal(await reponse.text(), texte);
    return lignes.at(-1);
  };
  const bon = await lire(...APPEL_OUTIL);
  const longue = async (jetons) => (await lire({ ...choixChat({ content: "" }, "stop"), usage: { completion_tokens: jetons } }, 100)).sortieDepassee;
  assert.deepEqual([await longue(100), await longue(101)], [undefined, true]);
  assert.deepEqual([bon.premierTexteMs, bon.outils, bon.arret, bon.erreur], [0, ["bash"], "tool_calls", undefined]);
  const rate = await lire(choixChat({ content: "" }), { ...choixChat({ content: "" }, "error"), error: { code: 502, message: "coupé", metadata: { raw: "hébergeur en panne" } } });
  assert.deepEqual([rate.premierTexteMs, rate.arret, rate.erreur], [null, "error", "502 : coupé ; hébergeur en panne"]);
});

async function avecPasserelle(jouer, reglages = REGLAGES, { amont = creerFaux, variable = "KUA_AMONT_ANTHROPIC", cle = CLE } = {}) {
  const racine = mkdtempSync(join(tmpdir(), "kua-vrai-"));
  const echanges = join(racine, "echanges");
  mkdirSync(echanges);
  const faux = amont();
  await new Promise((fin) => faux.listen(0, "127.0.0.1", fin));
  // Le lien d'une invitation porte l'adresse du serveur : son port est donc choisi avant lui.
  const port = await new Promise((fin) => { const s = creerFaux(); s.listen(0, "127.0.0.1", () => { const p = s.address().port; s.close(() => fin(p)); }); });
  const adresse = `http://127.0.0.1:${port}`;
  const env = { PATH: process.env.PATH, ...reglages, KUA_PASSERELLE_PORT: String(port), ...(reglages.KUA_SECRET_ADMIN ? { KUA_ADRESSE_PUBLIQUE: adresse } : {}), [variable]: `http://127.0.0.1:${faux.address().port}` };
  const processus = spawn(process.execPath, ["--disable-sigusr1", PROGRAMME, echanges], { env, stdio: ["pipe", "pipe", "pipe"] });
  let journal = "";
  const pret = new Promise((fin, echec) => {
    for (const flux of [processus.stdout, processus.stderr]) flux.setEncoding("utf8").on("data", (bloc) => { journal += bloc; if (/^passerelle sur /m.test(journal)) fin(); });
    // « close » : ce qu'elle a écrit est alors lu en entier.
    processus.on("close", (code) => echec(new Error(`arrêtée (${code}) : ${journal}`)));
  });
  pret.catch(() => {});
  processus.stdin.end(cle);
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

test("programme : chaque modèle d'Anthropic répond, seul servi, avec une demande que son fabricant accepte, et se règle à son prix", async () => {
  for (const nom of choixDe("anthropic")) {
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

/** Un intermédiaire sur cette machine : le crédit de la clé, puis des réponses au format chat avec leur coût. */
function creerIntermediaire(recus, credit, cost = 0.0001) {
  return () => createServer(async (requete, reponse) => {
    let texte = "";
    for await (const bloc of requete.setEncoding("utf8")) texte += bloc;
    recus.push({ chemin: `${requete.method} ${requete.url}`, cle: requete.headers.authorization, corps: texte && JSON.parse(texte) });
    if (requete.url === "/key") return reponse.writeHead(200, { "content-type": "application/json" }).end(JSON.stringify(credit));
    const usage = { prompt_tokens: 1_000, completion_tokens: 60, prompt_tokens_details: { cached_tokens: 700, cache_write_tokens: 100 }, cost };
    return reponse.writeHead(200, { "content-type": "text/event-stream" }).end(enFlux(...APPEL_OUTIL, { ...choixChat({ content: "" }, "tool_calls"), usage }));
  });
}
const CREDIT = { data: { limit: 10.7, limit_remaining: 9.25, limit_reset: null, usage: 1.45 } };
const devantIntermediaire = (nom, recus, credit, plafond = choisir(nom).plafondDollars) => [
  { ...REGLAGES, KUA_BANC_MODELE: nom, ...plafonner(plafond) },
  { amont: creerIntermediaire(recus, credit), variable: "KUA_AMONT_OPENROUTER", cle: CLE_OPENROUTER },
];

test("programme : chaque modèle d'OpenRouter répond, seul servi, hébergeur borné ; le crédit d'avant et le coût écrit sont au journal, jamais la clé", async () => {
  for (const nom of choixDe("openrouter")) {
    const { modele } = choisir(nom);
    const recus = [];
    await avecPasserelle(async ({ adresse, lire }) => {
      const jeton = await obtenirJeton({ adressePublique: adresse, secretAdmin: REGLAGES.KUA_SECRET_ADMIN, codes: [] }, "essai@exemple.test");
      const entetes = { authorization: `Bearer ${jeton}`, "content-type": "application/json" };
      const { modeles } = await (await fetch(`${adresse}/v1/modeles`, { headers: entetes })).json();
      assert.deepEqual(modeles.map((annonce) => [annonce.modele, annonce.format, annonce.sortieMax]), [[modele.id, "chat", modele.sortieMax]]);
      const demander = (model) => fetch(`${adresse}/v1/openrouter/chat/completions`, {
        method: "POST", headers: entetes,
        body: JSON.stringify({ model, max_tokens: 100, stream: true, reasoning_effort: "low", tools: [{ type: "function", function: { name: "bash", parameters: { type: "object" } } }], messages: [{ role: "user", content: "x" }] }),
      });
      const reponse = await demander(modele.id);
      assert.deepEqual([reponse.status, (await reponse.text()).includes('"name":"bash"')], [200, true]);
      assert.equal((await demander(MODELE)).status, 400);

      const [fin] = await attendreFins(lire, 1);
      assert.deepEqual([fin.modele, fin.coutFournisseurNanodollars, fin.coutNanodollars], [modele.id, 100_000, Math.max(100_000, coutReel(modele, fin.usage))]);
      const lignes = lire().split("\n").filter((l) => l.startsWith("{")).map((l) => JSON.parse(l));
      const { limiteDollars, resteDollars } = lignes.find((l) => l.evenement === "credit");
      assert.deepEqual([limiteDollars, resteDollars], [10.7, 9.25]);
      assert.deepEqual(lignes.filter((l) => l.evenement === "arrivee").map((l) => [l.arret, l.outils]), [["tool_calls", ["bash"]]]);
      assert.ok(!lire().includes(CLE_OPENROUTER));
    }, ...devantIntermediaire(nom, recus, CREDIT));
    assert.deepEqual(recus.map(({ chemin }) => chemin), ["GET /key", "POST /chat/completions"]);
    assert.ok(recus.every(({ cle }) => cle === `Bearer ${CLE_OPENROUTER}`));
    const { provider, reasoning } = recus[1].corps;
    const [{ entree, sortie }] = modele.paliers;
    assert.deepEqual([provider.max_price, provider.data_collection, reasoning], [{ prompt: entree, completion: sortie }, "deny", { effort: "low" }]);
  }
});

test("programme : une clé sans limite, presque vide, ou un crédit illisible arrête tout avant la moindre demande payante", async () => {
  const avec = (reste) => ({ data: { ...CREDIT.data, ...reste } });
  for (const [credit, raison] of [
    [avec({ limit: null, limit_remaining: null }), /refusé : .*aucune limite/],
    [avec({ limit_remaining: 0.49 }), /refusé : .*0,49 \$/],
    [{ data: "x" }, /pas pu vérifier/],
  ]) {
    const recus = [];
    await assert.rejects(avecPasserelle(async () => assert.fail("démarrée"), ...devantIntermediaire("luna", recus, credit)), (erreur) => {
      assert.match(erreur.message, /^arrêtée \(1\)/);
      assert.match(erreur.message, raison);
      return !erreur.message.includes(CLE_OPENROUTER);
    });
    assert.deepEqual(recus.map(({ chemin }) => chemin), ["GET /key"]);
  }
});

test("programme, banc public : le jeton fixe seul ouvre, et la demande se règle au coût qu'OpenRouter écrit, plus bas que la table", async () => {
  const recus = [];
  const { modele } = choisir("deepseek");
  await avecPasserelle(async ({ adresse, lire }) => {
    const demander = (jeton) => fetch(`${adresse}/v1/openrouter/chat/completions`, {
      method: "POST", headers: { authorization: `Bearer ${jeton}`, "content-type": "application/json" },
      body: JSON.stringify({ model: modele.id, max_tokens: 100, stream: true, messages: [{ role: "user", content: "x" }] }),
    });
    const refusee = await demander(randomBytes(32).toString("hex"));
    assert.deepEqual([refusee.status, refusee.headers.get("x-kua-erreur")], [401, "kua_session"]);
    const reponse = await demander(JETON);
    await reponse.text();
    assert.equal(reponse.status, 200);
    const [fin] = await attendreFins(lire, 1);
    assert.ok(coutReel(modele, fin.usage) > 100_000);
    assert.deepEqual([fin.coutFournisseurNanodollars, fin.coutNanodollars], [100_000, 100_000]);
    assert.ok(!lire().includes(JETON) && !lire().includes(CLE_OPENROUTER));
  }, BANC_PUBLIC, { amont: creerIntermediaire(recus, CREDIT), variable: "KUA_AMONT_OPENROUTER", cle: CLE_OPENROUTER });
  assert.deepEqual(recus.map(({ chemin }) => chemin), ["GET /key", "POST /chat/completions"]);
});

test("programme, banc public : une clé dont la réserve serait entamée arrête tout avant la moindre demande payante", async () => {
  const recus = [];
  const reglages = { ...BANC_PUBLIC, KUA_BANC_PLANCHER_DOLLARS: "8.5" };
  await assert.rejects(avecPasserelle(async () => assert.fail("démarrée"), reglages, { amont: creerIntermediaire(recus, CREDIT), variable: "KUA_AMONT_OPENROUTER", cle: CLE_OPENROUTER }), /refusé : .*8,5 \$/);
  assert.deepEqual(recus.map(({ chemin }) => chemin), ["GET /key"]);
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
