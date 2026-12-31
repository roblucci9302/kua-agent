// « Reprendre mes réglages d'un autre éditeur », joué par le banc (mesurer-coque.mjs, qui passe ses outils en `banc`) :
// agent-reprise-reglages et agent-reprise-reglages-annuler. Le juge est le disque (les réglages de Kua), complété par
// l'écran. Sur un Mac de GitHub seulement : le banc pose un faux dossier de VS Code dans le vrai dossier personnel,
// jamais par-dessus un dossier existant, et met le système en français pour le titre de la commande. Aucune extension :
// rien ne part vers le magasin. agent-reprise-reglages-temoin : le réglage que Kua avait déjà manque au décor, la
// reprise l'écrit, et la vérification « inchangé » doit sortir rouge.

import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";

export const MODE = "agent-reprise-reglages";
export const MODE_ANNULER = `${MODE}-annuler`;
export const MODE_TEMOIN = `${MODE}-temoin`;
// Comme kua/barre-agent.ts et les textes `kua.reprise.*` de textes-hote.ts.
export const COMMANDE = "Reprendre mes réglages d'un autre éditeur";
export const SOURCE = "VS Code";
export const BOUTON_DETAIL = "Voir le détail";
export const BOUTON_ANNULER = "Annuler la reprise";
const FINI = "Reprise terminée.";
export const ANNULEE = "Tes fichiers sont comme avant la reprise. Les extensions installées restent.";
export const SECRET = "zz9Qk3Lm7Pp2Xv8Rt4";
export const EXTRAITS = "kua-banc.code-snippets";
const CLE_INTERDITE = "telemetry.telemetryLevel";
const TAILLE_DE_KUA = 2;
const COMMENTAIRES_DE_KUA = ["// Réglage de Kua posé avant la reprise.", "/* Ce commentaire doit rester. */"];
export const SOURCES = {
  "settings.json": `{
  // Faux réglages du banc d'écran.
  "editor.lineNumbers": "off",
  "editor.tabSize": 8,
  "${CLE_INTERDITE}": "all",
  "banc.marqueur": "${SECRET}",
}
`,
  "keybindings.json": `[
  // Abîmé exprès.
  { "key": "cmd+k", "command":
`,
  [join("snippets", EXTRAITS)]: `{
  "kua-banc-extrait": { "prefix": "kbe", "body": ["// extrait du banc"] },
}
`,
};
const DELAI_PALETTE_MS = 15_000;
const DELAI_REPRISE_MS = 60_000;
const DELAI_ECRAN_MS = 15_000;

export function reglagesDeKua({ avecTaille = true } = {}) {
  const taille = avecTaille ? `\n  "editor.tabSize": ${TAILLE_DE_KUA},` : "";
  return `{\n  ${COMMENTAIRES_DE_KUA[0]}${taille}\n  ${COMMENTAIRES_DE_KUA[1]}\n  "kilo-code.new.language": "fr"\n}\n`;
}

/** La valeur d'un fichier de réglages (commentaires et virgules finales permis), ou null s'il est illisible. */
export function lireReglages(texte) {
  const chaine = /("(?:[^"\\\n]|\\.)*")/.source;
  const net = String(texte ?? "")
    .replace(new RegExp(`${chaine}|//[^\\n]*|/\\*[\\s\\S]*?\\*/`, "g"), (_, garde) => garde ?? " ")
    .replace(new RegExp(`${chaine}|,(?=\\s*[}\\]])`, "g"), (_, garde) => garde ?? " ");
  try { return JSON.parse(net); } catch { return null; }
}

