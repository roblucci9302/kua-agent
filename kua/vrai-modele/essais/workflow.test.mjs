// Règles de sécurité de .github/workflows/kua-vrai-modele.yml, lu comme un texte. Chaque règle est aussi essayée sur un texte
// fautif. Aucun autre workflow de Kua ne reçoit la clé.
// Usage : node --test kua/vrai-modele/essais/workflow.test.mjs
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

import { DONNEES, FAUX } from "../lancement.mjs";

const DOSSIER = join(dirname(fileURLToPath(import.meta.url)), "..", "..", "..", ".github", "workflows");
const lire = (nom) => readFileSync(join(DOSSIER, nom), "utf8");
const TEXTE = lire("kua-vrai-modele.yml");
const ETAPE_CLE = "Lancer la passerelle";
const CHOIX = Object.keys(DONNEES.choix);
/** Chaque clé seulement pour les modèles de son fournisseur : jamais les deux, jamais celle d'un autre. */
const listeDe = (fournisseur) => JSON.stringify(CHOIX.filter((nom) => DONNEES.choix[nom].fournisseur === fournisseur));
const PARTS_CLE = DONNEES.fournisseursAvecCle.map((nom) => `contains(fromJSON('${listeDe(nom)}'), inputs.modele) && secrets.${DONNEES.cles[nom].secret}`);
const EXPRESSION_CLE = `\${{ ${PARTS_CLE.join(" || ")} || '' }}`;

