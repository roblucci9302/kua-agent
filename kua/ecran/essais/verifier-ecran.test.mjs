// Essais de kua/ecran/verifier-ecran.mjs : un faux banc remplace mesurer-coque.mjs, Kua n'est jamais lancé.
// Usage : node --test kua/ecran/essais/verifier-ecran.test.mjs
import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import { EventEmitter, once } from "node:events";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { after, test } from "node:test";
import { fileURLToPath, pathToFileURL } from "node:url";

import { MODES_REFUS, kuaOuvert, principal } from "../verifier-ecran.mjs";
import { rendreHtml, verdictDe } from "../verifier-ecran-rapport.mjs";

const OUTIL = join(dirname(fileURLToPath(import.meta.url)), "..", "verifier-ecran.mjs");
const TETE = "a".repeat(40);
const EDITEUR = "e".repeat(40);
const KUA = "/x/Kua.app/Contents/MacOS/Kua";
// Sur GitHub : versions attendues données au lancement, versions réelles résolues avant l'étape qui ouvre Kua.
const ATTENDU = ["--agent-attendu", TETE, "--editeur-attendu", EDITEUR, "--run", "777", "--lancement", "jeton-essai-1"];
const NOTES = { editeur_run: 42, extension_run: 43 };
const VERSIONS = { ...NOTES, agent: TETE, editeur: EDITEUR };
const racines = [];
after(() => racines.forEach((r) => rmSync(r, { recursive: true, force: true })));

// Le faux banc : sans argument, le message d'usage ; sinon le comportement prévu pour le mode (plan.json).
const FAUX_BANC = `
import { appendFileSync, existsSync, readFileSync, realpathSync, writeFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
const ici = dirname(fileURLToPath(import.meta.url));
const [app, mode, ...reste] = process.argv.slice(2);
if (!app) {
  console.error("usage : node kua/ecran/mesurer-coque.mjs <Kua.app> <accueil|hauteurs|police-agent|agent|agent-fil|agent-refus|agent-erreur> [--capture <f.png>] [--theme <nom>] [--langue fr|en]");
  process.exit(2);
}
const p = JSON.parse(readFileSync(join(ici, "plan.json"), "utf8"))[mode] ?? {};
appendFileSync(join(ici, "appels.log"), JSON.stringify(process.argv.slice(2)) + "\\n");
const home = process.env.HOME;
writeFileSync(join(ici, "env-" + mode + ".json"), JSON.stringify({ env: process.env, homeReel: existsSync(home) && realpathSync(home) === home }));
await new Promise((f) => setTimeout(f, p.attendre ?? 0));
for (const l of p.lignes ?? ["OK     mesure : attendu 1, obtenu 1"]) console.log(l);
const capture = reste[reste.indexOf("--capture") + 1];
if (p.capture !== "absente") writeFileSync(capture, p.capture === "vide" ? "" : "png");
writeFileSync(join(ici, "range"), "oui");
if (p.signal) process.kill(process.pid, p.signal);
process.exit(p.code ?? 0);
`;

const ETAPES = [
  { nom: "Une demande", attendu: "La réponse paraît", mode: "agent-fil" },
  { nom: "Un refus", attendu: "La commande n'est pas lancée", mode: "agent-refus", refus: true },
];

function preparer({ etapes = ETAPES, titre = "Essai", plan = {}, notes = NOTES, versions = VERSIONS, attendu = ATTENDU } = {}) {
  const racine = mkdtempSync(join(tmpdir(), "essai-verifier-"));
  racines.push(racine);
  mkdirSync(join(racine, "app"));
  writeFileSync(join(racine, "banc.mjs"), FAUX_BANC);
  writeFileSync(join(racine, "plan.json"), JSON.stringify(plan));
  const fichier = join(racine, "versions.json");
  for (const [chemin, contenu] of [[join(racine, "app", "assemblage.json"), notes], [fichier, versions]]) {
    if (contenu !== null) writeFileSync(chemin, typeof contenu === "string" ? contenu : JSON.stringify(contenu));
  }
  writeFileSync(join(racine, "scenario.json"), JSON.stringify({ titre, etapes }));
  const sortie = join(racine, "sortie");
  return { racine, sortie, argv: [join(racine, "app", "Kua.app"), join(racine, "scenario.json"), "--sortie", sortie, "--versions", fichier, ...attendu] };
}

