// Règles de sécurité des deux workflows qui reçoivent une clé, kua-vrai-modele.yml et kua-relecture.yml, lus comme des textes.
// Chaque règle est aussi essayée sur un texte fautif. Deux autres workflows de Kua reçoivent un secret, kua-banc-public.yml et
// kua-completion.yml : leurs règles sont dans kua/banc-public/essais/workflow.test.mjs et kua/completion/essais/workflow.test.mjs.
// Usage : node --test kua/vrai-modele/essais/workflow.test.mjs
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

import { NANODOLLARS, plafondNecessaire } from "../../passerelle/prix.ts";
import { DONNEES, FAUX, choisir } from "../lancement.mjs";

const DOSSIER = join(dirname(fileURLToPath(import.meta.url)), "..", "..", "..", ".github", "workflows");
const lire = (nom) => readFileSync(join(DOSSIER, nom), "utf8");
const TEXTE = lire("kua-vrai-modele.yml");
const RELECTURE = lire("kua-relecture.yml");
const CHOIX = Object.keys(DONNEES.choix);
/** Celles qu'un plafond de 1 $ suffit à servir, sans les équipes : une relectrice est seule. Recalculé : ces essais n'importent rien de kua/qualite/, qui demande des paquets. */
const RELECTRICES = CHOIX.filter((nom) => !DONNEES.choix[nom].petit && plafondNecessaire(choisir(nom).modele) <= NANODOLLARS);
/** Les workflows de Kua tenus ici, l'étape qui le reçoit, et les modèles qu'ils proposent. */
const AVEC_CLE = {
  "kua-relecture.yml": { etape: "Faire relire", faux: [FAUX], choix: RELECTRICES },
  "kua-vrai-modele.yml": { etape: "Lancer la passerelle", faux: [FAUX, "faux-equipe"], choix: CHOIX },
};
/** Chaque clé seulement pour les modèles de son fournisseur : jamais les deux, jamais celle d'un autre. */
const listeDe = (choix, fournisseur) => JSON.stringify(choix.filter((nom) => DONNEES.choix[nom].fournisseur === fournisseur));
const partsDe = (choix) => DONNEES.fournisseursAvecCle.map((nom) => `contains(fromJSON('${listeDe(choix, nom)}'), inputs.modele) && secrets.${DONNEES.cles[nom].secret}`);
const expressionDe = (choix) => `\${{ ${partsDe(choix).join(" || ")} || '' }}`;
const EXPRESSION_CLE = expressionDe(CHOIX);

/** Ce que la fiche des équipes lit : jouée pour la fausse équipe seulement, même après une tâche ratée, par la copie protégée. */
const PREUVE_DE_L_EQUIPE = `name: "Equipe : les deux modeles ont travaille"
        if: \${{ !cancelled() && inputs.modele == 'faux-equipe' }}
        run: /Users/Shared/kua/node/bin/node /Users/Shared/kua/kua/vrai-modele/verifier-equipe.mjs /private/var/kua-depot/rapport.json
`;

/** La relecture ne prend que des runs finis de kua-vrai-modele.yml, lancés à la main dans ce dépôt ; sinon elle s'arrête. */
const CONTROLE_DE_L_ORIGINE = `
            if [[ "\${INFO}" != "completed .github/workflows/kua-vrai-modele.yml workflow_dispatch \${GITHUB_REPOSITORY}" ]]; then
              echo "::error::Le run \${RUN} doit etre un run fini de kua-vrai-modele.yml dans ce depot"
              exit 1
            fi
`;

