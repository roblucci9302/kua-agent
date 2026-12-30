// kua_change: fichier propre à Kua (banc public). Pi au banc : le tableau contre lui sans toucher au duel contre OpenCode, sa fausse IA,
// sa trace, sa réflexion rendue au modèle. Ni réseau, ni Docker, ni Pi. Usage : node --test ./essais/pi.test.mjs, depuis kua/banc-public.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, test } from "node:test";
import { fileURLToPath } from "node:url";

import { comparer, principal } from "../comparer-duel.mjs";
import { EXERCICES, MODELE, OUTILS, passagesDe } from "../duel.mjs";
import { creerFausseIA } from "../fausse-ia.mjs";
import { jugerEssai } from "../juger.mjs";

const RACINE = mkdtempSync(join(tmpdir(), "kua-pi-"));
after(() => rmSync(RACINE, { recursive: true, force: true }));
const COMMIT = "a".repeat(40);
const EMPREINTES = { kua: "b".repeat(64), opencode: "c".repeat(64), pi: "d".repeat(64) };
const MOTIFS = { juste: "note-1", fausse: "note-0", limite: "temps", panne: "fournisseur" };

const ligne = (outil, exercice, issue, i) => ({
  outil, exercice, serie: i === 0 ? "premier" : "suite", modele: MODELE, commit: COMMIT, empreinte: EMPREINTES[outil], controle: "bon", issue,
  motif: MOTIFS[issue], coutDollars: 0.02 + i / 100, dureeSecondes: 240 + i, demandes: 12, efforts: ["par défaut"], passees: 3, ratees: 0,
});
const lignesDe = (outil, issue) => EXERCICES.map((nom, i) => ligne(outil, nom, issue(i), i));
const KUA = lignesDe("kua", (i) => (i === 8 ? "limite" : i === 9 ? "panne" : "juste"));
const OPENCODE = lignesDe("opencode", (i) => (i < 5 ? "fausse" : "juste"));
const PI = lignesDe("pi", () => "fausse");

function ranger(lignes) {
  const dossier = mkdtempSync(join(RACINE, "lignes-"));
  lignes.forEach((une, rang) => {
    mkdirSync(join(dossier, String(rang).padStart(2, "0")));
    writeFileSync(join(dossier, String(rang).padStart(2, "0"), "ligne-duel.json"), JSON.stringify(une));
  });
  return dossier;
}
const sortir = (lignes, ...args) => {
  const ecrites = [];
  return { code: principal([ranger(lignes), COMMIT, ...args], (une) => ecrites.push(une), () => {}), texte: ecrites.join("\n") };
};

test("le tableau du duel déjà joué ne change pas d'un caractère, lignes de Pi présentes ou non", () => {
  // Empreinte relevée sur le code d'avant l'arrivée de Pi, avec ces mêmes lignes.
  for (const lignes of [[...KUA, ...OPENCODE], [...KUA, ...OPENCODE, ...PI]]) {
    const { code, texte } = sortir(lignes);
    assert.equal(code, 0);
    assert.equal(createHash("sha256").update(texte).digest("hex"), "819f8fb9592719cedefe1307e90b7fcbe663927fc9c0580646db62f0358d4227", texte);
  }
});

test("contre Pi : ses colonnes, ses paires et sa conclusion, sans les lignes d'OpenCode", () => {
  const { code, texte } = sortir([...KUA, ...OPENCODE, ...PI], "--adversaire", "pi");
  assert.equal(code, 0, texte);
  assert.match(texte, /^\| Exercice \| Kua \| prix \| durée \| demandes \| Pi \|/);
  assert.match(texte, /Kua seul réussit : 10\. Pi seul réussit : 0\./);
  assert.match(texte, /indice en faveur de Kua/);
  assert.doesNotMatch(texte, /OpenCode/);
  const contre = comparer([...lignesDe("kua", () => "fausse"), ...lignesDe("pi", () => "juste")], { commit: COMMIT, adversaire: "pi" });
  assert.match(contre.conclusion, /^indice en faveur de Pi /);
  assert.equal(sortir(KUA, "--adversaire", "autre").code, 2);
});

test("les séries jouent Kua et l'adversaire demandé ; un passage de Kua déjà rendu ne repart pas", () => {
  assert.deepEqual(OUTILS, ["kua", "opencode", "pi"]);
  const [nom] = EXERCICES;
  assert.deepEqual(passagesDe("premier").map(({ outil }) => outil), ["kua", "opencode"]);
  assert.deepEqual(passagesDe("premier", undefined, undefined, "pi").map(({ outil }) => outil), ["kua", "pi"]);
  assert.equal(passagesDe("suite", undefined, undefined, "pi").length, 22);
  assert.deepEqual(passagesDe("reprise", "pi", nom, "pi"), [{ outil: "pi", exercice: nom }]);
  assert.throws(() => passagesDe("reprise", "opencode", nom, "pi"));
  assert.throws(() => passagesDe("premier", undefined, undefined, "kua"));
  const { code, texte } = sortir([KUA[0], OPENCODE[0]], "--adversaire", "pi", "--passages", "premier", "kua", nom, "deepseek");
  assert.deepEqual([code, JSON.parse(texte)], [0, [{ outil: "pi", exercice: nom }]]);
});

const CONSIGNE = readFileSync(new URL("../exercice/instruction.md", import.meta.url), "utf8").trim();
const OUTIL_WRITE = [{ type: "function", function: { name: "write", parameters: { type: "object" } } }];
const DEMANDE = [{ role: "system", content: "You are a coding assistant running inside pi, a coding agent harness." }, { role: "user", content: CONSIGNE }];

