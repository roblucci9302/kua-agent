// Le moteur de Kua lancé à la main pendant la séance observée (seance.mjs) : l'exécutable de l'application, par son chemin
// complet, hors d'elle, sans aucune coupure dans son environnement, face au faux modèle de la séance. Il doit répondre ;
// ce qu'il joint est l'affaire de la capture. On attend sa fin, un fait ; la borne ne sert qu'à dire qu'il n'a pas fini.
import { spawn } from "node:child_process";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const { publisher, name } = JSON.parse(readFileSync(new URL("../identite.json", import.meta.url), "utf8"));
const MOTEUR = ["Contents", "Resources", "app", "extensions", `${publisher}.${name}`, "bin", "kua"];
const MODELE = "banc/banc-modele";
const DEMANDE = "kua-scenario:texte Bonjour, lancé à la main.";
/** TEXTE_SCENARIO de faux_modele.py. */
export const REPONSE = "Réponse du banc d'essai de Kua.";
const BORNE_MS = 180_000;
const CHEMINS_DU_SYSTEME = "/usr/bin:/bin:/usr/sbin:/sbin";

/**
 * L'environnement en entier (comme `env -i`) : rien de la machine n'y entre. KILO_TEST_HOME n'est pas une coupure : c'est
 * la marque de la séance (MARQUE d'echantillonneur.py), par laquelle un programme détaché du moteur reste à Kua.
 */
export const environnement = (dossier) => ({
  HOME: join(dossier, "home"),
  PATH: CHEMINS_DU_SYSTEME,
  KILO_TEST_HOME: join(dossier, "home"),
  XDG_CONFIG_HOME: join(dossier, "config"),
  XDG_DATA_HOME: join(dossier, "data"),
  XDG_CACHE_HOME: join(dossier, "cache"),
  XDG_STATE_HOME: join(dossier, "state"),
});

/** Les réglages de l'utilisateur : le faux modèle en fournisseur à lui, par un SDK livré avec Kua. */
export const reglages = (port) => ({
  provider: {
    banc: {
      npm: "@ai-sdk/openai-compatible",
      name: "Banc",
      options: { baseURL: `http://127.0.0.1:${port}/v1`, apiKey: "cle-factice-du-banc" },
      models: { "banc-modele": { name: "Banc", tool_call: true } },
    },
  },
});

/** Lance `kua run` dans `dossier` (jetable, sous celui de la séance) et attend sa fin. */
export async function lancerALaMain({ app, dossier, port, borneMs = BORNE_MS }) {
  const env = environnement(dossier);
  const projet = join(dossier, "projet");
  for (const chemin of [projet, env.HOME, join(env.XDG_CONFIG_HOME, "kua")]) mkdirSync(chemin, { recursive: true });
  writeFileSync(join(env.XDG_CONFIG_HOME, "kua", "kilo.jsonc"), JSON.stringify(reglages(port), null, 2));
  const processus = spawn(join(app, ...MOTEUR), ["run", "--model", MODELE, DEMANDE], { cwd: projet, env, stdio: ["ignore", "pipe", "pipe"] });
  const rendu = { pid: processus.pid ?? null, code: null, sortie: "", erreurs: "", fini: true };
  processus.stdout.setEncoding("utf8").on("data", (texte) => { rendu.sortie += texte; });
  processus.stderr.setEncoding("utf8").on("data", (texte) => { rendu.erreurs += texte; });
  const borne = setTimeout(() => {
    rendu.fini = false;
    processus.kill("SIGKILL");
    // Un programme qu'il aurait laissé tiendrait encore sa sortie ouverte : « close » ne viendrait jamais.
    for (const flux of [processus.stdout, processus.stderr]) flux.destroy();
  }, borneMs);
  rendu.code = await new Promise((fin) => {
    processus.once("error", (erreur) => { rendu.erreurs += erreur.message; fin(null); });
    processus.once("close", (code) => fin(code)); // sa fin, et toute sa sortie lue
  });
  clearTimeout(borne);
  return rendu;
}

/** `recues` : demandes de ce moteur au faux modèle ; `releve` : son pid est parmi les programmes de Kua. */
export function jugerALaMain(rendu, { recues, releve }) {
  const manques = [
    !rendu.fini && "il n'a pas fini dans le temps imparti",
    rendu.fini && rendu.code !== 0 && `code de sortie : ${rendu.code ?? "aucun"}`,
    !rendu.sortie.includes(REPONSE) && "la réponse n'est pas affichée",
    recues < 1 && "le faux modèle n'a rien reçu",
    // Non relevé, ce qu'il joint ne serait pas compté comme venant de Kua : un vert ne prouverait rien.
    !releve && "il n'a pas été relevé parmi les programmes de Kua",
  ].filter(Boolean);
  return { ok: manques.length === 0, detail: manques.join(" ; ") || `répond, ${recues} demande(s) au faux modèle` };
}
