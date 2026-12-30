#!/usr/bin/env node
// kua_change: fichier propre à Kua (banc public). Harbor note 0 une panne de l'agent : ce juge sépare « fausse » de « pas pu vérifier ».
// Usage : node juger.mjs <dossier du job de Harbor> [--attendu juste|fausse|pas-pu-verifier]
// Sortie : 0 si tous les essais ont l'issue attendue (juste par défaut), 1 sinon, 2 demande mal formée, 3 dossier vide ou illisible.
import { readFileSync, readdirSync, realpathSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const ISSUES = ["juste", "fausse", "pas-pu-verifier"];

/** La sortie d'`opencode run --format=json`, ou de `pi --mode json`, dans le dossier agent/ de l'essai. */
export const TRACES = ["opencode.txt", "pi.txt"];

/** Un outil fini chez Pi, dit comme chez OpenCode ; tout le reste tel quel. */
export const commeOpenCode = (evenement) =>
  evenement?.type === "tool_execution_end"
    ? { type: "tool_use", part: { tool: evenement.toolName, state: { status: evenement.isError === false ? "completed" : "error" } } }
    : evenement;

function outilReussi(dossier) {
  let trace;
  for (const nom of TRACES) {
    try {
      trace = readFileSync(join(dossier, "agent", nom), "utf8");
      break;
    } catch {
      // L'autre nom, ou pas de trace.
    }
  }
  if (trace === undefined) return false;
  return trace.split("\n").some((ligne) => {
    try {
      const { type, part } = commeOpenCode(JSON.parse(ligne));
      // « invalid » : l'outil où le moteur range un appel mal formé, toujours « réussi ».
      return type === "tool_use" && part.state.status === "completed" && part.tool !== "invalid";
    } catch {
      return false;
    }
  });
}

export function jugerEssai(dossier) {
  const pasPu = (raison, harbor = 0) => ({ issue: "pas-pu-verifier", raison, harbor });
  let resultat;
  try {
    resultat = JSON.parse(readFileSync(join(dossier, "result.json"), "utf8"));
  } catch (erreur) {
    return pasPu(`result.json illisible (${erreur.code ?? erreur.name})`);
  }
  if (!resultat || typeof resultat !== "object") return pasPu("result.json sans résultat");
  const note = resultat.verifier_result?.rewards?.reward;
  const harbor = resultat.reward_valid === false || typeof note !== "number" ? 0 : note;
  const exception = [resultat, ...(resultat.step_results ?? [])].find((r) => r?.exception_info)?.exception_info;
  if (exception) return pasPu(`exception ${exception.exception_type}`, harbor);
  if (resultat.reward_valid === false) return pasPu("note déclarée non valable par Harbor", harbor);
  if (note !== 0 && note !== 1) return pasPu(`note absente ou inattendue (${JSON.stringify(note)})`, harbor);
  if (!outilReussi(dossier)) return pasPu("aucun outil réussi dans la trace de l'agent", harbor);
  return { issue: note === 1 ? "juste" : "fausse", raison: `note ${note}`, harbor };
}

/** Chaque sous-dossier est un essai ; les dossiers cachés sont à Harbor. */
export function jugerDossier(dossier) {
  const essais = readdirSync(dossier, { withFileTypes: true })
    .filter((entree) => entree.isDirectory() && !entree.name.startsWith("."))
    .map((entree) => entree.name)
    .sort()
    .map((nom) => ({ nom, ...jugerEssai(join(dossier, nom)) }));
  if (essais.length === 0) throw new Error("aucun essai");
  const comptes = Object.fromEntries(ISSUES.map((issue) => [issue, essais.filter((e) => e.issue === issue).length]));
  return { essais, comptes, totalHarbor: essais.reduce((somme, e) => somme + e.harbor, 0) };
}

export function principal(args, ecrire = console.log) {
  const [dossier, option, attendu = "juste", ...reste] = args;
  if (!dossier || (option !== undefined && (option !== "--attendu" || args.length < 3)) || !ISSUES.includes(attendu) || reste.length) {
    ecrire(`Usage : juger.mjs <dossier du job> [--attendu ${ISSUES.join("|")}]`);
    return 2;
  }
  let bilan;
  try {
    bilan = jugerDossier(dossier);
  } catch (erreur) {
    ecrire(`pas pu vérifier : ${dossier} : ${erreur.message}`);
    return 3;
  }
  for (const { nom, issue, raison } of bilan.essais) ecrire(`${nom} : ${issue} (${raison})`);
  ecrire(ISSUES.map((issue) => `${issue} ${bilan.comptes[issue]}`).join(", "));
  ecrire(`total Harbor : ${bilan.totalHarbor} sur ${bilan.essais.length}`);
  return bilan.essais.every((essai) => essai.issue === attendu) ? 0 : 1;
}

if (process.argv[1] && realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) process.exitCode = principal(process.argv.slice(2));
