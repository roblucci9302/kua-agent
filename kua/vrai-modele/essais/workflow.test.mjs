// Règles de sécurité de .github/workflows/kua-vrai-modele.yml, lu comme un texte. Chaque règle est aussi essayée sur un texte
// fautif. Aucun autre workflow de Kua ne reçoit la clé.
// Usage : node --test kua/vrai-modele/essais/workflow.test.mjs
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

const DOSSIER = join(dirname(fileURLToPath(import.meta.url)), "..", "..", "..", ".github", "workflows");
const lire = (nom) => readFileSync(join(DOSSIER, nom), "utf8");
const TEXTE = lire("kua-vrai-modele.yml");
const ETAPE_CLE = "Lancer la passerelle";
const EXPRESSION_CLE = "${{ inputs.modele == 'reel' && secrets.ANTHROPIC_API_KEY || '' }}";

const sansCommentaires = (texte) => texte.split("\n").filter((l) => !/^\s*(#|$)/.test(l)).join("\n");
const etapesDe = (texte) => sansCommentaires(texte).split(/^ {6}- /m).slice(1);
const nomDe = (etape) => /name: (.*)/.exec(etape)?.[1] ?? "";
const runDe = (etape) => /^ +run:[\s\S]*/m.exec(etape)?.[0] ?? "";

function manquements(texte) {
  const refus = [];
  const exiger = (condition, regle) => { if (!condition) refus.push(regle); };
  const net = sansCommentaires(texte);
  const etapes = etapesDe(texte);
  const declencheurs = /^on:\n((?: {2}.*\n)+)/m.exec(`${net}\n`)?.[1].split("\n").filter((l) => /^ {2}\S/.test(l)) ?? [];
  exiger(declencheurs.join() === "  workflow_dispatch:", "lancement à la main seulement");
  exiger((net.match(/^permissions:\n {2}contents: read\n {2}actions: read\n/m) ?? []).length === 1 && (net.match(/permissions:/g) ?? []).length === 1, "droits en lecture");
  exiger(/^defaults:\n {2}run:\n {4}shell: bash$/m.test(net), "un code de sortie ne se perd pas dans un tuyau");
  const secrets = etapes.filter((e) => /secrets/.test(e));
  exiger((net.match(/secrets/g) ?? []).length === 1 && secrets.length === 1 && nomDe(secrets[0]) === ETAPE_CLE && secrets[0].includes(`CLE: ${EXPRESSION_CLE}`), "la clé dans une seule étape, en mode réel seulement");
  const rang = (motif) => etapes.findIndex((e) => motif.test(e));
  exiger(rang(/installer\.sh/) >= 0 && rang(/installer\.sh/) < rang(/demarrer-passerelle\.sh/) && rang(/demarrer-passerelle\.sh/) < rang(/seance\.sh/), "la séparation d'abord, Kua en dernier");
  exiger(etapes.filter((e) => /demarrer-passerelle\.sh|seance\.sh/.test(e)).every((e) => /sudo \/Users\/Shared\/kua\/kua\/vrai-modele\//.test(e)), "les scripts de la copie protégée");
  exiger(etapes.every((e) => !runDe(e).includes("${{")), "aucune expression dans un run");
  exiger([...net.matchAll(/uses: (.*)/g)].every(([, u]) => /^[\w./-]+@[0-9a-f]{40} # v\d/.test(u)), "actions épinglées");
  exiger(/persist-credentials: false/.test(net), "checkout sans jeton");
  exiger(!/continue-on-error/.test(net), "aucun échec avalé");
  exiger(/default: faux\n/.test(net), "le faux par défaut");
  const depot = etapes.filter((e) => /upload-artifact/.test(e));
  exiger(depot.length === 1 && /path: \/private\/var\/kua-depot\n/.test(depot[0]), "seul ce que le garde-fou a contrôlé est déposé");
  return refus;
}

test("kua-vrai-modele.yml tient toutes les règles", () => assert.deepEqual(manquements(TEXTE), []));

for (const [regle, de, vers] of [
  ["lancement à la main seulement", "on:\n", "on:\n  push:\n"],
  ["droits en lecture", "contents: read", "contents: write"],
  ["un code de sortie ne se perd pas dans un tuyau", "    shell: bash\n", "    shell: sh\n"],
  ["la clé dans une seule étape, en mode réel seulement", EXPRESSION_CLE, "${{ secrets.ANTHROPIC_API_KEY }}"],
  ["la clé dans une seule étape, en mode réel seulement", "      TACHES: ${{ inputs.taches }}\n", "      TACHES: ${{ inputs.taches }}\n      CLE: ${{ secrets.ANTHROPIC_API_KEY }}\n"],
  ["la séparation d'abord, Kua en dernier", "installer.sh", "autre.sh"],
  ["les scripts de la copie protégée", "sudo /Users/Shared/kua/kua/vrai-modele/seance.sh", "sudo kua/vrai-modele/seance.sh"],
  ["aucune expression dans un run", '"${MODELE}" == reel', '"${{ inputs.modele }}" == reel'],
  ["actions épinglées", /actions\/checkout@[0-9a-f]{40}/, "actions/checkout@v6"],
  ["checkout sans jeton", "persist-credentials: false", "persist-credentials: true"],
  ["aucun échec avalé", "        timeout-minutes: 40\n", "        continue-on-error: true\n"],
  ["le faux par défaut", "default: faux", "default: reel"],
  ["seul ce que le garde-fou a contrôlé est déposé", "/private/var/kua-depot", "/private/var/kua-resultats"],
]) {
  test(`règle « ${regle} » : un workflow fautif est refusé`, () => {
    const fautif = TEXTE.replace(de, vers);
    assert.notEqual(fautif, TEXTE, "altération sans effet");
    assert.ok(manquements(fautif).includes(regle), manquements(fautif).join(", "));
  });
}

test("aucun autre workflow de Kua ne reçoit un secret", () => {
  const autres = readdirSync(DOSSIER).filter((nom) => /^kua-.*\.yml$/.test(nom) && nom !== "kua-vrai-modele.yml" && /\$\{\{[^}]*secrets|secrets: *inherit/.test(sansCommentaires(lire(nom))));
  assert.deepEqual(autres, []);
});

test("rien de ce que l'agent peut lire ne porte la correction du bug", () => {
  const outils = join(DOSSIER, "..", "..", "kua", "vrai-modele");
  const retires = /^for CACHE in (.*); do$/m.exec(readFileSync(join(outils, "installer.sh"), "utf8"))[1].split(" ");
  const lisibles = readdirSync(outils, { recursive: true, withFileTypes: true }).filter((e) => e.isFile()).map((e) => join(e.parentPath, e.name).slice(outils.length + 1))
    .filter((chemin) => !retires.includes(chemin.split("/")[0]));
  assert.ok(lisibles.includes("variantes/bug/src/creneaux.ts"));
  assert.deepEqual(lisibles.filter((chemin) => /a\.debut < b\.fin/.test(readFileSync(join(outils, chemin), "utf8"))), []);
});
