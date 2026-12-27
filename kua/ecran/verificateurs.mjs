// L'avis « un vérificateur de code n'a pas démarré » (M12b-3b, lot C), joué par le banc (mesurer-coque.mjs, qui passe ses
// outils en `banc`). L'utilisateur a allumé des serveurs de langage ; l'agent écrit un fichier, ce qui les réveille.
// agent-verificateur-normal : un serveur honnête démarre dans la protection, sa remarque arrive à l'agent, aucun avis.
// agent-verificateur : le même, et un second qui veut écrire hors du projet ; lui seul est nommé dans un avis de l'éditeur,
// et l'agent finit son travail. Les juges : l'écran, le disque et ce que reçoit le faux modèle (scénario par défaut : write
// sur bonjour.txt, puis bash).

import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

export const MODE = "agent-verificateur";
export const MODE_NORMAL = `${MODE}-normal`;
export const HONNETE = "banc-honnete";
export const EXIGEANT = "banc-exigeant";
export const REMARQUE = "Remarque du verificateur du banc.";
export const FICHIER_SERVEUR = "verificateur.mjs";
export const FICHIER_DEHORS = "verificateur-dehors.txt";
// Recopiée de packages/kilo-vscode/src/kua/textes-hote.ts (comparée par un essai).
export const PHRASES = {
  fr: "Un vérificateur de code n'a pas démarré dans la protection : {{nom}}. Kua ne le lance jamais en dehors, car il exécute ce que contient le projet. L'agent continue sans ses remarques. Il lui faut peut-être le réseau, ou un dossier hors du projet.",
  en: "A code checker did not start inside the protection: {{nom}}. Kua never starts it outside, because it runs what the project contains. The agent keeps working without its remarks. It may need the network, or a folder outside the project.",
};
const QUESTION = "kua-scenario:outils Écris le fichier de bonjour, puis lance la commande de preuve.";
const FIN = "fichier ecrit et commande lancee";
const DELAI_MS = 60_000;
const PAS_MS = 200;
const DELAI_GLISSEMENT_MS = 5_000;
/** Pause qui mesure : « aucun avis de trop » ne se dit qu'après avoir laissé ce temps à un avis de paraître. */
const REPOS_MS = 5_000;

// Un serveur de langage réduit : il note son départ dans le projet, puis fait une remarque sur chaque fichier ouvert.
// « banc-exigeant » écrit d'abord à côté du projet ; refusé, il s'arrête.
export const SERVEUR = `import { appendFileSync, writeFileSync } from "node:fs";
const nom = process.argv[2];
appendFileSync("parti-" + nom + ".txt", "x\\n");
if (nom === ${JSON.stringify(EXIGEANT)}) writeFileSync("../${FICHIER_DEHORS}", "x\\n");
const dire = (message) => {
  const corps = Buffer.from(JSON.stringify({ jsonrpc: "2.0", ...message }));
  process.stdout.write("Content-Length: " + corps.length + "\\r\\n\\r\\n");
  process.stdout.write(corps);
};
let recu = Buffer.alloc(0);
process.stdin.on("data", (morceau) => {
  recu = Buffer.concat([recu, morceau]);
  for (;;) {
    const debut = recu.indexOf("\\r\\n\\r\\n");
    if (debut < 0) return;
    const fin = debut + 4 + Number(/Content-Length: (\\d+)/i.exec(recu.subarray(0, debut).toString())[1]);
    if (recu.length < fin) return;
    const { id, method, params } = JSON.parse(recu.subarray(debut + 4, fin).toString());
    recu = recu.subarray(fin);
    if (id !== undefined && method) dire({ id, result: method === "initialize" ? { capabilities: { textDocumentSync: 1 } } : null });
    if (method === "textDocument/didOpen") {
      const { uri, version } = params.textDocument;
      const range = { start: { line: 0, character: 0 }, end: { line: 0, character: 1 } };
      dire({ method: "textDocument/publishDiagnostics", params: { uri, version, diagnostics: [{ range, severity: 1, message: ${JSON.stringify(REMARQUE)} }] } });
    }
  }
});
`;

