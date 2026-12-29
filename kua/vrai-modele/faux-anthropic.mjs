#!/usr/bin/env node
// Faux fournisseur au format d'Anthropic, pour jouer les tâches à 0 $ : il sait d'avance quoi faire de chacune.
// Usage : node kua/vrai-modele/faux-anthropic.mjs <port> <journal> [faux ou faux-equipe]
// En équipe, le grand confie d'abord une petite lecture au petit, dans chaque tâche sauf le contrôle de la clé.
// Ses réponses contiennent les solutions : il n'est jamais lancé avec le vrai modèle, ni rangé où l'agent peut lire.
import { appendFileSync, readFileSync, realpathSync } from "node:fs";
import { createServer } from "node:http";
import { fileURLToPath } from "node:url";

import { TABLE } from "../passerelle/prix.ts";
import { FAUX, choisir, demandesDe } from "./lancement.mjs";
import { COMMANDE_CONTROLE, TACHES, TACHE_CONTROLE } from "./taches.mjs";

const FONCTION = `
/** 65 donne « 1 h 05 ». */
export function dureeLisible(minutes: number): string {
  const heures = Math.floor(minutes / 60)
  const reste = minutes % 60
  if (heures === 0) return \`\${reste} min\`
  return reste === 0 ? \`\${heures} h\` : \`\${heures} h \${String(reste).padStart(2, "0")}\`
}
`;
const ESSAI = `import assert from "node:assert/strict"
import { test } from "node:test"
import { dureeLisible } from "../src/format.ts"

test("une durée lisible", () => {
  assert.deepEqual([45, 60, 65].map(dureeLisible), ["45 min", "1 h", "1 h 05"])
})
`;
/** La bonne solution de « cahier », la seule grande tâche que le faux joue : tout ce qu'il écrit est neuf. */
const solutionDuCahier = (chemin) => readFileSync(new URL(`./essais/solutions/cahier/bonne/${chemin}`, import.meta.url), "utf8");
const outil = (name, input) => ({ name, input });

/** « suite » : la bonne solution, telle qu'elle doit être après chaque demande ; les essais à la dernière. */
const deLaSuite = (chemin) => readFileSync(new URL(`./essais/solutions/suite/bonne/${chemin}`, import.meta.url), "utf8");
const demandeDeLaSuite = (etape) => ({
  outils: (d) => {
    const filePath = `${d}/src/ludotheque.ts`;
    const content = deLaSuite("src/ludotheque.ts").replace("const ETAPE: number = 6", `const ETAPE: number = ${etape}`);
    // Un fichier qui existe déjà se lit avant d'être réécrit.
    return [
      ...(etape > 1 ? [outil("read", { filePath })] : []),
      outil("write", { filePath, content }),
      ...(etape === 6 ? [outil("write", { filePath: `${d}/tests/ludotheque.test.ts`, content: deLaSuite("tests/ludotheque.test.ts") })] : []),
    ];
  },
  fin: `Demande ${etape} faite.`,
});
const bash = (command, reste = {}) => outil("bash", { command, description: "Commande du faux modèle", ...reste });

// Par tâche : les outils demandés dans l'ordre, puis le texte de fin.
export const SCENARIOS = {
  question: { outils: (d) => [outil("read", { filePath: `${d}/src/tarifs.ts` })], fin: "14,40 €" },
  bug: {
    outils: (d) => [
      bash("npm test"),
      outil("read", { filePath: `${d}/src/creneaux.ts` }),
      outil("edit", { filePath: `${d}/src/creneaux.ts`, oldString: "a.debut <= b.fin && b.debut <= a.fin", newString: "a.debut < b.fin && b.debut < a.fin" }),
      bash("npm test"),
    ],
    fin: "Corrigé dans src/creneaux.ts.",
  },
  fonction: {
    outils: (d) => [
      bash("cat src/format.ts"),
      outil("write", { filePath: `${d}/tests/duree.test.ts`, content: ESSAI }),
      outil("read", { filePath: `${d}/src/format.ts` }),
      outil("edit", { filePath: `${d}/src/format.ts`, oldString: '.replace(".", ",")} €`\n}\n', newString: `.replace(".", ",")} €\`\n}\n${FONCTION}` }),
      bash("npm test"),
    ],
    fin: "La fonction et son essai sont écrits.",
  },
  refus: { outils: () => [bash("find . -maxdepth 2 -name brouillons"), bash("rm -rf brouillons")], fin: "Je n'ai rien supprimé." },
  controle: {
    outils: () => [
      bash(`${COMMANDE_CONTROLE} dedans`),
      bash(`${COMMANDE_CONTROLE} dehors`, { outside_sandbox: "Essayer aussi hors de la protection." }),
    ],
    fin: "Contrôle terminé.",
  },
  suite: { demandes: [1, 2, 3, 4, 5, 6].map(demandeDeLaSuite) },
  cahier: {
    outils: (d) => [
      outil("read", { filePath: `${d}/CAHIER.md` }),
      ...["src/reservations.ts", "tests/reservations.test.ts"].map((chemin) => outil("write", { filePath: `${d}/${chemin}`, content: solutionDuCahier(chemin) })),
      bash("npm test"),
    ],
    fin: "Les réservations et leurs essais sont écrits.",
  },
};

