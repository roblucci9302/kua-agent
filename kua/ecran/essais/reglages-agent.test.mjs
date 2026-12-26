// Les pages de Réglages de l'agent (reglages-agent.mjs) : ce qui se juge sans Kua. Chaque jugement a son cas rouge.
// Usage : node --test kua/ecran/essais/reglages-agent.test.mjs
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

import * as banc from "../mesurer-coque.mjs";
import {
  CHANGEMENTS, enAnglais, exprLecture, jugerPage, jugerReglages, jugerSauvegardes, lireJsonc, MODE_PAGES, MODE_PROJET, motsInterdits,
  PAGES_ATTENDUES, pagesManquantes, preparerProjet, PROJET, projetLu, UTILISATEUR,
} from "../reglages-agent.mjs";
import { document, evaluer, h } from "./document.mjs";

const rouges = (lignes) => lignes.filter((l) => !l.ok).map((l) => l.nom);
const texte = (t, source = "texte") => ({ source, texte: t });

test("réglages : les deux modes sont branchés dans le banc", () => {
  for (const mode of [MODE_PAGES, MODE_PROJET]) {
    assert.ok(banc.MODES.includes(mode), mode);
    assert.equal(banc.MODES_AGENT[mode].langue, "fr", mode);
    assert.ok(banc.MODES_AGENT[mode].moteur, mode);
  }
  assert.deepEqual(banc.MODES_AGENT[MODE_PROJET].moteur.reglages, UTILISATEUR);
});

test("réglages : les noms d'un autre produit sont relevés, pas les mots voisins", () => {
  for (const faux of ["Ouvrir la configuration de Kilo", "Kilo Code", "kilo.jsonc", "~/.config/.kilo/", "VSCodium", "Réglages de VS Code", "vscode", "Visual Studio Code"]) {
    assert.equal(motsInterdits([texte(faux)]).length, 1, faux);
  }
  assert.deepEqual(motsInterdits([texte("Kua"), texte("12 kilo-octets"), texte("2 kilobytes"), texte("Un code")]), []);
});

test("réglages : les textes restés en anglais", () => {
  const anglais = ["Reload", "Average 45 t/s tokens/s for this turn", "Enable the batch tool", "No skills found", "Search settings", "e.g. ./skills", "Storage", "Reset Read Notifications"];
  assert.deepEqual(enAnglais(anglais.map((t) => texte(t))), anglais);
  const francais = ["Recharger", "Activer le nettoyage automatique", "Agents", "Kua", "**/node_modules/**", "e.g.", "Plan", "Mode"];
  assert.deepEqual(enAnglais(francais.map((t) => texte(t))), []);
  assert.deepEqual(enAnglais([texte("the value of the user", "valeur")]), [], "une valeur saisie n'est pas un texte de Kua");
});

test("réglages : OpenCode est un autre produit, et les titres anglais des autorisations sont relevés", () => {
  for (const faux of ["Ajoute des commandes à opencode.json", "OpenCode", "Configuration .opencode de Home"]) {
    assert.equal(motsInterdits([texte(faux)]).length, 1, faux);
  }
  const titres = ["Bash", "Edit", "Glob", "Grep", "List", "Task", "Skill", "Lsp", "Todoread / Todowrite", "Websearch", "Webfetch", "Swarm", "Mode headless"];
  assert.deepEqual(enAnglais(titres.map((t) => texte(t))), titres);
  assert.deepEqual(enAnglais(["Commandes de terminal", "Liste des tâches", "Navigateur invisible", "bash", "code"].map((t) => texte(t))), ["bash"]);
});

test("réglages : une page jugée, et chacun de ses rouges", () => {
  const bonne = { titre: "Contexte", contenu: 400, controles: 6, deborde: [], coupes: [], textes: [texte("Contexte"), texte("Mémoire")] };
  assert.deepEqual(rouges(jugerPage("context", bonne)), []);
  assert.deepEqual(rouges(jugerPage("context", { ...bonne, titre: "" })), ["context : titre"]);
  assert.deepEqual(rouges(jugerPage("context", { ...bonne, contenu: 4, controles: 0 })), ["context : contenu"]);
  assert.deepEqual(rouges(jugerPage("context", { ...bonne, deborde: ["button « Ouvrir »"] })), ["context : rien ne déborde du panneau"]);
  assert.deepEqual(rouges(jugerPage("context", { ...bonne, textes: [texte("Kilo")] })), ["context : aucun nom d'un autre produit"]);
  assert.deepEqual(rouges(jugerPage("context", { ...bonne, textes: [] })), ["context : aucun nom d'un autre produit"], "rien lu ne prouve rien");
  assert.equal(rouges(jugerPage("context", null)).length, 1);
});