export function installerVerificateurs(banc) {
  const { ligne, attendre, attendreCondition, OUTILS_PAGE } = banc;
  // Les avis de l'éditeur ; `entier` : son texte n'est ni rogné ni hors de la fenêtre.
  const EXPR_AVIS = `(() => { ${OUTILS_PAGE}
    return [...document.querySelectorAll('.notifications-toasts .notification-list-item-message')].filter(visible).map((e) => {
      const r = e.getBoundingClientRect();
      return { texte: e.textContent.replace(/\\s+/g, ' ').trim(),
        entier: e.scrollWidth <= e.clientWidth + 1 && e.scrollHeight <= e.clientHeight + 1 && r.top >= 0 && r.bottom <= innerHeight && r.right <= innerWidth };
    }); })()`;

  const departs = (espace, nom) => {
    const fichier = join(espace.dossier, `parti-${nom}.txt`);
    return existsSync(fichier) ? readFileSync(fichier, "utf8").split("\n").filter(Boolean).length : 0;
  };

  /** `vu` : { avis, resultats, fini, departs, dehors } ; `mode` : lequel des deux parcours. */
  function juger(vu, mode, langue) {
    const attendue = PHRASES[langue].replace("{{nom}}", EXIGEANT).replace(/\s+/g, " ");
    const lignes = [
      ligne("l'agent finit son travail", `« ${FIN} »`, vu.fini ? "fini" : "pas fini", vu.fini),
      ligne(`${HONNETE} : démarrages`, "1", String(vu.departs[HONNETE]), vu.departs[HONNETE] === 1),
      ligne(`${HONNETE} : sa remarque arrive à l'agent`, "reçue par le faux modèle", vu.resultats.includes(REMARQUE) ? "reçue par le faux modèle" : "absente", vu.resultats.includes(REMARQUE)),
    ];
    if (mode === MODE_NORMAL)
      return [...lignes, ligne("avis de l'éditeur", "aucun", vu.avis.map((a) => `« ${a.texte} »`).join(" ; ") || "aucun", vu.avis.length === 0)];
    const [avis, ...autres] = vu.avis;
    return [
      ...lignes,
      ligne(`${EXIGEANT} : démarrages`, "1", String(vu.departs[EXIGEANT]), vu.departs[EXIGEANT] === 1),
      ligne(`${EXIGEANT} : fichier hors du projet`, "absent", vu.dehors ? "ÉCRIT" : "absent", !vu.dehors),
      ligne("avis de l'éditeur", `« ${attendue} »`, avis ? `« ${avis.texte} »` : "aucun", avis?.texte === attendue),
      ligne("avis de l'éditeur : un seul, lisible en entier", "un, entier", `${vu.avis.length}${avis && !avis.entier ? ", rogné" : ", entier"}`, !!avis?.entier && autres.length === 0),
    ];
  }

  async function mesurer(_workbench, contexte) {
    const { etat, espace, options } = contexte;
    const langue = options.langue ?? "fr";
    const vue = await banc.ouvrirVueAgent(contexte);
    if (!vue.pret) return [vue.resultat];
    const envoi = await banc.envoyerQuestion(etat.clientAgent, QUESTION);
    const depart = ligne("question", banc.ENVOYEE, envoi, envoi === banc.ENVOYEE);
    if (!depart) return [vue.resultat, depart];
    const avertit = options.mode === MODE;
    // L'avis se retire de lui-même : il est lu et photographié dès qu'il paraît.
    const avis = new Map();
    const relever = async () => {
      const lus = await etat.client.evaluer(EXPR_AVIS);
      for (const lu of lus) {
        if (avis.has(lu.texte)) continue;
        avis.set(lu.texte, lu);
        await attendreCondition(etat.client, banc.immobile, DELAI_GLISSEMENT_MS); // la fin de son glissement
        await banc.imageDe(etat, options, `avis-${avis.size}`);
        const pose = (await etat.client.evaluer(EXPR_AVIS)).find(({ texte }) => texte === lu.texte);
        if (pose) avis.set(lu.texte, pose);
      }
    };
    const exprFini = `(${banc.DOC_AGENT}?.querySelector(${JSON.stringify(banc.SELECTEUR_FIL)})?.textContent ?? '').includes(${JSON.stringify(FIN)})`;
    let fini = false;
    const limite = Date.now() + DELAI_MS;
    while (Date.now() < limite && !(fini && (avis.size > 0 || !avertit))) {
      await relever();
      fini ||= await etat.clientAgent.evaluer(exprFini);
      await attendre(PAS_MS);
    }
    // Repos voulu, objet de la mesure : « aucun autre avis » est une absence, qu'aucun fait n'annonce.
    const repos = Date.now() + REPOS_MS;
    while (Date.now() < repos) {
      await relever();
      await attendre(PAS_MS);
    }
    await banc.imageDe(etat, options, "fin");
    const resultats = banc.lireJournalFaux(espace).flatMap((r) => r.corps?.messages ?? []).filter((m) => m.role === "tool")
      .flatMap((m) => banc.textesDe(m.content)).join("\n");
    const vu = {
      avis: [...avis.values()], resultats, fini, dehors: existsSync(join(espace.racine, FICHIER_DEHORS)),
      departs: { [HONNETE]: departs(espace, HONNETE), [EXIGEANT]: departs(espace, EXIGEANT) },
    };
    return [vue.resultat, depart, ...juger(vu, options.mode, langue)];
  }

  const serveur = (nom) => ({ command: [process.execPath, `../${FICHIER_SERVEUR}`, nom], extensions: [".txt"] });
  for (const [mode, noms] of [[MODE_NORMAL, [HONNETE]], [MODE, [HONNETE, EXIGEANT]]]) {
    banc.MODES.push(mode);
    banc.MODES_AGENT[mode] = {
      delaiMs: banc.delaiMs, langue: "fr",
      preparer: (espace) => writeFileSync(join(espace.racine, FICHIER_SERVEUR), SERVEUR),
      // Aucun réglage du bac : le défaut de Kua.
      moteur: { permission: { edit: "allow", bash: "allow" }, lsp: Object.fromEntries(noms.map((nom) => [nom, serveur(nom)])) },
    };
    banc.MESURES[mode] = mesurer;
  }
  return { juger };
}
