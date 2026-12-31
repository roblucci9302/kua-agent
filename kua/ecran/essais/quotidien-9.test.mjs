// Gestes quotidiens, neuvième série : ce qui se juge sans Kua. Les modes et leurs témoins, les textes partagés avec le faux
// modèle, les scénarios. Usage : node --test kua/ecran/essais/quotidien-9.test.mjs
import assert from "node:assert/strict";
import { createHash, randomBytes } from "node:crypto";
import { readFileSync, readdirSync } from "node:fs";
import { createServer } from "node:http";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

import * as banc from "../mesurer-coque.mjs";
import * as q9 from "../quotidien-9.mjs";
import { AUTORISATION, demarrerServeurMcp, suivreAutorisation } from "../serveur-mcp-banc.mjs";

const NOMS = ["agent-ligne-commande", "editeur-extension", "agent-mcp-connexion"];
const ICI = dirname(fileURLToPath(import.meta.url));
const lire = (...chemin) => readFileSync(join(...chemin), "utf8");
const faux = lire(ICI, "..", "..", "observer", "faux_modele.py");
const dit = (mot) => assert.ok(faux.includes(JSON.stringify(mot).slice(1, -1)), mot);
const modes = (nom) => JSON.parse(lire(ICI, "..", "scenarios", `${nom}.json`)).etapes.map((e) => e.mode);

test("quotidien 9 : les modes, leurs témoins et la ligne que chacun doit mettre en écart", () => {
  assert.deepEqual(Object.keys(q9.LIGNES_TEMOIN), NOMS);
  const source = lire(ICI, "..", "quotidien-9.mjs");
  for (const nom of NOMS) {
    for (const [mode, temoin] of [[nom, false], [`${nom}-temoin`, true]]) {
      assert.ok(banc.MODES.includes(mode), mode);
      assert.equal(banc.MODES_AGENT[mode].temoin, temoin, mode);
    }
    assert.ok(source.includes(`(LIGNES_TEMOIN["${nom}"][0]`), nom);
  }
});

test("quotidien 9 : la commande lance le moteur livré et rend son code de sortie", () => {
  const commande = q9.commandeLigne("/App Kua/bin/kua", false);
  assert.ok(commande.startsWith(`"/App Kua/bin/kua" run --model ${q9.MODELE} "kua-scenario:conv-ligne `), commande);
  assert.ok(commande.endsWith("; echo LIGNE-CODE=$?"), commande);
  assert.ok(q9.commandeLigne("kua", true).includes("kua-scenario:conv-ligne-temoin "));
  // La commande tapée ne porte ni la réponse ni un code lu : l'écran ne les montre que si le moteur les rend.
  assert.ok(!commande.includes(q9.LIGNE.reponse));
  assert.equal(q9.codeDeSortie(commande), "aucun");
});

test("quotidien 9 : la réussite demande le fichier, la réponse et le code 0, dits dans les mêmes mots", () => {
  const ecran = `${q9.LIGNE.reponse} C'est fait.LIGNE-CODE=0`;
  assert.equal(q9.etatLigne(q9.LIGNE.contenu, ecran), q9.LIGNE_REUSSIE);
  assert.equal(q9.etatLigne("", ecran), "fichier : non, réponse : oui, code de sortie : 0");
  assert.equal(q9.etatLigne(q9.LIGNE.contenu, "LIGNE-CODE=1"), "fichier : oui, réponse : non, code de sortie : 1");
  assert.equal(q9.etatLigne(q9.LIGNE.contenu, q9.LIGNE.reponse), "fichier : oui, réponse : oui, code de sortie : aucun");
});

test("quotidien 9 : le faux modèle s'ajoute aux réglages jetables sans rien retirer", () => {
  const avant = '// Profil jetable du banc.\n{ "permission": { "edit": "allow" } }\n';
  const apres = JSON.parse(q9.avecFournisseur(avant, 4321));
  assert.deepEqual(apres.permission, { edit: "allow" });
  const [fournisseur, modele] = q9.MODELE.split("/");
  assert.equal(apres.provider[fournisseur].options.baseURL, "http://127.0.0.1:4321/v1");
  assert.ok(apres.provider[fournisseur].models[modele]);
});

