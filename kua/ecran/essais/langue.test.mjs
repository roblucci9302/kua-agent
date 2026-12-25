// Mode « langue » du banc, sans Kua : le jugement des textes lus, et la langue du système réglée sur un Mac de GitHub
// seulement, puis remise.
// Usage : node --test kua/ecran/essais/langue.test.mjs
import assert from "node:assert/strict";
import { test } from "node:test";

import * as banc from "../mesurer-coque.mjs";
import { DELAI_GARDE_LANGUE_MS } from "../verifier-ecran.mjs";

const lu = {
  fr: { sections: ["Structure", "Chronologie"], onglets: ["Fichiers", "Recherche", "Versions"], texte: "Explorateur Structure Chronologie", etat: "L 1, col 1 Espaces : 2", versions: "Le dossier n'a pas de référentiel Git", boutons: ["Initialiser un dépôt", "Publier sur GitHub"], menus: ["Apple", "Kua", "Fichier", "Edition"] },
  en: { sections: ["Outline", "Timeline"], onglets: ["Files", "Search", "Versions"], texte: "Outline Timeline", etat: "Ln 1, Col 1 Spaces: 2", versions: "The folder doesn't have a Git repository", boutons: ["Initialize Repository", "Publish to GitHub"], menus: ["Apple", "Kua", "File", "Edit"] },
};

test("langue : chaque langue passe avec ses textes, et échoue avec ceux de l'autre", () => {
  for (const [langue, autre] of [["fr", "en"], ["en", "fr"]]) {
    assert.ok(banc.lignesLangue(lu[langue], langue, "essai").every(Boolean), langue);
    assert.ok(banc.lignesLangue(lu[autre], langue, "essai").every((ok) => !ok), autre);
  }
});

test("langue : un seul mot anglais suffit ; des menus non lus ne comptent pas", () => {
  assert.ok(!banc.lignesLangue({ ...lu.fr, texte: "OUTLINE" }, "fr", "essai").every(Boolean));
  assert.ok(banc.lignesLangue({ ...lu.fr, menus: null }, "fr", "essai").every(Boolean));
});

test("langue : un bouton resté en anglais est un écart", () => {
  assert.ok(!banc.lignesLangue({ ...lu.fr, boutons: ["Initialize Repository"] }, "fr", "essai").every(Boolean));
});

test("langue : hors d'un Mac de GitHub, rien n'est lancé", () => {
  const lancer = () => assert.fail("aucune commande attendue");
  for (const [env, plateforme] of [[{}, "darwin"], [{ RUNNER_ENVIRONMENT: "self-hosted" }, "darwin"], [{ RUNNER_ENVIRONMENT: "github-hosted" }, "linux"]]) {
    assert.throws(() => banc.langueDuSysteme({ env, plateforme, lancer }), /Mac de GitHub/);
  }
});

test("langue : la langue d'avant est remise, ou le réglage retiré s'il n'existait pas", () => {
  for (const [avant, attendu] of [['(\n    "en-US",\n    "fr-CA"\n)\n', ["write", "-g", "AppleLanguages", "-array", "en-US", "fr-CA"]], [null, ["delete", "-g", "AppleLanguages"]]]) {
    const gestes = [];
    const lancer = (_commande, args) => {
      gestes.push(args);
      if (args[0] === "read" && avant === null) throw new Error("absent");
      return avant;
    };
    const systeme = banc.langueDuSysteme({ env: { RUNNER_ENVIRONMENT: "github-hosted" }, plateforme: "darwin", lancer, maison: "/maison" });
    systeme.regler("fr-FR");
    systeme.remettre();
    assert.deepEqual(gestes.at(-2), ["write", "-g", "AppleLanguages", "-array", "fr-FR"]);
    assert.deepEqual(gestes.at(-1), attendu);
  }
});

test("langue est un mode du banc, dont la garde laisse le banc ranger avant de l'arrêter", () => {
  assert.ok(banc.MODES.includes("langue"));
  assert.ok(banc.DELAI_GLOBAL_LANGUE_MS + 30_000 <= DELAI_GARDE_LANGUE_MS);
});