export function installerRepriseReglages(banc) {
  const { ligne, attendreCondition, imageDe, panne, OUTILS_PAGE } = banc;
  const lireOu = (chemin) => (existsSync(chemin) ? readFileSync(chemin, "utf8") : null);
  const delai = (contexte, defaut) => contexte.delaiEtapeMs ?? defaut;

  // Avant le lancement. `retirer` : joué par le banc à la fermeture, ne supprime que ce qui a été créé ici.
  function poser({ env = process.env, plateforme = process.platform, maison = homedir(), sources = SOURCES, installees = {} } = {}) {
    if (plateforme !== "darwin" || env.RUNNER_ENVIRONMENT !== "github-hosted") {
      throw panne("ce mode ne se joue que sur un Mac de GitHub Actions : il pose de faux réglages dans le vrai dossier personnel");
    }
    const editeur = join(maison, "Library", "Application Support", "Code");
    const utilisateur = join(editeur, "User");
    const extensions = join(maison, ".vscode", "extensions");
    if (existsSync(utilisateur)) throw panne("pas pu vérifier : un dossier de réglages de VS Code existe déjà sur cette machine, le banc n'y touche pas");
    if (existsSync(extensions) && readdirSync(extensions).some((nom) => !nom.startsWith("."))) {
      throw panne("pas pu vérifier : des extensions de VS Code existent déjà sur cette machine, la reprise les demanderait au magasin");
    }
    const cree = existsSync(editeur) ? utilisateur : editeur;
    let systeme = null;
    // Les extensions posées : on retire le premier dossier qui n'existait pas, sinon elles seules.
    const neuves = !Object.keys(installees).length ? []
      : !existsSync(join(maison, ".vscode")) ? [join(maison, ".vscode")]
        : !existsSync(extensions) ? [extensions] : Object.keys(installees).map((nom) => join(extensions, nom));
    const retirer = () => {
      for (const chemin of [cree, ...neuves]) rmSync(chemin, { recursive: true, force: true });
      try { systeme?.remettre(); } catch (erreur) { console.log(`langue du système non remise (${erreur.message.split("\n")[0]})`); }
    };
    try {
      mkdirSync(join(utilisateur, "snippets"), { recursive: true });
      for (const [nom, contenu] of Object.entries(sources)) writeFileSync(join(utilisateur, nom), contenu, { flag: "wx" });
      for (const [nom, manifeste] of Object.entries(installees)) {
        mkdirSync(join(extensions, nom), { recursive: true });
        writeFileSync(join(extensions, nom, "package.json"), JSON.stringify(manifeste), { flag: "wx" });
      }
      // Le titre de la commande suit la langue de l'éditeur, qui suit celle du système.
      systeme = banc.langueDuSysteme();
      systeme.regler("fr-FR");
    } catch (erreur) {
      retirer();
      throw panne(`pas pu vérifier : décor non posé (${erreur.message.split("\n")[0]})`);
    }
    return { utilisateur, retirer };
  }

  const preparer = (avecTaille) => (espace) => {
    mkdirSync(join(espace.profil, "User"), { recursive: true });
    writeFileSync(join(espace.profil, "User", "settings.json"), reglagesDeKua({ avecTaille }));
  };

  // --- Lectures de l'écran ---
  const EXPR_LISTE = `(() => { ${OUTILS_PAGE}
    const w = sel('.quick-input-widget'); if (!visible(w)) return null;
    const lire = (e) => e.textContent.replace(/\\s+/g, ' ').trim();
    const rangees = [...w.querySelectorAll('.quick-input-list .monaco-list-row')];
    return { rangees: rangees.map(lire), choisie: rangees.filter((r) => r.classList.contains('focused')).map(lire)[0] ?? null };
  })()`;
  const EXPR_MESSAGES = `[...document.querySelectorAll('.notifications-toasts .notification-list-item')].map((n) => ({
    texte: n.querySelector('.notification-list-item-message')?.textContent.replace(/\\s+/g, ' ').trim() ?? '',
    boutons: [...n.querySelectorAll('.notification-list-item-buttons-container .monaco-button')].map((b) => b.textContent.trim()),
  }))`;
  const EXPR_LIGNES = `[...document.querySelectorAll('.part.editor .view-line')].map((l) => l.textContent.replace(/\\u00a0/g, ' '))`;
  const EXPR_NUMEROS = `(() => { ${OUTILS_PAGE}
    const code = [...document.querySelectorAll('.part.editor .monaco-editor .view-line')].filter(visible).length;
    return code ? [...document.querySelectorAll('.part.editor .monaco-editor .line-numbers')].filter(visible).length : null;
  })()`;

  /** Attend que la lecture soit voulue ; rend la dernière, pour la juger. */
  async function attendreLecture(client, expression, voulu, delaiMs) {
    let lu = null;
    await attendreCondition({ evaluer: async () => voulu(lu = await client.evaluer(expression)) }, null, delaiMs);
    return lu;
  }

  async function appuyer(client, key, code, touche, text) {
    await client.envoyer("Input.dispatchKeyEvent", { type: text ? "keyDown" : "rawKeyDown", key, code, windowsVirtualKeyCode: touche, ...(text && { text }) });
    await client.envoyer("Input.dispatchKeyEvent", { type: "keyUp", key, code, windowsVirtualKeyCode: touche });
  }
  const entree = (client) => appuyer(client, "Enter", "Enter", 13, "\r");

  const cliquer = (client, bouton) => client.evaluer(`(() => {
    const b = [...document.querySelectorAll('.notifications-toasts .notification-list-item-buttons-container .monaco-button')]
      .find((e) => e.textContent.trim() === ${JSON.stringify(bouton)});
    if (!b) return false; b.click(); return true; })()`);

  // La commande, la source, puis la liste de ce qui sera repris. Rend les réglages de Kua lus juste avant de valider.
  async function lancer(contexte, attendues, resultats) {
    const client = contexte.etat.client;
    await client.evaluer("(() => { document.activeElement?.blur(); window.focus(); return true; })()");
    await appuyer(client, "F1", "F1", 112);
    if (!(await attendreLecture(client, EXPR_LISTE, (l) => !!l, delai(contexte, DELAI_PALETTE_MS)))) throw panne("pas pu vérifier : la palette de commandes ne s'ouvre pas");
    await client.envoyer("Input.insertText", { text: COMMANDE });
    const palette = await attendreLecture(client, EXPR_LISTE, (l) => !!l?.choisie?.includes(COMMANDE), delai(contexte, DELAI_PALETTE_MS));
    if (!ligneLue(resultats, "commande dans la palette, par son titre français", COMMANDE, palette?.choisie, !!palette?.choisie?.includes(COMMANDE))) return null;
    await entree(client);
    const sources = await attendreLecture(client, EXPR_LISTE, (l) => !!l?.choisie?.includes(SOURCE), delai(contexte, DELAI_PALETTE_MS));
    if (!ligneLue(resultats, "éditeur proposé", SOURCE, sources?.rangees.join(" | "), !!sources?.choisie?.includes(SOURCE))) return null;
    await entree(client);
    const conforme = (l) => !!l && l.rangees.length === attendues.length && attendues.every((a, i) => l.rangees[i].includes(a));
    const parties = await attendreLecture(client, EXPR_LISTE, conforme, delai(contexte, DELAI_PALETTE_MS));
    if (!ligneLue(resultats, "liste de ce qui sera repris", attendues.join(" | "), parties?.rangees.join(" | "), conforme(parties))) return null;
    const avant = lireOu(join(contexte.espace.profil, "User", "settings.json"));
    await entree(client);
    return { avant };
  }

  const ligneLue = (resultats, nom, attendu, obtenu, ok) => {
    resultats.push(ligne(nom, attendu, obtenu || "rien", ok));
    return ok;
  };

  // Les quatre vérifications, sur le disque de Kua puis à l'écran.
  async function jugerReprise(contexte, avant, resultats) {
    const { etat, espace, modeAgent } = contexte;
    const client = etat.client;
    const chez = (...nom) => join(espace.profil, "User", ...nom);
    const texte = lireOu(chez("settings.json"));
    const lu = lireReglages(texte);
    if (!ligneLue(resultats, "réglages de Kua après la reprise", "lisibles", lu ? "lisibles" : "illisibles", !!lu)) return;
    const dire = (valeur) => (valeur === undefined ? "absent" : JSON.stringify(valeur));

    ligneLue(resultats, "réglage visible repris (fichier de Kua)", '"off"', dire(lu["editor.lineNumbers"]), lu["editor.lineNumbers"] === "off");
    const numeros = await attendreLecture(client, EXPR_NUMEROS, (n) => n === 0, delai(contexte, DELAI_ECRAN_MS));
    ligneLue(resultats, "réglage visible repris (numéros de ligne à l'écran)", "aucun", numeros === 0 ? "aucun" : String(numeros), numeros === 0);
    const extrait = lireOu(chez("snippets", EXTRAITS));
    ligneLue(resultats, "extrait de code repris", "présent", extrait?.includes("kua-banc-extrait") ? "présent" : "absent", !!extrait?.includes("kua-banc-extrait"));

    ligneLue(resultats, "réglage déjà posé dans Kua : inchangé", String(TAILLE_DE_KUA), dire(lu["editor.tabSize"]), lu["editor.tabSize"] === TAILLE_DE_KUA);
    const perdus = COMMENTAIRES_DE_KUA.filter((c) => !texte.includes(c));
    ligneLue(resultats, "commentaires de Kua", "gardés", perdus.length ? `perdus : ${perdus.join(" ")}` : "gardés", perdus.length === 0);
    const cle = dire(lu[CLE_INTERDITE]);
    const cleAvant = dire(lireReglages(avant)?.[CLE_INTERDITE]);
    ligneLue(resultats, "clé interdite non reprise", cleAvant, cle, cle === cleAvant);
    const extraits = existsSync(chez("snippets")) ? readdirSync(chez("snippets")).map((n) => join("snippets", n)) : [];
    const porteurs = [...readdirSync(chez()).filter((n) => /^(settings|keybindings)\.json/.test(n)), ...extraits]
      .filter((n) => lireOu(chez(n))?.includes(SECRET));
    ligneLue(resultats, "secret factice dans les fichiers de Kua", "absent", porteurs.length ? `présent : ${porteurs.join(", ")}` : "absent", porteurs.length === 0);
    const touches = Object.entries(SOURCES).filter(([nom, contenu]) => lireOu(join(modeAgent.decor, nom)) !== contenu).map(([nom]) => nom);
    ligneLue(resultats, "dossier de l'autre éditeur", "intact", touches.length ? `changé : ${touches.join(", ")}` : "intact", touches.length === 0);
    ligneLue(resultats, "raccourcis de Kua (fichier source abîmé)", "aucun fichier écrit", existsSync(chez("keybindings.json")) ? "un fichier écrit" : "aucun fichier écrit", !existsSync(chez("keybindings.json")));
  }

  // Le détail nomme le fichier abîmé. Le message revient ensuite, avec ses boutons.
  async function jugerDetail(contexte, laisses, resultats) {
    const client = contexte.etat.client;
    if (!(await cliquer(client, BOUTON_DETAIL))) return ligneLue(resultats, "bouton du détail", BOUTON_DETAIL, null, false);
    const complet = (l) => l.some((t) => t.includes(`Laissés : ${laisses}`)) && l.some((t) => t.includes("keybindings.json"));
    const lignes = await attendreLecture(client, EXPR_LIGNES, complet, delai(contexte, DELAI_ECRAN_MS));
    const abime = lignes?.find((t) => t.includes("keybindings.json"));
    ligneLue(resultats, "raccourci abîmé annoncé", "keybindings.json : fichier abîmé", abime?.trim(), !!abime?.includes("fichier abîmé"));
    const fuite = !!lignes?.some((t) => t.includes(SECRET));
    ligneLue(resultats, "secret factice dans le détail", "absent", !lignes?.length ? "détail vide" : fuite ? "présent" : "absent", !!lignes?.length && !fuite);
    // L'image et l'annulation attendent ce retour.
    const offre = (m) => m.some((n) => n.boutons.includes(BOUTON_ANNULER));
    const messages = await attendreLecture(client, EXPR_MESSAGES, offre, delai(contexte, DELAI_ECRAN_MS));
    return ligneLue(resultats, "message final, avec l'annulation", BOUTON_ANNULER, messages?.flatMap((n) => n.boutons).join(", "), !!messages && offre(messages));
  }

  async function jugerAnnulation(contexte, avant, resultats) {
    const { etat, espace, options } = contexte;
    const client = etat.client;
    const clic = await cliquer(client, BOUTON_ANNULER);
    if (!ligneLue(resultats, "clic sur l'annulation", BOUTON_ANNULER, clic ? BOUTON_ANNULER : "bouton absent", clic)) return;
    const dit = (m) => m.some((n) => n.texte.includes(ANNULEE));
    const messages = await attendreLecture(client, EXPR_MESSAGES, dit, delai(contexte, DELAI_ECRAN_MS));
    ligneLue(resultats, "message après l'annulation", ANNULEE, messages?.map((n) => n.texte).join(" | "), !!messages && dit(messages));
    const apres = lireOu(join(espace.profil, "User", "settings.json"));
    ligneLue(resultats, "réglages de Kua remis à l'octet près", `${avant.length} caractères identiques`,
      apres === avant ? `${avant.length} caractères identiques` : `différents (${apres?.length ?? "absent"} caractères)`, apres === avant);
    const reste = existsSync(join(espace.profil, "User", "snippets", EXTRAITS));
    ligneLue(resultats, "extrait ajouté par la reprise", "retiré", reste ? "encore là" : "retiré", !reste);
    const numeros = await attendreLecture(client, EXPR_NUMEROS, (n) => n > 0, delai(contexte, DELAI_ECRAN_MS));
    ligneLue(resultats, "numéros de ligne revenus à l'écran", "visibles", numeros > 0 ? "visibles" : "absents", numeros > 0);
    await imageDe(etat, options, "annulee");
  }

  async function parcours(contexte, { annulation = false, temoin = false } = {}) {
    const { etat, options } = contexte;
    const resultats = [];
    // Sans ce fait avant la reprise, leur absence après ne prouverait rien.
    const numeros = await attendreLecture(etat.client, EXPR_NUMEROS, (n) => n > 0, delai(contexte, DELAI_ECRAN_MS));
    if (!(numeros > 0)) throw panne("pas pu vérifier : l'éditeur ne montre pas les numéros de ligne avant la reprise");
    const reglages = temoin ? 2 : 1;
    const laisses = temoin ? 3 : 4;
    const lance = await lancer(contexte, [`Réglages : ${reglages}`, "Extraits de code : 1"], resultats);
    if (!lance) return resultats;
    const attendu = `${FINI} Réglages : ${reglages}, raccourcis : 0, extraits : 1, extensions : 0. Laissés : ${laisses}.`;
    const messages = await attendreLecture(etat.client, EXPR_MESSAGES, (m) => m.some((n) => n.texte.includes(FINI)), delai(contexte, DELAI_REPRISE_MS));
    const dit = messages?.find((n) => n.texte.includes(FINI))?.texte;
    ligneLue(resultats, "message final", attendu, dit, !!dit?.includes(attendu));
    await imageDe(etat, options, "reprise");
    if (!dit) return resultats;
    await jugerReprise(contexte, lance.avant, resultats);
    await jugerDetail(contexte, laisses, resultats);
    if (annulation) await jugerAnnulation(contexte, lance.avant, resultats);
    return resultats;
  }

  for (const [nom, variante] of [[MODE, {}], [MODE_ANNULER, { annulation: true }], [MODE_TEMOIN, { temoin: true }]]) {
    const modeAgent = {
      delaiMs: banc.delaiMs, langue: "fr", preparer: preparer(!variante.temoin),
      poser: () => {
        const decor = poser();
        modeAgent.decor = decor.utilisateur;
        return decor;
      },
      moteur: { permission: { edit: "allow", bash: "allow" } },
    };
    banc.MODES.push(nom);
    banc.MODES_AGENT[nom] = modeAgent;
    banc.MESURES[nom] = (_client, contexte) => parcours(contexte, variante);
  }
  return { parcours, poser, preparer, lancer, EXPR_MESSAGES };
}
