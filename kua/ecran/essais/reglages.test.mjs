// Un réglage de scénario (langue, thème) qui n'aurait aucun effet est refusé avant tout lancement, par le contrôle des
// scénarios comme par le banc. Kua n'est jamais ouvert. Usage : node --test kua/ecran/essais/reglages.test.mjs
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { after, test } from "node:test";
import { fileURLToPath } from "node:url";

import * as banc from "../mesurer-coque.mjs";
import { lireReglages } from "../reprise-reglages.mjs";
import { principal } from "../verifier-ecran.mjs";

const ECRAN = join(dirname(fileURLToPath(import.meta.url)), "..");
const racine = mkdtempSync(join(tmpdir(), "essai-reglages-"));
after(() => rmSync(racine, { recursive: true, force: true }));

// Contrôle d'un scénario : l'étape jugée, puis un refus sans aucun réglage.
let rang = 0;
async function controler(etape) {
  const fichier = join(racine, `scenario-${rang++}.json`);
  const etapes = [{ nom: "Étape", attendu: "Vu", ...etape }, { nom: "Refus", attendu: "Rien", mode: "agent-refus", refus: true }];
  writeFileSync(fichier, JSON.stringify({ titre: "Essai", etapes }));
  const lignes = [];
  const code = await principal(["--controler", fichier], { ecrire: (l) => lignes.push(l) });
  return { code, texte: lignes.join("\n") };
}

// Parcours qui ne jugent que la coque : la langue réglée est celle de la vue de l'agent.
const COQUE = ["hauteurs", "onglets", "accueil", "police-interface", "police-code", "versions", "versions-temoin", "agent-extension", "langue"];

for (const mode of COQUE) {
  test(`langue sans effet : « ${mode} » est refusé`, async () => {
    const r = await controler({ mode, langue: "fr" });
    assert.equal(r.code, 2, r.texte);
    assert.match(r.texte, new RegExp(`« langue » n’aurait aucun effet.*« ${mode} »`));
    assert.equal((await controler({ mode })).code, 0, "sans le réglage, le mode reste accepté");
  });
}

test("langue : les parcours qui regardent l'agent la gardent", async () => {
  for (const mode of ["agent", "police-agent", "agent-fil", "agent-noms"]) assert.equal((await controler({ mode, langue: "en" })).code, 0, mode);
});

test("thème sans effet : le mode « langue » ouvre Kua sans le réglage", async () => {
  const r = await controler({ mode: "langue", theme: "Kua sombre" });
  assert.equal(r.code, 2, r.texte);
  assert.match(r.texte, /« theme » n’aurait aucun effet/);
  assert.equal((await controler({ mode: "accueil", theme: "Kua sombre" })).code, 0);
});

// La liste se lit dans le banc : tout parcours dont la préparation réécrit le thème demandé doit le refuser.
test("thème sans effet : les parcours qui imposent leur thème le refusent", async () => {
  const imposes = [];
  for (const [mode, { preparer }] of Object.entries(banc.MODES_AGENT)) {
    if (!preparer) continue;
    const espace = banc.preparerEspace("Kua sombre", null);
    try {
      preparer(espace);
      // Un parcours peut poser des commentaires dans ses réglages, comme un vrai utilisateur.
      const reglages = lireReglages(readFileSync(join(espace.profil, "User", "settings.json"), "utf8"));
      assert.ok(reglages, `${mode} : réglages illisibles`);
      if (reglages["workbench.colorTheme"] !== "Kua sombre") imposes.push(mode);
    } finally {
      rmSync(espace.racine, { recursive: true, force: true });
    }
  }
  assert.ok(imposes.includes("agent-citer"), imposes.join(", "));
  for (const mode of imposes) {
    const r = await controler({ mode, theme: "Kua sombre" });
    assert.equal(r.code, 2, `${mode} : ${r.texte}`);
    assert.match(r.texte, /« theme » n’aurait aucun effet/);
  }
});

test("le banc refuse le même réglage (sortie 2), sans rien lancer", () => {
  for (const [args, motif] of [[["accueil", "--langue", "fr"], /« langue » n’aurait aucun effet/], [["langue", "--theme", "Kua sombre"], /« theme » n’aurait aucun effet/]]) {
    const r = spawnSync(process.execPath, [join(ECRAN, "mesurer-coque.mjs"), "/introuvable/Kua.app", ...args], { encoding: "utf8", timeout: 60_000 });
    assert.equal(r.status, 2, r.stdout + r.stderr);
    assert.match(r.stderr, motif);
    assert.equal(r.stdout, "", "aucune ligne du banc : rien n'a commencé");
  }
});

test("chaque scénario du dépôt passe ce contrôle et ne règle la langue d'aucun parcours de la coque", async () => {
  const dossier = join(ECRAN, "scenarios");
  const fautes = [];
  for (const nom of readdirSync(dossier).filter((n) => n.endsWith(".json"))) {
    const r = await principal(["--controler", join(dossier, nom)], { ecrire: () => {} });
    if (r !== 0) fautes.push(`${nom} : refusé`);
    for (const e of JSON.parse(readFileSync(join(dossier, nom), "utf8")).etapes) {
      if (e.langue && COQUE.includes(e.mode)) fautes.push(`${nom} : langue sur ${e.mode}`);
    }
  }
  assert.deepEqual(fautes, []);
});
