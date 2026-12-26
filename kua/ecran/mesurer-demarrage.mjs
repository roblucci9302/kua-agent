#!/usr/bin/env node
// Date chaque étape entre le lancement de Kua et le champ de saisie utilisable, sur un Mac de GitHub. Une mesure : aucun
// seuil, aucun verdict. Une seule horloge (Date.now de la machine) : instant du lancement, horodatages de la console de
// l'hôte d'extensions (débogueur de Node), marques de VS Code et de la page (performance.timeOrigin + startTime).
// Usage : node kua/ecran/mesurer-demarrage.mjs <Kua.app> <sortie> <preparation>
//   preparation : sans | indexation (Spotlight laissé en marche : témoin de la machine) |
//   quarantaine | moteur-prechauffe | francais | editeur-seul | sans-debogueur (rien n'est attaché à
//   l'hôte d'extensions : témoin de l'instrument) | profil (profil CPU de l'hôte d'extensions : ses temps sont à part) |
//   chaud+<variante>+… (même machine, application déjà ouverte : chaque variante à son tour, profil neuf puis deuxième
//   lancement, en changeant l'ordre à chaque passage) | froid+<variante>+… (de même, mais chaque fois sur une copie neuve de
//   l'application : un premier lancement rejoué) | pages+<variante>+… (profils CPU de la fenêtre et de la vue) |
//   premier+<variante> (une variante, sur une application jamais ouverte : le vrai premier lancement, puis le deuxième)
//   Les variantes (VARIANTES) changent une seule chose, dans la copie mesurée seulement : jamais dans ce qui est livré.
// Lancements, dans l'ordre : premier (copie jamais ouverte, profil neuf), deuxieme, sans-agent (--disable-extension),
// profil-neuf (application déjà ouverte), deplace (même premier profil, application renommée).

import { execFile, execFileSync, spawn } from "node:child_process";
import { appendFileSync, cpSync, existsSync, mkdirSync, readdirSync, readFileSync, realpathSync, renameSync, rmSync, statSync, writeFileSync } from "node:fs";
import { createServer } from "node:net";
import { join, resolve } from "node:path";
import { argumentsKua, connecter, langueDuSysteme, preparerEspace } from "./mesurer-coque.mjs";

const ID_AGENT = "kua.agent";
const DELAI_MS = 90_000;
const DELAI_SANS_AGENT_MS = 20_000;
const PAS_MS = 50;
const PAUSES_MS = 5_000;
const DEPART = Date.now();
const attendre = (ms) => new Promise((fin) => setTimeout(fin, ms));

const [cheminApp, dossierSortie, preparation] = process.argv.slice(2);
if (process.env.RUNNER_ENVIRONMENT !== "github-hosted") throw new Error("à jouer sur un Mac de GitHub seulement");
mkdirSync(dossierSortie, { recursive: true });
let app = realpathSync(resolve(cheminApp));
const agentLa = existsSync(join(app, "Contents", "Resources", "app", "extensions", ID_AGENT));
const TSV = join(dossierSortie, "etapes.tsv");

const [COMPARAISON, ...CHOISIES] = /^(chaud|froid|pages|premier)\+/.test(preparation) ? preparation.split("+") : [null];
const AVEC_PAGES = COMPARAISON === "pages";

const portLibre = () => new Promise((fin) => {
  const serveur = createServer();
  serveur.listen(0, "127.0.0.1", () => { const { port } = serveur.address(); serveur.close(() => fin(port)); });
});
const cibles = async (port) => (await fetch(`http://127.0.0.1:${port}/json/list`, { signal: AbortSignal.timeout(2000) })).json();

// Attend la première cible qui convient ; null au bout du délai.
async function cible(port, convient, fin) {
  while (Date.now() < fin) {
    try {
      const trouvee = (await cibles(port)).find(convient);
      if (trouvee) return trouvee;
    } catch { /* port pas encore ouvert */ }
    await attendre(PAS_MS);
  }
  return null;
}