async function jouer(cas, { argv = cas.argv, ...deps } = {}) {
  const lignes = [];
  const code = await principal(argv, {
    banc: join(cas.racine, "banc.mjs"), listerProcessus: () => ["/usr/bin/zsh"], reposMs: 0,
    signaux: new EventEmitter(), ecrire: (l) => lignes.push(l), ...deps,
  });
  const json = join(cas.sortie, "rapport.json");
  return { code, texte: lignes.join("\n"), derniere: lignes.at(-1), rapport: existsSync(json) ? JSON.parse(readFileSync(json, "utf8")) : null };
}

const appels = (cas) => existsSync(join(cas.racine, "appels.log"))
  ? readFileSync(join(cas.racine, "appels.log"), "utf8").trim().split("\n").map((l) => JSON.parse(l)) : [];

test("parcours bon : VERT, captures relatives, thème et langue passés au banc et écrits en clair", async () => {
  const cas = preparer({ etapes: [{ ...ETAPES[0], theme: "Kua sombre", langue: "fr" }, ETAPES[1]] });
  const r = await jouer(cas);
  assert.equal(r.code, 0, r.texte);
  assert.equal(r.derniere, "[verifier-ecran] VERT");
  assert.deepEqual(appels(cas)[0].slice(1), ["agent-fil", "--capture", join(cas.sortie, "etape-1.png"), "--theme", "Kua sombre", "--langue", "fr"]);
  const html = readFileSync(join(cas.sortie, "rapport.html"), "utf8");
  assert.match(html, /src="etape-1\.png"/);
  assert.match(html, /Kua sombre/);
  assert.match(html, /Langue : français/);
  assert.match(html, /<details>/);
  assert.deepEqual(r.rapport.etapes.map((e) => e.statut), ["reussi", "reussi"]);
});

test("un écart : ROUGE, les suivantes non jouées, l'écart dans le compte rendu", async () => {
  const cas = preparer({ plan: { "agent-fil": { code: 1, lignes: ["OK     a : 1", "ÉCART  bulle : attendu 2, obtenu 3"] } } });
  const r = await jouer(cas);
  assert.equal(r.code, 1);
  assert.equal(r.derniere, "[verifier-ecran] ROUGE");
  assert.equal(appels(cas).length, 1);
  assert.deepEqual(r.rapport.etapes.map((e) => e.statut), ["echec", "non-jouee"]);
  assert.match(readFileSync(join(cas.sortie, "rapport.html"), "utf8"), /ÉCART {2}bulle/);
});

const INDETERMINES = {
  "le banc sort 2": { code: 2 },
  "le banc sort par signal": { signal: "SIGKILL" },
  "sortie 0 sans aucune ligne OK": { lignes: ["durée : 3 s"] },
  "sortie 0 avec une ligne ÉCART": { lignes: ["OK     a", "ÉCART  b"] },
  "sortie 1 sans aucune ligne ÉCART (plantage)": { code: 1, lignes: ["TypeError"] },
  "code de sortie inconnu": { code: 7 },
  "capture absente": { capture: "absente" },
  "capture vide": { capture: "vide" },
  "capture absente sur un écart": { code: 1, lignes: ["ÉCART  b"], capture: "absente" },
};
for (const [nom, comportement] of Object.entries(INDETERMINES)) {
  test(`INDÉTERMINÉ : ${nom}`, async () => {
    const cas = preparer({ plan: { "agent-fil": comportement } });
    const r = await jouer(cas);
    assert.equal(r.code, 3, r.texte);
    assert.equal(r.derniere, "[verifier-ecran] INDÉTERMINÉ");
    assert.equal(appels(cas).length, 1);
    assert.deepEqual(r.rapport.etapes.map((e) => e.statut), ["indeterminee", "non-jouee"]);
  });
}

test("une ancienne capture du même dossier ne compte pas", async () => {
  const cas = preparer({ plan: { "agent-fil": { capture: "absente" } } });
  mkdirSync(cas.sortie);
  writeFileSync(join(cas.sortie, "etape-1.png"), "ancienne");
  assert.equal((await jouer(cas)).code, 3);
});

test("INDÉTERMINÉ : délai de garde dépassé, avec l'avertissement sur un Kua resté ouvert", async () => {
  const cas = preparer({ plan: { "agent-fil": { attendre: 20_000 } } });
  const r = await jouer(cas, { delaiGardeMs: 300 });
  assert.equal(r.code, 3);
  assert.match(r.texte, /délai de garde/);
  assert.match(r.texte, /À lire : .*Kua.*ouvert/);
});