test("quotidien 9 : l'extension n'est installée et active qu'avec son dossier et son état à l'écran", () => {
  const dossier = [`${q9.EXTENSION}-2.25.1-universal`, "extensions.json"];
  const active = { installer: false, gerer: true, desactivee: false };
  assert.equal(q9.etatExtension(dossier, active), q9.EXTENSION_REUSSIE);
  assert.equal(q9.etatExtension([], { installer: true, gerer: false, desactivee: false }), "dossier : absent, panneau : à installer");
  assert.equal(q9.etatExtension(dossier, { ...active, desactivee: true }), "dossier : présent, panneau : désactivée");
  assert.equal(q9.etatExtension(dossier, null), "dossier : présent, panneau : absente de la liste");
});

test("quotidien 9 : la recherche porte l'identifiant exact, et le banc sait l'écrire", () => {
  assert.equal(q9.RECHERCHE, `@id:${q9.EXTENSION}`);
  assert.match(lire(ICI, "..", "mesurer-coque.mjs"), /async function chercherExtensions\(client, texte = RECHERCHE_EXTENSIONS\)/);
});

test("quotidien 9 : un témoin qui n'atteint pas son geste dit « pas pu vérifier », jamais rouge ni vert", async () => {
  const sans = {
    MODES: [], MODES_AGENT: {}, MESURES: {}, delaiMs: 0, EchecDemarrage: class extends Error {},
    ligne: (nom, attendu, obtenu, ok) => ok,
    ouvrirVueAgent: async () => ({ pret: false, resultat: false }),
  };
  q9.installerQuotidien9(sans);
  for (const nom of NOMS) await assert.rejects(sans.MESURES[`${nom}-temoin`](null, { etat: {} }), sans.EchecDemarrage, nom);
});

test("quotidien 9 : le faux modèle et le banc disent les mêmes mots", () => {
  for (const mot of [q9.LIGNE.fichier, q9.LIGNE.contenu, q9.LIGNE.reponse, q9.CONNEXION.outil, q9.CONNEXION.fin]) dit(mot);
});

test("quotidien 9 : la connexion ne réussit que si le serveur reçoit l'appel avec le jeton", () => {
  assert.equal(q9.etatAppel([{ avecJeton: true }]), q9.APPEL_REUSSI);
  assert.equal(q9.etatAppel([]), "aucun appel");
  assert.equal(q9.etatAppel([{ avecJeton: false }]), "appel reçu sans le jeton");
});

