#!/usr/bin/env node
// Juge un rapport.json venu de GitHub (kua-ecran.yml) : c'est bien celui du run, du lancement et du commit attendus,
// et son verdict tient avec ses étapes et avec la fin du run. Appelé par verifier-sur-github.sh.
// Usage : node kua/ecran/lire-rapport.mjs <rapport.json> --run <n> --conclusion <c> --agent <commit> --lancement <id>
//         [--editeur <commit>] [--exiger-parcours]   (agent-fil et un refus ou une panne, réussis)
//         [--mode <mode>]...                         (avec --exiger-parcours : ces modes aussi, réussis)
// Sortie : 0 VERT, 1 ROUGE, 3 INDÉTERMINÉ.

import { readFileSync } from "node:fs";
import { parseArgs } from "node:util";

import { verdictDe } from "./verifier-ecran-rapport.mjs";
import { MODES_REFUS } from "./verifier-ecran.mjs";

function doutes(rapport, attendu) {
  const liste = [];
  const { lieu, versions } = rapport;
  if (lieu?.ou !== "github" || String(lieu.run) !== attendu.run || lieu.lancement !== attendu.lancement) liste.push("il vient d’un autre lancement");
  if (versions?.agent !== attendu.agent) liste.push("il porte sur une autre version de l’agent");
  if (attendu.editeur && versions?.editeur !== attendu.editeur) liste.push("il porte sur une autre version de l’éditeur");
  const { mot } = verdictDe(rapport);
  if (mot !== rapport.verdict) liste.push(`il se dit ${rapport.verdict}, ses étapes disent ${mot}`);
  if ((mot === "VERT") !== (attendu.conclusion === "success")) liste.push(`le run a fini en « ${attendu.conclusion} »`);
  return liste;
}

function manquants(rapport, modes) {
  const reussis = rapport.etapes.filter((e) => e.statut === "reussi").map((e) => e.mode);
  const liste = [];
  if (!reussis.includes("agent-fil")) liste.push("la question simple (agent-fil)");
  if (!reussis.some((mode) => MODES_REFUS.includes(mode))) liste.push("un refus ou une panne");
  liste.push(...modes.filter((mode) => !reussis.includes(mode)));
  return liste;
}

const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: Object.fromEntries([...["run", "conclusion", "agent", "lancement", "editeur"].map((n) => [n, { type: "string" }]), ["exiger-parcours", { type: "boolean" }], ["mode", { type: "string", multiple: true, default: [] }]]),
});
const finir = (code, mot, phrase) => {
  console.log(`${phrase}\n[ecran-github] ${mot}`);
  process.exit(code);
};
try {
  const rapport = JSON.parse(readFileSync(positionals[0], "utf8"));
  const problemes = doutes(rapport, values);
  if (problemes.length > 0) finir(3, "INDÉTERMINÉ", `Compte rendu non retenu : ${problemes.join(" ; ")}. Son constat : ${verdictDe(rapport).phrase}`);
  const absents = values["exiger-parcours"] ? manquants(rapport, values.mode) : [];
  if (absents.length > 0) finir(3, "INDÉTERMINÉ", `Compte rendu incomplet, il manque : ${absents.join(" ; ")}.`);
  const { code, mot, phrase } = verdictDe(rapport);
  finir(code, mot, phrase);
} catch (erreur) {
  finir(3, "INDÉTERMINÉ", `Compte rendu illisible : ${erreur.message}`);
}