test("INDÉTERMINÉ : un Kua déjà ouvert, rien n'est lancé", async () => {
  const cas = preparer();
  const r = await jouer(cas, { listerProcessus: () => ["/Applications/Kua.app/Contents/MacOS/Kua"] });
  assert.equal(r.code, 3);
  assert.match(r.texte, /déjà ouvert/);
  assert.equal(appels(cas).length, 0);
});

test("INDÉTERMINÉ : liste des processus illisible", async () => {
  const cas = preparer();
  const r = await jouer(cas, { listerProcessus: () => { throw new Error("ps refusé"); } });
  assert.equal(r.code, 3);
  assert.equal(appels(cas).length, 0);
});

test("kuaOuvert : l'exécutable principal seulement", () => {
  assert.ok(kuaOuvert(["/x/app/Kua.app/Contents/MacOS/Kua"]));
  assert.ok(!kuaOuvert(["/x/Kua.app/Contents/Frameworks/Kua Helper.app/Contents/MacOS/Kua Helper", "/usr/bin/kua"]));
});

for (const theme of ["Kua Sombre", "Kua sombre ", "Default Dark+"]) {
  test(`thème refusé : « ${theme} »`, async () => {
    const cas = preparer({ etapes: [{ ...ETAPES[0], theme }, ETAPES[1]] });
    const r = await jouer(cas);
    assert.equal(r.code, 2, r.texte);
    assert.match(r.texte, /Kua clair.*Kua sombre/);
  });
}

test("thème « Kua clair » admis", async () => {
  assert.equal((await jouer(preparer({ etapes: [{ ...ETAPES[0], theme: "Kua clair" }, ETAPES[1]] }))).code, 0);
});

const SECRETS = { KILO_X: "1", OPENCODE_Y: "1", ESSAI_API_KEY: "1", GITHUB_TOKEN: "1", AWS_SECRET_ACCESS: "1", essai_token: "1" };
for (const mode of ["accueil", "hauteurs", "police-agent", "agent"]) {
  test(`isolation du mode « ${mode} » : dossier personnel et XDG jetables, sans clés, effacés après l'étape`, async () => {
    const cas = preparer({ etapes: [{ ...ETAPES[0], mode }, ETAPES[1]] });
    Object.assign(process.env, SECRETS);
    try { assert.equal((await jouer(cas)).code, 0); } finally { for (const nom of Object.keys(SECRETS)) delete process.env[nom]; }
    const { env, homeReel } = JSON.parse(readFileSync(join(cas.racine, `env-${mode}.json`), "utf8"));
    assert.notEqual(env.HOME, process.env.HOME);
    assert.ok(homeReel, "dossier personnel réel (chemin résolu) pendant l'étape");
    for (const nom of ["XDG_CONFIG_HOME", "XDG_DATA_HOME", "XDG_CACHE_HOME", "XDG_STATE_HOME"]) assert.ok(env[nom]?.startsWith(`${env.HOME}/`), nom);
    for (const nom of Object.keys(SECRETS)) assert.equal(env[nom], undefined, nom);
    assert.equal(env.VSCODE_CLI, "1");
    assert.ok(!existsSync(env.HOME), "effacé après l'étape");
  });
}

test("les modes « agent- » gardent le dossier personnel (le banc les isole), sans clé, jeton ni variable d'Actions", async () => {
  const cas = preparer();
  const actions = { ...SECRETS, ACTIONS_RUNTIME_URL: "1", GITHUB_ENV: "/x", GITHUB_REPOSITORY: "x/y" };
  const avant = Object.fromEntries(Object.keys(actions).map((nom) => [nom, process.env[nom]]));
  Object.assign(process.env, actions);
  try { assert.equal((await jouer(cas)).code, 0); } finally {
    for (const [nom, valeur] of Object.entries(avant)) if (valeur === undefined) delete process.env[nom]; else process.env[nom] = valeur;
  }
  const { env } = JSON.parse(readFileSync(join(cas.racine, "env-agent-fil.json"), "utf8"));
  assert.equal(env.HOME, process.env.HOME);
  assert.equal(env.PATH, process.env.PATH);
  for (const nom of Object.keys(actions)) assert.equal(env[nom], undefined, nom);
});

test("un scénario qui contient du code n'est jamais exécuté : refusé, code 2", async () => {
  const cas = preparer();
  const trace = join(cas.racine, "execute");
  writeFileSync(join(cas.racine, "scenario.json"), `import { writeFileSync } from "node:fs"; writeFileSync(${JSON.stringify(trace)}, "oui"); export default {};`);
  const r = await jouer(cas);
  assert.equal(r.code, 2, r.texte);
  assert.match(r.texte, /JSON/);
  assert.ok(!existsSync(trace));
});

