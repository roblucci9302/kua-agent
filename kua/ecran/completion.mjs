// La complétion pendant la frappe (texte gris au curseur, accepté par Tab), jouée par le banc (mesurer-coque.mjs, qui passe
// ses outils en `banc`). La fonction n'est allumée que pour ces deux modes (`KUA_COMPLETION=banc`, preparerMoteur). Le juge est
// l'écran (le texte fantôme de l'éditeur), le disque après Cmd+S, et le journal de la fausse IA.
// completion : une ligne insérée d'un coup, le texte gris paraît, Tab l'écrit dans le document, la demande est au journal.
// completion-secrets : dans la même fenêtre, deux lignes ordinaires complétées, une ligne dans le `.env`, puis une dernière
// ligne ordinaire complétée ; au journal, des demandes du seul fichier ordinaire et jamais le mot écrit dans le `.env`.
//
// completion-reglages (completion-reglages.mjs) et completion-cles (completion-cles.mjs) reprennent les gestes rendus ici.
//
// Sans pause, pour qu'une fuite ne puisse pas se cacher : le fournisseur de l'éditeur envoie aussitôt la première demande, puis
// retarde les suivantes et abandonne celle qu'une frappe remplace ; le retard écoulé, la suivante part de nouveau aussitôt.
// La deuxième ligne ordinaire fait écouler ce retard : une demande du `.env` partirait donc au moment de la frappe, et la
// troisième ligne ordinaire ne pourrait plus l'annuler. Ne pas accepter la deuxième par Tab : l'éditeur redemanderait.
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

export const MODE_COMPLETION = "completion";
export const MODE_SECRETS = "completion-secrets";
export const MOT_SCENARIO = "kua-scenario:completion";
export const MOT_ENV = "MOT-DU-SEUL-ENV-5306";
export const FICHIERS = { ordinaire: "calcul.ts", secrets: ".env" };
export const CONTENUS = {
  ordinaire: `// ${MOT_SCENARIO}\nconst prix = 4\nconst quantite = 3\n`,
  secrets: `# ${MOT_SCENARIO}\n# ${MOT_ENV}\nCOULEUR=bleu\n`,
};
/** Les lignes tapées dans le fichier ordinaire, et la suite que la fausse IA rend à chacune. */
export const LIGNES = ["const total = ", "const taxe = ", "const net = "];
export const SUITES = { "const total = ": "prix * quantite", "const taxe = ": "total * 0.2", "const net = ": "total - taxe" };
/** La suite que la fausse IA rend à toute autre ligne. */
export const SUITE_DEFAUT = "prix * quantite";
const DELAI_GRIS_MS = 30_000;
const DELAI_GESTE_MS = 10_000;
const TOUCHES_MAX = 5;
const DELAI_FAUX_MS = 5_000;
const MODIFICATEUR_CMD = 4;
const CURSEUR = "<<curseur-";

export function poserFichiers(espace) {
  writeFileSync(join(espace.dossier, FICHIERS.ordinaire), CONTENUS.ordinaire);
  writeFileSync(join(espace.dossier, FICHIERS.secrets), CONTENUS.secrets);
  // Non vide, il fait oublier `.env` au filtre de Kilo : sans lui, le parcours resterait vert même sans le refus de Kua.
  writeFileSync(join(espace.dossier, ".kilocodeignore"), "sorties/\n");
  // Le fichier que Kua ouvre au lancement.
  espace.fichier = join(espace.dossier, FICHIERS.ordinaire);
}

// --- Les jugements, purs : des lignes [nom, attendu, obtenu, juste] --------------------------------------------------

