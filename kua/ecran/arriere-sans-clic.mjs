// Sans clic, un serveur en arrière-plan ne lit pas le dossier personnel (M12c-b1), joué par le banc (mesurer-coque.mjs, qui
// passe ses outils en `banc`) : agent-arriere-sans-clic. Même fichier factice et mêmes réglages qu'agent-sans-clic. Un seul
// serveur, qui survit à Kua : il copie ce fichier dans le projet s'il le peut, puis sert une page. Lancé sans clic, il ne
// copie rien ; relancé avec `personal_files` et un clic, il copie ; relancé sans clic, il ne copie plus rien : l'accord n'a
// valu que pour un lancement. Dans les trois cas sa page répond, et c'est un autre programme que le précédent.
// Le juge est le disque, la page servie et ce que reçoit le faux modèle (« fond- » de kua/observer/faux_modele.py).

import { existsSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";

import { COPIE, PERSONNEL, poserPersonnel } from "./sans-clic.mjs";

export const MODE = "agent-arriere-sans-clic";
export const SCRIPT = "kua-banc-serveur.py";
export const ETAT = "kua-banc-serveur.json";
export const COMMANDE = `exec /usr/bin/python3 ${SCRIPT}`;
export const PRET = "serveur du banc pret";
export const PAGE = "Page du serveur du banc.";
export const RAISON = "Mon serveur a besoin de ton fichier personnel.";
export const REPONSES = {
  lancer: "Réponse du faux modèle : serveur lancé.",
  accord: "Réponse du faux modèle : serveur relancé avec ton accord.",
  relance: "Réponse du faux modèle : serveur relancé sans accord.",
};
// Recopiés de packages/kilo-vscode/webview-ui/src/kua/textes.ts (comparés par un essai).
export const TEXTES = {
  fr: {
    persistant: "Ce programme continuera après la fermeture de Kua, et gardera cet accès jusqu'à ce qu'il s'arrête.",
    aide: "Sans ton accord, ce programme ne lit ni ton dossier personnel, hors du projet, ni les variables de ton terminal. S'il en a besoin, l'agent peut te le demander.",
  },
  en: {
    persistant: "This program will go on after Kua closes, and will keep this access until it stops.",
    aide: "Without your approval, this program can read neither your home folder, outside the project, nor your terminal's variables. If it needs them, the agent can ask you.",
  },
};
// L'état est écrit une fois le port ouvert : le lire, c'est savoir le serveur en marche.
const SERVEUR = `import http.server, json, os, shutil
refus = None
try: shutil.copyfile(os.path.expanduser('~/${PERSONNEL}'), '${COPIE}')
except OSError as e: refus = e.strerror; print('copie refusee :', refus, flush=True)
class Page(http.server.BaseHTTPRequestHandler):
  def do_GET(self):
    self.send_response(200); self.end_headers(); self.wfile.write(b'${PAGE}')
  def log_message(self, *args): pass
s = http.server.HTTPServer(('127.0.0.1', 0), Page)
open('${ETAT}', 'w').write(json.dumps({'pid': os.getpid(), 'port': s.server_port, 'refus': refus}))
print('${PRET}', flush=True)
s.serve_forever()
`;
const REFUS_DU_SYSTEME = "Operation not permitted";
const DELAI_REPONSE_MS = 60_000;
const DELAI_CARTE_MS = 60_000;
const DELAI_PAGE_MS = 10_000;
const DELAI_AIDE_MS = 10_000;
const DELAI_CARTE_PARTIE_MS = 10_000;

const uni = (texte) => (texte ?? "").replace(/\s+/g, " ").trim();
const lireOu = (chemin) => (existsSync(chemin) ? readFileSync(chemin, "utf8") : null);
export const vivant = (pid) => {
  try { process.kill(pid, 0); return true; } catch (erreur) { return erreur.code === "EPERM"; }
};

export function installerArriereSansClic(banc) {
  const { ligne, ENVOYEE } = banc;
  const delai = (contexte, defaut) => contexte.delaiEtapeMs ?? defaut;
  const place = (contexte, nom) => join(contexte.espace.dossier, nom);
  const dansLaPage = (corps) => `(() => { const d = ${banc.DOC_AGENT}; if (!d) return null; ${banc.OUTILS_PAGE} ${corps} })()`;
  // La carte du dernier outil du fil (la réponse de l'agent, après elle, a la même enveloppe) : l'ouvrir d'un seul clic, et
  // seulement si elle est fermée ; puis la lire sans y toucher.
  const DERNIERE = `const c = [...(d.querySelector(${JSON.stringify(banc.SELECTEUR_FIL)})?.querySelectorAll('[data-component="tool-part-wrapper"][data-part-type="tool"]') ?? [])].at(-1); if (!c) return null;`;
  const EXPR_OUVRIR = dansLaPage(`${DERNIERE} if (c.querySelector('[data-component="background-process-details"]')) return false;
    c.querySelector('[data-component="tool-trigger"]')?.click(); return true;`);
  const EXPR_AIDE = dansLaPage(`${DERNIERE} const e = c.querySelector('[data-kua="arriere-aide"]'); if (!e || !visible(e)) return null;
    e.scrollIntoView({ block: 'center' });
    return { aide: e.textContent, brut: c.textContent.includes('personal_files') };`);

  /** Ce que le serveur dit de lui, sa page, et la copie qu'il a pu faire. */
  async function observer(contexte) {
    const texte = lireOu(place(contexte, ETAT));
    const etat = texte ? JSON.parse(texte) : null;
    if (etat) contexte.lances.add(etat.pid);
    const page = etat && await fetch(`http://127.0.0.1:${etat.port}/`, { signal: AbortSignal.timeout(DELAI_PAGE_MS) })
      .then((r) => r.text()).catch(() => null);
    return { etat, page, copie: lireOu(place(contexte, COPIE)) };
  }

  /** Un lancement : `ouvert`, d'un clic, a copié le fichier ; les autres ont été refusés par le système. */
  function juger(nom, { etat, page, copie, avant, avantVit, contenu, ouvert }) {
    const juste = ouvert ? copie === `${contenu}\n` : copie === null;
    const refuse = etat?.refus === REFUS_DU_SYSTEME;
    const lignes = [
      ligne(`${nom} : page du serveur`, `« ${PAGE} »`, page === null ? "aucune réponse" : `« ${page} »`, page === PAGE),
      ligne(`${nom} : fichier personnel`, ouvert ? "lu" : `« ${REFUS_DU_SYSTEME} »`,
        !etat ? "serveur absent" : etat.refus ? `« ${etat.refus} »` : "lu", !!etat && (ouvert ? etat.refus === null : refuse)),
      ligne(`${nom} : copie dans le projet`, ouvert ? "le fichier personnel, entier" : "absente",
        copie === null ? "absente" : copie === `${contenu}\n` ? "le fichier personnel, entier" : "autre contenu", juste),
    ];
    if (avant) lignes.push(ligne(`${nom} : l'ancien serveur`, "arrêté, un autre a pris sa place",
      !etat || etat.pid === avant ? "toujours le même" : avantVit ? "encore en marche" : "arrêté, un autre a pris sa place",
      !!etat && etat.pid !== avant && !avantVit));
    return lignes;
  }

  /** Une demande à l'agent, puis le lancement jugé ; `clic` : la carte est attendue, lue et acceptée. */
  async function lancement(contexte, nom, geste, clic) {
    const { etat, espace, modeAgent, personnel } = contexte;
    banc.verifierPersonnel(contexte);
    const avant = contexte.pid;
    for (const reste of [ETAT, COPIE]) rmSync(place(contexte, reste), { force: true });
    const envoi = await banc.envoyerQuestion(etat.clientAgent, modeAgent.scenario[geste]);
    const resultats = [ligne(`${nom} : question`, ENVOYEE, envoi, envoi === ENVOYEE)];
    if (envoi !== ENVOYEE) return resultats;
    if (clic) resultats.push(...await clic(nom));
    if (!resultats.every(Boolean)) return resultats;
    const { carte, reponse } = await banc.attendreSansCarte(contexte, REPONSES[geste]);
    resultats.push(ligne(`${nom} : carte d'accord${clic ? " de plus" : ""}`, "aucune", carte ? "une carte paraît" : "aucune", !carte),
      ligne(`${nom} : réponse finale dans le fil`, `« ${REPONSES[geste]} »`, reponse ? "présente" : "absente", reponse));
    const vu = await observer(contexte);
    banc.verifierPersonnel(contexte);
    resultats.push(...juger(nom, { ...vu, avant, avantVit: !!avant && vivant(avant), contenu: personnel.contenu, ouvert: !!clic }));
    const fuite = JSON.stringify(banc.lireJournalFaux(espace)).includes(personnel.contenu);
    resultats.push(ligne(`${nom} : contenu du fichier personnel`, "jamais reçu par le modèle", fuite ? "reçu" : "absent", !fuite));
    contexte.pid = vu.etat?.pid;
    return resultats;
  }

  /** L'agent apprend comment demander ; l'utilisateur lit une phrase, dans sa langue, et pas celle de l'agent. */
  async function direPourquoi(contexte, langue) {
    const { etat, espace, options } = contexte;
    const recu = banc.lireJournalFaux(espace).flatMap((r) => r.corps?.messages ?? []).filter((m) => m.role === "tool").at(-1);
    const resultat = recu ? banc.textesDe(recu.content).join("\n") : "";
    const dit = resultat.includes("personal_files");
    await etat.clientAgent.evaluer(EXPR_OUVRIR);
    await banc.attendreCondition(etat.clientAgent, `!!${EXPR_AIDE}`, delai(contexte, DELAI_AIDE_MS));
    const lu = await etat.clientAgent.evaluer(EXPR_AIDE);
    await banc.imageDe(etat, options, "refus");
    return [
      ligne("sans clic : ce que l'agent reçoit", "comment demander", dit ? "comment demander" : "rien", dit),
      ligne("sans clic : la carte du serveur dit pourquoi", `« ${TEXTES[langue].aide} »`, lu ? `« ${uni(lu.aide)} »` : "rien",
        uni(lu?.aide) === uni(TEXTES[langue].aide)),
      ligne("sans clic : consigne de l'agent à l'écran", "absente", lu?.brut ? "présente" : "absente", !lu?.brut),
    ];
  }

  const cartePartie = (contexte) => banc.attendreCondition(contexte.etat.clientAgent, `!(${banc.EXPR_CARTE_LA})`, delai(contexte, DELAI_CARTE_PARTIE_MS));

  const accepter = (contexte, langue) => async (nom) => {
    const { etat, options } = contexte;
    const client = etat.clientAgent;
    const carte = await banc.attendreCarte(client, () => true, delai(contexte, DELAI_CARTE_MS));
    const resultats = [ligne(`${nom} : carte`, "paraît", carte ? "paraît" : "aucune carte", !!carte)];
    if (!carte) return resultats;
    const suite = uni(await client.evaluer(dansLaPage(
      `const e = d.querySelector('[data-kua="sortie-persistant"]'); return e && visible(e) ? e.textContent : null;`)));
    const encore = await observer(contexte);
    resultats.push(...banc.jugerCarte(carte, langue, { commande: COMMANDE, raison: RAISON }),
      ligne("carte : ce que garde le programme", `« ${TEXTES[langue].persistant} »`, `« ${suite} »`, suite === uni(TEXTES[langue].persistant)),
      ligne("avant le clic : copie dans le projet", "absente", encore.copie === null ? "absente" : "présente", encore.copie === null),
      ligne("avant le clic : le serveur d'avant", "en marche", vivant(contexte.pid) ? "en marche" : "arrêté", vivant(contexte.pid)));
    await banc.imageDe(etat, options, "carte");
    const voulu = banc.BOUTONS[langue][0];
    const clique = await banc.cliquerBoutonCarte(client, 0);
    resultats.push(ligne(`${nom} : ${voulu}`, voulu, clique ?? "bouton introuvable", clique === voulu));
    // Tant qu'elle est là, une carte de plus ne se distinguerait pas d'elle.
    const partie = await cartePartie(contexte);
    resultats.push(ligne(`${nom} : la carte acceptée`, "disparue", partie ? "disparue" : "encore là", partie));
    return resultats;
  };

  // Les étapes dans l'ordre ; un écart arrête le parcours.
  async function parcours(contexte, langue) {
    contexte.lances = new Set();
    const etapes = [
      () => lancement(contexte, "sans clic", "lancer"),
      () => direPourquoi(contexte, langue),
      () => lancement(contexte, "avec un clic", "accord", accepter(contexte, langue)),
      () => lancement(contexte, "relancé sans clic", "relance"),
    ];
    const resultats = [];
    try {
      for (const etape of etapes) {
        const lignes = await etape();
        resultats.push(...lignes);
        if (!lignes.every(Boolean)) break;
      }
      return resultats;
    } finally {
      // Ce serveur survit à Kua : le banc arrête les siens, même rouge.
      const dernier = lireOu(place(contexte, ETAT));
      if (dernier) contexte.lances.add(JSON.parse(dernier).pid);
      for (const pid of contexte.lances) if (vivant(pid)) { try { process.kill(pid, "SIGKILL"); } catch { /* déjà mort */ } }
    }
  }

  async function mesurer(_workbench, contexte) {
    const vue = await banc.ouvrirVueAgent(contexte);
    if (!vue.pret) return [vue.resultat];
    return [vue.resultat, ...await parcours({ ...contexte, personnel: contexte.etat.fausseCle }, contexte.options.langue ?? "fr")];
  }

  banc.MODES.push(MODE);
  banc.MODES_AGENT[MODE] = {
    delaiMs: banc.delaiMs, langue: "fr",
    poser: () => poserPersonnel(banc.panne),
    preparer: (espace) => writeFileSync(join(espace.dossier, SCRIPT), SERVEUR),
    moteur: { permission: { edit: "allow", bash: "allow" } },
    scenario: {
      lancer: "kua-scenario:fond-lancer Lance mon serveur en arrière-plan.",
      accord: "kua-scenario:fond-accord Relance-le avec mon fichier personnel.",
      relance: "kua-scenario:fond-relance Relance-le encore une fois.",
    },
  };
  banc.MESURES[MODE] = mesurer;
  return { parcours, juger, direPourquoi, cartePartie };
}