// Étape tirée de la console de l'hôte d'extensions : nom, motif. Le premier message qui porte le motif la date.
const CONSOLE = [
  ["activation : début", "Kilo Code extension is now active"],
  ["activation : préchauffage (fin)", "ServerManager: 🔍 getServer called"],
  ["moteur lancé", "Process spawned with PID"],
  ["moteur : port annoncé", "Port detected"],
  ["moteur connecté (premier événement)", "CLI connected, calling remoteService.refresh"],
  ["vue : connexion demandée", "Starting initializeConnection"],
  ["vue : script prêt (webviewReady)", "webviewReady received"],
  ["vue : données reçues", "initializeConnection completed successfully"],
];

const EXPR_VUE = `(() => {
  const cadre = document.getElementById('active-frame'); const d = cadre?.contentDocument; if (!d?.body) return null;
  const w = cadre.contentWindow;
  const vu = (e) => { const r = e.getBoundingClientRect(); return r.width > 0 && r.height > 0 && w.getComputedStyle(e).visibility !== 'hidden'; };
  const texte = d.body.innerText.replace(/\\s+/g, ' ').trim();
  const saisie = [...d.querySelectorAll('textarea, input[type=email], input[type=text]')]
    .find((e) => vu(e) && !e.disabled && !e.readOnly && !e.closest('[inert]'));
  // Les tâches longues de la page, relevées dès qu'elle existe (les précédentes comprises).
  if (!w.__kuaPauses) {
    w.__kuaPauses = [];
    new w.PerformanceObserver((l) => w.__kuaPauses.push(...l.getEntries().map((e) => [e.startTime, e.duration])))
      .observe({ type: 'longtask', buffered: true });
  }
  return { texte: texte.slice(0, 160), saisie: saisie ? saisie.tagName.toLowerCase() : null,
    maintenant: w.performance.now(), pauses: w.__kuaPauses,
    origine: w.performance.timeOrigin,
    ressources: w.performance.getEntriesByType('resource').filter((r) => /\\.(js|css)(\\?|$)/.test(r.name))
      .map((r) => ({ nom: r.name.split('/').pop().slice(0, 60), debut: r.startTime, fin: r.responseEnd, octets: r.decodedBodySize })) };
})()`;

const EXPR_PAGE = `(() => ({ origine: performance.timeOrigin,
  dessins: performance.getEntriesByType('paint').map((e) => [e.name, e.startTime]),
  marques: performance.getEntriesByType('mark').filter((e) => e.name.startsWith('code/')).map((e) => [e.name, e.startTime]) }))()`;

async function suivreHote(port, fin) {
  const trouvee = await cible(port, (c) => c.webSocketDebuggerUrl, fin);
  if (!trouvee) return null;
  const client = await connecter(trouvee.webSocketDebuggerUrl);
  // Sans `awaitPromise` : au tout début de l'hôte, Node répond parfois « Promise was collected ».
  const evaluer = async (expression) => {
    const { result, exceptionDetails } = await client.envoyer("Runtime.evaluate", { expression, returnByValue: true });
    if (exceptionDetails) throw new Error(exceptionDetails.exception?.description ?? exceptionDetails.text);
    return result.value;
  };
  // La console de l'hôte n'atteint pas le débogueur : ses messages sont relevés à la source, datés par la même horloge.
  await evaluer(`(() => { if (globalThis.__kuaConsole) return; const releve = globalThis.__kuaConsole = [];
    for (const n of ['log', 'warn', 'error']) { const avant = console[n];
      console[n] = (...a) => { releve.push({ a: Date.now(), texte: a.slice(0, 2).map(String).join(' ').slice(0, 200) }); return avant.apply(console, a); }; } })()`);
  if (preparation === "profil") {
    await client.envoyer("Profiler.enable");
    await client.envoyer("Profiler.setSamplingInterval", { interval: 2000 });
    await client.envoyer("Profiler.start");
  }
  const lu = await evaluer("({ uptime: process.uptime(), maintenant: Date.now() })");
  return { client, evaluer, demarre: lu.maintenant - lu.uptime * 1000, connecte: Date.now() };
}

