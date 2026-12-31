// Gestes quotidiens, joués par le banc (mesurer-coque.mjs, qui passe ses outils en `banc`) : agent-differences,
// agent-retour, agent-joindre, agent-refuser-morceau. Chaque mode
// agit par l'interface, juge sur le disque et sur ce qu'a reçu le faux modèle, et a son témoin « -temoin », le même parcours
// avec la chose vérifiée cassée, qui DOIT sortir rouge. Les scénarios du faux modèle : kua/observer/faux_modele.py.

import { execFileSync } from "node:child_process";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { crc32, deflateSync } from "node:zlib";
import { exprBulle, exprReponse } from "./capacites-2.mjs";
import { exprAvis } from "./reglages-serveurs.mjs";

const DELAI_REPONSE_MS = 90_000;
const DELAI_FAIT_MS = 30_000; // un fait attendu après un geste : disque, liste, bandeau

// Les lignes qu'un témoin DOIT mettre en écart, toutes : sinon il sort vert, c'est-à-dire qu'il ne prouve rien.
export const LIGNES_TEMOIN = {
  "agent-differences": ["fichier refusé : son contenu d'avant est revenu sur le disque"],
  "agent-retour": ["au retour : le fichier modifié retrouve son contenu"],
  "agent-joindre": ["la demande reçue porte le contenu du fichier choisi", "la demande reçue porte l'image"],
  "agent-refuser-morceau": ["morceau refusé : son contenu d'avant est revenu sur le disque"],
};

// Les contenus posés avant le lancement, et ceux que le faux modèle écrit (faux_modele.py, mêmes textes).
export const GARDE = { nom: "garde.py", avant: "def remise(prix):\n    return prix\n", apres: "def remise(prix):\n    return prix * 0.9  # GARDE-BANC\n" };
export const REFUSE = { nom: "refuse.py", avant: "def frais(prix):\n    return prix\n", apres: "def frais(prix):\n    return prix + 5  # REFUSE-BANC\n" };

// Un fichier validé, puis changé par l'utilisateur sans le valider (A-MOI), puis par l'agent à deux endroits.
const remises = ({ un = "TAUX = 1", moi = "", deux = "    return prix" } = {}) =>
  `${un}\n\ndef remise(prix):\n    return prix * TAUX\n\ndef frais(prix):\n    return prix + TAUX${moi}\n\ndef total(prix):\n${deux}\n\n# fin\n`;
const [UN, MOI, DEUX] = ["TAUX = 2  # MORCEAU-UN", "  # A-MOI", "    return prix * 3  # MORCEAU-DEUX"];
export const REMISES = {
  nom: "remises.py", valide: remises(), avant: remises({ moi: MOI }), apres: remises({ un: UN, moi: MOI, deux: DEUX }), refuse: remises({ un: UN, moi: MOI }),
};

export const TOTAL = { nom: "total.py", avant: "def total(prix):\n    return prix\n", apres: "def total(prix, taux=0.2):\n    return prix * (1 + taux)  # RETOUR-BANC\n" };
export const NEUF = { nom: "neuf.py", contenu: "TAUX = 0.2  # NEUF-BANC\n" };
export const NOTES = { nom: "notes.txt", avant: "Mes notes.\n", apres: "Mes notes.\nAjout fait à la main.\n" };

export const JOINT = { nom: "notes-banc.txt", contenu: "Le code du coffre est CONTENU-JOINT-7f3a.\n" };

/** Un carré uni de 16 × 16 points, assez petit pour partir sans être réduit. */
export function imagePng(cote = 16, couleur = [200, 60, 60]) {
  const bloc = (type, donnees) => {
    const corps = Buffer.concat([Buffer.from(type), donnees]);
    const entier = (n) => { const b = Buffer.alloc(4); b.writeUInt32BE(n >>> 0); return b; };
    return Buffer.concat([entier(donnees.length), corps, entier(crc32(corps))]);
  };
  const entete = Buffer.alloc(13);
  entete.writeUInt32BE(cote, 0); entete.writeUInt32BE(cote, 4); entete.set([8, 2, 0, 0, 0], 8); // 8 bits, rouge vert bleu
  const rang = Buffer.from([0, ...Array.from({ length: cote }, () => couleur).flat()]);
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), bloc("IHDR", entete),
    bloc("IDAT", deflateSync(Buffer.concat(Array.from({ length: cote }, () => rang)))), bloc("IEND", Buffer.alloc(0))]);
}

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