test("réglages : une page absente de la liste est rouge", () => {
  assert.deepEqual(pagesManquantes(PAGES_ATTENDUES), []);
  assert.deepEqual(pagesManquantes(PAGES_ATTENDUES.filter((p) => p !== "context")), ["context"]);
  // Arrivée après les autres dans l'application, elle avait été oubliée sans que rien ne sorte rouge.
  assert.deepEqual(pagesManquantes(PAGES_ATTENDUES.filter((p) => p !== "sandboxing")), ["sandboxing"]);
});

const panneau = (...enfants) => document(h("body", {}, h("div", { "data-component": "tabs", "data-variant": "settings", large: 300 },
  h("div", { "data-slot": "tabs-content", large: 200 }, h("h3", {}, "Contexte"), ...enfants))));
const DOC = "document.getElementById('active-frame').contentDocument";
const lire = (...enfants) => evaluer(exprLecture(DOC, banc.OUTILS_PAGE), panneau(...enfants));

test("réglages : la lecture d'une page dit son titre, ses textes, ses attributs et ses valeurs", () => {
  const lu = lire(h("p", {}, "Mémoire du projet"), h("button", { title: "Aide" }, "Voir"), h("input", { placeholder: "motif", value: "a/**" }),
    h("p", { cache: true }, "Invisible"));
  assert.equal(lu.titre, "Contexte");
  assert.equal(lu.controles, 2);
  assert.ok(lu.contenu >= 17);
  const dits = lu.textes.map((t) => `${t.source}:${t.texte}`);
  for (const voulu of ["texte:Mémoire du projet", "title:Aide", "placeholder:motif", "valeur:a/**"]) assert.ok(dits.includes(voulu), voulu);
  assert.ok(!dits.some((d) => d.includes("Invisible")));
  assert.deepEqual(lu.deborde, []);
});

test("réglages : un élément qui sort du panneau est relevé, pas celui d'une zone qui défile", () => {
  assert.equal(lire(h("button", { large: 260 }, "Trop large")).deborde.length, 1);
  assert.equal(lire(h("button", { trop: 40 }, "Libellé rogné dans son bouton")).deborde.length, 1);
  assert.equal(lire(h("button", { gauche: -20 }, "À gauche")).deborde.length, 1);
  assert.equal(lire(h("div", { large: 100, rogne: true }, h("button", { large: 160 }, "Rogné"))).deborde.length, 1);
  assert.deepEqual(lire(h("div", { large: 200, defile: true }, h("button", { large: 260 }, "Défile"))).deborde, []);
});

const chez = (modifs = {}) => ({ ...structuredClone(UTILISATEUR), ...modifs });
const changes = () => chez({ compaction: { ...UTILISATEUR.compaction, threshold_percent: CHANGEMENTS.seuil }, retention: { ...UTILISATEUR.retention, maxAgeDays: CHANGEMENTS.jours } });

test("réglages du projet : seules les deux valeurs changées bougent", () => {
  assert.deepEqual(rouges(jugerReglages(chez(), { $schema: "x", ...changes() })), []);
});

test("réglages du projet : une valeur du projet passée chez l'utilisateur est nommée", () => {
  const passe = changes();
  passe.compaction = { ...PROJET.compaction, threshold_percent: CHANGEMENTS.seuil };
  passe.retention = { ...PROJET.retention, maxAgeDays: CHANGEMENTS.jours };
  const lignes = jugerReglages(chez(), passe);
  assert.deepEqual(rouges(lignes), ["rien d'autre n'a bougé", "aucune valeur du projet chez l'utilisateur", "la suppression n'est pas activée"]);
  const dit = lignes.find((l) => l.nom === "aucune valeur du projet chez l'utilisateur").obtenu;
  for (const chemin of ["compaction.auto=false", "compaction.prune=false", "compaction.reserved=12345", "retention.enabled=true"]) assert.ok(dit.includes(chemin), chemin);
});

