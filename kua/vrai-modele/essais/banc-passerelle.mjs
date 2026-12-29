// La passerelle du banc, lancée comme en séance devant un faux fournisseur sur cette machine : partagé par les essais.
import { spawn } from "node:child_process";
import { randomBytes } from "node:crypto";
import { mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import { creerFaux } from "../faux-anthropic.mjs";

export const PROGRAMME = join(dirname(fileURLToPath(import.meta.url)), "..", "passerelle.mjs");
export const CLE = `essai-${randomBytes(30).toString("base64url")}`;
export const LOCAL = "http://127.0.0.1:1";
export const REGLAGES = { KUA_BANC_MODELE: "faux", KUA_PASSERELLE_PORT: "0", KUA_ADRESSE_PUBLIQUE: LOCAL, KUA_SECRET_ADMIN: "s".repeat(40), KUA_SERVICE_COMPTES: "faux", KUA_PLAFOND_JOUR_DOLLARS: "0.5", KUA_PLAFOND_COMPTE_DOLLARS: "0.5" };
export const plafonner = (dollars) => ({ KUA_PLAFOND_JOUR_DOLLARS: String(dollars), KUA_PLAFOND_COMPTE_DOLLARS: String(dollars) });

export async function avecPasserelle(jouer, reglages = REGLAGES, { amont = creerFaux, variable = "KUA_AMONT_ANTHROPIC", cle = CLE } = {}) {
  const racine = mkdtempSync(join(tmpdir(), "kua-vrai-"));
  const echanges = join(racine, "echanges");
  mkdirSync(echanges);
  const faux = amont();
  await new Promise((fin) => faux.listen(0, "127.0.0.1", fin));
  // Le lien d'une invitation porte l'adresse du serveur : son port est donc choisi avant lui.
  const port = await new Promise((fin) => { const s = creerFaux(); s.listen(0, "127.0.0.1", () => { const p = s.address().port; s.close(() => fin(p)); }); });
  const adresse = `http://127.0.0.1:${port}`;
  const env = { PATH: process.env.PATH, ...reglages, KUA_PASSERELLE_PORT: String(port), ...(reglages.KUA_SECRET_ADMIN ? { KUA_ADRESSE_PUBLIQUE: adresse } : {}), [variable]: `http://127.0.0.1:${faux.address().port}` };
  const processus = spawn(process.execPath, ["--disable-sigusr1", PROGRAMME, echanges], { env, stdio: ["pipe", "pipe", "pipe"] });
  let journal = "";
  const pret = new Promise((fin, echec) => {
    for (const flux of [processus.stdout, processus.stderr]) flux.setEncoding("utf8").on("data", (bloc) => { journal += bloc; if (/^passerelle sur /m.test(journal)) fin(); });
    // « close » : ce qu'elle a écrit est alors lu en entier.
    processus.on("close", (code) => echec(new Error(`arrêtée (${code}) : ${journal}`)));
  });
  pret.catch(() => {});
  processus.stdin.end(cle);
  const sortie = new Promise((fin) => { processus.on("exit", fin); });
  try {
    await pret;
    await jouer({ adresse, racine, echanges, processus, sortie, lire: () => journal });
  } finally {
    processus.kill("SIGKILL");
    faux.closeAllConnections();
    faux.close();
    rmSync(racine, { recursive: true, force: true });
  }
}

/** Le coût est noté juste après le dernier octet rendu : attendre ces lignes. Elles manquent toujours à la limite : l'essai les compte. */
export async function attendreFins(lire, nombre) {
  const limite = Date.now() + 10_000;
  for (;;) {
    const fins = lire().split("\n").slice(0, -1).filter((l) => l.startsWith("{")).map((l) => JSON.parse(l)).filter((l) => l.evenement === "fin" && l.modele);
    if (fins.length >= nombre || Date.now() > limite) return fins;
    await new Promise((fin) => setTimeout(fin, 20));
  }
}
