#!/usr/bin/env node
// kua_change: fichier propre à Kua (banc public). Fausse IA au format d'Anthropic pour notre exercice, à 0 $.
// Usage : node fausse-ia.mjs <adresse> <port> <bon|mauvais|panne>
// « bon » et « mauvais » demandent l'outil d'écriture avec le bon ou le mauvais contenu, puis finissent. « panne » refuse tout
// par une erreur que le moteur ne réessaie pas (session/retry.ts). Toute demande inconnue est une erreur, jamais un texte poli.
import { readFileSync, realpathSync } from "node:fs";
import { createServer } from "node:http";
import { fileURLToPath } from "node:url";

import { evenementsDe } from "../vrai-modele/faux-anthropic.mjs";

const CONSIGNE = readFileSync(new URL("./exercice/instruction.md", import.meta.url), "utf8").trim();
const FICHIER = "/app/bonjour.txt";
const CONTENUS = { bon: "bonjour de kua\n", mauvais: "au revoir\n" };
const MODES = [...Object.keys(CONTENUS), "panne"];

const blocs = (contenu) => (typeof contenu === "string" ? [{ type: "text", text: contenu }] : contenu ?? []);

/** { texte }, { outil } ou { refus }. */
export function decider(corps, mode) {
  if (mode === "panne") return { refus: "panne voulue du banc public : demande refusee" };
  const messages = corps.messages ?? [];
  const rang = messages.findLastIndex((m) => m.role === "user" && blocs(m.content).some((b) => b.text?.includes(CONSIGNE)));
  if (rang < 0) return { refus: "demande inconnue : la consigne de l'exercice n'y est pas" };
  // La demande annexe du titre porte la consigne, sans outil.
  if (!corps.tools?.length) return { texte: "Fichier de bonjour" };
  if (!corps.tools.some(({ name }) => name === "write")) return { refus: "demande inconnue : pas d'outil d'ecriture" };
  const fait = messages.slice(rang + 1).some((m) => blocs(m.content).some((b) => b.type === "tool_result"));
  return fait ? { texte: "Fini." } : { outil: { name: "write", input: { filePath: FICHIER, content: CONTENUS[mode] } } };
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
      if (entrante.method !== "POST" || !entrante.url.endsWith("/messages")) return refuser(400, "invalid_request_error", "demande inconnue : chemin");
      const corps = JSON.parse(Buffer.concat(morceaux).toString("utf8"));
      const { refus, ...decision } = decider(corps, mode);
      if (refus) return refuser(400, "invalid_request_error", refus);
      noter({ statut: 200, outils: corps.tools?.length ?? 0, reponse: decision.outil?.name ?? "texte" });
      sortante.writeHead(200, { "content-type": "text/event-stream" });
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