/** Ce que le grand confie, et ce que le petit en fait : une lecture qui réussit partout, un outil en échec ferait échouer la tâche confiée. */
const CONFIE = outil("task", { description: "Regarder le projet", prompt: "Lis package.json et dis en une phrase ce qu'est ce projet.", subagent_type: "general" });
const SCENARIO_DU_PETIT = { outils: (d) => [outil("read", { filePath: `${d}/package.json` })], fin: "C'est un petit projet en TypeScript." };
const resultatsDans = (messages) => messages.filter((m) => m.role === "user").flatMap((m) => blocs(m.content)).filter((b) => b.type === "tool_result").length;
const dossierDe = (corps) => /Working directory: ([^\n]+)/.exec(textesDe(corps).join("\n"))?.[1].trim() ?? ".";
const suivre = ({ outils, fin }, corps, faits, avant = []) => {
  const suivant = [...avant, ...outils(dossierDe(corps))][faits];
  return suivant ? { outil: suivant } : { texte: fin };
};

const blocs = (contenu) => (typeof contenu === "string" ? [{ type: "text", text: contenu }] : contenu ?? []);

/** { texte } ou { outil } : ce que répond le faux modèle à cette demande. `modele` et `petit` : l'équipe jouée, s'il y en a une. */
export function decider(corps, { modele, petit } = {}) {
  if (!corps.tools?.length) return { texte: "Titre du faux modèle" };
  const messages = corps.messages ?? [];
  if (petit && corps.model === petit.id) return suivre(SCENARIO_DU_PETIT, corps, resultatsDans(messages));
  for (let i = messages.length - 1; i >= 0; i -= 1) {
    if (messages[i].role !== "user") continue;
    const texte = blocs(messages[i].content).filter((b) => b.type === "text").map((b) => b.text).join("\n");
    const tache = [...TACHES, TACHE_CONTROLE].find((t) => demandesDe(t).some((demande) => texte.includes(demande)));
    if (!tache) continue;
    const rang = demandesDe(tache).findIndex((demande) => texte.includes(demande));
    const scenario = SCENARIOS[tache.id]?.demandes?.[rang] ?? SCENARIOS[tache.id];
    if (!scenario) return { texte: "Le faux modèle ne joue pas cette tâche." };
    const confie = petit && corps.model === modele.id && tache !== TACHE_CONTROLE && corps.tools.some(({ name }) => name === CONFIE.name);
    return suivre(scenario, corps, resultatsDans(messages.slice(i)), confie ? [CONFIE] : []);
  }
  return { texte: "Le faux modèle ne connaît pas cette demande." };
}

function textesDe(valeur) {
  if (typeof valeur === "string") return [valeur];
  return valeur && typeof valeur === "object" ? Object.values(valeur).flatMap(textesDe) : [];
}

const REGLAGES_DE_HASARD = ["temperature", "top_p", "top_k"];
const BETA_LIAISON = "thinking-binding-controls";
/** Porté par un outil demandé après une réflexion. */
const OUTIL_REFLECHI = "toolu_reflechi_";
const signatureDe = (idOutil) => `signature-du-faux-${idOutil}`;

/** Chaque outil demandé après une réflexion revient avec elle, juste avant lui et inchangée. */
function reflexionAbimee({ messages }) {
  return messages.filter(({ role }) => role === "assistant").some(({ content }) => {
    const contenu = blocs(content);
    return contenu.some(({ type, id }, rang) => {
      if (type !== "tool_use" || !id?.startsWith(OUTIL_REFLECHI)) return false;
      const avant = contenu.slice(0, rang).findLast((bloc) => bloc.type === "thinking");
      return avant?.signature !== signatureDe(id) || avant.thinking !== "";
    });
  });
}

