// Gestes quotidiens, joués par le banc (mesurer-coque.mjs, qui passe ses outils en `banc`) : agent-differences,
// agent-retour. Chaque mode
// agit par l'interface, juge sur le disque et sur ce qu'a reçu le faux modèle, et a son témoin « -temoin », le même parcours
// avec la chose vérifiée cassée, qui DOIT sortir rouge. Les scénarios du faux modèle : kua/observer/faux_modele.py.

import { execFileSync } from "node:child_process";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { exprBulle, exprReponse } from "./capacites-2.mjs";

const DELAI_REPONSE_MS = 90_000;
const DELAI_FAIT_MS = 30_000; // un fait attendu après un geste : disque, liste, bandeau

// Les lignes qu'un témoin DOIT mettre en écart, toutes : sinon il sort vert, c'est-à-dire qu'il ne prouve rien.
export const LIGNES_TEMOIN = {
  "agent-differences": ["fichier refusé : son contenu d'avant est revenu sur le disque"],
  "agent-retour": ["au retour : le fichier modifié retrouve son contenu"],
};

// Les contenus posés avant le lancement, et ceux que le faux modèle écrit (faux_modele.py, mêmes textes).
export const GARDE = { nom: "garde.py", avant: "def remise(prix):\n    return prix\n", apres: "def remise(prix):\n    return prix * 0.9  # GARDE-BANC\n" };
export const REFUSE = { nom: "refuse.py", avant: "def frais(prix):\n    return prix\n", apres: "def frais(prix):\n    return prix + 5  # REFUSE-BANC\n" };

export const TOTAL = { nom: "total.py", avant: "def total(prix):\n    return prix\n", apres: "def total(prix, taux=0.2):\n    return prix * (1 + taux)  # RETOUR-BANC\n" };
export const NEUF = { nom: "neuf.py", contenu: "TAUX = 0.2  # NEUF-BANC\n" };
export const NOTES = { nom: "notes.txt", avant: "Mes notes.\n", apres: "Mes notes.\nAjout fait à la main.\n" };

const git = (dossier, ...args) => execFileSync("git", ["-C", dossier, ...args], { stdio: "ignore" });
const lire = (chemin) => (existsSync(chemin) ? readFileSync(chemin, "utf8") : null);

/** Un projet git avec ces fichiers, tous validés : les différences et le retour se lisent contre ce départ. */
export function poserProjet(espace, fichiers) {
  for (const [nom, contenu] of Object.entries(fichiers)) writeFileSync(join(espace.dossier, nom), contenu);
  git(espace.dossier, "init", "-q", "-b", "main");
  for (const [cle, valeur] of [["user.name", "Banc Kua"], ["user.email", "banc@example.invalid"], ["commit.gpgsign", "false"]]) git(espace.dossier, "config", cle, valeur);
  git(espace.dossier, "add", "-A");
  git(espace.dossier, "commit", "-q", "-m", "départ");
}

