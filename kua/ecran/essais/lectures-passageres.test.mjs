// Une lecture ratée n'est ni une absence ni un défaut de l'application : elle est retentée tant que le délai court, puis
// « pas pu vérifier » avec sa raison.
// Usage : node --test kua/ecran/essais/lectures-passageres.test.mjs
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, test } from "node:test";

import * as banc from "../mesurer-coque.mjs";

const racine = mkdtempSync(join(tmpdir(), "essai-lectures-"));
after(() => rmSync(racine, { recursive: true, force: true }));

// --- L'état du gestionnaire d'agents -------------------------------------------------------------------------------

function projet(contenu) {
  const dossier = mkdtempSync(join(racine, "projet-"));
  const fichier = join(dossier, ".kilo", "agent-manager.json");
  mkdirSync(join(dossier, ".kilo"));
  if (contenu !== undefined) writeFileSync(fichier, contenu);
  return { espace: { dossier }, fichier };
}

test("gestionnaire : un fichier absent est un état vide", async () => {
  assert.deepEqual(await banc.lireGestionnaire(projet().espace, 500), {});
});
test("gestionnaire : un fichier à moitié écrit est relu jusqu'à ce qu'il soit entier", async () => {
  const p = projet('{"worktrees":{"a"');
  setTimeout(() => writeFileSync(p.fichier, '{"worktrees":{"a":{}}}'), 400);
  assert.deepEqual(await banc.lireGestionnaire(p.espace, 5_000), { worktrees: { a: {} } });
});
test("gestionnaire : un fichier resté illisible est « pas pu vérifier », avec son nom et la raison", async () => {
  await assert.rejects(banc.lireGestionnaire(projet('{"worktrees":').espace, 500), /pas pu vérifier.*agent-manager\.json.*JSON/);
});
test("gestionnaire : un dossier à la place du fichier n'est pas un état vide", () => {
  const p = projet();
  mkdirSync(p.fichier);
  assert.throws(() => banc.etatDuGestionnaire(p.espace), /agent-manager\.json.*EISDIR/);
});

// --- Les textes d'une partie de l'écran ----------------------------------------------------------------------------

// Rend les réponses dans l'ordre, la dernière ensuite ; une erreur dans la liste est jetée.
function lecteur(...reponses) {
  const vu = { lectures: 0 };
  return { vu, evaluer: async () => {
    const reponse = reponses[Math.min(vu.lectures++, reponses.length - 1)];
    if (reponse instanceof Error) throw reponse;
    return reponse;
  }, fermer: () => {} };
}
const PANNE = new Error("Target closed");

test("textes : une erreur passagère est retentée", async () => {
  assert.deepEqual(await banc.releverTextes(lecteur(PANNE, ["Envoyer", "Envoyer"]), "essai", "body", { delaiMs: 5_000 }), ["Envoyer"]);
});
test("textes : aucun texte lu est un fait, rendu tout de suite", async () => {
  const client = lecteur([]);
  assert.deepEqual(await banc.releverTextes(client, "essai", "body", { delaiMs: 5_000 }), []);
  assert.equal(client.vu.lectures, 1);
});
test("textes : une erreur qui dure jusqu'au délai est « pas pu vérifier », avec la dernière erreur", async () => {
  await assert.rejects(banc.releverTextes(lecteur(PANNE), "essai", "body", { delaiMs: 500 }), /pas pu vérifier.*Target closed/);
});

// --- L'ouverture de la vue de l'agent ------------------------------------------------------------------------------

async function vueAnnoncee(corps, client) {
  const serveur = createServer((_demande, reponse) => reponse.end(corps));
  await new Promise((fin) => serveur.listen(0, "127.0.0.1", fin));
  const contexte = { port: serveur.address().port, etat: {}, espace: { dossier: racine } };
  try {
    return await banc.ouvrirVue(contexte, undefined, { delaiMs: 900, connecterClient: async () => client });
  } finally {
    serveur.close();
  }
}
const LISTE = JSON.stringify([{ type: "iframe", url: "vscode-webview://x?extensionId=kua.agent&purpose=webviewView", webSocketDebuggerUrl: "ws://vue" }]);

test("vue de l'agent : une erreur passagère est retentée", async () => {
  assert.deepEqual(await vueAnnoncee(LISTE, lecteur(PANNE, { ecrans: 1 })), { version: "connexion", introuvable: false });
});
test("vue de l'agent : lue mais jamais prête reste un défaut de l'application", async () => {
  assert.deepEqual(await vueAnnoncee(LISTE, lecteur(null)), { version: null, introuvable: false });
});
test("vue de l'agent : illisible jusqu'au délai est « pas pu vérifier », pas un défaut", async () => {
  await assert.rejects(vueAnnoncee(LISTE, lecteur(PANNE)), /pas pu vérifier.*Target closed/);
});
test("vue de l'agent : une liste des pages illisible n'est pas une vue introuvable", async () => {
  await assert.rejects(vueAnnoncee("pas du JSON", lecteur(null)), /pas pu vérifier.*JSON/);
});
