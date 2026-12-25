// Règles de sécurité de .github/workflows/kua-ecran.yml, lu comme un texte : l'étape qui ouvre Kua ne reçoit ni clé
// ni jeton, aucune entrée du lancement ne devient du code. Chaque règle est aussi essayée sur un texte fautif.
// Usage : node --test kua/ecran/essais/workflow.test.mjs
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

import { DELAI_GARDE_LANGUE_MS, DELAI_GARDE_MS, ETAPES_MAX } from "../verifier-ecran.mjs";

const FICHIER = join(dirname(fileURLToPath(import.meta.url)), "..", "..", "..", ".github", "workflows", "kua-ecran.yml");
const TEXTE = readFileSync(FICHIER, "utf8");
const ENTREES = ["assembler_run", "agent_commit", "editeur_commit", "scenario", "jeton"];
const ETAPES_A_JETON = ["Controler le run d'assemblage", "Telecharger l'application assemblee", "Resoudre les versions de l'application"];
const ETAPE_KUA = "Ouvrir Kua et verifier le scenario";
// Liste fermée : toute autre expression (secrets, toJSON(github), github['token']…) est refusée.
const EXPRESSIONS = [
  ...ENTREES.map((nom) => `inputs.${nom}`), "github.token", "runner.temp",
  "always() && steps.verification.outcome != 'skipped'",
];