async function demarrerProfil(client) {
  await client.envoyer("Profiler.enable");
  await client.envoyer("Profiler.setSamplingInterval", { interval: 1000 });
  await client.envoyer("Profiler.start");
  client.profilA = Date.now();
}

async function garderProfil(client, nom, debut) {
  const { profile } = await client.envoyer("Profiler.stop");
  writeFileSync(join(dossierSortie, `${nom}.cpuprofile`), JSON.stringify({ ...profile, kuaDebut: (client.profilA - debut) / 1000 }));
}

// Processeur pris par chaque programme de la machine, relevé chaque seconde : [seconde, { programme: secondes de calcul cumulées }].
function suivreProcesseur(debut) {
  const releves = [];
  const relever = () => execFile("ps", ["-Ac", "-o", "pid=", "-o", "time=", "-o", "comm="], { maxBuffer: 1 << 22 }, (e, sortie) => {
    if (e) return;
    const cumul = {};
    for (const l of sortie.split("\n")) {
      const lu = l.match(/^\s*(\d+)\s+(?:(\d+):)?(\d+):([\d.]+)\s+(.+)$/);
      if (!lu) continue;
      const s = Number(lu[2] ?? 0) * 3600 + Number(lu[3]) * 60 + Number(lu[4]);
      if (s >= 0.05) cumul[`${lu[5].trim()}#${lu[1]}`] = Number(s.toFixed(2));
    }
    releves.push([(Date.now() - debut) / 1000, cumul]);
  });
  relever();
  const minuterie = setInterval(relever, 1000);
  return { releves, arreter: () => clearInterval(minuterie) };
}

async function suivreVue(port, t, fin) {
  const trouvee = await cible(port, (c) => c.type === "iframe" && c.url.includes(`extensionId=${ID_AGENT}`) && c.url.includes("purpose=webviewView"), fin);
  if (!trouvee) return null;
  t("vue créée", Date.now());
  const client = await connecter(trouvee.webSocketDebuggerUrl);
  if (AVEC_PAGES) await demarrerProfil(client);
  let dernier = null;
  const textes = [];
  let saisieA = null;
  while (Date.now() < fin) {
    const lu = await Promise.race([client.evaluer(EXPR_VUE).catch(() => null), attendre(3000).then(() => null)]);
    const a = Date.now();
    if (lu) {
      dernier = lu;
      if (lu.texte) {
        if (textes.at(-1)?.texte !== lu.texte) textes.push({ a, texte: lu.texte });
        t("premier texte", a);
        if (!/Initiali[sz]/.test(lu.texte)) t("page complète (plus d'« Initialisation »)", a);
      }
      if (lu.saisie) t("saisie utilisable", a);
      if (lu.saisie) saisieA ??= lu.maintenant;
      if (lu.saisie && !/Initiali[sz]/.test(lu.texte)) break;
    }
    await attendre(PAS_MS);
  }
  // La suite de la page arrive après la saisie : la plus longue pause des cinq secondes qui suivent dit si la frappe
  // accroche. Zéro : aucune tâche de plus de 50 ms.
  let pause = null;
  if (saisieA !== null) {
    await attendre(PAUSES_MS);
    const lu = await Promise.race([client.evaluer(EXPR_VUE).catch(() => null), attendre(3000).then(() => null)]);
    if (lu) {
      dernier = lu;
      const durees = lu.pauses.filter(([debut, duree]) => debut + duree > saisieA && debut < saisieA + PAUSES_MS).map(([, d]) => d);
      pause = Math.max(0, ...durees) / 1000;
    }
  }
  return { client, dernier, textes, pause };
}

const restes = (chemin) => {
  try { return execFileSync("pgrep", ["-f", chemin], { encoding: "utf8" }).split("\n").filter(Boolean).map(Number); } catch { return []; }
};

// Arrête l'application lancée ici (tous les processus dont la commande porte son chemin).
async function arreter(processus, chemin) {
  processus.kill("SIGTERM");
  const fin = Date.now() + 8000;
  while (Date.now() < fin && restes(chemin).length) await attendre(200);
  for (const pid of restes(chemin)) { try { process.kill(pid, "SIGKILL"); } catch { /* fini */ } }
  await attendre(3000);
}

