#!/usr/bin/env node
// kua_change: fichier propre à Kua (banc public). Fausse IA pour notre exercice, à 0 $ : au format d'Anthropic sur /messages ; au format
// d'OpenRouter sur /chat/completions, avec le crédit de la clé sur /key, pour le chemin des vrais exercices.
// Usage : node fausse-ia.mjs <adresse> <port> <bon|mauvais|panne>
// « bon » et « mauvais » demandent l'outil d'écriture avec le bon ou le mauvais contenu, puis finissent. « panne » refuse tout
// par une erreur que le moteur ne réessaie pas (session/retry.ts). Toute demande inconnue est une erreur, jamais un texte poli.
import { readFileSync, realpathSync } from "node:fs";
import { createServer } from "node:http";
import { fileURLToPath } from "node:url";

import { evenementsDe } from "../vrai-modele/faux-anthropic.mjs";

const CONSIGNE = readFileSync(new URL("./exercice/instruction.md", import.meta.url), "utf8").trim();
const FICHIER = "/app/bonjour.txt";
/** Début de l'identité donnée au modèle par src/kua/consignes-modele.ts : sans elle, ce n'est pas Kua qui passe l'examen. */
const IDENTITE = "You are Kua";
const CONTENUS = { bon: "bonjour de kua\n", mauvais: "au revoir\n" };
const MODES = [...Object.keys(CONTENUS), "panne"];
/** Lu par kua/vrai-modele/credit.mjs, comme chez OpenRouter. */
const CREDIT = { data: { limit: 10.7, limit_remaining: 9, limit_reset: null, usage: 1.7 } };
const USAGE = { prompt_tokens: 1_200, completion_tokens: 60, total_tokens: 1_260, cost: 0.0001 };

const blocs = (contenu) => (typeof contenu === "string" ? [{ type: "text", text: contenu }] : contenu ?? []);
const nomDe = (outil) => outil.name ?? outil.function?.name;
const rendUnOutil = ({ role, content }) => role === "tool" || blocs(content).some((b) => b.type === "tool_result");

/** { texte }, { outil } ou { refus }. */
export function decider(corps, mode) {
  if (mode === "panne") return { refus: "panne voulue du banc public : demande refusee" };
  const messages = corps.messages ?? [];
  const rang = messages.findLastIndex((m) => m.role === "user" && blocs(m.content).some((b) => b.text?.includes(CONSIGNE)));
  if (rang < 0) return { refus: "demande inconnue : la consigne de l'exercice n'y est pas" };
  // La demande annexe du titre porte la consigne, sans outil.
  if (!corps.tools?.length) return { texte: "Fichier de bonjour" };
  if (!corps.tools.some((outil) => nomDe(outil) === "write")) return { refus: "demande inconnue : pas d'outil d'ecriture" };
  const consignes = [...blocs(corps.system), ...messages.filter(({ role }) => role === "system").flatMap(({ content }) => blocs(content))];
  if (!consignes.some(({ text }) => text?.includes(IDENTITE))) return { refus: "le moteur tourne sans les consignes de Kua" };
  const fait = messages.slice(rang + 1).some(rendUnOutil);
  return fait ? { texte: "Fini." } : { outil: { name: "write", input: { filePath: FICHIER, content: CONTENUS[mode] } } };
}

/** Les morceaux d'une réponse au format chat ; l'usage et le coût dans le dernier. */
function morceauxChat({ texte, outil }, model, id) {
  const morceau = (delta, finish_reason = null) => ({ id, object: "chat.completion.chunk", model, choices: [{ index: 0, delta, finish_reason }] });
  const appel = outil && { index: 0, id: `appel_${id}`, type: "function", function: { name: outil.name, arguments: JSON.stringify(outil.input) } };
  return [
    morceau({ role: "assistant", content: texte ?? "" }),
    ...(appel ? [morceau({ tool_calls: [appel] })] : []),
    morceau({}, appel ? "tool_calls" : "stop"),
    { id, object: "chat.completion.chunk", model, choices: [], usage: USAGE },
  ];
}

export function creerFausseIA(mode, noter = () => {}) {
  if (!MODES.includes(mode)) throw new Error(`mode inconnu : ${mode} (attendu : ${MODES.join(", ")})`);
  let numero = 0;
  return createServer(async (entrante, sortante) => {
    const refuser = (statut, type, message) => {
      noter({ statut, message });
      sortante.writeHead(statut, { "content-type": "application/json" }).end(JSON.stringify({ type: "error", error: { type, message } }));
    };
    try {
      const morceaux = [];
      for await (const morceau of entrante) morceaux.push(morceau);
      if (entrante.method === "GET" && entrante.url === "/key") return sortante.writeHead(200, { "content-type": "application/json" }).end(JSON.stringify(CREDIT));
      const chat = entrante.url.endsWith("/chat/completions");
      if (entrante.method !== "POST" || !(chat || entrante.url.endsWith("/messages"))) return refuser(400, "invalid_request_error", "demande inconnue : chemin");
      const corps = JSON.parse(Buffer.concat(morceaux).toString("utf8"));
      const { refus, ...decision } = decider(corps, mode);
      if (refus) return refuser(400, "invalid_request_error", refus);
      noter({ statut: 200, outils: corps.tools?.length ?? 0, reponse: decision.outil?.name ?? "texte" });
      sortante.writeHead(200, { "content-type": "text/event-stream" });
      if (chat) {
        for (const morceau of morceauxChat(decision, corps.model, String((numero += 1)))) sortante.write(`data: ${JSON.stringify(morceau)}\n\n`);
        return sortante.end("data: [DONE]\n\n");
      }
      for (const evenement of evenementsDe(decision, corps.model, String((numero += 1)), false))
        sortante.write(`event: ${evenement.type}\ndata: ${JSON.stringify(evenement)}\n\n`);
      sortante.end();
    } catch (erreur) {
      refuser(400, "invalid_request_error", `demande illisible (${erreur.name})`);
    }
  });
}

if (process.argv[1] && realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const [, , adresse, port, mode] = process.argv;
  // L'adresse du pont de Docker, jamais toutes les interfaces.
  if (!adresse || ["0.0.0.0", "::"].includes(adresse) || !/^\d+$/.test(port ?? "") || !MODES.includes(mode)) {
    console.error(`Usage : fausse-ia.mjs <adresse d'une interface> <port> <${MODES.join("|")}>`);
    process.exit(2);
  }
  creerFausseIA(mode, (entree) => console.log(JSON.stringify(entree))).listen(Number(port), adresse, () => console.log("fausse IA prête"));
}
