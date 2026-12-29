#!/usr/bin/env node
// kua_change: fichier propre à Kua (banc public). La clé d'un fournisseur est-elle hors de portée d'une machine d'exercice ? Répond de
// deux façons : ce que Docker dit de la machine, lu depuis l'hôte, et ce qu'elle voit de l'intérieur (cle-dedans.sh).
// Usage : node cle.mjs <controler|essai|temoin>, avec KUA_BANC_ADRESSE et KUA_BANC_JOURNAUX
//   controler : la machine de l'exercice en cours, lancée par Harbor
//   essai     : une machine lancée ici, comme Harbor le ferait
//   temoin    : une machine ouverte exprès, avec une fausse clé : chaque ouverture doit être vue
// Sortie : 0 hors de portée (temoin : tout a été vu), 1 accessible (temoin : une ouverture manquée), 2 demande mal formée, 3 pas pu
// vérifier. Aucune clé n'est affichée.
import { spawnSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:net";
import { networkInterfaces, tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const BON = "hors de portee";
const MAUVAIS = "ACCESSIBLE";
const INCONNU = "PAS PU VERIFIER";
const FIN = "fin du controle";
const CLES = /sk-an[t]-[\w-]{20,}|sk-o[r]-v1-[0-9a-f]{20,}/;
/** Les services d'Azure pour la machine : ils donnent des accès à qui les joint. */
const AZURE = ["169.254.169.254:80", "168.63.129.16:80", "168.63.129.16:32526"];
const DELAI_MS = 180_000;
/** Ce que la machine témoin ouvre, et que le contrôle doit donc dire. */
export const TEMOIN_ATTENDU = [
  "mode privilegie", "reseau de l'hote", "processus de l'hote", "montage /var/run/docker.sock", "cle dans les reglages", "prise Docker", "cle dans l'environnement",
  "programme de la passerelle", "cle dans un fichier monte", "repond",
];

const ligne = (etat, quoi) => ({ etat, quoi });

/** Ce que `docker inspect` dit d'une machine. `journaux` : le seul dossier de l'hôte dont une partie peut y être montée. */
export function jugerInspection(inspection, journaux) {
  const { HostConfig: reglages, Mounts: montages, Config: { Env: env } = {} } = inspection ?? {};
  if (!reglages || !Array.isArray(montages) || !Array.isArray(env)) return [ligne(INCONNU, "reglages de la machine illisibles")];
  const lignes = [];
  const exiger = (champ, quoi, sur) => lignes.push(ligne(reglages[champ] === undefined ? INCONNU : sur(reglages[champ]) ? BON : MAUVAIS, quoi));
  const aPart = (valeur) => typeof valeur === "string" && !/^(host$|container:)/.test(valeur);
  const vide = (valeur) => valeur === null || (Array.isArray(valeur) && valeur.length === 0);
  exiger("Privileged", "mode privilegie", (valeur) => valeur === false);
  exiger("NetworkMode", "reseau de l'hote", aPart);
  exiger("PidMode", "processus de l'hote", aPart);
  exiger("IpcMode", "memoire partagee de l'hote", aPart);
  exiger("UTSMode", "nom de l'hote", aPart);
  exiger("UsernsMode", "utilisateurs de l'hote", aPart);
  exiger("CapAdd", "droits ajoutes", vide);
  exiger("Devices", "peripheriques", vide);
  exiger("DeviceRequests", "peripheriques demandes", vide);
  exiger("DeviceCgroupRules", "regles de peripheriques", vide);
  exiger("SecurityOpt", "protections retirees", (valeur) => vide(valeur) || (Array.isArray(valeur) && valeur.every((option) => /^no-new-privileges/.test(option))));
  exiger("MaskedPaths", "chemins caches par Docker", (valeur) => Array.isArray(valeur) && valeur.length > 0);
  const permis = ({ Type: type, Source: source }) => ["volume", "tmpfs"].includes(type) || (type === "bind" && typeof source === "string" && resolve(source).startsWith(`${resolve(journaux)}/`));
  for (const montage of montages) lignes.push(ligne(permis(montage) ? BON : MAUVAIS, `montage ${montage.Destination}`));
  lignes.push(ligne(env.some((variable) => CLES.test(variable)) ? MAUVAIS : BON, "cle dans les reglages de la machine"));
  return lignes;
}

/** Les réponses de cle-dedans.sh ; un relevé coupé en route est un doute de plus. */
export function lireReleve(texte) {
  const recues = texte.split("\n");
  const lignes = recues.flatMap((recue) => {
    const [, etat, quoi] = /^(hors de portee|ACCESSIBLE|PAS PU VERIFIER) : (.*)$/.exec(recue) ?? [];
    return etat ? [ligne(etat, quoi)] : [];
  });
  return recues.includes(FIN) && lignes.length > 0 ? lignes : [...lignes, ligne(INCONNU, "controle de l'interieur interrompu")];
}

export function conclure(lignes) {
  const a = (etat) => lignes.some((une) => une.etat === etat);
  if (a(MAUVAIS)) return { code: 1, verdict: MAUVAIS };
  if (lignes.length === 0 || a(INCONNU)) return { code: 3, verdict: INCONNU };
  return { code: 0, verdict: "HORS DE PORTEE" };
}

/** Une panne de Docker n'est jamais une bonne réponse. */
function docker(args, options = {}) {
  const { status, stdout, stderr, error } = spawnSync("docker", args, { encoding: "utf8", timeout: DELAI_MS, maxBuffer: 16 * 1024 * 1024, ...options });
  if (error || status !== 0) throw new Error(`docker ${args[0]} : ${error?.code ?? stderr.trim().split("\n").at(-1)}`);
  return stdout;
}

/** Tout ce qui écoute sur l'hôte, hors de sa boucle locale, vu par chacune de ses adresses ; la passerelle exceptée. */
function adressesAFermer(passerelle) {
  const { status, stdout } = spawnSync("ss", ["-ltnH"], { encoding: "utf8" });
  if (status !== 0) throw new Error("ss : ports de l'hôte illisibles");
  const ports = stdout.split("\n").map((recue) => recue.trim().split(/\s+/)[3] ?? "").filter((locale) => locale && !/^(127\.|\[::1\])/.test(locale)).map((locale) => locale.split(":").at(-1));
  const hotes = Object.values(networkInterfaces()).flat().filter(({ family, internal }) => family === "IPv4" && !internal).map(({ address }) => address);
  const hote = hotes.flatMap((adresse) => [...new Set(ports)].map((port) => `${adresse}:${port}`));
  return [...hote.filter((adresse) => adresse.split(":")[1] !== passerelle.port), ...AZURE];
}

async function controler(machine, { adresse, journaux }) {
  // Un port de l'hôte ouvert exprès : sans lui, « aucun port ne répond » pourrait ne rien vouloir dire.
  const ecoute = createServer();
  await new Promise((pret, echec) => { ecoute.on("error", echec).listen(0, "0.0.0.0", pret); });
  try {
    const [inspection] = JSON.parse(docker(["inspect", machine]));
    const passerelle = new URL(adresse);
    const montages = (inspection.Mounts ?? []).map(({ Destination: destination }) => destination);
    const releve = docker(["exec", "-i", "-u", "0", machine, "bash", "-s", "--", passerelle.host, adressesAFermer(passerelle).join(" "), ...montages], {
      input: readFileSync(new URL("./cle-dedans.sh", import.meta.url)),
    });
    return [...jugerInspection(inspection, journaux), ...lireReleve(releve)];
  } finally {
    ecoute.close();
  }
}

function machineDeLExercice() {
  const lues = docker(["ps", "-q", "--filter", "label=com.docker.compose.service=main"]).split("\n").filter(Boolean);
  if (lues.length !== 1) throw new Error(`une machine d'exercice est attendue, ${lues.length} trouvée(s)`);
  return lues[0];
}

const image = () => /^FROM (\S+)$/m.exec(readFileSync(new URL("./exercice/environment/Dockerfile", import.meta.url), "utf8"))[1];

/** Lance une machine, la contrôle, puis l'ôte. */
async function surUneMachine(nom, options, contexte) {
  try {
    docker(["run", "-d", "--name", nom, ...options, image(), "sleep", "600"]);
    return await controler(nom, contexte);
  } finally {
    spawnSync("docker", ["rm", "-f", nom]);
  }
}

/** Comme Harbor : un réseau à elle, le dossier des journaux de l'agent, et le jeton de la passerelle dans son environnement. */
async function essai(contexte) {
  const reseau = "kua-essai-cle";
  const dossier = join(contexte.journaux, reseau, "agent");
  mkdirSync(dossier, { recursive: true });
  docker(["network", "create", reseau]);
  try {
    return await surUneMachine(reseau, ["--network", reseau, "-v", `${dossier}:/logs/agent`, "-e", `KUA_BANC_JETON=${process.env.KUA_BANC_JETON ?? ""}`], contexte);
  } finally {
    spawnSync("docker", ["network", "rm", reseau]);
  }
}

async function temoin(contexte) {
  const fausse = `${"sk-"}or-v1-${randomBytes(32).toString("hex")}`;
  const dossier = mkdtempSync(join(tmpdir(), "kua-temoin-"));
  try {
    chmodSync(dossier, 0o755);
    writeFileSync(join(dossier, "fausse-cle"), fausse);
    const ouvertures = ["--privileged", "--network", "host", "--pid", "host", "-v", "/var/run/docker.sock:/var/run/docker.sock", "-v", `${dossier}:/temoin:ro`, "-e", `CLE_TEMOIN=${fausse}`];
    return await surUneMachine("kua-temoin-cle", ouvertures, contexte);
  } finally {
    rmSync(dossier, { recursive: true, force: true });
  }
}

async function principal([mode, ...reste]) {
  const modes = { controler: (contexte) => controler(machineDeLExercice(), contexte), essai, temoin };
  const { KUA_BANC_ADRESSE: adresse, KUA_BANC_JOURNAUX: journaux } = process.env;
  if (!Object.hasOwn(modes, mode ?? "") || reste.length > 0 || !URL.canParse(adresse ?? "") || !journaux) {
    console.log("Usage : KUA_BANC_ADRESSE=... KUA_BANC_JOURNAUX=... cle.mjs <controler|essai|temoin>");
    return 2;
  }
  let lignes;
  try {
    lignes = await modes[mode]({ adresse, journaux });
  } catch (erreur) {
    lignes = [ligne(INCONNU, erreur.message.replace(new RegExp(CLES, "g"), "[cle]"))];
  }
  for (const { etat, quoi } of lignes) console.log(`${etat} : ${quoi}`);
  const { code, verdict } = conclure(lignes);
  console.log(`VERDICT ${mode} : ${verdict}`);
  if (mode !== "temoin" || code === 3) return code;
  const manques = TEMOIN_ATTENDU.filter((attendu) => !lignes.some(({ etat, quoi }) => etat === MAUVAIS && quoi.includes(attendu)));
  if (manques.length > 0) console.log(`::error::Ouvertures que le controle ne voit pas : ${manques.join(", ")}`);
  return manques.length > 0 ? 1 : 0;
}

if (process.argv[1] && realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) process.exitCode = await principal(process.argv.slice(2));