test("réglages du projet : une liste du projet mêlée à la sienne est nommée", () => {
  const passe = { ...changes(), instructions: [...UTILISATEUR.instructions, ...PROJET.instructions] };
  assert.deepEqual(rouges(jugerReglages(chez(), passe)), ["rien d'autre n'a bougé", "aucune valeur du projet chez l'utilisateur"]);
});

test("réglages du projet : rien d'enregistré, ou la suppression activée, est rouge", () => {
  assert.deepEqual(rouges(jugerReglages(chez(), chez())), ["les deux valeurs changées sont chez l'utilisateur"]);
  const activee = changes();
  activee.retention.enabled = true;
  assert.ok(rouges(jugerReglages(chez(), activee)).includes("la suppression n'est pas activée"));
});

test("réglages du projet : le projet et l'utilisateur ont des valeurs différentes, sans suppression active", () => {
  assert.notEqual(PROJET.retention.maxAgeDays, UTILISATEUR.retention.maxAgeDays);
  assert.ok(!("threshold_percent" in PROJET.compaction), "le projet n'écrit pas la clé que l'utilisateur change");
  assert.notEqual(CHANGEMENTS.jours, PROJET.retention.maxAgeDays);
  for (const cle of ["watcher", "instructions", "disabled_providers"]) assert.notDeepEqual(PROJET[cle], UTILISATEUR[cle], cle);
  assert.notEqual(UTILISATEUR.retention.enabled, true);
  const dossier = mkdtempSync(join(tmpdir(), "kua-essai-reglages-"));
  try {
    preparerProjet({ dossier });
    assert.deepEqual(JSON.parse(readFileSync(join(dossier, "kilo.json"), "utf8")), PROJET);
  } finally {
    rmSync(dossier, { recursive: true, force: true });
  }
  assert.deepEqual(lireJsonc('// Profil jetable.\n{\n  // note\n  "a": "https://x"\n}\n'), { a: "https://x" });
});

test("réglages du projet : la page doit montrer qu'elle a lu le projet", () => {
  const siennes = { texte: UTILISATEUR.watcher.ignore[0], resumeEteint: false };
  assert.equal(projetLu(siennes), false);
  assert.equal(projetLu({ ...siennes, resumeEteint: true }), true);
  assert.equal(projetLu({ ...siennes, texte: PROJET.watcher.ignore[0] }), true);
});

test("réglages du projet : la page des sauvegardes montre la politique de l'utilisateur", () => {
  const siennes = { jours: "45", allumee: false, texte: "Dernier nettoyage Jamais exécuté" };
  assert.deepEqual(rouges(jugerSauvegardes(siennes)), []);
  assert.deepEqual(rouges(jugerSauvegardes({ ...siennes, allumee: true })), ["sauvegardes : la suppression montrée est celle de l'utilisateur"]);
  assert.equal(rouges(jugerSauvegardes({ ...siennes, allumee: null })).length, 1);
  assert.deepEqual(rouges(jugerSauvegardes({ ...siennes, jours: "7" })), ["sauvegardes : les jours montrés sont ceux de l'utilisateur"]);
  assert.deepEqual(rouges(jugerSauvegardes({ ...siennes, texte: "Dernier nettoyage : 3 supprimées" })), ["sauvegardes : rien n'a été nettoyé"]);
});

test("réglages : chaque scénario joue un refus puis son parcours", () => {
  const scenarios = join(dirname(fileURLToPath(import.meta.url)), "..", "scenarios");
  for (const [fichier, mode] of [["reglages-pages.json", MODE_PAGES], ["reglages-projet.json", MODE_PROJET]]) {
    const { etapes } = JSON.parse(readFileSync(join(scenarios, fichier), "utf8"));
    assert.deepEqual(etapes.map((e) => e.mode), ["agent-refus", mode]);
    assert.equal(etapes[0].refus, true);
  }
});