test("fausse IA : Pi est reconnu, écrit avec « path », et doit rendre sa réflexion en reasoning_content", async () => {
  const serveur = creerFausseIA("bon", "pi");
  await new Promise((pret) => serveur.listen(0, "127.0.0.1", pret));
  const demander = async (messages) => {
    const reponse = await fetch(`http://127.0.0.1:${serveur.address().port}/chat/completions`, { method: "POST", body: JSON.stringify({ model: "m", messages, tools: OUTIL_WRITE }) });
    return { statut: reponse.status, texte: await reponse.text() };
  };
  try {
    const premiere = await demander(DEMANDE);
    assert.equal(premiere.statut, 200, premiere.texte);
    assert.match(premiere.texte, /"reasoning":/);
    assert.match(premiere.texte, /\\"path\\":\\"\/app\/bonjour\.txt\\"/);
    const suite = (assistant) => [...DEMANDE, { role: "assistant", content: null, tool_calls: [{ id: "a" }], ...assistant }, { role: "tool", tool_call_id: "a", content: "ok" }];
    const perdue = await demander(suite({ reasoning: "je lis" }));
    assert.deepEqual([perdue.statut, /reasoning_content/.test(perdue.texte)], [400, true]);
    const rendue = await demander(suite({ reasoning_content: "je lis" }));
    assert.deepEqual([rendue.statut, /Fini\./.test(rendue.texte)], [200, true]);
  } finally {
    serveur.closeAllConnections();
    serveur.close();
  }
});

test("Pi rend au modèle sa réflexion sous le nom que la passerelle laisse passer, comme les autres outils", async () => {
  const { enReasoningContent } = await import("../pi-reflexion.js");
  const assistant = (reste) => ({ role: "assistant", content: "x", ...reste });
  const payload = { model: "m", messages: [
    { role: "user", content: "u" },
    assistant({ reasoning: "a" }),
    assistant({ reasoning_details: [{ type: "reasoning.text", text: "b" }, { type: "reasoning.encrypted", data: "z" }, { type: "reasoning.text", text: "c" }] }),
    assistant({ reasoning_content: "d" }),
    assistant({}),
  ] };
  const lu = enReasoningContent(payload);
  assert.deepEqual(lu.messages, [
    { role: "user", content: "u" }, assistant({ reasoning_content: "a" }), assistant({ reasoning_content: "bc" }), assistant({ reasoning_content: "d" }), assistant({}),
  ]);
  assert.equal(lu.model, "m");
});

test("juge : la trace de Pi compte ses outils réussis, pas ses outils en erreur", () => {
  const essai = (isError) => {
    const dossier = mkdtempSync(join(RACINE, "essai-"));
    mkdirSync(join(dossier, "agent"));
    writeFileSync(join(dossier, "result.json"), JSON.stringify({ verifier_result: { rewards: { reward: 1 } } }));
    writeFileSync(join(dossier, "agent", "pi.txt"), `avertissement\n${JSON.stringify({ type: "tool_execution_end", toolName: "write", isError })}\n`);
    return jugerEssai(dossier).issue;
  };
  assert.deepEqual([essai(false), essai(true)], ["juste", "pas-pu-verifier"]);
});

test("Pi arrêté par une erreur sort en erreur, comme les deux autres ; une erreur suivie d'une réponse n'arrête rien", () => {
  const fin = (stopReason, role = "assistant") => JSON.stringify({ type: "message_end", message: { role, content: [], stopReason } });
  const cite = JSON.stringify({ type: "message_end", message: { role: "assistant", content: [{ type: "text", text: '"stopReason":"error"' }], stopReason: "stop" } });
  const sortie = (...lignes) => {
    const trace = join(mkdtempSync(join(RACINE, "arret-")), "pi.txt");
    writeFileSync(trace, lignes.map((une) => `${une}\n`).join(""));
    return spawnSync("sh", [fileURLToPath(new URL("../pi-arret.sh", import.meta.url)), trace]).status;
  };
  assert.deepEqual(
    [sortie(fin("error")), sortie(fin("toolUse"), fin("error"), fin(undefined, "user")), sortie(fin("error"), fin("stop")), sortie(cite), sortie("texte"), sortie()],
    [1, 1, 0, 0, 0, 0],
  );
  // Appelé après pi, et seulement si pi lui-même est sorti sans erreur.
  assert.match(readFileSync(new URL("../agent_pi.py", import.meta.url), "utf8"), /&& sh \{arret\} \{trace\}"/);
});

test("l'archive de Pi est fixée et contrôlée ; ses services sont coupés, sans niveau de réflexion demandé", () => {
  const lire = (nom) => readFileSync(new URL(`../${nom}`, import.meta.url), "utf8");
  assert.match(lire("outils.sh"), /^PI_VERSION=v1\.12\.0$/m);
  assert.match(lire("outils.sh"), /^PI_SOMME=993e539ef8b49a0b90e6ea2bf343521af1f340917e4bbeef66c30b71711a0966$/m);
  assert.match(lire("outils.sh"), /releases\/download\/\$\{PI_VERSION\}\/pi-linux-x64\.tar\.gz"\n +echo "\$\{PI_SOMME\} .*\| sha256sum --check --strict$/m);
  const agent = lire("agent_pi.py");
  assert.match(agent, /"PI_OFFLINE": "1"/);
  assert.match(agent, /"supportsReasoningEffort": False/);
  assert.doesNotMatch(agent, /--thinking|\bnode\b.*-e|nvm/);
});