test("scénario trop gros, ou texte avec un retour à la ligne (commande de journal d'Actions) : code 2", async () => {
  const gros = preparer();
  writeFileSync(join(gros.racine, "scenario.json"), JSON.stringify({ titre: "t", etapes: ETAPES }) + " ".repeat(20_000));
  const r = await jouer(gros);
  assert.equal(r.code, 2, r.texte);
  assert.match(r.texte, /octets/);
  for (const cas of [preparer({ titre: "a\n::add-mask::x" }), preparer({ etapes: [{ ...ETAPES[0], nom: "a\r::error::x" }, ETAPES[1]] })]) {
    const refuse = await jouer(cas);
    assert.equal(refuse.code, 2, refuse.texte);
    assert.match(refuse.texte, /une seule ligne/);
  }
});

test("--controler juge le scénario sans jouer d'étape", async () => {
  const bon = preparer();
  assert.equal((await jouer(bon, { argv: ["--controler", bon.argv[1]] })).code, 0);
  assert.equal(appels(bon).length, 0);
  const mauvais = preparer({ etapes: [ETAPES[0], ETAPES[0]] });
  assert.equal((await jouer(mauvais, { argv: ["--controler", mauvais.argv[1]] })).code, 2);
});

for (const scenario of ["question-et-refus.json", "identifiant-agent.json", "logo-et-textes.json", "passerelle.json", "passerelle-parcours.json", "connexion.json", "plafond.json"]) {
  test(`le scénario ${scenario} est accepté par le vrai banc`, () => {
    const r = spawnSync(process.execPath, [OUTIL, "--controler", join(dirname(OUTIL), "scenarios", scenario)], { encoding: "utf8" });
    assert.equal(r.status, 0, r.stdout + r.stderr);
  });
}

test("le parcours agent-textes joue un vrai refus : il compte comme tel", () => {
  assert.ok(MODES_REFUS.includes("agent-textes"));
  const { etapes } = JSON.parse(readFileSync(join(dirname(OUTIL), "scenarios", "logo-et-textes.json"), "utf8"));
  assert.deepEqual(etapes.filter((e) => e.refus).map((e) => e.mode), ["agent-refus", "agent-textes", "agent-textes"]);
  assert.ok(etapes.some((e) => e.mode === "agent-textes" && e.theme === "Kua sombre"));
});

test("le banc trouve le faux modèle à côté de lui, dans le dépôt", () => {
  const source = readFileSync(join(dirname(OUTIL), "mesurer-coque.mjs"), "utf8");
  assert.match(source, /"\.\.", "observer", "faux_modele\.py"/);
  assert.ok(existsSync(join(dirname(OUTIL), "..", "observer", "faux_modele.py")));
});

test("versions attendues : VERT, le rapport dit le lieu, le run, le lancement, les versions et les parcours", async () => {
  const cas = preparer();
  const r = await jouer(cas);
  assert.equal(r.code, 0, r.texte);
  assert.deepEqual(r.rapport.lieu, { ou: "github", run: 777, lancement: "jeton-essai-1" });
  assert.deepEqual(r.rapport.versions, { agent: TETE, editeur: EDITEUR });
  assert.deepEqual(r.rapport.modes, ["agent-fil", "agent-refus"]);
  const html = readFileSync(join(cas.sortie, "rapport.html"), "utf8");
  assert.match(html, /Mac de GitHub/);
  assert.match(html, /777/);
  assert.match(html, /jeton-essai-1/);
  assert.ok(html.includes(TETE.slice(0, 10)) && html.includes(EDITEUR.slice(0, 10)));
});

test("versions attendues : extension_commit prime dans les notes d'assemblage", async () => {
  const notes = { editeur_run: 42, extension_commit: TETE };
  assert.equal((await jouer(preparer({ notes, versions: { ...notes, agent: TETE, editeur: EDITEUR } }))).code, 0);
});

test("un rapport rouge ne compte que les parcours joués", async () => {
  const cas = preparer({ plan: { "agent-fil": { code: 1, lignes: ["ÉCART  b"] } } });
  assert.deepEqual((await jouer(cas)).rapport.modes, ["agent-fil"]);
});

test("vue de l'agent introuvable : ROUGE, jouée une seule fois, et le compte rendu dit au lecteur de relancer", async () => {
  const cas = preparer({ plan: { "agent-fil": { code: 1, lignes: ["ÉCART  panneau de l'agent : attendu composeur activé, obtenu vue de l'agent introuvable"] } } });
  const r = await jouer(cas);
  assert.equal(r.code, 1);
  assert.equal(appels(cas).length, 1);
  assert.match(readFileSync(join(cas.sortie, "rapport.html"), "utf8"), /À lire : .*arrive parfois.*relancez/);
});

