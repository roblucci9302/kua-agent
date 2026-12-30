// kua_change: fichier propre à Kua (banc public). Règles de sécurité de kua-banc-public.yml, lu comme un texte : la clé n'est donnée
// qu'à l'étape qui lance la passerelle, dans le seul travail payé, rien ne part avant la protection, et une seule ligne sort. Chaque
// règle est aussi essayée sur un texte fautif. Usage : node --test ./essais/workflow.test.mjs, depuis kua/banc-public.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

import { ADVERSAIRES, EXERCICES, OUTILS } from "../duel.mjs";

const lire = (chemin) => readFileSync(new URL(`../../../${chemin}`, import.meta.url), "utf8");
const TEXTE = lire(".github/workflows/kua-banc-public.yml");
const LIGNE_CLE = "          CLE: ${{ secrets.OPENROUTER_API_KEY }}\n";
const TEMOIN = "Temoin : une cle a portee est vue";
/** Les noms exacts lus par la fiche, un par outil : « Kua », « OpenCode » et « Pi » viennent de la matrice. */
const JUSTE = "Exemple : juste avec ${{ matrix.nom }}";
const HORS_DE_PORTEE = "Cle : hors de portee avec ${{ matrix.nom }}";
const TABLEAU = "Duel : tableau des douze exercices";
const PASSAGE = "Passage : ligne rendue, cle hors de portee";
const SI_LIGNE = "if: ${{ always() && (steps.jouer.outputs.ligne == 'oui' || steps.sans-passage.outputs.ligne == 'oui') }}";
/** Même interrompu : un passage perdu rend sa ligne. Pas si la relecture l'a refusé : il en a déjà une, ou plus rien ne part. */
const SI_PERDU = "if: ${{ always() && steps.relire.outcome != 'failure' && steps.jouer.outputs.ligne != 'oui' }}";
const DU_DUEL = ["plan", "protection", "passage", "tableau"];