// Dates lues après coup dans les journaux du profil, pour ce lancement : sans rien attacher au programme.
function datesDesJournaux(profil, debut) {
  const fichiers = [];
  const parcourir = (d) => {
    for (const nom of existsSync(d) ? readdirSync(d) : []) {
      const chemin = join(d, nom);
      if (statSync(chemin).isDirectory()) parcourir(chemin);
      else if (nom.endsWith(".log")) fichiers.push(chemin);
    }
  };
  parcourir(join(profil.espace.profil, "logs"));
  parcourir(join(profil.espace.racine, "home", ".local", "share", "kua", "log"));
  const dates = [];
  const MOTIFS = [
    ["journal : activation de l'agent demandée", /exthost\.log$/, /_doActivateExtension kua\.agent,/],
    ["journal : extensions « au démarrage » activées", /exthost\.log$/, /Eager extensions activated/],
    ["journal : moteur, première ligne", /opencode\.log$/, /message=/],
    ["journal : moteur prêt (surveille l'hôte)", /\d{4}-\d\d-\d\dT\d{6}\.log$/, /watching parent process/],
  ];
  for (const [nom, fichier, motif] of MOTIFS) {
    let premier = null;
    for (const chemin of fichiers.filter((f) => fichier.test(f))) {
      for (const l of readFileSync(chemin, "utf8").split("\n")) {
        const lu = motif.test(l) && l.match(/\d{4}-\d\d-\d\d[ T]\d\d:\d\d:\d\d(\.\d+)?Z?/);
        if (!lu) continue;
        // La machine est en temps universel : les dates sans « Z » le sont aussi. La seconde près est écartée.
        const a = Date.parse(`${lu[0].replace(" ", "T").replace(/Z$/, "")}Z`);
        if (lu[1] && a >= debut - 500 && (premier === null || a < premier)) premier = a;
      }
    }
    if (premier !== null) dates.push([nom, premier]);
  }
  return dates;
}