export function installerQuotidien(banc) {
  const { ligne, attendreCondition, attendreValeur, ENVOYEE, DOC_AGENT, SELECTEUR_FIL, OUTILS_PAGE } = banc;
  const rouges = new Set();
  const juge = (resultats) => (nom, attendu, obtenu, ok) => {
    if (!ok) rouges.add(nom);
    resultats.push(ligne(nom, attendu, obtenu, !!ok));
    return !!ok;
  };
  const FIL = `${DOC_AGENT}?.querySelector(${JSON.stringify(SELECTEUR_FIL)})`;

  async function ouvrir(contexte) {
    const vue = await banc.ouvrirVueAgent(contexte);
    return { pret: vue.pret, resultats: [vue.resultat] };
  }

  // La demande part par Entrée ; attend sa bulle, puis la réponse sous elle et le repos.
  async function envoyer(contexte, juger, question, marque) {
    const client = contexte.etat.clientAgent;
    const envoi = await banc.envoyerQuestion(client, question);
    if (envoi !== ENVOYEE) return juger("demande : envoi", ENVOYEE, envoi, false);
    const vue = await attendreCondition(client, exprBulle(FIL, question), DELAI_FAIT_MS)
      && await attendreCondition(client, exprReponse(FIL, question, marque), DELAI_REPONSE_MS) && await banc.auRepos(client);
    return juger("demande : réponse dans le fil, session au repos", `« ${marque} »`, vue ? "oui" : "absente", vue);
  }

  // Attend que le disque dise `vrai` ; rend le dernier état, à juger par l'appelant.
  const surDisque = async (vrai) => !!await attendreValeur(() => vrai(), DELAI_FAIT_MS);

  // --- Différences : garder un fichier, refuser l'autre ------------------------------------------------------------
  // La page des différences est une seconde page de l'agent : celle qui n'est pas la vue de la barre latérale.
  async function ouvrirDifferences({ port }) {
    const url = await attendreValeur(async () => (await (await fetch(`http://127.0.0.1:${port}/json/list`)).json())
      .find((c) => c.type === "iframe" && c.url.includes(`extensionId=${banc.ID_AGENT}`) && !c.url.includes("purpose=webviewView"))?.webSocketDebuggerUrl, DELAI_FAIT_MS);
    return url ? banc.connecter(url) : null;
  }

  const bloc = (nom) => `${DOC_AGENT}?.querySelector('[data-file-path="${nom}"]')`;
  // Les lignes ôtées et ajoutées que la page montre sous ce fichier.
  const EXPR_LIGNES = (nom) => `(() => { const b = ${bloc(nom)}; if (!b) return null;
    const racines = [...b.querySelectorAll('diffs-container')].map((c) => c.shadowRoot).filter(Boolean);
    const lignes = (type) => racines.flatMap((r) => [...r.querySelectorAll('[data-line][data-line-type="' + type + '"]')]).map((l) => l.textContent.trim());
    return { otees: lignes('change-deletion'), ajoutees: lignes('change-addition') }; })()`;
  const derniere = (contenu) => contenu.trim().split("\n").at(-1).trim();
  const montre = (lu, f) => !!lu && lu.otees.includes(derniere(f.avant)) && lu.ajoutees.includes(derniere(f.apres));

  async function mesurerDifferences(_workbench, contexte) {
    const { etat, espace, modeAgent } = contexte;
    const { pret, resultats } = await ouvrir(contexte);
    if (!pret) return resultats;
    const juger = juge(resultats);
    const client = etat.clientAgent;
    if (!await envoyer(contexte, juger, "kua-scenario:quotidien-differences Applique les remises.", "DIFF-BANC")) return resultats;
    const chemin = (f) => join(espace.dossier, f.nom);
    if (!juger("l'agent a modifié les deux fichiers sur le disque", "les deux contenus nouveaux",
      `${JSON.stringify(lire(chemin(GARDE)))} et ${JSON.stringify(lire(chemin(REFUSE)))}`,
      lire(chemin(GARDE)) === GARDE.apres && lire(chemin(REFUSE)) === REFUSE.apres)) return resultats;

    const bouton = await banc.pointer(client, `d.querySelector('.session-move-changes')`);
    if (!juger("clic sur le bouton des différences, sous le fil", "cliqué", bouton ? "cliqué" : "bouton introuvable", bouton)) return resultats;
    const page = await ouvrirDifferences(contexte);
    if (!juger("la page des différences s'ouvre", "une page", page ? "ouverte" : "aucune", page)) return resultats;
    try {
      for (const f of [GARDE, REFUSE]) {
        let lu = await attendreValeur(() => page.evaluer(EXPR_LIGNES(f.nom)).then((l) => (montre(l, f) ? l : null)), DELAI_FAIT_MS);
        lu ??= await page.evaluer(EXPR_LIGNES(f.nom));
        juger(`différences de ${f.nom} : ligne ôtée et ligne ajoutée`, `- ${derniere(f.avant)} / + ${derniere(f.apres)}`,
          lu ? `- ${lu.otees.join(" ; ") || "rien"} / + ${lu.ajoutees.join(" ; ") || "rien"}` : "fichier absent de la page", montre(lu, f));
      }
      await banc.imageDe(etat, contexte.options, "differences");

      const REFUS = `d.querySelector('[data-file-path="${REFUSE.nom}"] .am-diff-revert-btn')`;
      await banc.pointer(page, `d.querySelector('[data-file-path="${REFUSE.nom}"] [data-slot="session-review-trigger-content"]')`, { geste: "survol" });
      // Témoin : le bouton est remplacé par sa copie, qui a son allure et aucune écoute.
      if (modeAgent.temoin) await page.evaluer(`(() => { const d = ${DOC_AGENT}; const b = ${REFUS}; b?.replaceWith(b.cloneNode(true)); })()`);
      const clic = await banc.pointer(page, REFUS);
      if (!juger(`clic sur « Rétablir le fichier » de ${REFUSE.nom}`, "cliqué", clic ? "cliqué" : "bouton introuvable", clic)) return resultats;
      await surDisque(() => lire(chemin(REFUSE)) === REFUSE.avant);
      juger(LIGNES_TEMOIN["agent-differences"][0], JSON.stringify(REFUSE.avant), JSON.stringify(lire(chemin(REFUSE))), lire(chemin(REFUSE)) === REFUSE.avant);
      juger("fichier gardé : le travail de l'agent est toujours sur le disque", JSON.stringify(GARDE.apres), JSON.stringify(lire(chemin(GARDE))), lire(chemin(GARDE)) === GARDE.apres);
      const retire = await attendreCondition(page, `!${bloc(REFUSE.nom)} && !!${bloc(GARDE.nom)}`, DELAI_FAIT_MS);
      juger("la page ne montre plus que le fichier gardé", GARDE.nom, retire ? "oui" : "non", retire);
      await banc.imageDe(etat, contexte.options, "apres-refus");
    } finally {
      page.fermer();
    }
    return resultats;
  }

  // --- Revenir au point d'avant la demande --------------------------------------------------------------------------
  const BOUTON_RETOUR = `d.querySelector('.vscode-session-turn-user [data-component="icon-button"][data-icon="arrow-left"]')`;
  const BOUTON_RETABLIR = `d.querySelector('.revert-banner-actions button')`;

  async function mesurerRetour(_workbench, contexte) {
    const { etat, espace } = contexte;
    const { pret, resultats } = await ouvrir(contexte);
    if (!pret) return resultats;
    const juger = juge(resultats);
    const client = etat.clientAgent;
    if (!await envoyer(contexte, juger, "kua-scenario:quotidien-retour Ajoute la taxe.", "RETOUR-BANC")) return resultats;
    const chemin = (f) => join(espace.dossier, f.nom);
    const disque = () => JSON.stringify({ total: lire(chemin(TOTAL)), neuf: lire(chemin(NEUF)), notes: lire(chemin(NOTES)) });
    const agentFait = () => lire(chemin(TOTAL)) === TOTAL.apres && lire(chemin(NEUF)) === NEUF.contenu;
    if (!juger("l'agent a modifié un fichier et créé l'autre", "les deux sur le disque", disque(), agentFait())) return resultats;
    // L'utilisateur change lui-même un autre fichier, après la réponse.
    writeFileSync(chemin(NOTES), NOTES.apres);

    await banc.pointer(client, `d.querySelector('[data-component="user-message"]')`, { geste: "survol" });
    const clic = await banc.pointer(client, BOUTON_RETOUR);
    if (!juger("clic sur le retour, sous ma demande", "cliqué", clic ? "cliqué" : "bouton introuvable", clic)) return resultats;
    const bandeau = await attendreCondition(client, `!!${DOC_AGENT}?.querySelector('.revert-banner')`, DELAI_FAIT_MS);
    if (!juger("le bandeau du retour paraît", "visible", bandeau ? "visible" : "absent", bandeau)) return resultats;
    await surDisque(() => lire(chemin(TOTAL)) === TOTAL.avant && !existsSync(chemin(NEUF)));
    juger(LIGNES_TEMOIN["agent-retour"][0], JSON.stringify(TOTAL.avant), JSON.stringify(lire(chemin(TOTAL))), lire(chemin(TOTAL)) === TOTAL.avant);
    juger("au retour : le fichier créé par l'agent a disparu", "absent", existsSync(chemin(NEUF)) ? "encore là" : "absent", !existsSync(chemin(NEUF)));
    juger("au retour : mon fichier changé à la main n'est pas touché", JSON.stringify(NOTES.apres), JSON.stringify(lire(chemin(NOTES))), lire(chemin(NOTES)) === NOTES.apres);
    await banc.releverTextes(client, "bandeau du retour", ".revert-banner");
    await banc.imageDe(etat, contexte.options, "retour");

    const retabli = await banc.pointer(client, BOUTON_RETABLIR);
    if (!juger("clic sur « Rétablir », dans le bandeau", "cliqué", retabli ? "cliqué" : "bouton introuvable", retabli)) return resultats;
    await surDisque(agentFait);
    juger("retour annulé : le travail de l'agent est revenu sur le disque", "fichier modifié et fichier créé", disque(), agentFait());
    juger("retour annulé : mon fichier changé à la main n'est pas touché", JSON.stringify(NOTES.apres), JSON.stringify(lire(chemin(NOTES))), lire(chemin(NOTES)) === NOTES.apres);
    const parti = await attendreCondition(client, `!${DOC_AGENT}?.querySelector('.revert-banner')`, DELAI_FAIT_MS);
    juger("retour annulé : le bandeau disparaît", "disparu", parti ? "disparu" : "encore là", parti);
    await banc.imageDe(etat, contexte.options, "retabli");
    return resultats;
  }

  const SANS_ACCORD = { permission: { edit: "allow", bash: "allow" } };
  for (const temoin of [false, true]) {
    const modes = {
      "agent-differences": { mesure: mesurerDifferences, preparer: (espace) => poserProjet(espace, { [GARDE.nom]: GARDE.avant, [REFUSE.nom]: REFUSE.avant }) },
      // Témoin : les instantanés coupés par la configuration, il n'y a plus rien à remettre.
      "agent-retour": {
        mesure: mesurerRetour, preparer: (espace) => poserProjet(espace, { [TOTAL.nom]: TOTAL.avant, [NOTES.nom]: NOTES.avant }),
        moteur: temoin ? { ...SANS_ACCORD, reglages: { snapshot: false } } : SANS_ACCORD,
      },
    };
    for (const [nom, { mesure, preparer, moteur = SANS_ACCORD }] of Object.entries(modes)) {
      const mode = temoin ? `${nom}-temoin` : nom;
      banc.MODES.push(mode);
      banc.MODES_AGENT[mode] = { delaiMs: banc.delaiMs, langue: "fr", temoin, preparer, moteur };
      banc.MESURES[mode] = !temoin ? mesure : async (workbench, contexte) => {
        rouges.clear();
        const resultats = await mesure(workbench, contexte);
        const attendues = LIGNES_TEMOIN[nom];
        const prouve = attendues.every((l) => rouges.has(l));
        console.log(`témoin : ${attendues.map((l) => `« ${l} »`).join(", ")} ${prouve ? "en écart, comme voulu" : "PAS en écart : ce témoin ne prouve rien"}`);
        return prouve ? resultats : resultats.map(() => true);
      };
    }
  }
}