const sansCommentaires = (texte) => texte.split("\n").filter((ligne) => !/^\s*(#|$)/.test(ligne)).join("\n");
/** { nom: texte } de chaque travail, et ses étapes. */
const travauxDe = (net) => Object.fromEntries(net.split(/^jobs:\n/m)[1].split(/^ {2}(?=[a-z-]+:$)/m).filter(Boolean).map((texte) => [/^[a-z-]+/.exec(texte)[0], texte]));
const etapesDe = (travail = "") => travail.split(/^ {6}- /m).slice(1);
const nomDe = (etape) => (/^(?: {8})?name: "?(.*?)"?$/m.exec(etape)?.[1] ?? "");
const runDe = (etape) => /^( *)run:.*(?:\n\1 +.*)*/m.exec(etape)?.[0] ?? "";

function manquements(texte) {
  const refus = [];
  const exiger = (condition, regle) => { if (!condition) refus.push(regle); };
  const net = `${sansCommentaires(texte)}\n`;
  const travaux = travauxDe(net);
  const etapes = Object.values(travaux).flatMap(etapesDe);
  const rang = (travail, motif) => etapesDe(travail).findIndex((etape) => motif.test(etape));

  const declencheurs = /^on:\n((?: {2}.*\n)+)/m.exec(net)?.[1].split("\n").filter((ligne) => /^ {2}\S/.test(ligne)) ?? [];
  exiger(declencheurs.join() === "  workflow_dispatch:", "lancement à la main seulement");
  exiger(/^permissions:\n {2}contents: read\n(?! )/m.test(net) && [...net.matchAll(/^ +([a-z-]+): (read|write|none|.*-all)$/gm)].every(([, quoi, droit]) => ["contents", "actions"].includes(quoi) && droit === "read"), "droits en lecture");
  exiger([...net.matchAll(/uses: (.*)/g)].every(([, action]) => /^[\w./-]+@[0-9a-f]{40} # v\d/.test(action)), "actions épinglées");
  exiger(etapes.filter((etape) => /actions\/checkout@/.test(etape)).every((etape) => /persist-credentials: false/.test(etape)), "checkout sans jeton");
  exiger(etapes.every((etape) => !runDe(etape).includes("${{")), "aucune expression dans un run");
  exiger(!/continue-on-error/.test(net), "aucun échec avalé");
  exiger(/^ {6}modele:\n(?: {8}.*\n)*? {8}default: faux\n {8}type: choice\n {8}options: \[faux, deepseek\]$/m.test(net), "le faux par défaut");
  exiger(/^concurrency:\n {2}group: kua-banc-public-\$\{\{ inputs\.mode == 'duel' && 'duel' \|\| github\.run_id \}\}\n {2}cancel-in-progress: false$/m.test(net), "une seule série du duel à la fois");
  const choix = (nom) => new RegExp(`^ {6}${nom}:\\n(?: {8}.*\\n)*? {8}options: \\[(.*)\\]$`, "m").exec(net)?.[1];
  exiger(choix("exercice") === EXERCICES.join(", ") && choix("outil") === OUTILS.join(", ") && choix("adversaire") === ADVERSAIRES.join(", ") && choix("serie") === "premier, suite, reprise, tableau", "des listes fermées");

  // La clé : une étape, celle de la passerelle du travail payé, et nulle part ailleurs.
  const { plan = "", protection = "", passage = "", tableau = "" } = travaux;
  const avecSecret = etapes.filter((etape) => /secrets/.test(etape));
  const payante = etapesDe(passage).find((etape) => nomDe(etape) === "Lancer la passerelle") ?? "";
  exiger((net.match(/secrets/g) ?? []).length === 1 && avecSecret.length === 1 && payante.includes(LIGNE_CLE), "la clé dans la seule étape de la passerelle");
  exiger(avecSecret.every((etape) => runDe(etape).trim() === 'run: printf \'%s\' "${CLE}" | env -u CLE bash "${BANC}/vrai.sh" passerelle deepseek'), "la clé par l'entrée standard seulement");
  exiger(/^ {8}if: \$\{\{ inputs\.modele == 'deepseek' \}\}$/m.test(payante), "payé seulement si deepseek est demandé");
  exiger(/^ {4}if: \$\{\{ inputs\.mode == 'duel' && inputs\.serie != 'tableau' && \(inputs\.modele == 'faux' \|\| github\.run_attempt == 1\) \}\}$/m.test(passage), "jamais payé deux fois par une relance de GitHub");

  // L'ordre : la protection sans clé, un outil par machine, puis les passages deux par deux ; la preuve avant l'exercice.
  exiger(/^ {4}needs: \[plan, protection\]$/m.test(passage) && /^ {4}needs: \[plan, protection\]$/m.test(tableau), "la protection avant tout passage et avant le tableau");
  exiger(/^ {6}max-parallel: 2$/m.test(passage) && /^ {6}fail-fast: false$/m.test(passage) && /^ {8}passage: \$\{\{ fromJSON\(needs\.plan\.outputs\.passages\) \}\}$/m.test(passage), "deux passages à la fois, un échec n'arrête pas les autres");
  exiger(/^ {10}- outil: kua\n {12}nom: Kua\n {10}- outil: opencode\n {12}nom: OpenCode\n {10}- outil: pi\n {12}nom: Pi$/m.test(protection), "une machine par outil");
  const noms = (travail) => etapesDe(travail).map(nomDe);
  exiger([TEMOIN, JUSTE, HORS_DE_PORTEE].every((nom) => noms(protection).filter((un) => un === nom).length === 1) && noms(tableau).at(-1) === TABLEAU, "les étapes lues par la fiche, sous leur nom exact");
  exiger(!/^ {8}if:/m.test(etapesDe(protection).filter((etape) => /vrai\.sh/.test(etape)).join("\n")), "aucune étape de la protection ne peut être sautée");
  exiger([[protection, 1], [passage, 2]].every(([travail, lancements]) => {
    const [passerelle, controle, exercice] = [/vrai\.sh" passerelle/, /vrai\.sh" controler/, /vrai\.sh" jouer/].map((motif) => rang(travail, motif));
    return passerelle > 0 && passerelle < controle && controle < exercice && etapesDe(travail).filter((etape) => /vrai\.sh" passerelle/.test(etape)).length === lancements;
  }), "la preuve entre la passerelle et l'exercice");
  // La même relecture deux fois : les passages déjà joués ne partent pas ; et juste avant la clé, les lignes du run en cours comprises.
  const relire = etapesDe(passage).findIndex((etape) => /^ {8}id: relire$/m.test(etape));
  const relue = etapesDe(passage)[relire] ?? "";
  exiger(relire > rang(passage, /vrai\.sh" preparer/) && relire < rang(passage, /vrai\.sh" passerelle/) && !/^ {8}if:/m.test(relue)
    && /outils\.sh" lignes\n.*comparer-duel\.mjs" "\$\{RUNNER_TEMP\}\/lignes" "\$\{GITHUB_SHA\}" --adversaire "\$\{ADVERSAIRE\}" --partir "\$\{SERIE\}" "\$\{OUTIL\}" "\$\{EXERCICE\}" "\$\{MODELE\}"$/m.test(relue)
    && rang(plan, /outils\.sh" lignes[^]*comparer-duel\.mjs" .* --passages /) > 0, "chaque passage relit toutes les lignes avant la clé");
  exiger(rang(tableau, /outils\.sh" lignes/) > 0 && !/RUNS/.test(net) && !/^ {6}runs:/m.test(net), "aucune liste de runs tapée à la main");
  exiger(etapesDe(passage).filter((etape) => /vrai\.sh" sans-passage/.test(etape) && etape.includes(SI_PERDU)).length === 1, "un passage perdu rend une ligne");

  // Ce qui sort : la ligne du duel, une fois la clé cherchée, même d'un passage rouge ; rien d'autre ne passe outre un échec.
  const depots = DU_DUEL.flatMap((nom) => etapesDe(travaux[nom])).filter((etape) => /upload-artifact/.test(etape));
  exiger(depots.length === 1 && depots[0] === etapesDe(passage).at(-1) && depots[0].includes(SI_LIGNE)
    && /^ {10}path: \$\{\{ runner\.temp \}\}\/depot-duel\/ligne-duel\.json$/m.test(depots[0]) && /^ {10}retention-days: 30$/m.test(depots[0]) && /^ {10}if-no-files-found: error$/m.test(depots[0]), "seule la ligne du duel est déposée");
  exiger(DU_DUEL.every((nom) => travaux[nom] && !/(always|failure|cancelled|success)\(/.test(travaux[nom].replace(SI_LIGNE, "").replace(SI_PERDU, ""))), "rien ne passe outre un échec");
  return refus;
}

test("kua-banc-public.yml tient toutes les règles", () => assert.deepEqual(manquements(TEXTE), []));

for (const [regle, de, vers] of [
  ["lancement à la main seulement", "\non:\n", "\non:\n  push:\n"],
  ["droits en lecture", "      actions: read\n", "      actions: write\n"],
  ["actions épinglées", /actions\/checkout@[0-9a-f]{40}/, "actions/checkout@v6"],
  ["checkout sans jeton", "persist-credentials: false", "persist-credentials: true"],
  ["aucune expression dans un run", 'vrai.sh" jouer "${OUTIL}"', 'vrai.sh" jouer ${{ inputs.outil }}'],
  ["aucun échec avalé", `      - name: "${JUSTE}"\n`, `      - name: "${JUSTE}"\n        continue-on-error: true\n`],
  ["le faux par défaut", "default: faux", "default: deepseek"],
  ["une seule série du duel à la fois", "cancel-in-progress: false", "cancel-in-progress: true"],
  ["des listes fermées", `[${EXERCICES[0]}, `, `[autre, ${EXERCICES[0]}, `],
  ["la clé dans la seule étape de la passerelle", `        env:\n${LIGNE_CLE}`, ""],
  ["la clé dans la seule étape de la passerelle", "    env:\n      OUTIL: ${{ matrix.passage.outil }}\n", "    env:\n      CLE: ${{ secrets.OPENROUTER_API_KEY }}\n      OUTIL: ${{ matrix.passage.outil }}\n"],
  ["la clé dans la seule étape de la passerelle", `      - name: "${PASSAGE}"\n`, `      - name: "${PASSAGE}"\n        env:\n${LIGNE_CLE}`],
  ["la clé par l'entrée standard seulement", "| env -u CLE bash", "| bash"],
  ["payé seulement si deepseek est demandé", "        if: ${{ inputs.modele == 'deepseek' }}\n", ""],
  ["jamais payé deux fois par une relance de GitHub", " && (inputs.modele == 'faux' || github.run_attempt == 1)", ""],
  ["la protection avant tout passage et avant le tableau", "    needs: [plan, protection]\n", "    needs: plan\n"],
  ["la protection avant tout passage et avant le tableau", /^ {4}needs: \[plan, protection\]\n/m, "    needs: plan\n"],
  ["deux passages à la fois, un échec n'arrête pas les autres", "max-parallel: 2", "max-parallel: 3"],
  ["une machine par outil", "            nom: OpenCode\n", "            nom: Kua\n"],
  ["les étapes lues par la fiche, sous leur nom exact", TEMOIN, "Temoin"],
  ["les étapes lues par la fiche, sous leur nom exact", HORS_DE_PORTEE, "Cle"],
  ["les étapes lues par la fiche, sous leur nom exact", TABLEAU, "Tableau"],
  ["aucune étape de la protection ne peut être sautée", `      - name: "${JUSTE}"\n`, `      - name: "${JUSTE}"\n        if: \${{ matrix.outil == 'kua' }}\n`],
  ["la preuve entre la passerelle et l'exercice", 'vrai.sh" controler', 'vrai.sh" autre'],
  ["chaque passage relit toutes les lignes avant la clé", '--partir "${SERIE}"', '"${SERIE}"'],
  ["chaque passage relit toutes les lignes avant la clé", "        id: relire\n", "        id: relire\n        if: ${{ inputs.serie == 'reprise' }}\n"],
  ["chaque passage relit toutes les lignes avant la clé", '--passages "${SERIE}"', '"${SERIE}"'],
  ["aucune liste de runs tapée à la main", "          GH_TOKEN: ${{ github.token }}\n", "          GH_TOKEN: ${{ github.token }}\n          RUNS: ${{ inputs.runs }}\n"],
  ["un passage perdu rend une ligne", "steps.relire.outcome != 'failure' && ", ""],
  ["seule la ligne du duel est déposée", "/depot-duel/ligne-duel.json", "/depot-duel"],
  ["seule la ligne du duel est déposée", "steps.jouer.outputs.ligne == 'oui' || ", ""],
  ["rien ne passe outre un échec", "    if: ${{ inputs.mode == 'duel' && inputs.serie != 'tableau'", "    if: ${{ always() && inputs.mode == 'duel' && inputs.serie != 'tableau'"],
])
  test(`règle « ${regle} » : un workflow fautif est refusé`, () => {
    // La dernière occurrence d'un texte commun est celle d'un travail payé.
    const place = typeof de === "string" ? TEXTE.lastIndexOf(de) : TEXTE.search(de);
    assert.ok(place >= 0, "altération sans effet");
    const fautif = typeof de === "string" ? TEXTE.slice(0, place) + vers + TEXTE.slice(place + de.length) : TEXTE.replace(de, vers);
    assert.ok(manquements(fautif).includes(regle), manquements(fautif).join(", "));
  });

test("2,30 $ en tout au pire : 0,30 $ par passage, et la clé garde ce qui restait (4,82 $) moins 1,70 $ et un dernier passage", () => {
  const machine = lire("kua/banc-public/machine.sh");
  assert.match(machine, /^PLAFOND=0\.30$/m);
  assert.match(machine, /^PLANCHER=2\.82$/m);
  assert.match(machine, /KUA_PLAFOND_JOUR_DOLLARS="\$\{PLAFOND\}" KUA_PLAFOND_COMPTE_DOLLARS="\$\{PLAFOND\}" KUA_BANC_PLANCHER_DOLLARS="\$\{PLANCHER\}"/);
});

test("les exercices viennent du commit fixé, et seuls les douze tirés se jouent, dans l'ordre de la règle", () => {
  const vrai = lire("kua/banc-public/vrai.sh");
  assert.match(vrai, /^COMMIT=452bf305c6daa62fc59061d22133a7cbc7c1572e$/m);
  assert.deepEqual(EXERCICES, [
    "gsea-proteomics", "ks-solver-cpp", "freecad-spring-clip", "sound-change-cascade", "production-planning", "photonic-waveguide-routing",
    "roy-polymorph-cn", "mvcc-lsm-compaction", "mp-checkpoint-consolidation", "cad-model", "atrx-vep-crispr", "telecom-entity-resolution",
  ]);
  assert.equal(/^EXERCICES='(.*)'$/m.exec(vrai)?.[1], EXERCICES.join(" "));
});

test("la même limite de temps pour les deux outils : une seule, sans condition sur l'outil", () => {
  const vrai = lire("kua/banc-public/vrai.sh");
  assert.equal((vrai.match(/^LIMITE=/gm) ?? []).length, 1);
  assert.equal((vrai.match(/--agent-timeout-multiplier "\$\{part\}"/g) ?? []).length, 1);
});

test("l'archive d'OpenCode est prise à une version fixée, contrôlée par empreinte avant usage", () => {
  const outils = lire("kua/banc-public/outils.sh");
  assert.match(outils, /^OPENCODE_VERSION=v2\.6\.7$/m);
  assert.match(outils, /^OPENCODE_SOMME=528ca8f31e1260ac12e3a1898227637fec5254fd0286f0b56dbe740b8ba87217$/m);
  assert.match(outils, /releases\/download\/\$\{OPENCODE_VERSION\}\/opencode-linux-x64\.tar\.gz"\n +echo "\$\{OPENCODE_SOMME\} .*\| sha256sum --check --strict$/m);
});