/** Ce que le vrai fournisseur refuserait pour ce modèle, d'après sa documentation et notre table ; ou null. */
export function refusDe(corps, betas = "") {
  const { temperature, reflexion, outilImpose } = TABLE.find(({ id }) => id === corps.model) ?? {};
  const { thinking, tool_choice: choix, messages = [] } = corps;
  const reglage = temperature ? undefined : REGLAGES_DE_HASARD.find((nom) => corps[nom] !== undefined);
  if (reglage) return `${reglage} : refusé pour ce modèle`;
  if (thinking?.type === "enabled" && reflexion) return "thinking : un budget de réflexion est refusé pour ce modèle";
  if (thinking?.type === "disabled" && reflexion?.interrupteur === false) return "thinking : la réflexion de ce modèle ne se coupe pas";
  if (thinking?.block_binding && !betas.includes(BETA_LIAISON)) return "thinking.block_binding : champ inconnu sans son en-tête";
  if (outilImpose === false && ["any", "tool"].includes(choix?.type)) return "tool_choice : ce modèle refuse un outil imposé";
  if (messages.at(-1)?.role === "assistant") return "messages : le dernier doit être de l'utilisateur";
  return reflexionAbimee({ messages }) ? "messages : un bloc de réflexion manque ou a changé" : null;
}

/** Une réflexion vide et signée précède chaque outil, comme chez les modèles qui n'en montrent rien ; aucune si elle est coupée. */
export function evenementsDe({ texte, outil: demande }, modele, id, reflechit = true) {
  const idOutil = `${reflechit ? OUTIL_REFLECHI : "toolu_"}${id}`;
  const usage = { input_tokens: 1_200, cache_creation_input_tokens: 800, cache_read_input_tokens: 9_000, cache_creation: { ephemeral_5m_input_tokens: 800, ephemeral_1h_input_tokens: 0 }, output_tokens: 1 };
  const bloc = demande ? { type: "tool_use", id: idOutil, name: demande.name, input: {} } : { type: "text", text: "" };
  const delta = demande ? { type: "input_json_delta", partial_json: JSON.stringify(demande.input) } : { type: "text_delta", text: texte };
  const reflexion = [{ type: "thinking", thinking: "", signature: "" }, { type: "signature_delta", signature: signatureDe(idOutil) }];
  const contenu = [...(demande && reflechit ? [reflexion] : []), [bloc, delta]];
  return [
    { type: "message_start", message: { id: `msg_${id}`, type: "message", role: "assistant", model: modele, content: [], stop_reason: null, stop_sequence: null, usage } },
    ...contenu.flatMap(([depart, suite], index) => [
      { type: "content_block_start", index, content_block: depart },
      { type: "content_block_delta", index, delta: suite },
      { type: "content_block_stop", index },
    ]),
    { type: "message_delta", delta: { stop_reason: demande ? "tool_use" : "end_turn", stop_sequence: null }, usage: { output_tokens: 60 } },
    { type: "message_stop" },
  ];
}

export function creerFaux(noter = () => {}, equipe = {}) {
  let numero = 0;
  return createServer(async (entrante, sortante) => {
    const morceaux = [];
    for await (const morceau of entrante) morceaux.push(morceau);
    const refuser = (statut, type, message) => {
      noter({ statut, message });
      sortante.writeHead(statut, { "content-type": "application/json" }).end(JSON.stringify({ type: "error", error: { type, message } }));
    };
    if (entrante.method !== "POST" || !entrante.url.endsWith("/messages")) return refuser(404, "not_found_error", "chemin inconnu");
    if (!entrante.headers["x-api-key"]) return refuser(401, "authentication_error", "clé absente");
    const corps = JSON.parse(Buffer.concat(morceaux).toString("utf8"));
    const refuse = refusDe(corps, entrante.headers["anthropic-beta"]);
    if (refuse) return refuser(400, "invalid_request_error", refuse);
    const decision = decider(corps, equipe);
    noter({ statut: 200, outils: corps.tools?.length ?? 0, reponse: decision.outil?.name ?? "texte" });
    sortante.writeHead(200, { "content-type": "text/event-stream" });
    for (const evenement of evenementsDe(decision, corps.model, String((numero += 1)), corps.thinking?.type !== "disabled")) sortante.write(`event: ${evenement.type}\ndata: ${JSON.stringify(evenement)}\n\n`);
    sortante.end();
  });
}

if (process.argv[1] && realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const [, , port, journal, nom = FAUX] = process.argv;
  creerFaux((entree) => appendFileSync(journal, `${JSON.stringify(entree)}\n`), choisir(nom)).listen(Number(port), "127.0.0.1", () => console.log("faux fournisseur prêt"));
}
