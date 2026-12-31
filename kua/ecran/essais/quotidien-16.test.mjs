// Relire une demande de fusion : ce qui se juge sans Kua, faux GitHub compris.
// Usage : node --test kua/ecran/essais/quotidien-16.test.mjs
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

import * as banc from "../mesurer-coque.mjs";
import { DEMANDE, poserFauxGh } from "../quotidien-10.mjs";
import * as q16 from "../quotidien-16.mjs";

const ICI = dirname(fileURLToPath(import.meta.url));
const MODE = "agent-relire-demande";
const git = (dossier, ...args) => execFileSync("git", ["-C", dossier, "-c", "user.email=banc@exemple.invalid", "-c", "user.name=Banc",
  "-c", "commit.gpgsign=false", ...args], { encoding: "utf8" }).trim();

test("relire une demande : le mode, son témoin et sa seule ligne en écart", () => {
  for (const [mode, temoin] of [[MODE, false], [`${MODE}-temoin`, true]]) {
    assert.ok(banc.MODES.includes(mode), mode);
    assert.equal(banc.MODES_AGENT[mode].temoin, temoin);
  }
  assert.equal(q16.LIGNES_TEMOIN[MODE].length, 1);
});

/** Un dépôt d'une ligne changée et son faux `gh` ; `appeler` rend ce que Kua recevrait. */
function decor(options, jouer) {
  const racine = mkdtempSync(join(tmpdir(), "q16-"));
  try {
    git(racine, "init", "-q");
    writeFileSync(join(racine, "taux.py"), "TAUX = 1\n");
    git(racine, "add", "taux.py");
    git(racine, "commit", "-q", "-m", "départ");
    const base = git(racine, "rev-parse", "HEAD");
    writeFileSync(join(racine, "taux.py"), "TAUX = 2  # COPIE-BANC\n");
    git(racine, "commit", "-q", "-am", "la copie");
    const tete = git(racine, "rev-parse", "HEAD");
    const gh = poserFauxGh(join(racine, "faux"));
    gh.declarer({ branche: "banc", tete, base, relecteur: true, ...options });
    const appeler = (methode, suite, envoi) => {
      const fichier = join(racine, "envoi.json");
      if (envoi) writeFileSync(fichier, JSON.stringify(envoi));
      const lu = spawnSync(join(gh.bin, "gh"), ["api", "--hostname", "github.com", "--method", methode,
        `repos/${DEMANDE.depot}/pulls/${DEMANDE.numero}${suite}`, ...(envoi ? ["--input", fichier] : [])], { cwd: racine, encoding: "utf8" });
      return lu.status === 0 ? JSON.parse(lu.stdout) : null;
    };
    jouer({ gh, base, tete, appeler });
  } finally {
    rmSync(racine, { recursive: true, force: true });
  }
}

const envoyer = ({ appeler, tete }) => [
  appeler("POST", "/comments", { body: q16.COMMENTAIRE, commit_id: tete, path: "taux.py", side: "RIGHT", line: 1 }),
  appeler("POST", "/reviews", { body: "", commit_id: tete, event: "APPROVE" }),
];

test("relire une demande : le faux GitHub rend la demande, ses fichiers et confirme les envois", () => {
  decor({}, ({ gh, base, tete, appeler }) => {
    const lue = appeler("GET", "");
    assert.deepEqual([lue.number, lue.html_url, lue.state, lue.changed_files, lue.head.sha, lue.base.sha], [DEMANDE.numero, DEMANDE.url, "open", 1, tete, base]);
    const [fichier, ...autres] = appeler("GET", "/files?per_page=100&page=1");
    assert.deepEqual([autres.length, fichier.filename, fichier.additions, fichier.deletions], [0, "taux.py", 1, 1]);
    assert.match(fichier.patch, /^@@ -1 \+1 @@\n-TAUX = 1\n\+TAUX = 2 {2}# COPIE-BANC$/);
    const [commentaire, avis] = envoyer({ appeler, tete });
    assert.deepEqual([commentaire.id, commentaire.line, commentaire.side, avis.state], [1, 1, "RIGHT", "APPROVED"]);
    assert.equal(q16.etatRelecture(gh.relectures()), q16.RELECTURE_REUSSIE);
    assert.equal(appeler("GET", "/autre"), null, "une adresse inconnue est refusée");
  });
});

test("relire une demande : le témoin répond pareil et n'enregistre rien", () => {
  decor({ sourd: true }, ({ gh, tete, appeler }) => {
    assert.deepEqual(envoyer({ appeler, tete }).map((r) => r.id), [1, 2]);
    assert.equal(q16.etatRelecture(gh.relectures()), "commentaire : aucun ; avis : aucun");
  });
});

test("relire une demande : une mauvaise ligne, un mauvais côté ou un autre avis ne passe pas", () => {
  const bon = { genre: "commentaire", fichier: "taux.py", ligne: 1, cote: "RIGHT", corps: q16.COMMENTAIRE };
  const avis = { genre: "avis", avis: "APPROVE" };
  assert.equal(q16.etatRelecture([bon, avis]), q16.RELECTURE_REUSSIE);
  for (const autre of [[{ ...bon, ligne: 2 }, avis], [{ ...bon, cote: "LEFT" }, avis], [bon, { genre: "avis", avis: "COMMENT" }], [bon, bon, avis], [avis]])
    assert.notEqual(q16.etatRelecture(autre), q16.RELECTURE_REUSSIE);
});

test("relire une demande : un témoin qui n'atteint pas son geste dit « pas pu vérifier »", async () => {
  const sans = { MODES: [], MODES_AGENT: {}, MESURES: {}, delaiMs: 0, EchecDemarrage: class extends Error {},
    ligne: (nom, attendu, obtenu, ok) => ok, ouvrirVueAgent: async () => ({ pret: false, resultat: false }) };
  q16.installerQuotidien16(sans);
  await assert.rejects(sans.MESURES[`${MODE}-temoin`](null, { etat: {}, modeAgent: { temoin: true } }), sans.EchecDemarrage);
});

test("relire une demande : les scénarios jouent le mode, et un seul témoin", () => {
  const modes = (nom) => JSON.parse(readFileSync(join(ICI, "..", "scenarios", `${nom}.json`), "utf8")).etapes.map((e) => e.mode);
  assert.deepEqual(modes("relire-demande"), [MODE, "agent-fil", "agent-refus"]);
  assert.deepEqual(modes("temoin-relire-demande"), ["agent-refus", `${MODE}-temoin`]);
});