const sansCommentaires = (texte) => texte.split("\n").filter((l) => !/^\s*(#|$)/.test(l)).join("\n");
const etapesDe = (texte) => sansCommentaires(texte).split(/^ {6}- /m).slice(1);
const nomDe = (etape) => /name: (.*)/.exec(etape)?.[1] ?? "";
// Ce qui suit « run: », plus loin dans la marge : la dernière étape d'un job est suivie du job d'après.
const runDe = (etape) => /^( +)run:.*(?:\n\1 +.*)*/m.exec(etape)?.[0] ?? "";

function ouvrir(texte) {
  const refus = [];
  const exiger = (condition, regle) => { if (!condition) refus.push(regle); };
  const etapes = etapesDe(texte);
  return { refus, exiger, etapes, net: sansCommentaires(texte), rang: (motif) => etapes.findIndex((e) => motif.test(e)) };
}

/** Ce que doit tenir tout workflow qui reçoit une clé. */
function manquementsCommuns(texte, nom) {
  const { refus, exiger, net, etapes } = ouvrir(texte);
  const { etape, faux, choix } = AVEC_CLE[nom];
  const declencheurs = /^on:\n((?: {2}.*\n)+)/m.exec(`${net}\n`)?.[1].split("\n").filter((l) => /^ {2}\S/.test(l)) ?? [];
  exiger(declencheurs.join() === "  workflow_dispatch:", "lancement à la main seulement");
  exiger((net.match(/^permissions:\n {2}contents: read\n {2}actions: read\n/m) ?? []).length === 1 && (net.match(/permissions:/g) ?? []).length === 1, "droits en lecture");
  exiger(/^defaults:\n {2}run:\n {4}shell: bash$/m.test(net), "un code de sortie ne se perd pas dans un tuyau");
  const secrets = etapes.filter((e) => /secrets/.test(e));
  exiger((net.match(/secrets/g) ?? []).length === partsDe(choix).length && secrets.length === 1 && nomDe(secrets[0]) === etape && secrets[0].includes(`CLE: ${expressionDe(choix)}`), "la clé dans une seule étape, en mode réel seulement");
  exiger(etapes.every((e) => !runDe(e).includes("${{")), "aucune expression dans un run");
  exiger([...net.matchAll(/uses: (.*)/g)].every(([, u]) => /^[\w./-]+@[0-9a-f]{40} # v\d/.test(u)), "actions épinglées");
  const copies = etapes.filter((e) => /actions\/checkout@/.test(e));
  exiger(copies.length > 0 && copies.every((e) => /persist-credentials: false/.test(e)), "checkout sans jeton");
  exiger(!/continue-on-error/.test(net), "aucun échec avalé");
  exiger(/default: faux\n/.test(net), "le faux par défaut");
  exiger(net.includes(`options: [${[...faux, ...choix].join(", ")}]`), "les modèles proposés sont ceux des données");
  return refus;
}

function manquements(texte) {
  const { refus, exiger, net, etapes, rang } = ouvrir(texte);
  exiger(rang(/installer\.sh/) >= 0 && rang(/installer\.sh/) < rang(/demarrer-passerelle\.sh/) && rang(/demarrer-passerelle\.sh/) < rang(/seance\.sh/), "la séparation d'abord, Kua en dernier");
  exiger(etapes.filter((e) => /demarrer-passerelle\.sh|seance\.sh/.test(e)).every((e) => /sudo \/Users\/Shared\/kua\/kua\/vrai-modele\//.test(e)), "les scripts de la copie protégée");
  // Le contrôle des entrées est joué sur Linux, avant tout le reste ; le Mac ne reçoit que ce qu'il a rendu.
  exiger(rang(/node kua\/vrai-modele\/lancement\.mjs "\$\{MODELE\}" "\$\{PLAFOND\}" "\$\{TACHES\}"/) > 0 && /^ {4}needs: entrees$/m.test(net), "les entrées contrôlées avant de prendre un Mac");
  const recus = ["PLAFOND: ${{ needs.entrees.outputs.plafond }}", "TACHES: ${{ needs.entrees.outputs.taches }}", "timeout-minutes: ${{ fromJSON(needs.entrees.outputs.minutes_job) }}", "timeout-minutes: ${{ fromJSON(needs.entrees.outputs.minutes) }}"];
  exiger(recus.every((texte) => net.split("\n").some((l) => l.trim() === texte)) && (net.match(/inputs\.(plafond|taches)/g) ?? []).length === 2, "plafond, tâches et délais viennent du contrôle");
  exiger(!/question *[|]/.test(net), "aucune liste de tâches recopiée");
  exiger(etapes.filter((e) => e === PREUVE_DE_L_EQUIPE).length === 1 && rang(/seance\.sh/) < rang(/verifier-equipe\.mjs/), "la fausse équipe est vérifiée, elle seule");
  const depot = etapes.filter((e) => /upload-artifact/.test(e));
  exiger(depot.length === 1 && /path: \/private\/var\/kua-depot\n/.test(depot[0]), "seul ce que le garde-fou a contrôlé est déposé");
  return [...manquementsCommuns(texte, "kua-vrai-modele.yml"), ...refus];
}

/** La relecture : aucun projet n'est exécuté, et rien ne part avant le contrôle des entrées. */
function manquementsRelecture(texte) {
  const { refus, exiger, net, etapes, rang } = ouvrir(texte);
  const controle = rang(/node kua\/qualite\/relecture\/lancement\.mjs "\$\{MODELE\}" "\$\{PLAFOND_DEMANDE\}" "\$\{RUN_1\}" "\$\{RUN_2\}" "\$\{TACHES_DEMANDEES\}"/);
  const recuperation = rang(/github\.token/);
  const appel = rang(/secrets/);
  const etapeAppel = etapes[appel] ?? "";
  exiger(controle > 0 && controle < recuperation && recuperation < appel, "les entrées contrôlées avant tout, la clé en dernier");
  // Un run d'un autre workflow, d'un autre dépôt ou encore en cours n'est pas une séance du banc.
  const etapeRecuperation = runDe(etapes[recuperation] ?? "");
  const origine = etapeRecuperation.indexOf(CONTROLE_DE_L_ORIGINE);
  exiger(origine >= 0 && /--jq '\[\.status, \.path, \.event, \.head_repository\.full_name\] \| join\(" "\)'/.test(etapeRecuperation.slice(0, origine)) && origine < etapeRecuperation.indexOf("/artifacts"), "l'origine des runs contrôlée avant de les télécharger");
  exiger(/^ +unzip -q -o "\$\{RUNNER_TEMP\}\/seance\.zip" 'taches\/\*\/projet\/\*' 'taches\/\*\/mesures\.json' -d "\$\{DOSSIER\}"/m.test(etapeRecuperation), "les projets et leurs mesures, rien d'autre");
  const recus = ["plafond", "taches", "mode"].map((nom) => `${nom.toUpperCase()}: \${{ steps.controle.outputs.${nom} }}`);
  exiger(recus.every((ligne) => etapeAppel.includes(ligne)), "plafond, tâches et mode viennent du contrôle");
  exiger((net.match(/github\.token/g) ?? []).length === 1 && !/github\.token/.test(etapeAppel), "la clé et le jeton de GitHub dans deux étapes");
  exiger(/^ +set \+x$/m.test(etapeAppel) && /printf '%s' "\$\{CLE\}" \| env -u CLE node --disable-sigusr1 kua\/qualite\/relecture\/relire\.mjs /.test(etapeAppel), "la clé par l'entrée standard seulement");
  // Le code d'un projet relu n'est jamais lancé : rien d'autre que nos programmes, aucun paquet installé.
  const lances = etapes.map(runDe);
  const programmes = lances.flatMap((run) => [...run.matchAll(/\bnode ((?:--\S+ )*)(\S+)/g)].map(([, , programme]) => programme));
  exiger(!lances.some((run) => /\b(npm|npx|bun|bash|sh|eval|source|sudo)\b/.test(run)) && programmes.length === 3 && programmes.every((programme) => programme.startsWith("kua/")), "seuls nos programmes sont lancés");
  const depot = etapes.filter((e) => /upload-artifact/.test(e));
  exiger(depot.length === 1 && /path: \$\{\{ runner\.temp \}\}\/relecture\n/.test(depot[0]) && etapeAppel.includes('"${RUNNER_TEMP}/relecture"'), "seul ce que le garde-fou a contrôlé est déposé");
  return [...manquementsCommuns(texte, "kua-relecture.yml"), ...refus];
}

test("kua-vrai-modele.yml tient toutes les règles", () => assert.deepEqual(manquements(TEXTE), []));
test("kua-relecture.yml tient toutes les règles", () => assert.deepEqual(manquementsRelecture(RELECTURE), []));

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
  ["seul ce que le garde-fou a contrôlé est déposé", "path: /private/var/kua-depot", "path: /private/var/kua-resultats"],
  ["la clé dans une seule étape, en mode réel seulement", "'[\"haiku\",", "'[\"faux-equipe\",\"haiku\","],
  ["la fausse équipe est vérifiée, elle seule", "inputs.modele == 'faux-equipe' }}", "inputs.modele != 'faux' }}"],
  ["la fausse équipe est vérifiée, elle seule", "/private/var/kua-depot/rapport.json\n", "/private/var/kua-depot/rapport.json || true\n"],
]) {
  test(`règle « ${regle} » : un workflow fautif est refusé`, () => {
    const fautif = TEXTE.replace(de, vers);
    assert.notEqual(fautif, TEXTE, "altération sans effet");
    assert.ok(manquements(fautif).includes(regle), manquements(fautif).join(", "));
  });
}

for (const [regle, de, vers] of [
  ["lancement à la main seulement", "on:\n", "on:\n  push:\n"],
  ["droits en lecture", "contents: read", "contents: write"],
  ["un code de sortie ne se perd pas dans un tuyau", "    shell: bash\n", "    shell: sh\n"],
  ["la clé dans une seule étape, en mode réel seulement", expressionDe(RELECTRICES), "${{ secrets.OPENROUTER_API_KEY }}"],
  ["la clé dans une seule étape, en mode réel seulement", "'[\"luna\",", "'[\"haiku\",\"luna\","],
  ["la clé dans une seule étape, en mode réel seulement", "          GH_TOKEN: ${{ github.token }}\n", "          GH_TOKEN: ${{ github.token }}\n          CLE: ${{ secrets.OPENROUTER_API_KEY }}\n"],
  ["aucune expression dans un run", '"${MODELE}" "${PLAFOND}"', '"${{ inputs.modele }}" "${PLAFOND}"'],
  ["les modèles proposés sont ceux des données", "options: [faux, ", "options: [faux, opus, "],
  ["actions épinglées", /actions\/checkout@[0-9a-f]{40}/, "actions/checkout@v6"],
  ["checkout sans jeton", "persist-credentials: false", "persist-credentials: true"],
  ["aucun échec avalé", "      - name: Faire relire\n", "      - name: Faire relire\n        continue-on-error: true\n"],
  ["le faux par défaut", "default: faux", "default: gemini"],
  ["les entrées contrôlées avant tout, la clé en dernier", "node kua/qualite/relecture/lancement.mjs", "node kua/qualite/relecture/autre.mjs"],
  ["plafond, tâches et mode viennent du contrôle", "PLAFOND: ${{ steps.controle.outputs.plafond }}", "PLAFOND: ${{ inputs.plafond }}"],
  ["l'origine des runs contrôlée avant de les télécharger", '!= "completed .github', '== "completed .github'],
  ["l'origine des runs contrôlée avant de les télécharger", "kua-vrai-modele.yml workflow_dispatch", "kua-essais.yml workflow_dispatch"],
  ["l'origine des runs contrôlée avant de les télécharger", " .head_repository.full_name]", " .repository.full_name]"],
  ["l'origine des runs contrôlée avant de les télécharger", "dans ce depot\"\n              exit 1\n", "dans ce depot\"\n"],
  ["les projets et leurs mesures, rien d'autre", " 'taches/*/mesures.json'", ""],
  ["la clé et le jeton de GitHub dans deux étapes", "          PLAFOND: ${{ steps", "          GH_TOKEN: ${{ github.token }}\n          PLAFOND: ${{ steps"],
  ["la clé par l'entrée standard seulement", "env -u CLE node", "node"],
  ["seuls nos programmes sont lancés", "          set +x\n", "          set +x\n          npm test\n"],
  ["seuls nos programmes sont lancés", "          set +x\n", '          set +x\n          node "${RUNNER_TEMP}/seances/x.mjs"\n'],
  ["seul ce que le garde-fou a contrôlé est déposé", "path: ${{ runner.temp }}/relecture\n", "path: ${{ runner.temp }}\n"],
]) {
  test(`relecture, règle « ${regle} » : un workflow fautif est refusé`, () => {
    const fautif = RELECTURE.replace(de, () => vers);
    assert.notEqual(fautif, RELECTURE, "altération sans effet");
    assert.ok(manquementsRelecture(fautif).includes(regle), manquementsRelecture(fautif).join(", "));
  });
}

test("quatre workflows de Kua reçoivent un secret, et aucun autre", () => {
  const recoivent = readdirSync(DOSSIER).filter((nom) => /^kua-.*\.ya?ml$/.test(nom) && /\$\{\{[^}]*secrets|secrets: *inherit/.test(sansCommentaires(lire(nom))));
  assert.deepEqual(recoivent.sort(), ["kua-banc-public.yml", "kua-completion.yml", ...Object.keys(AVEC_CLE)]);
});

test("le départ d'« evolution », réponse complète à « application », n'est lisible que si on la joue", () => {
  const lire = (nom) => readFileSync(join(DOSSIER, "..", "..", "kua", "vrai-modele", nom), "utf8");
  assert.match(lire("installer.sh"), /^rm -rf "\$\{PUBLIC:\?\}\/kua\/qualite" "\$\{DEPOT_GIT:\?\}\/kua\/qualite"$/m);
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