/** La page des différences : une seconde page de l'agent, celle qui n'est pas la vue de la barre latérale. Rend son client. */
export async function pageDesDifferences(banc, port) {
  const url = await banc.attendreValeur(async () => (await (await fetch(`http://127.0.0.1:${port}/json/list`)).json())
    .find((c) => c.type === "iframe" && c.url.includes(`extensionId=${banc.ID_AGENT}`) && !c.url.includes("purpose=webviewView"))?.webSocketDebuggerUrl, DELAI_FAIT_MS);
  return url ? banc.connecter(url) : null;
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
  const ouvrirDifferences = ({ port }) => pageDesDifferences(banc, port);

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

  // --- Refuser un seul morceau de ce que la demande a fait, puis annuler -------------------------------------------
  async function mesurerMorceau(workbench, contexte) {
    const { etat, espace, modeAgent } = contexte;
    const { pret, resultats } = await ouvrir(contexte);
    if (!pret) return resultats;
    const juger = juge(resultats);
    const client = etat.clientAgent;
    if (!await envoyer(contexte, juger, "kua-scenario:quotidien-morceau Change le taux et le total.", "MORCEAU-BANC")) return resultats;
    const disque = () => lire(join(espace.dossier, REMISES.nom));
    const jugerDisque = async (nom, attendu) => {
      await surDisque(() => disque() === attendu);
      return juger(nom, JSON.stringify(attendu), JSON.stringify(disque()), disque() === attendu);
    };
    if (!await jugerDisque("l'agent a changé deux endroits, mon travail non validé est là", REMISES.apres)) return resultats;

    const ouvre = await banc.pointer(client, `d.querySelector('.vscode-session-turn-diffs-trigger')`);
    if (!juger("clic sur les changements de cette demande, dans le fil", "cliqué", ouvre ? "cliqué" : "bouton introuvable", ouvre)) return resultats;
    const page = await ouvrirDifferences(contexte);
    if (!juger("la page des changements de la demande s'ouvre", "une page", page ? "ouverte" : "aucune", page)) return resultats;
    try {
      const BOUTONS = `[...(d?.querySelectorAll('[data-file-path="${REMISES.nom}"] .kua-refuser-morceau') ?? [])]`;
      const compte = `(() => { const d = ${DOC_AGENT}; return ${BOUTONS}.length; })()`;
      const deux = await attendreCondition(page, `${compte} === 2`, DELAI_FAIT_MS);
      if (!juger("un bouton « Refuser ce morceau » sous chacun des deux morceaux", "2", String(await page.evaluer(compte)), deux)) return resultats;
      const lu = await page.evaluer(EXPR_LIGNES(REMISES.nom));
      const montrees = [...(lu?.otees ?? []), ...(lu?.ajoutees ?? [])].join(" ; ");
      juger("la page montre les deux changements de l'agent, et pas le mien", "MORCEAU-UN et MORCEAU-DEUX, sans A-MOI", montrees || "rien",
        montrees.includes("MORCEAU-UN") && montrees.includes("MORCEAU-DEUX") && !montrees.includes("A-MOI"));
      await banc.releverTextes(page, "boutons des morceaux", ".kua-refuser-morceau");
      await banc.imageDe(etat, contexte.options, "morceaux");

      // Témoin : le bouton est remplacé par sa copie, qui a son allure et aucune écoute.
      if (modeAgent.temoin) await page.evaluer(`(() => { const d = ${DOC_AGENT}; const b = ${BOUTONS}[1]; b?.replaceWith(b.cloneNode(true)); })()`);
      const clic = await banc.pointer(page, `${BOUTONS}[1]`);
      if (!juger("clic sur « Refuser ce morceau » du second", "Refuser ce morceau", clic?.texte ?? "bouton introuvable", clic?.texte === "Refuser ce morceau")) return resultats;
      // L'autre morceau de l'agent et mon travail d'avant la demande sont dans ce contenu, comparé en entier.
      if (!await jugerDisque(LIGNES_TEMOIN["agent-refuser-morceau"][0], REMISES.refuse)) return resultats;
      const reste = await attendreCondition(page, `${compte} === 1`, DELAI_FAIT_MS);
      juger("la page ne montre plus que l'autre morceau", "1", String(await page.evaluer(compte)), reste);

      const ANNULER = `[...d.querySelectorAll('.notification-list-item')].filter((n) => n.textContent.includes('${REMISES.nom}'))
        .flatMap((n) => [...n.querySelectorAll('.monaco-button')]).find((b) => b.textContent.trim() === 'Annuler')`;
      const avis = await attendreValeur(() => workbench.evaluer(exprAvis).then((l) => l.find((a) => a.texte.includes(REMISES.nom))), DELAI_FAIT_MS);
      if (!juger("un message dit ce qui est refusé, avec « Annuler »", `${REMISES.nom}, « Annuler »`, avis ? `${avis.texte} [${avis.boutons.join(", ")}]` : "aucun message",
        avis?.boutons.includes("Annuler"))) return resultats;
      await banc.imageDe(etat, contexte.options, "morceau-refuse");
      const annule = await banc.pointer(workbench, ANNULER, { dansAgent: false });
      if (!juger("clic sur « Annuler »", "cliqué", annule ? "cliqué" : "bouton introuvable", annule)) return resultats;
      await jugerDisque("annulé : le morceau est revenu, le reste n'a pas bougé", REMISES.apres);
      const revenus = await attendreCondition(page, `${compte} === 2`, DELAI_FAIT_MS);
      juger("annulé : la page montre de nouveau les deux morceaux", "2", String(await page.evaluer(compte)), revenus);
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

  // --- Joindre un fichier par « @ » et une image par glisser-déposer -------------------------------------------------
  const COMPOSEUR = `${DOC_AGENT}?.querySelector('textarea.prompt-input')`;
  const CHOIX = `[...d.querySelectorAll('.file-mention-item')].find((e) => e.querySelector('.file-mention-name')?.textContent.trim() === '${JOINT.nom}')`;
  const imprevu = (quoi) => new banc.EchecDemarrage(`pas pu vérifier : ${quoi}`);

  // Le dépôt d'un fichier du disque, joué par le navigateur lui-même (comme depuis le Finder). La page note ce qu'elle a
  // reçu : sans dépôt reçu et lisible, rien n'est jugé.
  async function deposer(client, fichier) {
    const point = await client.evaluer(`(() => { const cadre = document.getElementById('active-frame'); const t = ${COMPOSEUR}; if (!cadre || !t) return null;
      cadre.contentWindow.__kuaDepot = null;
      t.ownerDocument.addEventListener('drop', (e) => { const f = e.dataTransfer.files[0]; if (!f) return;
        f.arrayBuffer().then((o) => { cadre.contentWindow.__kuaDepot = o.byteLength; }, () => { cadre.contentWindow.__kuaDepot = -1; }); }, { capture: true, once: true });
      const o = cadre.getBoundingClientRect(); const r = t.getBoundingClientRect();
      return { x: o.left + r.left + r.width / 2, y: o.top + r.top + r.height / 2 }; })()`);
    if (!point) throw imprevu("composeur introuvable pour le dépôt");
    const data = { items: [], files: [fichier], dragOperationsMask: 1 };
    for (const type of ["dragEnter", "dragOver", "drop"]) {
      await client.envoyer("Input.dispatchDragEvent", { type, ...point, data })
        .catch((e) => { throw imprevu(`le dépôt ne se simule pas (${e.message.split("\n")[0]})`); });
    }
    const recu = await attendreValeur(() => client.evaluer(`document.getElementById('active-frame')?.contentWindow.__kuaDepot`), DELAI_FAIT_MS);
    if (!(recu > 0)) throw imprevu("le fichier déposé n'est pas arrivé lisible dans la page");
  }

  async function mesurerJoindre(_workbench, contexte) {
    const { etat, espace, modeAgent } = contexte;
    const image = join(espace.racine, "image-banc.png");
    writeFileSync(image, imagePng());
    const adresse = `data:image/png;base64,${readFileSync(image).toString("base64")}`;
    const { pret, resultats } = await ouvrir(contexte);
    if (!pret) return resultats;
    const juger = juge(resultats);
    const client = etat.clientAgent;

    await client.evaluer(`(() => { const t = ${COMPOSEUR}; t.focus(); t.select(); return true; })()`);
    // Témoin : le nom commencé n'est pas choisi dans la liste, et l'image est retirée avant l'envoi.
    for (const lettre of "@notes-banc") await client.envoyer("Input.insertText", { text: lettre });
    const propose = await attendreCondition(client, `(() => { const d = ${DOC_AGENT}; return !!(${CHOIX}); })()`, DELAI_FAIT_MS);
    if (!juger("« @ » propose le fichier dans une liste", JOINT.nom, propose ? JOINT.nom : "pas proposé", propose)) return resultats;
    await banc.imageDe(etat, contexte.options, "liste");
    if (modeAgent.temoin) await banc.toucher(client, "Escape", "Escape", 27);
    else {
      const choisi = await banc.pointer(client, CHOIX);
      const ecrit = !!choisi && await attendreCondition(client, `!!${COMPOSEUR}?.value.includes('@${JOINT.nom}')`, DELAI_FAIT_MS);
      if (!juger("le fichier choisi est écrit dans la zone de saisie", `@${JOINT.nom}`, ecrit ? `@${JOINT.nom}` : "absent", ecrit)) return resultats;
    }
    await client.envoyer("Input.insertText", { text: " kua-scenario:texte DEMANDE-JOINTE Résume." });

    await deposer(client, image);
    const EXPR_VIGNETTE = `${DOC_AGENT}?.querySelector('.image-attachment img')`;
    const vignette = await attendreCondition(client, `(${EXPR_VIGNETTE})?.src === ${JSON.stringify(adresse)}`, DELAI_FAIT_MS);
    if (!juger("l'image déposée paraît sous la zone de saisie", "sa vignette", vignette ? "la vignette" : "aucune, ou une autre image", vignette)) return resultats;
    await banc.imageDe(etat, contexte.options, "avant-envoi");
    if (modeAgent.temoin) {
      await banc.pointer(client, `d.querySelector('.image-attachment-remove')`);
      if (!await attendreCondition(client, `!(${EXPR_VIGNETTE})`, DELAI_FAIT_MS)) throw imprevu("l'image jointe ne se retire pas");
      // Le clic a pris le curseur : sans le rendre à la zone de saisie, Entrée n'enverrait rien et le témoin ne prouverait rien.
      await client.evaluer(`(() => { ${COMPOSEUR}.focus(); return true; })()`);
    }

    await banc.toucher(client, "Enter", "Enter", 13);
    const requete = await attendreValeur(() => banc.lireJournalFaux(espace).find((r) => r.outils?.length
      && JSON.stringify(r.corps).includes("DEMANDE-JOINTE")), DELAI_REPONSE_MS);
    if (!juger("la demande arrive au faux modèle", "reçue", requete ? "reçue" : "rien reçu", requete)) return resultats;
    const parties = (requete.corps.messages ?? []).filter((m) => m.role === "user" && Array.isArray(m.content)).flatMap((m) => m.content);
    const textes = (requete.corps.messages ?? []).filter((m) => m.role === "user")
      .map((m) => (Array.isArray(m.content) ? m.content.map((p) => p.text ?? "").join("\n") : String(m.content ?? ""))).join("\n");
    const images = parties.filter((p) => p.type === "image_url").map((p) => p.image_url?.url ?? "");
    juger(LIGNES_TEMOIN["agent-joindre"][0], `« ${JOINT.contenu.trim()} »`, textes.includes(JOINT.contenu.trim()) ? "présent" : "absent", textes.includes(JOINT.contenu.trim()));
    juger(LIGNES_TEMOIN["agent-joindre"][1], "l'image déposée, octet pour octet",
      images.length ? `${images.length} image(s), ${images.includes(adresse) ? "la bonne" : "une autre"}` : "aucune image", images.includes(adresse));

    await attendreCondition(client, exprReponse(FIL, "DEMANDE-JOINTE", "Réponse du banc d'essai de Kua."), DELAI_REPONSE_MS);
    await banc.auRepos(client);
    const bulle = await client.evaluer(`(() => { ${OUTILS_PAGE} const b = [...(${FIL}?.querySelectorAll('[data-component="user-message"]') ?? [])].at(-1); if (!b) return null;
      return { texte: b.textContent, images: [...b.querySelectorAll('[data-slot="user-message-attachment-image"]')].filter(visible).map((i) => i.src) }; })()`);
    juger("le fil montre le fichier nommé dans ma demande", `@${JOINT.nom}`, bulle?.texte.includes(`@${JOINT.nom}`) ? "montré" : "absent", !!bulle?.texte.includes(`@${JOINT.nom}`));
    juger("le fil montre l'image jointe", "sa vignette", `${bulle?.images.length ?? 0} image(s)`, !!bulle?.images.includes(adresse));
    await banc.imageDe(etat, contexte.options, "envoyee");
    return resultats;
  }

  const SANS_ACCORD = { permission: { edit: "allow", bash: "allow" } };
  for (const temoin of [false, true]) {
    const modes = {
      "agent-differences": { mesure: mesurerDifferences, preparer: (espace) => poserProjet(espace, { [GARDE.nom]: GARDE.avant, [REFUSE.nom]: REFUSE.avant }) },
      "agent-refuser-morceau": {
        mesure: mesurerMorceau,
        preparer: (espace) => {
          poserProjet(espace, { [REMISES.nom]: REMISES.valide });
          writeFileSync(join(espace.dossier, REMISES.nom), REMISES.avant);
        },
      },
      // Témoin : les instantanés coupés par la configuration, il n'y a plus rien à remettre.
      "agent-retour": {
        mesure: mesurerRetour, preparer: (espace) => poserProjet(espace, { [TOTAL.nom]: TOTAL.avant, [NOTES.nom]: NOTES.avant }),
        moteur: temoin ? { ...SANS_ACCORD, reglages: { snapshot: false } } : SANS_ACCORD,
      },
      "agent-joindre": { mesure: mesurerJoindre, preparer: (espace) => writeFileSync(join(espace.dossier, JOINT.nom), JOINT.contenu) },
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
