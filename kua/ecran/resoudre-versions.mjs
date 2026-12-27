#!/usr/bin/env node
// Commits réels de l'application assemblée : ceux des runs notés dans assemblage.json, lus par gh (jeton dans
// l'environnement). Tourne dans une étape à part de kua-ecran.yml, pour que l'étape qui ouvre Kua n'ait pas de jeton.
// kua-assembler.yml et kua-mesure-moteur.yml s'en servent aussi pour n'accepter que ces runs-là.
// Usage : node kua/ecran/resoudre-versions.mjs <assemblage.json> <versions.json>
// Une version non établie vaut null : verifier-ecran.mjs rend alors INDÉTERMINÉ, avec un compte rendu.

import { execFileSync } from "node:child_process";
import { readFileSync, realpathSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const DEPOT = "roblucci9302/kua-agent";
// Lancé à la main, un run vient de ce dépôt ; une demande de fusion venue d'une copie peut changer n'importe quel workflow.
const A_LA_MAIN = "workflow_dispatch";
const AGENT = {
  chemin: ".github/workflows/kua-extension.yml",
  commitDe: ({ event, head_sha }) => (event === A_LA_MAIN ? /^[0-9a-f]{40}$/.exec(head_sha)?.[0] : undefined),
};
// L'éditeur vient de roblucci9302/kua mais se construit ici : head_sha n'est pas son commit, le nom du run le porte.
// Ce nom n'est de confiance que donné par le workflow de kua ; la recette refuse ensuite ce qui n'est pas un
// commit complet d'une branche de l'éditeur.
const EDITEUR = {
  chemin: ".github/workflows/kua-editeur.yml",
  commitDe: ({ head_branch, event, display_title }) =>
    (head_branch === "kua" && event === A_LA_MAIN ? /^Kua - editeur ([0-9a-f]{40})$/.exec(display_title)?.[1] : undefined),
};

const lireRun = (depot, run) => JSON.parse(execFileSync("gh", ["api", `repos/${depot}/actions/runs/${run}`, "--jq", "{conclusion, path, head_sha, head_branch, event, display_title}"],
  { encoding: "utf8", timeout: 30_000 }));

export function resoudre(notes, lire = lireRun) {
  const resolu = ({ chemin, commitDe }, run) => {
    if (!Number.isSafeInteger(run) || run <= 0) return null;
    try {
      const lu = lire(DEPOT, run);
      const commit = lu.conclusion === "success" && lu.path === chemin ? commitDe(lu) : undefined;
      if (!commit) console.error(`run ${run} : pas un run réussi de ${chemin}, lancé à la main, qui dise son commit (lu : ${JSON.stringify(lu)})`);
      return commit ?? null;
    } catch (erreur) {
      console.error(`run ${run} de ${DEPOT} illisible : ${erreur.message}`);
      return null;
    }
  };
  const { editeur_run, extension_run, extension_commit } = notes;
  return {
    editeur_run,
    ...(extension_commit === undefined ? { extension_run } : { extension_commit }),
    agent: extension_commit ?? resolu(AGENT, extension_run),
    editeur: resolu(EDITEUR, editeur_run),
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