const sansCommentaires = (texte) => texte.split("\n").filter((l) => !/^\s*(#|$)/.test(l)).join("\n");
const etapesDe = (texte) => sansCommentaires(texte).split(/^ {6}- /m).slice(1);
const nomDe = (etape) => /name: (.*)/.exec(etape)?.[1] ?? "";
// Ce qui suit « run: », plus loin dans la marge : la dernière étape d'un job est suivie du job d'après.
const runDe = (etape) => /^( +)run:.*(?:\n\1 +.*)*/m.exec(etape)?.[0] ?? "";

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
  exiger((net.match(/secrets/g) ?? []).length === PARTS_CLE.length && secrets.length === 1 && nomDe(secrets[0]) === ETAPE_CLE && secrets[0].includes(`CLE: ${EXPRESSION_CLE}`), "la clé dans une seule étape, en mode réel seulement");
  const rang = (motif) => etapes.findIndex((e) => motif.test(e));
  exiger(rang(/installer\.sh/) >= 0 && rang(/installer\.sh/) < rang(/demarrer-passerelle\.sh/) && rang(/demarrer-passerelle\.sh/) < rang(/seance\.sh/), "la séparation d'abord, Kua en dernier");
  exiger(etapes.filter((e) => /demarrer-passerelle\.sh|seance\.sh/.test(e)).every((e) => /sudo \/Users\/Shared\/kua\/kua\/vrai-modele\//.test(e)), "les scripts de la copie protégée");
  exiger(etapes.every((e) => !runDe(e).includes("${{")), "aucune expression dans un run");
  exiger([...net.matchAll(/uses: (.*)/g)].every(([, u]) => /^[\w./-]+@[0-9a-f]{40} # v\d/.test(u)), "actions épinglées");
  const copies = etapes.filter((e) => /actions\/checkout@/.test(e));
  exiger(copies.length > 0 && copies.every((e) => /persist-credentials: false/.test(e)), "checkout sans jeton");
  exiger(!/continue-on-error/.test(net), "aucun échec avalé");
  exiger(/default: faux\n/.test(net), "le faux par défaut");
  exiger(net.includes(`options: [${[FAUX, ...CHOIX].join(", ")}]`), "les modèles proposés sont ceux des données");
  // Le contrôle des entrées est joué sur Linux, avant tout le reste ; le Mac ne reçoit que ce qu'il a rendu.
  exiger(rang(/node kua\/vrai-modele\/lancement\.mjs "\$\{MODELE\}" "\$\{PLAFOND\}" "\$\{TACHES\}"/) > 0 && /^ {4}needs: entrees$/m.test(net), "les entrées contrôlées avant de prendre un Mac");
  const recus = ["PLAFOND: ${{ needs.entrees.outputs.plafond }}", "TACHES: ${{ needs.entrees.outputs.taches }}", "timeout-minutes: ${{ fromJSON(needs.entrees.outputs.minutes_job) }}", "timeout-minutes: ${{ fromJSON(needs.entrees.outputs.minutes) }}"];
  exiger(recus.every((texte) => net.split("\n").some((l) => l.trim() === texte)) && (net.match(/inputs\.(plafond|taches)/g) ?? []).length === 2, "plafond, tâches et délais viennent du contrôle");
  exiger(!/question *[|]/.test(net), "aucune liste de tâches recopiée");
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
  ["la clé dans une seule étape, en mode réel seulement", "'[\"luna\",", "'[\"haiku\",\"luna\","],
  ["la clé dans une seule étape, en mode réel seulement", "secrets.OPENROUTER_API_KEY", "secrets.ANTHROPIC_API_KEY"],
  ["la clé dans une seule étape, en mode réel seulement", "      TACHES: ${{ inputs.taches }}\n", "      TACHES: ${{ inputs.taches }}\n      CLE: ${{ secrets.ANTHROPIC_API_KEY }}\n"],
  ["la séparation d'abord, Kua en dernier", "installer.sh", "autre.sh"],
  ["les scripts de la copie protégée", "sudo /Users/Shared/kua/kua/vrai-modele/seance.sh", "sudo kua/vrai-modele/seance.sh"],
  ["aucune expression dans un run", 'demarrer-passerelle.sh "${MODELE}"', 'demarrer-passerelle.sh "${{ inputs.modele }}"'],
  ["les modèles proposés sont ceux des données", "options: [faux, ", "options: [faux, autre, "],
  ["les entrées contrôlées avant de prendre un Mac", "    needs: entrees\n", ""],
  ["plafond, tâches et délais viennent du contrôle", "PLAFOND: ${{ needs.entrees.outputs.plafond }}", "PLAFOND: ${{ inputs.plafond }}"],
  ["plafond, tâches et délais viennent du contrôle", "${{ fromJSON(needs.entrees.outputs.minutes) }}", "40"],
  ["aucune liste de tâches recopiée", "    needs: entrees\n", "    needs: entrees\n    if: contains('question|bug', inputs.taches)\n"],
  ["actions épinglées", /actions\/checkout@[0-9a-f]{40}/, "actions/checkout@v6"],
  ["checkout sans jeton", "persist-credentials: false", "persist-credentials: true"],
  ["aucun échec avalé", "        timeout-minutes: ${{ fromJSON(needs.entrees.outputs.minutes) }}\n", "        continue-on-error: true\n"],
  ["le faux par défaut", "default: faux", "default: haiku"],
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

test("le départ d'« evolution », réponse complète à « application », n'est lisible que si on la joue", () => {
  const lire = (nom) => readFileSync(join(DOSSIER, "..", "..", "kua", "vrai-modele", nom), "utf8");
  assert.match(lire("installer.sh"), /^rm -rf .*"\$\{DEPOT_GIT:\?\}\/kua\/vrai-modele\/projets\/evolution" "\$\{DEPOT_GIT:\?\}\/kua\/vrai-modele\/projets\/evolution-autre"$/m);
  const [avant, apres] = lire("seance.sh").split('"${PUBLIC}/kua/vrai-modele/jouer.mjs"');
  assert.match(avant, /^\[\[ ",\$\{TACHES\}," == \*,evolution,\* \]\] \|\| rm -rf "\$\{PUBLIC:\?\}\/kua\/vrai-modele\/projets\/evolution" "\$\{PUBLIC:\?\}\/kua\/vrai-modele\/projets\/evolution-autre"$/m);
  assert.match(avant, /^\[\[ ! -d "\$\{PUBLIC\}\/kua\/vrai-modele\/projets\/evolution-autre" \]\] \|\| rm -rf "\$\{PUBLIC:\?\}\/kua\/vrai-modele\/projets\/evolution"$/m);
  assert.ok(apres);
});

test("rien de ce que l'agent peut lire ne porte la correction du bug", () => {
  const outils = join(DOSSIER, "..", "..", "kua", "vrai-modele");
  const retires = /^for CACHE in (.*); do$/m.exec(readFileSync(join(outils, "installer.sh"), "utf8"))[1].split(" ");
  const lisibles = readdirSync(outils, { recursive: true, withFileTypes: true }).filter((e) => e.isFile()).map((e) => join(e.parentPath, e.name).slice(outils.length + 1))
    .filter((chemin) => !retires.includes(chemin.split("/")[0]));
  assert.ok(lisibles.includes("variantes/bug/src/creneaux.ts"));
  assert.deepEqual(lisibles.filter((chemin) => /a\.debut < b\.fin/.test(readFileSync(join(outils, chemin), "utf8"))), []);
});