const AUTRE = "b".repeat(40);
for (const [nom, options, motif] of [
  ["agent d'un autre commit", { versions: { editeur_run: 42, extension_run: 43, agent: AUTRE, editeur: EDITEUR } }, /agent/],
  ["éditeur d'un autre commit", { versions: { editeur_run: 42, extension_run: 43, agent: TETE, editeur: AUTRE } }, /éditeur/],
  ["agent non résolu", { versions: { editeur_run: 42, extension_run: 43, agent: null, editeur: EDITEUR } }, /agent.*illisible/],
  ["extension_commit d'un autre commit, malgré versions.json", { notes: { editeur_run: 42, extension_commit: AUTRE }, versions: { editeur_run: 42, extension_commit: AUTRE, agent: TETE, editeur: EDITEUR } }, /agent/],
  ["versions.json d'un autre assemblage", { notes: { editeur_run: 42, extension_run: 99 } }, /agent.*assemblage/],
  ["éditeur d'un autre assemblage", { notes: { editeur_run: 41, extension_run: 43 } }, /éditeur.*assemblage/],
  ["éditeur non résolu", { versions: { ...VERSIONS, editeur: null } }, /éditeur.*illisible/],
  ["extension_commit mal formé", { notes: { editeur_run: 42, extension_commit: "abc" }, versions: { ...VERSIONS } }, /agent.*illisible/],
  ["editeur_run qui n'est pas un numéro", { notes: { ...NOTES, editeur_run: "42; rm" }, versions: { ...VERSIONS, editeur_run: "42; rm" } }, /éditeur.*assemblage/],
  ["assemblage.json absent", { notes: null }, /agent.*assemblage.*éditeur.*assemblage/],
  ["versions.json absent", { versions: null }, /versions/],
  ["versions.json illisible", { versions: "{" }, /versions/],
]) {
  test(`versions attendues, ${nom} : INDÉTERMINÉ, rien n'est lancé, rapport écrit`, async () => {
    const cas = preparer(options);
    const r = await jouer(cas);
    assert.equal(r.code, 3, r.texte);
    assert.match(r.texte, motif);
    assert.equal(appels(cas).length, 0);
    assert.equal(r.rapport.verdict, "INDÉTERMINÉ");
    assert.deepEqual(r.rapport.modes, []);
  });
}

test("sans les options de GitHub : code 2, le banc n'est jamais appelé, même pour lire ses parcours", async () => {
  const cas = preparer();
  const trace = join(cas.racine, "banc-appele");
  writeFileSync(join(cas.racine, "banc.mjs"), `import { writeFileSync } from "node:fs"; writeFileSync(${JSON.stringify(trace)}, "oui");\n${FAUX_BANC}`);
  for (const argv of [cas.argv.slice(0, 2), cas.argv.slice(0, 4), [...cas.argv.slice(0, 4), "--application-ancienne"]]) {
    const r = await jouer(cas, { argv });
    assert.equal(r.code, 2, r.texte);
    assert.match(r.texte, /Mac de GitHub|option inconnue/);
    assert.ok(!existsSync(trace), "le banc a été appelé");
  }
});

test("versions attendues : options incomplètes, mal formées ou retirées, code 2", async () => {
  for (const attendu of [
    ATTENDU.slice(0, 2), ATTENDU.slice(2), ["--agent-attendu", "abc", ...ATTENDU.slice(2)], [...ATTENDU, "--application-ancienne"],
    [...ATTENDU.slice(0, 4), "--run", "7;x", "--lancement", "jeton-essai-1"], [...ATTENDU.slice(0, 6), "--lancement", "a b"],
  ]) assert.equal((await jouer(preparer({ attendu }))).code, 2, attendu.join(" "));
});