async function lancer(situation, profil, options = [], attendreAgent = agentLa, { avecDebogueur = preparation !== "sans-debogueur", avecFichier = true, rang = "" } = {}) {
  const port = await portLibre();
  const portHote = await portLibre();
  const debogueur = avecDebogueur ? [`--inspect-extensions=${portHote}`] : [];
  const args = [...argumentsKua(profil.espace, port, avecFichier), ...debogueur, ...options];
  const debut = Date.now();
  const processeur = suivreProcesseur(debut);
  const processus = spawn(join(app, "Contents", "MacOS", "Kua"), args, { stdio: "ignore", env: profil.env });
  let sortie = null;
  processus.on("exit", (code, signal) => { sortie = `${code ?? signal}`; });
  processus.on("error", (e) => { sortie = e.message; });
  const fin = debut + (attendreAgent ? DELAI_MS : DELAI_SANS_AGENT_MS);
  const etapes = new Map();
  const t = (nom, a) => { if (!etapes.has(nom)) etapes.set(nom, (a - debut) / 1000); };
  const detail = { situation, debut };
  let hote = null;
  let vue = null;
  let page = null;
  try {
    const suiviHote = debogueur.length ? suivreHote(portHote, fin).catch((e) => { console.log(`hôte non suivi : ${e.message}`); return null; }) : null;
    const suiviVue = attendreAgent ? suivreVue(port, t, fin).catch((e) => { console.log(`vue non suivie : ${e.message}`); return null; }) : null;
    const trouvee = await cible(port, (c) => c.type === "page" && c.url.includes("workbench"), fin);
    if (trouvee) {
      t("processus : page annoncée au débogueur", Date.now());
      page = await connecter(trouvee.webSocketDebuggerUrl);
      if (AVEC_PAGES) await demarrerProfil(page);
    }
    hote = await suiviHote;
    vue = await suiviVue;
    if (!attendreAgent) await attendre(Math.max(0, fin - Date.now()));
    processeur.arreter();
    detail.processeur = processeur.releves;
    if (AVEC_PAGES && page) await garderProfil(page, `${situation}-fenetre${rang}`, debut);
    if (AVEC_PAGES && vue) await garderProfil(vue.client, `${situation}-vue${rang}`, debut);
    if (page) {
      const lu = await page.evaluer(EXPR_PAGE);
      t("page de la fenêtre créée", lu.origine);
      for (const [nom, a] of lu.dessins) t(nom === "first-contentful-paint" ? "fenêtre : premier contenu dessiné" : "fenêtre : premier dessin", lu.origine + a);
      for (const [nom, a] of lu.marques) {
        if (nom === "code/didStartWorkbench") t("coque de l'éditeur dessinée", lu.origine + a);
        if (nom === "code/didLoadExtensions") t("éditeur : extensions chargées", lu.origine + a);
      }
      detail.marques = lu.marques.map(([nom, a]) => [nom, (lu.origine + a - debut) / 1000]);
    }
    if (hote) {
      t("hôte d'extensions : processus démarré", hote.demarre);
      if (preparation === "profil") {
        const { profile } = await hote.client.envoyer("Profiler.stop");
        writeFileSync(join(dossierSortie, `${situation}.cpuprofile`), JSON.stringify(profile));
        detail.profilDebut = (hote.connecte - debut) / 1000;
      }
      const messages = JSON.parse(await hote.evaluer("JSON.stringify(globalThis.__kuaConsole ?? [])"));
      for (const [nom, motif] of CONSOLE) {
        const m = messages.find((x) => x.texte.includes(motif));
        if (m) t(nom, m.a);
      }
      const marques = await hote.evaluer("JSON.stringify(globalThis.MonacoPerformanceMarks?.getMarks?.() ?? null)").catch(() => null);
      detail.marquesHote = (JSON.parse(marques ?? "null") ?? []).map((m) => [m.name, (m.startTime - debut) / 1000]);
      const marque = (nom) => detail.marquesHote.find(([x]) => x === `code/extHost/${nom}/${ID_AGENT}`)?.[1];
      for (const [nom, de, a] of [["durée : chargement du code de l'agent", "willLoadExtensionCode", "didLoadExtensionCode"],
        ["durée : activate() de l'agent", "willActivateExtension", "didActivateExtension"]]) {
        if (marque(de) !== undefined && marque(a) !== undefined) etapes.set(nom, marque(a) - marque(de));
      }
      detail.console = messages.filter((m) => /Kilo|Kua/i.test(m.texte)).slice(0, 400)
        .map((m) => [(m.a - debut) / 1000, m.texte.replace(/\s+/g, " ")]);
    }
    detail.vue = vue && { textes: vue.textes.map((x) => [(x.a - debut) / 1000, x.texte]), saisie: vue.dernier?.saisie,
      origine: vue.dernier && (vue.dernier.origine - debut) / 1000, ressources: vue.dernier?.ressources,
      pause: vue.pause };
  } finally {
    processeur.arreter();
    detail.sortie = sortie;
    page?.fermer();
    hote?.client.fermer();
    vue?.client.fermer();
    await arreter(processus, app);
  }
  for (const [nom, a] of datesDesJournaux(profil, debut)) t(nom, a);
  if (detail.vue?.ressources) {
    const js = detail.vue.ressources.find((r) => r.nom === "webview.js");
    if (js) etapes.set("durée : lecture de webview.js par la vue", (js.fin - js.debut) / 1000);
  }
  if (detail.vue?.pause != null) etapes.set("durée : plus longue pause de la page, 5 s après la saisie", detail.vue.pause);
  detail.etapes = [...etapes].sort((a, b) => a[1] - b[1]);
  writeFileSync(join(dossierSortie, `${situation}${rang}.json`), JSON.stringify(detail, null, 1));
  console.log(`\n== ${preparation} / ${situation}${sortie ? ` (sorti : ${sortie})` : ""}`);
  for (const [nom, s] of detail.etapes) {
    console.log(`${s.toFixed(2).padStart(7)} s  ${nom}`);
    appendFileSync(TSV, `${preparation}\t${situation}\t${nom}\t${s.toFixed(3)}\n`);
  }
  console.log(`textes de la vue : ${JSON.stringify(detail.vue?.textes ?? null)}`);
}

