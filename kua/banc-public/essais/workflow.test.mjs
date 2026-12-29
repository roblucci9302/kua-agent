// kua_change: fichier propre à Kua (banc public). Règles de sécurité de kua-banc-public.yml, lu comme un texte : la clé n'est donnée
// qu'à l'étape qui lance la passerelle, dans les deux travaux payés, et rien ne part avant la preuve. Chaque règle est aussi essayée
// sur un texte fautif. Usage : node --test ./essais/workflow.test.mjs, depuis kua/banc-public.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

const lire = (chemin) => readFileSync(new URL(`../../../${chemin}`, import.meta.url), "utf8");
const TEXTE = lire(".github/workflows/kua-banc-public.yml");
const PAYES = ["premier", "suite"];
const LIGNE_CLE = "          CLE: ${{ secrets.OPENROUTER_API_KEY }}\n";
const CONTROLE = "Cle : hors de portee de l'exercice";
const VRAI = (nom) => `Vrai exercice ${nom} : issue et cout rendus`;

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
  exiger(/^concurrency:\n {2}group: kua-banc-public-\$\{\{ inputs\.mode == 'vrais' && 'vrais' \|\| github\.run_id \}\}\n {2}cancel-in-progress: false$/m.test(net), "une seule série de vrais exercices à la fois");

  // La clé : une étape par travail payé, celle de la passerelle, et nulle part ailleurs.
  const avecSecret = etapes.filter((etape) => /secrets/.test(etape));
  exiger((net.match(/secrets/g) ?? []).length === PAYES.length && avecSecret.length === PAYES.length
    && PAYES.every((nom) => etapesDe(travaux[nom]).some((etape) => etape.includes(LIGNE_CLE) && nomDe(etape) === "Lancer la passerelle")), "la clé dans la seule étape de la passerelle");
  exiger(avecSecret.every((etape) => runDe(etape).trim() === 'run: printf \'%s\' "${CLE}" | env -u CLE bash "${BANC}/vrai.sh" passerelle deepseek'), "la clé par l'entrée standard seulement");
  exiger(PAYES.every((nom) => /^ {4}if: \$\{\{ inputs\.mode == 'vrais' && inputs\.modele == 'deepseek' \}\}$/m.test(travaux[nom] ?? "")), "payé seulement si deepseek est demandé");

  // L'ordre : la protection sans clé, le premier exercice, les autres un par un ; dans chacun, la preuve avant l'exercice.
  exiger(/^ {4}needs: protection$/m.test(travaux.premier ?? "") && /^ {4}needs: premier$/m.test(travaux.suite ?? ""), "protection, premier exercice, puis les autres");
  exiger(/^ {6}max-parallel: 1$/m.test(travaux.suite ?? "") && /^ {8}exercice: \[react-lead-form, session-window-debug\]$/m.test(travaux.suite ?? ""), "les deux autres un par un");
  const noms = (nom) => etapesDe(travaux[nom]).map(nomDe);
  exiger(["protection", ...PAYES].every((nom) => noms(nom).includes(CONTROLE)) && noms("protection").includes("Temoin : une cle a portee est vue"), "la preuve et son témoin, sous leur nom exact");
  exiger(noms("premier").includes(VRAI("bun-sourcemap-leak")) && noms("suite").includes(VRAI("${{ matrix.exercice }}")) && !noms("protection").some((nom) => nom.startsWith("Vrai exercice")), "un exercice par étape, sous son nom exact");
  exiger(PAYES.every((nom) => {
    const [passerelle, controle, exercice] = [/vrai\.sh" passerelle/, /vrai\.sh" controler/, /vrai\.sh" jouer/].map((motif) => rang(travaux[nom], motif));
    return passerelle > 0 && passerelle < controle && controle < exercice && exercice === etapesDe(travaux[nom]).length - 1;
  }), "la preuve entre la passerelle et l'exercice");
  exiger(["protection", ...PAYES].every((nom) => travaux[nom] && !/upload-artifact|if: .*(always|failure|cancelled)\(/.test(travaux[nom])), "rien n'est déposé, rien ne passe outre un échec");
  return refus;
}

test("kua-banc-public.yml tient toutes les règles", () => assert.deepEqual(manquements(TEXTE), []));

for (const [regle, de, vers] of [
  ["lancement à la main seulement", "\non:\n", "\non:\n  push:\n"],
  ["droits en lecture", "      actions: read\n", "      actions: write\n"],
  ["actions épinglées", /actions\/checkout@[0-9a-f]{40}/, "actions/checkout@v6"],
  ["checkout sans jeton", "persist-credentials: false", "persist-credentials: true"],
  ["aucune expression dans un run", 'vrai.sh" jouer bun-sourcemap-leak', 'vrai.sh" jouer ${{ inputs.modele }}'],
  ["aucun échec avalé", `      - name: "${CONTROLE}"\n`, `      - name: "${CONTROLE}"\n        continue-on-error: true\n`],
  ["le faux par défaut", "default: faux", "default: deepseek"],
  ["une seule série de vrais exercices à la fois", "cancel-in-progress: false", "cancel-in-progress: true"],
  ["la clé dans la seule étape de la passerelle", `        env:\n${LIGNE_CLE}`, ""],
  ["la clé dans la seule étape de la passerelle", "    needs: premier\n", "    needs: premier\n    env:\n      CLE: ${{ secrets.OPENROUTER_API_KEY }}\n"],
  ["la clé dans la seule étape de la passerelle", `      - name: "${VRAI("bun-sourcemap-leak")}"\n`, `      - name: "${VRAI("bun-sourcemap-leak")}"\n        env:\n${LIGNE_CLE}`],
  ["la clé par l'entrée standard seulement", "| env -u CLE bash", "| bash"],
  ["payé seulement si deepseek est demandé", " && inputs.modele == 'deepseek'", ""],
  ["protection, premier exercice, puis les autres", "    needs: premier\n", "    needs: protection\n"],
  ["les deux autres un par un", "max-parallel: 1", "max-parallel: 2"],
  ["la preuve et son témoin, sous leur nom exact", "Temoin : une cle a portee est vue", "Temoin"],
  ["un exercice par étape, sous son nom exact", VRAI("bun-sourcemap-leak"), "Vrai exercice"],
  ["la preuve entre la passerelle et l'exercice", 'vrai.sh" controler', 'vrai.sh" autre'],
  ["rien n'est déposé, rien ne passe outre un échec", "    needs: premier\n    if: ${{ ", "    needs: premier\n    if: ${{ always() && "],
])
  test(`règle « ${regle} » : un workflow fautif est refusé`, () => {
    // La dernière occurrence d'un texte commun est celle d'un travail payé.
    const place = typeof de === "string" ? TEXTE.lastIndexOf(de) : TEXTE.search(de);
    assert.ok(place >= 0, "altération sans effet");
    const fautif = typeof de === "string" ? TEXTE.slice(0, place) + vers + TEXTE.slice(place + de.length) : TEXTE.replace(de, vers);
    assert.ok(manquements(fautif).includes(regle), manquements(fautif).join(", "));
  });

test("3 $ en tout : 1 $ par exercice, et la clé garde ce qui restait moins 3 $", () => {
  const machine = lire("kua/banc-public/machine.sh");
  assert.match(machine, /^PLAFOND=1$/m);
  assert.match(machine, /^PLANCHER=3\.79$/m);
  assert.match(machine, /KUA_PLAFOND_JOUR_DOLLARS="\$\{PLAFOND\}" KUA_PLAFOND_COMPTE_DOLLARS="\$\{PLAFOND\}" KUA_BANC_PLANCHER_DOLLARS="\$\{PLANCHER\}"/);
});

test("les exercices viennent du commit fixé, et seuls les trois choisis se jouent", () => {
  const vrai = lire("kua/banc-public/vrai.sh");
  assert.match(vrai, /^COMMIT=452bf305c6daa62fc59061d22133a7cbc7c1572e$/m);
  assert.match(vrai, /^ {2}bun-sourcemap-leak \| react-lead-form \| session-window-debug\)/m);
});