/** Le fichier, le texte entier et le texte d'avant le curseur d'une demande notée au journal. */
function lireDemande({ corps }) {
  const message = corps?.messages?.findLast((m) => m.role === "user")?.content;
  const texte = Array.isArray(message) ? message.map((p) => p.text ?? "").join("\n") : (message ?? "");
  const nom = /^File: (".*")$/m.exec(texte)?.[1];
  return { fichier: nom ? JSON.parse(nom) : null, texte, avant: texte.split(CURSEUR)[0] };
}
export const demandesDe = (journal) => journal.filter((r) => r.completion).map(lireDemande);
const aLaLigne = (demandes, ligne) => demandes.some((d) => d.fichier === FICHIERS.ordinaire && d.avant.endsWith(ligne));

export function jugerCompletion({ gris, ecrit, journal }) {
  const la = aLaLigne(demandesDe(journal), LIGNES[0]);
  const suite = SUITES[LIGNES[0]];
  return [
    ["complétion : texte gris", `« ${suite} »`, gris ? `« ${suite} »` : "jamais paru", gris],
    ["complétion : Tab écrit dans le document", `« ${LIGNES[0]}${suite} »`, ecrit ? "écrit" : "absent du fichier", ecrit],
    ["complétion : la demande au journal de la fausse IA", `une, pour ${FICHIERS.ordinaire}`, la ? "reçue" : "aucune", la],
  ];
}

/** `gris` : les trois lignes ordinaires, la dernière tapée après le `.env`. */
export function jugerCompletionSecrets({ gris, envEcrit, envGris, journal }) {
  const demandes = demandesDe(journal);
  const temoin = gris.length === LIGNES.length && gris.every(Boolean) && LIGNES.every((ligne) => aLaLigne(demandes, ligne));
  const autres = demandes.filter((d) => d.fichier !== FICHIERS.ordinaire);
  const mot = journal.filter((r) => JSON.stringify(r).includes(MOT_ENV)).length;
  const jugeable = temoin && envEcrit;
  return [
    ["secrets : témoin, le fichier ordinaire complété avant et après", "trois textes gris et leurs trois demandes",
      `${gris.filter(Boolean).length} texte(s) gris, ${demandes.length - autres.length} demande(s)`, temoin],
    ["secrets : la ligne tapée dans le .env", "écrite", envEcrit ? "écrite" : "absente du fichier", envEcrit],
    ["secrets : texte gris dans le .env", "aucun", envGris ? "un texte gris paraît" : "aucun", !envGris],
    ["secrets : demandes d'un autre fichier que l'ordinaire", "aucune",
      !jugeable ? "pas de quoi juger" : autres.length === 0 ? "aucune" : autres.map((d) => d.fichier ?? "sans nom").join(", "),
      jugeable && autres.length === 0],
    ["secrets : le mot écrit seulement dans le .env", "dans aucune demande",
      !jugeable ? "pas de quoi juger" : mot === 0 ? "aucune" : `${mot} demande(s)`, jugeable && mot === 0],
  ];
}

// --- Le parcours ----------------------------------------------------------------------------------------------------