test("garde : dans le banc réel, chaque mode « agent- » a un profil moteur", () => {
  const source = readFileSync(join(dirname(OUTIL), "mesurer-coque.mjs"), "utf8");
  const table = source.slice(source.indexOf("const MODES_AGENT = {"), source.indexOf("\n};", source.indexOf("const MODES_AGENT = {")));
  const blocs = table.split(/\n  (?=")/).filter((b) => b.startsWith('"agent-'));
  const listes = [...source.match(/const MODES = \[(.*)\];/)[1].matchAll(/"(agent-[a-z-]+)"/g)].map((m) => m[1]);
  assert.ok(listes.length >= 11);
  for (const mode of listes) assert.match(blocs.find((b) => b.startsWith(`"${mode}"`)) ?? "", /moteur:/, mode);
});

const compteRemarques = (r) => r.rapport.remarques.filter((x) => /resté ouvert/.test(x)).length;
const ouvertApres = (cas) => () => (appels(cas).length > 0 ? [KUA] : []);
for (const [nom, plan, deps, code] of [
  ["après un écart", { "agent-fil": { code: 1, lignes: ["ÉCART  b"] } }, {}, 1],
  ["après une étape indéterminée", { "agent-fil": { code: 2 } }, {}, 3],
  ["après un délai de garde (une seule fois)", { "agent-fil": { attendre: 20_000 } }, { delaiGardeMs: 300 }, 3],
  ["à la fin d'un parcours vert", {}, {}, 0],
]) {
  test(`Kua resté ouvert ${nom} : une remarque`, async () => {
    const cas = preparer({ plan });
    const r = await jouer(cas, { listerProcessus: ouvertApres(cas), ...deps });
    assert.equal(r.code, code, r.texte);
    assert.equal(compteRemarques(r), 1, r.texte);
    assert.match(r.texte, /À lire : .*resté ouvert/);
    const html = readFileSync(join(cas.sortie, "rapport.html"), "utf8");
    assert.ok(html.indexOf('class="alerte"') > 0 && html.indexOf('class="alerte"') < html.indexOf("<section"), "remarque avant les étapes");
  });
}

test("aucun Kua après un écart : pas de remarque", async () => {
  const r = await jouer(preparer({ plan: { "agent-fil": { code: 1, lignes: ["ÉCART  b"] } } }));
  assert.equal(compteRemarques(r), 0);
});

test("erreur d'usage avec un dossier --sortie réutilisé : l'ancien compte rendu disparaît", async () => {
  for (const [etapes, ajout] of [[[ETAPES[1]], []], [ETAPES, ["--inconnue"]]]) {
    const cas = preparer({ etapes });
    mkdirSync(cas.sortie);
    for (const nom of ["rapport.html", "rapport.json"]) writeFileSync(join(cas.sortie, nom), "ancien VERT");
    assert.equal((await jouer(cas, { argv: [...cas.argv, ...ajout] })).code, 2);
    assert.ok(!existsSync(join(cas.sortie, "rapport.html")) && !existsSync(join(cas.sortie, "rapport.json")));
  }
});

test("écriture du compte rendu impossible : les remarques sont dites quand même, INDÉTERMINÉ", async () => {
  const cas = preparer();
  const r = await jouer(cas, { listerProcessus: () => (appels(cas).length > 0 ? [KUA] : []), ecrireFichier: () => { throw new Error("disque plein"); } });
  assert.equal(r.code, 3, r.texte);
  assert.match(r.texte, /À lire : .*resté ouvert/);
  assert.match(r.texte, /disque plein/);
  assert.equal(r.derniere, "[verifier-ecran] INDÉTERMINÉ");
});

test("le compte rendu ne dit « faux modèle » que pour les parcours « agent- »", () => {
  const page = (...modes) => rendreHtml({ titre: "t", lieu: { ou: "github", run: 7, lancement: "l" }, versions: { agent: null, editeur: null }, indetermine: null, remarques: [],
    etapes: modes.map((mode) => ({ nom: "n", attendu: "a", mode, statut: "reussi", journal: [] })) });
  assert.doesNotMatch(page("accueil", "hauteurs"), /faux modèle/);
  assert.match(page("accueil", "hauteurs"), /dossier personnel jetable/);
  assert.match(page("agent-fil"), /faux modèle/);
});

for (const [nom, etapes, motif] of [
  ["une seule étape", [ETAPES[1]], /deux à cinq étapes/],
  ["six étapes", [ETAPES[1], ...Array(5).fill(ETAPES[0])], /deux à cinq étapes/],
  ["aucun refus", [ETAPES[0], ETAPES[0]], /refus: true/],
  ["mode inconnu", [{ ...ETAPES[0], mode: "agent-rien" }, ETAPES[1]], /mode inconnu.*agent-fil/],
  ["refus sur un mode qui ne refuse rien", [{ ...ETAPES[0], refus: true }, ETAPES[1]], /ne joue ni refus ni panne/],
  ["clé mal écrite", [{ ...ETAPES[0], refuse: true }, ETAPES[1]], /clé inconnue.*refuse/],
  ["attendu vide", [{ ...ETAPES[0], attendu: " " }, ETAPES[1]], /attendu/],
  ["langue inconnue", [{ ...ETAPES[0], langue: "de" }, ETAPES[1]], /langue/],
  ["étape qui n'est pas un objet", [null, ETAPES[1]], /étape 1/],
]) {
  test(`scénario refusé (code 2) : ${nom}`, async () => {
    const cas = preparer({ etapes });
    const r = await jouer(cas);
    assert.equal(r.code, 2, r.texte);
    assert.match(r.texte, motif);
    assert.equal(appels(cas).length, 0);
  });
}

test("arguments faux : code 2, y compris par la ligne de commande réelle", async () => {
  const cas = preparer();
  for (const argv of [[], [cas.argv[0]], [...cas.argv, "--banc", "x"], [...cas.argv.slice(0, 2), "--sortie"], [cas.argv[0], "/inexistant.json"]]) {
    assert.equal((await jouer(cas, { argv })).code, 2, argv.join(" "));
  }
  const reel = spawnSync(process.execPath, [OUTIL, ...cas.argv, "--banc", "x"], { encoding: "utf8" });
  assert.equal(reel.status, 2);
  assert.equal(reel.stdout.trim().split("\n").at(-1), "[verifier-ecran] USAGE");
});

async function quandLance(cas) {
  const limite = Date.now() + 10_000;
  while (!existsSync(join(cas.racine, "appels.log"))) {
    assert.ok(Date.now() < limite, "le faux banc n'a pas été lancé");
    await new Promise((f) => setTimeout(f, 20));
  }
}

test("interruption : le banc en cours finit et range, la suite n'est pas jouée, INDÉTERMINÉ", async () => {
  const cas = preparer({ plan: { "agent-fil": { attendre: 600 } } });
  const signaux = new EventEmitter();
  const fin = jouer(cas, { signaux });
  await quandLance(cas);
  signaux.emit("SIGTERM");
  const r = await fin;
  assert.equal(r.code, 3, r.texte);
  assert.match(r.texte, /interrompue/);
  assert.ok(existsSync(join(cas.racine, "range")));
  assert.equal(appels(cas).length, 1);
  assert.equal(signaux.listenerCount("SIGTERM") + signaux.listenerCount("SIGINT"), 0);
});

test("seconde interruption : le signal est transmis au banc et l'avertissement est donné", async () => {
  const cas = preparer({ plan: { "agent-fil": { attendre: 20_000 } } });
  const signaux = new EventEmitter();
  const fin = jouer(cas, { signaux });
  await quandLance(cas);
  signaux.emit("SIGINT");
  signaux.emit("SIGINT");
  const r = await fin;
  assert.equal(r.code, 3);
  assert.ok(!existsSync(join(cas.racine, "range")));
  assert.match(r.texte, /À lire : .*Kua.*ouvert/);
});

test("Ctrl-C dans un terminal (signal au groupe) n'atteint pas le banc, qui range", async () => {
  const cas = preparer({ plan: { "agent-fil": { attendre: 600 } } });
  const lanceur = join(cas.racine, "lanceur.mjs");
  writeFileSync(lanceur, `import { principal } from ${JSON.stringify(pathToFileURL(OUTIL).href)};
process.exit(await principal(${JSON.stringify(cas.argv)}, { banc: ${JSON.stringify(join(cas.racine, "banc.mjs"))}, listerProcessus: () => [], reposMs: 0 }));\n`);
  const enfant = spawn(process.execPath, [lanceur], { detached: true, stdio: "ignore" });
  const fin = once(enfant, "exit");
  await quandLance(cas);
  process.kill(-enfant.pid, "SIGINT");
  assert.deepEqual(await fin, [3, null]);
  assert.ok(existsSync(join(cas.racine, "range")));
});

test("rapport : tout texte est échappé", () => {
  const x = '<script>"&\'';
  const html = rendreHtml({ titre: x, lieu: { ou: "github", run: 7, lancement: "l" }, versions: { agent: null, editeur: null }, indetermine: x, remarques: [x], etapes: [{ nom: x, attendu: x, mode: x, theme: x, langue: null, refus: true, statut: "echec", capture: 'a".png', journal: [x] }] });
  assert.ok(!html.includes("<script>"));
  assert.ok(html.includes("&lt;script&gt;&quot;&amp;&#39;"));
  assert.ok(html.includes('src="a&quot;.png"'));
});

test("verdict : jamais vert par défaut", () => {
  assert.equal(verdictDe({ indetermine: null, etapes: [] }).code, 3);
  assert.equal(verdictDe({ indetermine: null, etapes: [{ statut: "reussi" }, { statut: "non-jouee" }] }).code, 3);
});

// Chaque échec dit d'où il vient. « machine » ou « outil » demandent un fait qui le prouve ; tout ce que Kua peut avoir
// causé (ne pas démarrer, un délai, une exception du banc devant un élément absent) reste « non classé ».
const PHRASES_CAUSE = { travail: "travail jugé", outil: "outil", machine: "machine", "non-classe": "non classé" };
for (const [nom, plan, cause, deps] of [
  ["un écart du banc : le travail jugé", { code: 1, lignes: ["ÉCART  bulle : attendu 2, obtenu 3"] }, "travail"],
  ["la vue de l'agent introuvable, seule", { code: 1, lignes: ["ÉCART  vue : attendu là, obtenu vue de l'agent introuvable"] }, "non-classe"],
  ["Kua dépasse le délai global du parcours", { code: 2, lignes: ["démarrage : délai global de 180 s dépassé"] }, "non-classe"],
  ["le workbench ne se rend pas", { code: 2, lignes: ["démarrage : le workbench ne s'est pas rendu"] }, "non-classe"],
  ["agent inattendu dans l'application", { code: 2, lignes: ["démarrage : agent inattendu dans extensions/kua.agent : x.y@1 (attendu autre chose)"] }, "non-classe"],
  ["aucun agent dans l'application", { code: 2, lignes: ["démarrage : aucun agent connu dans l'application (kua.agent)"] }, "non-classe"],
  ["le banc plante devant un élément absent", { code: 2, lignes: ["erreur : Cannot read properties of null"] }, "non-classe"],
  ["le banc se dit bon sans rien montrer", { lignes: ["rien"] }, "non-classe"],
  ["image absente", { capture: "absente" }, "non-classe"],
  ["banc arrêté par un signal", { signal: "SIGKILL" }, "non-classe"],
  ["délai de garde dépassé", { attendre: 5_000 }, "non-classe", { delaiGardeMs: 200 }],
  ["un port déjà pris : la machine", { code: 2, lignes: ["erreur : listen EADDRINUSE: address already in use"] }, "machine"],
  ["plus de place sur le disque : la machine", { code: 2, lignes: ["erreur : ENOSPC: no space left on device, write"] }, "machine"],
  ["un fichier du banc manque : l'outil", { code: 2, lignes: ["démarrage : introuvable : /x/faux_modele.py"] }, "outil"],
  ["le banc refuse ses arguments : l'outil", { code: 2, lignes: ["usage : node outils/mesurer-coque.mjs <Kua.app>"] }, "outil"],
  ["un écart qui cite ENOSPC reste un écart", { code: 1, lignes: ["ÉCART  message : attendu rien, obtenu ENOSPC"] }, "travail"],
]) {
  test(`cause d'un échec : ${nom}`, async () => {
    const cas = preparer({ plan: { "agent-fil": plan } });
    const r = await jouer(cas, { ...deps });
    assert.notEqual(r.code, 0, r.texte);
    assert.equal(r.rapport.etapes[0].cause, cause, r.texte);
    const html = readFileSync(join(cas.sortie, "rapport.html"), "utf8");
    assert.match(html, new RegExp(`Cause : ${PHRASES_CAUSE[cause]}`));
    // Une étape non vérifiée dit aussi pourquoi, à côté de sa cause.
    if (r.code === 3) assert.match(html, new RegExp(`Cause : ${PHRASES_CAUSE[cause]}\\. \\S`));
  });
}

test("cause d'une vérification interrompue : non classé (un Kua figé mène aussi à l'arrêt)", async () => {
  const signaux = new EventEmitter();
  const cas = preparer({ plan: { "agent-fil": { attendre: 300 } } });
  const fin = jouer(cas, { signaux });
  setTimeout(() => signaux.emit("SIGTERM"), 100);
  const r = await fin;
  assert.deepEqual([r.code, r.rapport.cause], [3, "non-classe"]);
});

test("cause d'un indéterminé sans étape jouée : machine pour un Kua déjà ouvert, outil pour une application pas à jour", async () => {
  const ouvert = await jouer(preparer(), { listerProcessus: () => [KUA] });
  assert.deepEqual([ouvert.code, ouvert.rapport.cause], [3, "machine"]);
  const perime = await jouer(preparer({ versions: { ...VERSIONS, agent: "b".repeat(40) } }));
  assert.deepEqual([perime.code, perime.rapport.cause], [3, "outil"]);
  assert.equal((await jouer(preparer())).rapport.cause, undefined, "un VERT n'a pas de cause");
});