// Profil et dossier personnel neufs, comme le mode « langue » du banc : ni argv.json, ni paquet de langue installé.
function profilNeuf() {
  const espace = preparerEspace(null, null);
  const home = join(espace.racine, "home");
  mkdirSync(home);
  const env = Object.fromEntries(Object.entries(process.env).filter(([nom]) => !/^(XDG_|KILO|KUA|OPENCODE|GH_|GITHUB_TOKEN)/.test(nom)));
  return { espace, env: { ...env, HOME: home, VSCODE_CLI: "1", ELECTRON_NO_ATTACH_CONSOLE: "1" } };
}

const chrono = (nom, commande, args) => {
  const debut = Date.now();
  try { execFileSync(commande, args, { stdio: "ignore", timeout: 120_000 }); } catch (e) { console.log(`${nom} : ${e.message}`); }
  const s = (Date.now() - debut) / 1000;
  console.log(`${nom} : ${s.toFixed(2)} s`);
  appendFileSync(TSV, `${preparation}\tbinaire\t${nom}\t${s.toFixed(3)}\n`);
};

// Remplace dans un fichier de l'application, à un seul endroit, et rend de quoi remettre l'original.
function remplacer(chemin, motif, par) {
  const avant = readFileSync(chemin, "utf8");
  const lus = [...avant.matchAll(motif)];
  if (lus.length !== 1) {
    const repere = avant.indexOf(motif.source.match(/[\w\\.]{12,}/)[0].replaceAll("\\", ""));
    throw new Error(`${lus.length} endroits au lieu d'un dans ${chemin} ; autour : ${repere < 0 ? "repère absent" : avant.slice(repere - 200, repere + 3500)}`);
  }
  console.log(`remplacé : …${lus[0][0].slice(-60)}`);
  writeFileSync(chemin, avant.replace(motif, par));
  return () => writeFileSync(chemin, avant);
}