// Le protocole que suit le moteur, joué ici sans lui : 401, découverte, inscription, autorisation, échange, outil.
async function parcourir(refuser) {
  const serveur = await demarrerServeurMcp();
  const retours = [];
  const retour = createServer((q, r) => { retours.push(new URL(q.url, "http://127.0.0.1")); r.end("ok"); });
  await new Promise((fin) => retour.listen(0, "127.0.0.1", fin));
  const appeler = (jeton, method, params) => fetch(serveur.url, {
    method: "POST", headers: { "content-type": "application/json", ...(jeton && { authorization: `Bearer ${jeton}` }) },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
  });
  try {
    const refus = await appeler(null, "initialize");
    assert.equal(refus.status, 401);
    const ressource = await (await fetch(refus.headers.get("www-authenticate").match(/resource_metadata="([^"]+)"/)[1])).json();
    const as = await (await fetch(`${ressource.authorization_servers[0]}/.well-known/oauth-authorization-server`)).json();
    assert.ok(as.authorization_endpoint.startsWith(`${AUTORISATION}/`), "l'éditeur doit demander avant d'ouvrir cette adresse");
    const redirect = `http://127.0.0.1:${retour.address().port}/mcp/oauth/callback`;
    const client = await (await fetch(as.registration_endpoint, { method: "POST", body: JSON.stringify({ redirect_uris: [redirect] }) })).json();
    const verificateur = randomBytes(32).toString("base64url");
    const adresse = new URL(as.authorization_endpoint);
    adresse.search = new URLSearchParams({ response_type: "code", client_id: client.client_id, redirect_uri: redirect, state: "ETAT",
      code_challenge: createHash("sha256").update(verificateur).digest("base64url"), code_challenge_method: "S256" });
    await suivreAutorisation(adresse.href, serveur.port, refuser);
    assert.equal(retours[0].searchParams.get("state"), "ETAT");
    if (refuser) return { erreur: retours[0].searchParams.get("error"), appels: serveur.appels };
    const echange = await fetch(as.token_endpoint, { method: "POST", body: new URLSearchParams({ grant_type: "authorization_code",
      code: retours[0].searchParams.get("code"), code_verifier: verificateur, redirect_uri: redirect, client_id: client.client_id }) });
    const { access_token } = await echange.json();
    const outils = await (await appeler(access_token, "tools/list")).json();
    assert.deepEqual(outils.result.tools.map((t) => `${q9.CONNEXION.serveur}_${t.name}`), [q9.CONNEXION.outil]);
    const rendu = await (await appeler(access_token, "tools/call", { name: "code", arguments: {} })).json();
    return { erreur: null, appels: serveur.appels, rendu: rendu.result.content[0].text, listes: serveur.listes() };
  } finally {
    serveur.fermer();
    retour.close();
  }
}

test("quotidien 9 : le faux serveur MCP exige OAuth, puis note l'appel fait avec son jeton", async () => {
  const fait = await parcourir(false);
  assert.equal(q9.etatAppel(fait.appels), q9.APPEL_REUSSI);
  assert.ok(fait.rendu.length > 0);
  assert.equal(fait.listes, 1);
});

test("quotidien 9 : autorisation refusée, le retour porte l'erreur et aucun jeton n'existe", async () => {
  const fait = await parcourir(true);
  assert.equal(fait.erreur, "access_denied");
  assert.equal(q9.etatAppel(fait.appels), "aucun appel");
});

test("quotidien 9 : le banc ne suit qu'une autorisation du faux serveur, vers cette machine", async () => {
  await assert.rejects(suivreAutorisation("https://exemple.invalid/authorize", 1, false), /autorisation inattendue/);
});

test("quotidien 9 : les scénarios jouent les modes, et un témoin chacun", () => {
  assert.deepEqual(modes("quotidien-9"), [NOMS[0], NOMS[1], "agent-refus"]);
  assert.deepEqual(modes("temoin-quotidien-9-extension"), [`${NOMS[1]}-temoin`, "agent-refus"]);
  assert.deepEqual(modes("quotidien-9-mcp"), [NOMS[2], "agent-refus"]);
  assert.deepEqual(modes("temoin-quotidien-9-mcp-connexion"), [`${NOMS[2]}-temoin`, "agent-refus"]);
  assert.deepEqual(modes("temoin-quotidien-9-ligne-commande"), [`${NOMS[0]}-temoin`, "agent-refus"]);
});

// Une expression de page construite avec un nom que le module n'a pas pris ne casse qu'à l'écran, au milieu du parcours.
test("banc : chaque module installé par le banc déclare ou reçoit les noms qu'il met dans ses expressions de page", () => {
  const dossier = join(ICI, "..");
  for (const fichier of readdirSync(dossier).filter((nom) => nom.endsWith(".mjs"))) {
    const source = lire(dossier, fichier);
    if (!source.includes("(banc)")) continue;
    const declares = new Set([...source.matchAll(/(?:const|let)\s+([A-Z][A-Z_0-9]+)\b/g)].map(([, nom]) => nom));
    for (const [, liste] of source.matchAll(/(?:const|import)\s*\{([^}]*)\}/g)) {
      for (const nom of liste.split(",")) declares.add(nom.trim().split(/\s+as\s+|:\s*/).pop());
    }
    const employes = [...source.matchAll(/\$\{([A-Z][A-Z_0-9]+)\b/g)].map(([, nom]) => nom);
    assert.deepEqual([...new Set(employes)].filter((nom) => !declares.has(nom) && !(nom in globalThis)), [], fichier);
  }
});

// Sur Mac, une question de l'éditeur est une fenêtre du système, hors de la page, sauf avec ce réglage.
test("quotidien 9 : les modes qui répondent à une question de l'éditeur la font dessiner dans la page", async () => {
  const outils = {
    MODES: [], MODES_AGENT: {}, MESURES: {}, delaiMs: 0, EchecDemarrage: class extends Error {},
    // S'arrête au réglage : la suite de la préparation ouvrirait un serveur.
    reglerProfil: (_espace, reglages) => { throw Object.assign(new Error("réglé"), { reglages }); },
  };
  q9.installerQuotidien9(outils);
  for (const nom of [NOMS[1], NOMS[2], `${NOMS[1]}-temoin`, `${NOMS[2]}-temoin`]) {
    await assert.rejects(async () => { await outils.MODES_AGENT[nom].preparer?.({}); throw new Error("aucun réglage"); },
      (e) => e.reglages?.["window.dialogStyle"] === "custom", nom);
  }
});