const retrait = (ligne) => ligne.length - ligne.trimStart().length;
const sansCommentaires = (texte) => texte.split("\n").filter((l) => !/^\s*(#|$)/.test(l));

// Lignes sous la première ligne égale à `cle`, plus en retrait qu'elle.
function bloc(lignes, cle) {
  const debut = lignes.indexOf(cle);
  if (debut < 0) return [];
  const fin = lignes.findIndex((l, i) => i > debut && retrait(l) <= retrait(cle));
  return lignes.slice(debut + 1, fin < 0 ? undefined : fin);
}

function lireEtapes(lignes) {
  const etapes = [];
  for (const ligne of bloc(lignes, "    steps:")) {
    if (/^ {6}- /.test(ligne)) etapes.push([ligne.replace("- ", "  ")]);
    else etapes.at(-1)?.push(ligne);
  }
  return etapes.map((contenu) => {
    const debut = contenu.findIndex((l) => /^ {8}run:/.test(l));
    const run = debut < 0 ? [] : [contenu[debut], ...contenu.slice(debut + 1).filter((l, i, reste) => reste.slice(0, i + 1).every((x) => retrait(x) > 8))];
    return { nom: /^ {8}name: (.*)$/m.exec(contenu.join("\n"))?.[1] ?? "", texte: contenu.join("\n"), run: run.join("\n") };
  });
}

// Règles non tenues par ce workflow ; vide = conforme.
function manquements(texte) {
  const refus = [];
  const exiger = (condition, regle) => { if (!condition) refus.push(regle); };
  const lignes = sansCommentaires(texte);
  const etapes = lireEtapes(lignes);
  const kua = etapes.filter((e) => /verifier-ecran\.mjs/.test(e.run) && !/--controler/.test(e.run));

  exiger(!/secrets|inherit/i.test(texte), "aucun secret");
  exiger(lignes.filter((l) => /^["']?on["']?\s*:/.test(l)).join() === "on:", "un seul bloc on");
  exiger(bloc(lignes, "on:").filter((l) => retrait(l) === 2).join() === "  workflow_dispatch:", "lancement à la main seulement");
  exiger(lignes.filter((l) => /^\s*permissions\s*:/.test(l)).length === 1
    && bloc(lignes, "permissions:").map((l) => l.trim()).sort().join() === "actions: read,contents: read", "droits en lecture");
  exiger(lignes.filter((l) => /^ {2}\S/.test(l) && bloc(lignes, "jobs:").includes(l)).length === 1, "un seul job");

  const expressions = [...texte.matchAll(/\$\{\{\s*([\s\S]*?)\s*\}\}/g)].map((m) => m[1]);
  exiger(expressions.every((e) => EXPRESSIONS.includes(e)), "expressions connues seulement");
  exiger(etapes.every((e) => !e.run.includes("${{")), "aucune expression dans un run");
  const hors = lignes.filter((l) => l.includes("inputs.")).filter((l) => !/^run-name: /.test(l) && !/^ {6}[A-Z_]+: \$\{\{ inputs\.[a-z_]+ \}\}$/.test(l));
  exiger(hors.length === 0, "entrées passées par env");

  const utilisees = lignes.filter((l) => /\buses:/.test(l));
  exiger(utilisees.length > 0 && utilisees.every((l) => /uses: [\w./-]+@[0-9a-f]{40} # v\d/.test(l)), "actions épinglées");
  exiger(etapes.filter((e) => /uses: actions\/checkout@/.test(e.texte)).every((e) => /^ {10}persist-credentials: false$/m.test(e.texte)), "checkout sans jeton");

  const aJeton = (t) => /TOKEN|github\.token/i.test(t);
  exiger(etapes.filter((e) => aJeton(e.texte)).map((e) => e.nom).join() === ETAPES_A_JETON.join(), "jeton sur les étapes prévues");
  exiger(!aJeton(lignes.slice(0, lignes.indexOf("    steps:")).join("\n")), "aucun jeton au niveau du job");
  exiger(etapes.filter((e) => aJeton(e.texte)).every((e) => !/GITHUB_(ENV|OUTPUT|PATH|STATE)|gh auth|git config/.test(e.texte)), "jeton jamais transmis");
  exiger(kua.length === 1 && kua[0].nom === ETAPE_KUA && !/^ {8}env:/m.test(kua[0].texte), "l'étape qui ouvre Kua est seule et sans env");

  exiger(!/continue-on-error/.test(texte), "aucun échec avalé");
  exiger(kua.every((e) => !/\|(?!$)|;|&&|&$|\bif\b|set \+e|^\s*!/m.test(e.run.replace(/^ {8}run: \|$/m, ""))), "code de l'outil rendu tel quel");
  exiger(kua.every((e) => ["--versions", "--agent-attendu", "--editeur-attendu", "--run", "--lancement"].every((o) => e.run.includes(o))), "versions attendues données");
  const depot = etapes.filter((e) => /uses: actions\/upload-artifact@/.test(e.texte));
  exiger(depot.length === 1 && /^ {8}if: \$\{\{ always\(\) /m.test(depot[0].texte) && /^ {10}name: ecran-kua$/m.test(depot[0].texte)
    && /^ {10}retention-days: 14$/m.test(depot[0].texte), "artefact déposé même si rouge");

  const minutes = (t, creux) => Number(new RegExp(`^ {${creux}}timeout-minutes: (\\d+)$`, "m").exec(t)?.[1] ?? 0);
  // Au plus une étape « langue », la plus longue, parmi les autres.
  const besoin = ((ETAPES_MAX - 1) * (DELAI_GARDE_MS + 15_000) + DELAI_GARDE_LANGUE_MS + 15_000) / 60_000;
  const etape = minutes(kua[0]?.texte ?? "", 8);
  exiger(etape > besoin && minutes(lignes.join("\n"), 4) >= etape + 10, "délais suffisants pour le plus long scénario");
  exiger(/^ {4}runs-on: macos-15-intel$/m.test(texte), "Mac Intel");
  return refus;
}

test("kua-ecran.yml tient toutes les règles", () => {
  assert.deepEqual(manquements(TEXTE), []);
});

test("le nom du run porte le commit de l'agent et l'identifiant du lancement", () => {
  assert.match(TEXTE, /^run-name: .*\$\{\{ inputs\.agent_commit \}\} \$\{\{ inputs\.jeton \}\}$/m);
});

test("chaque entrée est déclarée et validée avant tout téléchargement", () => {
  const lignes = sansCommentaires(TEXTE);
  assert.deepEqual(bloc(lignes, "    inputs:").filter((l) => retrait(l) === 6).map((l) => l.trim().replace(":", "")), ENTREES);
  const etapes = lireEtapes(lignes);
  const controle = etapes.findIndex((e) => e.nom === "Controler les entrees");
  assert.ok(controle >= 0 && controle < etapes.findIndex((e) => e.nom === ETAPES_A_JETON[0]));
  for (const nom of ENTREES) assert.ok(etapes[controle].run.includes(nom.toUpperCase()), nom);
});

test("le témoin factice est posé avant la séance, et la signature contrôlée", () => {
  const etapes = lireEtapes(sansCommentaires(TEXTE));
  const rang = (motif) => etapes.findIndex((e) => motif.test(e.run));
  const kua = etapes.findIndex((e) => e.nom === ETAPE_KUA);
  for (const motif of [/\.claude\/CLAUDE\.md/, /codesign --verify --deep/, /resoudre-versions\.mjs/, /node --test/]) assert.ok(rang(motif) >= 0 && rang(motif) < kua, String(motif));
});

const ajouter = (apres, ligne) => (t) => t.replace(apres, `${apres}\n${ligne}`);
const NOM_KUA = `      - name: ${ETAPE_KUA}`;
for (const [regle, alterer] of [
  ["aucun secret", ajouter(NOM_KUA, "        env:\n          CLE: ${{ secrets.X }}")],
  ["aucun secret", ajouter(NOM_KUA, "        env:\n          CLE: ${{ secrets['X'] }}")],
  ["aucun secret", ajouter("jobs:", "  autre:\n    secrets: inherit")],
  ["lancement à la main seulement", ajouter("on:", "  push:")],
  ["un seul bloc on", (t) => `${t}\n"on": push\n`],
  ["droits en lecture", (t) => t.replace("contents: read", "contents: write")],
  ["droits en lecture", ajouter("    runs-on: macos-15-intel", "    permissions: write-all")],
  ["expressions connues seulement", ajouter(NOM_KUA, "        env:\n          X: ${{ toJSON(github) }}")],
  ["expressions connues seulement", ajouter(NOM_KUA, "        env:\n          X: ${{ github['token'] }}")],
  ["aucune expression dans un run", (t) => t.replace('"${JETON}"', '"${{ inputs.jeton }}"')],
  ["actions épinglées", (t) => t.replace(/actions\/checkout@[0-9a-f]{40}/, "actions/checkout@v6")],
  ["checkout sans jeton", (t) => t.replace("persist-credentials: false", "persist-credentials: true")],
  ["jeton sur les étapes prévues", ajouter(NOM_KUA, "        env:\n          GH_TOKEN: ${{ github.token }}")],
  ["l'étape qui ouvre Kua est seule et sans env", ajouter(NOM_KUA, "        env:\n          X: oui")],
  ["aucun jeton au niveau du job", ajouter("    env:", "      GH_TOKEN: ${{ github.token }}")],
  ["jeton jamais transmis", ajouter(`      - name: ${ETAPES_A_JETON[1]}`, "        # x\n        id: GITHUB_ENV")],
  ["aucun échec avalé", ajouter(NOM_KUA, "        continue-on-error: true")],
  ["code de l'outil rendu tel quel", (t) => t.replace('--lancement "${JETON}"', '--lancement "${JETON}" || true')],
  ["code de l'outil rendu tel quel", (t) => t.replace('--lancement "${JETON}"', '--lancement "${JETON}" | tee x')],
  ["artefact déposé même si rouge", (t) => t.replace("always()", "success()")],
  ["délais suffisants pour le plus long scénario", (t) => t.replace(/^ {8}timeout-minutes: \d+$/m, "        timeout-minutes: 20")],
]) {
  test(`règle « ${regle} » : un workflow fautif est refusé`, () => {
    const fautif = alterer(TEXTE);
    assert.notEqual(fautif, TEXTE, "altération sans effet");
    assert.ok(manquements(fautif).includes(regle), manquements(fautif).join(", "));
  });
}