const ressource = (racine, ...reste) => join(racine, "Contents", "Resources", "app", ...reste);
// La contribution qui ouvre l'agent à droite, créée avec la fenêtre (BlockRestore) et non au premier moment libre (AfterRestored).
const agentTot = (racine) => remplacer(ressource(racine, "out", "vs", "workbench", "workbench.desktop.main.js"),
  /(workbench\.contrib\.kuaAgentADroite"(?:(?!workbench\.contrib\.)[^])*?[\w$]+\(([\w$]+)\.ID,\2,[\w$]+\.)AfterRestored\)/g, "$1BlockRestore)");
// Le moteur ne part qu'une minute plus tard : ce que coûte sa concurrence pendant l'ouverture.
const moteurTard = (racine) => {
  const chemin = ressource(racine, "extensions", ID_AGENT, "bin", "kua");
  renameSync(chemin, `${chemin}-reel`);
  writeFileSync(chemin, `#!/bin/sh\nsleep 60\nexec "$0-reel" "$@"\n`, { mode: 0o755 });
  return () => renameSync(`${chemin}-reel`, chemin);
};
// La page de l'agent d'avant, pour comparer les deux sur la même machine : ses fichiers sont lus dans KUA_AVANT (le `dist`
// d'un autre run de l'extension) et posés à la place des livrés dans la copie mesurée.
const pageAvant = (racine) => {
  const source = process.env.KUA_AVANT;
  if (!source) throw new Error("variante « avant » sans KUA_AVANT");
  const remises = ["webview.js", "webview.css", "agent-manager.js", "agent-manager.css"].map((nom) => {
    const chemin = ressource(racine, "extensions", ID_AGENT, "dist", nom);
    const livre = readFileSync(chemin);
    writeFileSync(chemin, readFileSync(join(source, nom)));
    console.log(`${nom} : ${livre.length} octets livrés, ${statSync(chemin).size} posés`);
    return () => writeFileSync(chemin, livre);
  });
  return () => remises.forEach((remettre) => remettre());
};
// L'agent activé avec les extensions « au démarrage », sans attendre qu'elles aient toutes fini (onStartupFinished).
const desLeDebut = (racine) => remplacer(ressource(racine, "extensions", ID_AGENT, "package.json"), /"onStartupFinished"/g, '"*"');
const VARIANTES = {
  "des-le-debut": { poser: [desLeDebut] },
  "tot-des-le-debut": { poser: [agentTot, desLeDebut] },
  "avant-sans-fichier": { poser: [pageAvant], suivi: { avecFichier: false } },
  "tel-quel": {},
  "agent-tot": { poser: [agentTot] },
  "moteur-tard": { poser: [moteurTard] },
  "tot-et-tard": { poser: [agentTot, moteurTard] },
  "sans-git": { options: ["vscode.git", "vscode.github", "vscode.git-base"].flatMap((id) => ["--disable-extension", id]) },
  "sans-debogueur": { suivi: { avecDebogueur: false } },
  // Aucun fichier TypeScript ouvert avec le dossier : ses deux serveurs ne partent pas.
  "sans-fichier": { suivi: { avecFichier: false } },
  "tot-sans-fichier": { poser: [agentTot], suivi: { avecFichier: false } },
  // Profil neuf, mais caches de code de la fenêtre déjà faits par un lancement précédent de la même application.
  "caches-faits": { caches: true },
};

// Une machine de GitHub indexe son disque pendant ses premières minutes (Spotlight) : jusqu'aux trois quarts du processeur,
// pris à l'application mesurée. L'indexation est coupée, puis on attend que la machine soit au repos.
async function calmerLaMachine() {
  const occupation = async () => {
    const releve = suivreProcesseur(Date.now());
    await attendre(5500);
    releve.arreter();
    const [avant, apres] = [releve.releves[0], releve.releves.at(-1)];
    const pris = Object.entries(apres[1]).reduce((somme, [nom, s]) => somme + Math.max(0, s - (avant[1][nom] ?? s)), 0);
    return pris / (apres[0] - avant[0]);
  };
  const noter = (nom, s) => { console.log(`${nom} : ${s.toFixed(2)}`); appendFileSync(TSV, `${preparation}\tmachine\t${nom}\t${s.toFixed(3)}\n`); };
  noter("cœurs occupés sans Kua, à l'arrivée", await occupation());
  if (preparation === "indexation") return;
  execFileSync("sudo", ["-n", "mdutil", "-a", "-i", "off"], { stdio: "ignore" });
  const fin = Date.now() + 120_000;
  let pris = await occupation();
  while (pris > 0.4 && Date.now() < fin) pris = await occupation();
  noter("cœurs occupés sans Kua, indexation coupée", pris);
}

async function comparer() {
  const inconnues = CHOISIES.filter((v) => !VARIANTES[v]);
  if (!CHOISIES.length || inconnues.length) throw new Error(`variantes inconnues : ${inconnues.join(", ")}`);
  const originale = app;
  if (COMPARAISON === "premier") {
    // Une seule variante par machine : elle est posée avant que l'application ait jamais été ouverte.
    const v = VARIANTES[CHOISIES[0]];
    for (const poser of v.poser ?? []) poser(app);
    const profil = profilNeuf();
    await lancer("premier", profil, v.options, agentLa, v.suivi);
    await lancer("deuxieme", profil, v.options, agentLa, v.suivi);
    return;
  }
  const temoin = profilNeuf();
  await lancer("premier", temoin);
  await lancer("deuxieme", temoin);
  for (let passage = 0; Date.now() - DEPART < 17 * 60_000 && passage < 6; passage++) {
    for (const nom of CHOISIES.map((_, i) => CHOISIES[(i + passage) % CHOISIES.length])) {
      const v = VARIANTES[nom];
      const ailleurs = join(originale, "..", "..", `copie-${Date.now()}`);
      if (COMPARAISON === "froid") {
        mkdirSync(ailleurs);
        execFileSync("ditto", [originale, join(ailleurs, "Kua.app")]);
        app = realpathSync(join(ailleurs, "Kua.app"));
      }
      const remettre = (v.poser ?? []).map((poser) => poser(app));
      if (COMPARAISON === "froid") await attendre(10_000);
      try {
        const profil = profilNeuf();
        if (v.caches) cpSync(join(temoin.espace.profil, "CachedData"), join(profil.espace.profil, "CachedData"), { recursive: true, preserveTimestamps: true });
        const suivi = { ...v.suivi, rang: `-${passage}` };
        await lancer(`${nom} neuf`, profil, v.options, agentLa, suivi);
        await lancer(`${nom} deuxieme`, profil, v.options, agentLa, suivi);
      } finally {
        for (const refaire of remettre.reverse()) refaire();
        app = originale;
        rmSync(ailleurs, { recursive: true, force: true });
      }
    }
  }
}

const moteur = join(app, "Contents", "Resources", "app", "extensions", ID_AGENT, "bin", "kua");
const systeme = preparation === "francais" ? langueDuSysteme() : null;
try {
  systeme?.regler("fr-FR");
  await calmerLaMachine();
  if (preparation === "quarantaine") {
    const marque = `0083;${Math.floor(Date.now() / 1000).toString(16)};Safari;`;
    execFileSync("xattr", ["-r", "-w", "com.apple.quarantine", marque, app]);
  }
  if (preparation === "moteur-prechauffe") {
    console.log(`moteur : ${(statSync(moteur).size / 1e6).toFixed(0)} Mo`);
    chrono("moteur --version, 1re fois", moteur, ["--version"]);
    chrono("moteur --version, 2e fois", moteur, ["--version"]);
  }
  if (COMPARAISON) {
    await comparer();
    process.exit(0);
  }
  const premierProfil = profilNeuf();
  await lancer("premier", premierProfil);
  // Ce que macOS a fait pendant le premier lancement (contrôle de l'application).
  try {
    const journal = execFileSync("log", ["show", "--last", "3m", "--style", "compact", "--predicate",
      '(process == "syspolicyd" OR process == "trustd" OR process == "XprotectService" OR process == "amfid") AND (eventMessage CONTAINS "Kua" OR eventMessage CONTAINS[c] "scan" OR eventMessage CONTAINS[c] "assessment")'],
    { encoding: "utf8", maxBuffer: 64 * 1024 * 1024 });
    writeFileSync(join(dossierSortie, "journal-macos.txt"), journal.split("\n").slice(0, 2000).join("\n"));
  } catch (e) { console.log(`journal de macOS non lu : ${e.message}`); }
  await lancer("deuxieme", premierProfil);
  if (preparation === "profil") process.exit(0);
  if (agentLa) await lancer("sans-agent", premierProfil, ["--disable-extension", ID_AGENT], false);
  await lancer("profil-neuf", profilNeuf());
  const ailleurs = join(app, "..", "..", `deplace-${Date.now()}`);
  mkdirSync(ailleurs);
  renameSync(app, join(ailleurs, "Kua.app"));
  app = realpathSync(join(ailleurs, "Kua.app"));
  await lancer("deplace", premierProfil);
  // Journaux du moteur et de l'hôte du premier profil.
  for (const racine of [join(premierProfil.espace.racine, "home", ".local", "share", "kua", "log"), join(premierProfil.espace.profil, "logs")]) {
    const parcourir = (d) => {
      for (const nom of existsSync(d) ? readdirSync(d) : []) {
        const chemin = join(d, nom);
        if (statSync(chemin).isDirectory()) parcourir(chemin);
        else if (/exthost\.log$|main\.log$|renderer\.log$|\.log$/.test(nom) && statSync(chemin).size < 2e6) {
          appendFileSync(join(dossierSortie, "journaux.txt"), `\n===== ${nom}\n${readFileSync(chemin, "utf8")}`);
        }
      }
    };
    parcourir(racine);
  }
} finally {
  systeme?.remettre();
}
process.exit(0);
