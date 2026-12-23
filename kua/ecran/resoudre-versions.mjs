#!/usr/bin/env node
// Commits réels de l'application assemblée : ceux des runs notés dans assemblage.json, lus par gh (jeton dans
// l'environnement). Tourne dans une étape à part de kua-ecran.yml, pour que l'étape qui ouvre Kua n'ait pas de jeton.
// Usage : node kua/ecran/resoudre-versions.mjs <assemblage.json> <versions.json>
// Une version non établie vaut null : verifier-ecran.mjs rend alors INDÉTERMINÉ, avec un compte rendu.

import { execFileSync } from "node:child_process";
import { readFileSync, realpathSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const EDITEUR = { depot: "roblucci9302/kua", chemin: ".github/workflows/kua-macos.yml" };
const AGENT = { depot: "roblucci9302/kua-agent", chemin: ".github/workflows/kua-extension.yml" };

const lireRun = (depot, run) => JSON.parse(execFileSync("gh", ["api", `repos/${depot}/actions/runs/${run}`, "--jq", "{conclusion, path, head_sha}"],
  { encoding: "utf8", timeout: 30_000 }));

export function resoudre(notes, lire = lireRun) {
  const commitDe = ({ depot, chemin }, run) => {
    if (!Number.isSafeInteger(run) || run <= 0) return null;
    try {
      const lu = lire(depot, run);
      return lu.conclusion === "success" && lu.path === chemin && /^[0-9a-f]{40}$/.test(lu.head_sha) ? lu.head_sha : null;
    } catch (erreur) {
      console.error(`run ${run} de ${depot} illisible : ${erreur.message}`);
      return null;
    }
  };
  const { editeur_run, extension_run, extension_commit } = notes;
  return {
    editeur_run,
    ...(extension_commit === undefined ? { extension_run } : { extension_commit }),
    agent: extension_commit ?? commitDe(AGENT, extension_run),
    editeur: commitDe(EDITEUR, editeur_run),
  };
}

if (process.argv[1] && realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const [assemblage, sortie] = process.argv.slice(2);
  if (!assemblage || !sortie) {
    console.error("usage : node kua/ecran/resoudre-versions.mjs <assemblage.json> <versions.json>");
    process.exit(2);
  }
  const versions = resoudre(JSON.parse(readFileSync(assemblage, "utf8")));
  writeFileSync(sortie, JSON.stringify(versions, null, 2));
  console.log(JSON.stringify(versions));
}