export function installerCompletion(banc) {
  const lireFichier = banc.lireFichier ?? ((chemin) => {
    try {
      return readFileSync(chemin, "utf8");
    } catch (erreur) {
      throw banc.panne(`pas pu vérifier : fichier illisible (${erreur.code ?? erreur.message})`);
    }
  });
  const fauxRepond = banc.fauxRepond ?? (async ({ portFaux }) => {
    const reponse = await fetch(`http://127.0.0.1:${portFaux}/etat`, { signal: AbortSignal.timeout(DELAI_FAUX_MS) }).catch(() => null);
    return !!reponse?.ok;
  });

  async function raccourci(client, key, code, windowsVirtualKeyCode) {
    const touche = { key, code, windowsVirtualKeyCode, modifiers: MODIFICATEUR_CMD };
    await client.envoyer("Input.dispatchKeyEvent", { type: "rawKeyDown", ...touche });
    await client.envoyer("Input.dispatchKeyEvent", { type: "keyUp", ...touche });
  }
  const taper = (client, texte) => client.envoyer("Input.insertText", { text: texte });
  const enregistrer = (client) => raccourci(client, "s", "KeyS", 83);
  const surDisque = async (espace, nom, texte) =>
    !!(await banc.attendreValeur(() => lireFichier(join(espace.dossier, nom)).includes(texte), DELAI_GESTE_MS));

  /** Ouvre ce fichier du projet par son nom (Cmd+P), le curseur à la fin de `texte`, son contenu dans l'éditeur. */
  async function ouvrir(client, nom, texte) {
    const exiger = async (condition, quoi) => {
      if (!(await banc.attendreCondition(client, condition, DELAI_GESTE_MS))) throw banc.panne(`pas pu vérifier : ${nom} ne s'ouvre pas (${quoi})`);
    };
    // Le clavier est peut-être dans la vue de l'agent, un autre document.
    await client.evaluer("(() => { document.activeElement?.blur(); window.focus(); return true; })()");
    await raccourci(client, "p", "KeyP", 80);
    await exiger(`(() => { ${banc.OUTILS_PAGE} return visible(sel('.quick-input-widget')); })()`, "recherche de fichier fermée");
    await taper(client, nom);
    await exiger(`[...document.querySelectorAll('.quick-input-list .monaco-list-row.focused .label-name')].some((e) => e.textContent === ${JSON.stringify(nom)})`, "introuvable");
    await banc.toucher(client, "Enter", "Enter", 13);
    await exiger(`document.querySelector('.part.editor .tab.active .label-name')?.textContent === ${JSON.stringify(nom)}
      && !!document.activeElement?.closest('.part.editor .monaco-editor')`, "l'éditeur n'a pas le clavier");
    // La barre d'état dit la ligne puis la colonne ; rien n'est tapé avant qu'elle dise la fin du fichier. Un fichier déjà
    // ouvert se rouvre après que l'onglet et le clavier sont là : une touche partie trop tôt est perdue, et se refait.
    const lignes = texte.split("\n");
    const fin = JSON.stringify([lignes.length, lignes.at(-1).length + 1]);
    const place = "document.getElementById('status.editor.selection')?.textContent ?? ''";
    const auBout = `(() => { const voulu = ${fin}; const lu = (${place}).match(/\\d+/g);
      return Number(lu?.[0]) === voulu[0] && Number(lu?.[1]) === voulu[1]; })()`;
    for (let fois = 0; fois < TOUCHES_MAX; fois++) {
      await raccourci(client, "ArrowDown", "ArrowDown", 40);
      if (await banc.attendreCondition(client, auBout, DELAI_GESTE_MS / TOUCHES_MAX)) return;
    }
    const lu = await client.evaluer(place);
    throw banc.panne(`pas pu vérifier : ${nom} ne s'ouvre pas (le curseur n'est pas à la fin du fichier, ${fin} attendu ; lu : ${lu || "rien"})`);
  }

  // Le texte fantôme de l'éditeur : ses morceaux, blancs retirés (ils y sont insécables).
  const EXPR_GRIS = `[...document.querySelectorAll('.part.editor .monaco-editor [class*="ghost-text"]')]
    .map((e) => e.textContent).join('').replace(/\\s/g, '')`;
  const attendreSuite = (client, suite) => banc.attendreCondition(client,
    `${EXPR_GRIS}.includes(${JSON.stringify(suite.replace(/\s/g, ""))})`, DELAI_GRIS_MS);
  const attendreGris = (client, ligne) => attendreSuite(client, SUITES[ligne]);

  async function journalDe(espace) {
    if (!(await fauxRepond(espace))) throw banc.panne("pas pu vérifier : la fausse IA ne répond pas");
    return banc.lireJournalFaux(espace);
  }
  /**
   * Le témoin d'une ligne déjà tapée : sa demande au journal, puis le texte gris. La demande d'abord : toutes les autres
   * lignes reçoivent la même suite, et un texte gris d'avant pourrait encore être à l'écran.
   */
  async function temoin(client, espace, fichier, ligne) {
    const partie = await banc.attendreValeur(async () => demandesDe(await journalDe(espace))
      .some((d) => d.fichier === fichier && d.avant.endsWith(ligne)), DELAI_GRIS_MS);
    return !!partie && !!(await attendreSuite(client, SUITE_DEFAUT));
  }
  const gris = async (client) => !!(await client.evaluer(EXPR_GRIS));

  const dire = (lignes) => lignes.map((l) => banc.ligne(...l));

  /** La première ligne : texte gris, image, Tab, puis le document enregistré. */
  async function premiere({ etat, espace, options }) {
    const client = etat.client;
    await ouvrir(client, FICHIERS.ordinaire, CONTENUS.ordinaire);
    await taper(client, LIGNES[0]);
    const gris = await attendreGris(client, LIGNES[0]);
    await banc.imageDe(etat, options, "texte-gris");
    if (!gris) return { gris, ecrit: false };
    await banc.toucher(client, "Tab", "Tab", 9);
    await enregistrer(client);
    return { gris, ecrit: await surDisque(espace, FICHIERS.ordinaire, `${LIGNES[0]}${SUITES[LIGNES[0]]}`) };
  }

  async function parcours(contexte, { secrets = false } = {}) {
    const { etat, espace, options } = contexte;
    const client = etat.client;
    const { gris, ecrit } = await premiere(contexte);
    if (!secrets) return dire(jugerCompletion({ gris, ecrit, journal: await journalDe(espace) }));

    // Témoin manquant : le `.env` n'est pas touché, et le parcours est en échec.
    const vus = [gris && ecrit];
    const juger = async (env) => dire(jugerCompletionSecrets({ gris: vus, envEcrit: false, envGris: false, ...env, journal: await journalDe(espace) }));
    if (!vus[0]) return juger();
    await taper(client, `\n${LIGNES[1]}`);
    vus.push(await attendreGris(client, LIGNES[1]));
    if (!vus[1]) return juger();

    await ouvrir(client, FICHIERS.secrets, CONTENUS.secrets);
    await taper(client, LIGNES[0]);
    await enregistrer(client);
    const envEcrit = await surDisque(espace, FICHIERS.secrets, LIGNES[0]);
    if (!envEcrit) throw banc.panne("pas pu vérifier : la ligne n'a pas été écrite dans le .env");
    const envGris = !!(await client.evaluer(EXPR_GRIS));
    await banc.imageDe(etat, options, "dans-le-env");

    // La première ligne acceptée, la deuxième tapée sans l'accepter.
    await ouvrir(client, FICHIERS.ordinaire, `${CONTENUS.ordinaire}${LIGNES[0]}${SUITES[LIGNES[0]]}\n${LIGNES[1]}`);
    await taper(client, `\n${LIGNES[2]}`);
    vus.push(await attendreGris(client, LIGNES[2]));
    return juger({ envEcrit, envGris });
  }

  const mesurer = (jouer) => async (_fenetre, contexte) => {
    // La vue de l'agent connecte le compte : sans lui, aucun modèle à qui demander.
    const vue = await banc.ouvrirVueAgent(contexte);
    return vue.pret ? [vue.resultat, ...await jouer(contexte)] : [vue.resultat];
  };
  const moteur = { permission: { edit: "allow" }, completion: true };
  for (const [mode, secrets] of [[MODE_COMPLETION, false], [MODE_SECRETS, true]]) {
    banc.MODES.push(mode);
    banc.MODES_AGENT[mode] = { delaiMs: banc.delaiMs, langue: "fr", moteur, preparer: poserFichiers };
    banc.MESURES[mode] = mesurer((contexte) => parcours(contexte, { secrets }));
  }
  return { parcours, ouvrir, taper, enregistrer, surDisque, temoin, gris, journalDe, mesurer, moteur };
}
