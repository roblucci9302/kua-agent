// Les pages de Réglages de l'agent (la roue dentée de sa vue), jouées par le banc (mesurer-coque.mjs, qui passe ses outils
// en `banc`).
// agent-reglages-pages : en français, chaque page de la liste (et chaque sous-page du comportement) est ouverte et prise
// en image. Elle doit avoir un titre et un contenu, rien ne sort du panneau, aucun texte ne nomme un autre produit. Les
// textes restés en anglais sont donnés « À lire », sans faire échouer.
// agent-reglages-projet : le projet ouvert a sa propre configuration du moteur (kilo.json), l'utilisateur d'essai la
// sienne. La page des sauvegardes doit montrer la politique de l'utilisateur, et rien n'est nettoyé. Il change le seuil de
// résumé et les jours de conservation, enregistre par le bouton de l'écran, et son fichier est relu : seules ces deux
// valeurs ont bougé. La suppression des conversations n'est jamais enregistrée chez l'utilisateur : montrée allumée, elle
// est éteinte avant d'enregistrer. Enfin le projet écrit aussi le seuil : ce que l'écran en dit est relevé, « À lire ».

import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

export const MODE_PAGES = "agent-reglages-pages";
export const MODE_PROJET = "agent-reglages-projet";
// Sans elles, la liste n'est pas la bonne. Les autres pages, selon l'application, sont parcourues aussi.
export const PAGES_ATTENDUES = ["models", "agentBehaviour", "autoApprove", "browser", "checkpoints", "display", "notifications",
  "context", "commitMessage", "experimental", "sandboxing", "language", "aboutKiloCode"];
export const pagesManquantes = (lues) => PAGES_ATTENDUES.filter((page) => !lues.includes(page));

export const CHANGEMENTS = { seuil: 42, jours: 21 };
// Chaque valeur du projet diffère de celle de l'utilisateur et se reconnaît. Le projet n'écrit pas la clé que l'utilisateur
// change (le seuil) : le moteur refuse d'enregistrer une clé que le projet impose. Sa politique de conservation ne compte
// pas : l'utilisateur garde la sienne, éteinte.
export const UTILISATEUR = {
  retention: { maxAgeDays: 45 },
  compaction: { auto: true, prune: true, threshold_percent: 70 },
  watcher: { ignore: ["kua-banc-a-moi/**"] },
  instructions: ["kua-banc-mes-consignes.md"],
  disabled_providers: ["kua-banc-mon-ecarte"],
};
export const PROJET = {
  retention: { enabled: true, maxAgeDays: 7 },
  compaction: { auto: false, prune: false, tail_turns: 5, preserve_recent_tokens: 7777, reserved: 12345 },
  watcher: { ignore: ["kua-banc-du-projet/**"] },
  instructions: ["kua-banc-consignes-du-projet.md"],
  disabled_providers: ["kua-banc-projet-ecarte"],
};
const FICHIER_PROJET = "kilo.json";
// Le relevé « même clé » : le seuil que le projet se met à imposer, et celui que l'utilisateur essaie d'enregistrer.
const SEUIL_IMPOSE = 55;
const SEUIL_REFUSE = 33;
const JAMAIS_NETTOYE = "Jamais exécuté";

const CONTENU_MIN = 30;
const IMAGES_PAR_PAGE_MAX = 8;
const DELAI_PAGE_MS = 15_000;
const DELAI_STABLE_MS = 12_000;
const DELAI_ENREGISTREMENT_MS = 20_000;
// Pause qui mesure : « rien d'autre n'a bougé » ne se dit qu'après avoir laissé à une écriture de trop le temps d'arriver.
const REPOS_APRES_ENREGISTREMENT_MS = 3_000;
const PAS_MS = 500;

// --- Ce qui se lit -----------------------------------------------------------------------------------------------------

const MOTIF_AUTRE_PRODUIT = /(?<![\p{L}\p{N}])kilo(?:code)?(?![\p{L}\p{N}]|-(?:octet|byte))|opencode|vscodium|vs[\s-]?code|visual studio code/iu;
const CITATION = 90;
const citer = ({ source, texte }) => {
  const debut = Math.max(0, texte.search(MOTIF_AUTRE_PRODUIT) - CITATION / 2);
  return `${source} « ${texte.slice(debut, debut + CITATION)} »`;
};
export const motsInterdits = (textes) => [...new Set(textes.filter((t) => MOTIF_AUTRE_PRODUIT.test(t.texte)).map(citer))];

const MOTS_ANGLAIS = /\b(the|and|of|to|with|for|your|when|is|are|this|that|from|be|can|will|not|by|an|all|if|how|which|use|add|enable|disable|show|select|no|search|settings|file|files|found|yet|average)\b/i;
const TOUR_ANGLAIS = /\be\.g\.\s/i;
const MOTS_FRANCAIS = /[àâçéèêëîïôûùœ]|\b(le|la|les|de|des|du|un|une|et|est|pour|ta|tes|ton|toi|tu|dans|sur|avec|ou|qui|que|ne|pas|ce|ces|au|aux|par|en)\b|\b[dl]['’]/i;
const LIBELLES_ANGLAIS = new Set(["reload", "save", "edit", "delete", "add", "remove", "search", "default", "cancel", "close", "open",
  "name", "none", "custom", "enable", "disable", "enabled", "disabled", "skills", "rules", "workflows", "browse", "create", "import",
  "export", "refresh", "discard", "copy", "install", "configure", "settings", "allow", "ask", "deny", "back", "reset", "read", "storage",
  "external directory", "doom loop", "browser open", "commit message", "reset read notifications",
  "bash", "edit", "glob", "grep", "list", "task", "skill", "lsp", "todoread / todowrite", "websearch", "webfetch", "swarm", "mode headless"]);
// Ce qu'on a saisi n'est pas un texte de Kua ; un chemin ou un motif sans espace n'est pas une phrase.
const enAnglaisSeul = ({ source, texte }) => source !== "valeur" && !(!/\s/.test(texte) && /[./_*\\]/.test(texte))
  && (LIBELLES_ANGLAIS.has(texte.toLowerCase().replace(/[.…:]+$/, "")) || ((MOTS_ANGLAIS.test(texte) || TOUR_ANGLAIS.test(texte)) && !MOTS_FRANCAIS.test(texte)));
export const enAnglais = (textes) => [...new Set(textes.filter(enAnglaisSeul).map((t) => t.texte))];

export function jugerPage(nom, lu) {
  if (!lu) return [{ nom: `${nom} : page`, attendu: "lue", obtenu: "absente ou illisible", ok: false }];
  const interdits = motsInterdits(lu.textes);
  const contenu = lu.controles > 0 || lu.contenu >= CONTENU_MIN;
  return [
    { nom: `${nom} : titre`, attendu: "présent", obtenu: lu.titre ? `« ${lu.titre} »` : "aucun", ok: !!lu.titre },
    { nom: `${nom} : contenu`, attendu: "présent", obtenu: `${lu.controles} commande(s), ${lu.contenu} caractère(s)`, ok: contenu },
    { nom: `${nom} : rien ne déborde du panneau`, attendu: "rien", obtenu: lu.deborde.join(", ") || "rien", ok: lu.deborde.length === 0 },
    { nom: `${nom} : aucun nom d'un autre produit`, attendu: "aucun « Kilo », « OpenCode », « VSCodium » ni « VS Code »",
      obtenu: lu.textes.length === 0 ? "aucun texte lu" : interdits.join(", ") || "aucun", ok: lu.textes.length > 0 && interdits.length === 0 },
  ];
}

const sansSchema = (objet) => Object.fromEntries(Object.entries(objet ?? {}).filter(([cle]) => cle !== "$schema"));
// Chemin → valeur ; une liste est une valeur.
export const feuilles = (objet, chemin = "") => Object.entries(objet).flatMap(([cle, valeur]) => (valeur && typeof valeur === "object" && !Array.isArray(valeur)
  ? feuilles(valeur, `${chemin}${cle}.`) : [[`${chemin}${cle}`, JSON.stringify(valeur)]]));
const CHEMINS_CHANGES = { "compaction.threshold_percent": String(CHANGEMENTS.seuil), "retention.maxAgeDays": String(CHANGEMENTS.jours) };

const venuDuProjet = (chemin, valeur, projet) => {
  const sienne = projet.get(chemin);
  if (sienne === undefined || valeur === undefined) return false;
  if (!sienne.startsWith("[")) return sienne === valeur;
  return JSON.parse(sienne).some((element) => valeur.includes(JSON.stringify(element)));
};

export function jugerReglages(avant, apres) {
  const [a, b, projet] = [avant, apres, PROJET].map((o) => new Map(feuilles(sansSchema(o))));
  const bouges = [...new Set([...a.keys(), ...b.keys()])].filter((chemin) => a.get(chemin) !== b.get(chemin));
  const manquants = Object.entries(CHEMINS_CHANGES).filter(([chemin, voulu]) => b.get(chemin) !== voulu);
  const autres = bouges.filter((chemin) => !(chemin in CHEMINS_CHANGES));
  const passes = bouges.filter((chemin) => venuDuProjet(chemin, b.get(chemin), projet));
  const dire = (chemins) => chemins.map((c) => `${c} : ${a.get(c) ?? "absent"} → ${b.get(c) ?? "absent"}`).join(" ; ");
  const activee = apres?.retention?.enabled === true;
  return [
    { nom: "les deux valeurs changées sont chez l'utilisateur", attendu: Object.entries(CHEMINS_CHANGES).map(([c, v]) => `${c}=${v}`).join(", "),
      obtenu: manquants.map(([c]) => `${c}=${b.get(c) ?? "absent"}`).join(", ") || "oui", ok: manquants.length === 0 },
    { nom: "rien d'autre n'a bougé", attendu: "rien", obtenu: dire(autres) || "rien", ok: autres.length === 0 },
    { nom: "aucune valeur du projet chez l'utilisateur", attendu: "aucune", obtenu: passes.map((c) => `${c}=${b.get(c)}`).join(" ; ") || "aucune", ok: passes.length === 0 },
    { nom: "la suppression n'est pas activée", attendu: "non", obtenu: activee ? "oui" : "non", ok: !activee },
  ];
}

export const lireJsonc = (texte) => JSON.parse(texte.replace(/^\s*\/\/.*$/gm, ""));

/** La page « Contexte » montre-t-elle une valeur que seul le projet porte ? Sans quoi le projet n'a pas été lu. */
export const projetLu = ({ texte, resumeEteint }) => resumeEteint || texte.includes(PROJET.watcher.ignore[0]);

/** La page des sauvegardes : la politique de l'utilisateur, et aucun nettoyage fait. */
export function jugerSauvegardes({ jours, allumee, texte }) {
  const siens = String(UTILISATEUR.retention.maxAgeDays);
  return [
    { nom: "sauvegardes : la suppression montrée est celle de l'utilisateur", attendu: "éteinte", obtenu: allumee === false ? "éteinte" : allumee ? "allumée" : "introuvable", ok: allumee === false },
    { nom: "sauvegardes : les jours montrés sont ceux de l'utilisateur", attendu: siens, obtenu: jours ?? "champ introuvable", ok: jours === siens },
    { nom: "sauvegardes : rien n'a été nettoyé", attendu: `« ${JAMAIS_NETTOYE} »`, obtenu: texte.includes(JAMAIS_NETTOYE) ? `« ${JAMAIS_NETTOYE} »` : "autre chose", ok: texte.includes(JAMAIS_NETTOYE) },
  ];
}

export function preparerProjet(espace) {
  writeFileSync(join(espace.dossier, FICHIER_PROJET), `${JSON.stringify(PROJET, null, 2)}\n`);
}

// --- Les expressions jouées dans la page --------------------------------------------------------------------------------

const RACINE = '[data-component="tabs"][data-variant="settings"]';
const debut = (doc, outils) => `${outils}
  const doc = ${doc}; const racine = doc && doc.querySelector(${JSON.stringify(RACINE)});
  const panneau = racine ? [...racine.querySelectorAll('[data-slot="tabs-content"]')].find(visible) : null;`;

export const exprLecture = (doc, outils) => `(() => { ${debut(doc, outils)}
  if (!panneau) return null;
  const net = (t) => (t ?? '').replace(/\\s+/g, ' ').trim();
  const styleDe = (el) => el.ownerDocument.defaultView.getComputedStyle(el);
  const CONTROLES = 'button, input, select, textarea, [role="switch"]';
  const textes = [];
  const garder = (source, valeur) => { const texte = net(valeur); if (texte) textes.push({ source, texte }); };
  for (const el of doc.body.querySelectorAll('*')) {
    if (el.matches('style') || el.matches('script') || !visible(el)) continue;
    garder('texte', [...el.childNodes].filter((n) => n.nodeType === 3).map((n) => n.textContent).join(' '));
    for (const nom of ['title', 'aria-label', 'placeholder']) garder(nom, el.getAttribute(nom));
    if (el.matches('input') || el.matches('textarea')) garder('valeur', el.value ?? el.getAttribute('value'));
  }
  const cadre = panneau.getBoundingClientRect(); const deborde = []; const coupes = [];
  const nommer = (el) => el.localName + ' « ' + net(el.textContent || el.getAttribute('aria-label') || el.getAttribute('placeholder')).slice(0, 40) + ' »';
  for (const el of panneau.querySelectorAll('*')) {
    const porte = el.matches(CONTROLES) || [...el.childNodes].some((n) => n.nodeType === 3 && net(n.textContent));
    if (!porte || !visible(el) || el.closest('[aria-hidden="true"]')) continue;
    const r = el.getBoundingClientRect(); if (r.width <= 1 || r.height <= 1) continue;
    // Un texte plus large que sa boîte : raccourci par des points de suspension (relevé), ou rogné net (débordement).
    const soi = styleDe(el); const plusLarge = el.clientWidth > 0 && el.scrollWidth > el.clientWidth + 1;
    if (plusLarge && soi.textOverflow === 'ellipsis') coupes.push(nommer(el));
    else if (plusLarge && !['auto', 'scroll'].includes(soi.overflowX) && !el.matches('input') && !el.matches('textarea')) { deborde.push(nommer(el)); continue; }
    let dehors = null;
    for (let a = el.parentElement; a && a !== panneau; a = a.parentElement) {
      const s = styleDe(a); const b = a.getBoundingClientRect();
      if (s.overflowX === 'auto' || s.overflowX === 'scroll') { dehors = false; break; }
      if (s.overflowX === 'hidden' || s.overflowX === 'clip') {
        if (s.textOverflow === 'ellipsis') { coupes.push(nommer(el)); dehors = false; break; }
        if (r.right > b.right + 1 || r.left < b.left - 1) { dehors = true; break; }
      }
    }
    if (dehors === null) dehors = r.right > cadre.right + 1 || r.left < cadre.left - 1;
    if (dehors) deborde.push(nommer(el));
  }
  if (panneau.scrollWidth > panneau.clientWidth + 1) deborde.push('la page défile de côté (' + panneau.scrollWidth + ' pour ' + panneau.clientWidth + ')');
  const h = panneau.querySelector('h3');
  return { titre: h && visible(h) ? net(h.textContent) : '', contenu: net(panneau.textContent).length - (h ? net(h.textContent).length : 0),
    controles: [...panneau.querySelectorAll(CONTROLES)].filter(visible).length,
    deborde: [...new Set(deborde)].slice(0, 8), coupes: [...new Set(coupes)].slice(0, 8), textes };
})()`;

/** L'écran a répondu à « Enregistrer » : la barre est partie, ou une erreur y paraît. */
export const exprEnregistrementRepondu = (doc, outils) => `(() => { ${outils} const d = ${doc};
  return !!d && (!!d.querySelector('.settings-save-bar-error') || !d.querySelector('.settings-save-bar')); })()`;

export function installerReglagesAgent(banc) {
  const { ligne, attendre, attendreCondition, pointer, OUTILS_PAGE, DOC_AGENT } = banc;
  const juger = (lignes) => lignes.map((l) => ligne(l.nom, l.attendu, l.obtenu, l.ok));
  const lire = (client) => client.evaluer(exprLecture(DOC_AGENT, OUTILS_PAGE));
  const dans = (client, corps) => client.evaluer(`(() => { ${debut(DOC_AGENT, OUTILS_PAGE)} ${corps} })()`);
  const image = (etat, options, nom) => banc.imageDe(etat, options, nom);

  // La page des Réglages est un panneau à part : une vue de plus de l'agent, qui n'est pas celle de la barre de droite.
  async function trouverReglages(port) {
    const fin = Date.now() + DELAI_PAGE_MS;
    while (Date.now() < fin) {
      const cibles = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json().catch(() => []);
      for (const cible of cibles.filter((c) => c.type === "iframe" && c.url.includes(`extensionId=${banc.ID_AGENT}`) && !c.url.includes("purpose=webviewView"))) {
        const client = await banc.connecter(cible.webSocketDebuggerUrl);
        if (await client.evaluer(`!!${DOC_AGENT}?.querySelector(${JSON.stringify(RACINE)})`).catch(() => false)) return client;
        client.fermer();
      }
      await attendre(PAS_MS);
    }
    return null;
  }

  async function ouvrirReglages({ etat, port }) {
    const roue = await pointer(etat.client, "d.querySelector('.part.auxiliarybar .action-label.codicon-settings-gear')", { dansAgent: false });
    const client = roue ? await trouverReglages(port) : null;
    ligne("Réglages ouverts par la roue dentée", "la page des Réglages", !roue ? "roue dentée introuvable" : client ? "la page des Réglages" : "aucune page", !!client);
    return client;
  }

  // Attend que la page ne bouge plus : deux lectures pareilles, sans tourniquet.
  async function lectureStable(client) {
    const fin = Date.now() + DELAI_STABLE_MS;
    let avant = null;
    let lu = null;
    while (Date.now() < fin) {
      await attendre(PAS_MS * 2);
      lu = await lire(client);
      const tourne = await dans(client, "return !!panneau && [...panneau.querySelectorAll('[data-component=\"spinner\"]')].some(visible);");
      const vu = JSON.stringify(lu);
      if (lu && vu === avant && !tourne) return lu;
      avant = vu;
    }
    return lu;
  }

  const declencheur = (page) => `d.querySelector('${RACINE} [data-slot="tabs-trigger"][data-value="${page}"]')`;
  async function allerA(client, page) {
    if (!(await pointer(client, declencheur(page)))) return false;
    return attendreCondition(client, `${DOC_AGENT}?.querySelector('${RACINE} [data-slot="tabs-trigger"][data-value="${page}"]')?.getAttribute('aria-selected') === 'true'`, DELAI_PAGE_MS);
  }

  // Le défilement de la page : l'élément qui défile, dans le panneau ou autour.
  const DEFILEUR = `const autour = []; for (let e = panneau; e; e = e.parentElement) autour.push(e);
    const s = [...autour, ...panneau.querySelectorAll('div')].filter((e) => ['auto', 'scroll'].includes(e.ownerDocument.defaultView.getComputedStyle(e).overflowY)
      && e.scrollHeight > e.clientHeight + 4).sort((a, b) => (b.scrollHeight - b.clientHeight) - (a.scrollHeight - a.clientHeight))[0];`;

  async function photographier({ etat, options }, client, nom) {
    for (let i = 0; i < IMAGES_PAR_PAGE_MAX; i += 1) {
      const reste = await dans(client, `if (!panneau) return 0; ${DEFILEUR} if (!s) return 0;
        const pas = Math.max(80, s.clientHeight - 60); s.scrollTop = ${i} * pas; return s.scrollHeight - s.clientHeight - s.scrollTop;`);
      await attendre(PAS_MS);
      await image(etat, options, i === 0 ? nom : `${nom}-${i + 1}`);
      if (!(reste > 4)) return;
    }
    console.log(`À lire (${nom}) : la page continue après ${IMAGES_PAR_PAGE_MAX} images`);
  }

  async function examiner(contexte, client, nom, dejaDits) {
    const lu = await lectureStable(client);
    const resultats = juger(jugerPage(nom, lu));
    const anglais = enAnglais(lu?.textes ?? []).filter((t) => !dejaDits.has(t));
    for (const texte of anglais) dejaDits.add(texte);
    if (anglais.length) console.log(`À lire (${nom}) : en anglais : ${anglais.map((t) => `« ${t.slice(0, 140)} »`).join(" | ")}`);
    if (lu?.coupes.length) console.log(`À lire (${nom}) : texte coupé : ${lu.coupes.join(" | ")}`);
    await photographier(contexte, client, `page-${nom}`);
    return resultats;
  }

  // La rangée des sous-pages du comportement : le premier bloc fait de trois boutons au moins, et de rien d'autre.
  const RANGEE = "const rangee = panneau && [...panneau.querySelectorAll('div')].find((e) => e.children.length >= 3 && [...e.children].every((c) => c.localName === 'button'));";

  async function sousPages(contexte, client, dejaDits) {
    const noms = await dans(client, `${RANGEE} return rangee ? [...rangee.children].map((b) => b.textContent.trim()) : [];`);
    const resultats = [ligne("sous-pages du comportement", "au moins trois", noms.join(", ") || "aucune", noms.length >= 3)];
    for (const [i, nom] of noms.entries()) {
      const clique = await pointer(client, `(() => { const panneau = [...d.querySelectorAll('${RACINE} [data-slot="tabs-content"]')].find(visible); ${RANGEE} return rangee && rangee.children[${i}]; })()`);
      resultats.push(ligne(`sous-page « ${nom} »`, "cliquée", clique ? "cliquée" : "introuvable", !!clique));
      if (clique) resultats.push(...await examiner(contexte, client, `agentBehaviour-sous-${i + 1}`, dejaDits));
    }
    return resultats;
  }

  const listeDesPages = (client) => dans(client, `const liste = racine && racine.querySelector('[data-slot="tabs-list"]');
      return liste ? [...liste.querySelectorAll('[data-slot="tabs-trigger"]')].map((t) => t.getAttribute('data-value')) : [];`);

  async function parcoursPages(contexte, client) {
    // « Protection » n'entre dans la liste qu'après le reste : on attend les pages attendues avant de la lire.
    await attendreCondition(client, `${JSON.stringify(PAGES_ATTENDUES)}.every((p) => ${DOC_AGENT}?.querySelector('${RACINE} [data-slot="tabs-trigger"][data-value="' + p + '"]'))`, DELAI_PAGE_MS);
    const pages = await listeDesPages(client);
    const manquantes = pagesManquantes(pages);
    const resultats = [ligne("liste des pages", `au moins ${PAGES_ATTENDUES.length}`, manquantes.length ? `manquent : ${manquantes.join(", ")}` : pages.join(", "), manquantes.length === 0)];
    const dejaDits = new Set();
    for (const page of pages) {
      const la = await allerA(client, page);
      if (!la) {
        resultats.push(ligne(`${page} : ouverte`, "oui", "non", false));
        continue;
      }
      resultats.push(...await examiner(contexte, client, page, dejaDits));
      if (page === "agentBehaviour") resultats.push(...await sousPages(contexte, client, dejaDits));
      // Une page arrivée en route est parcourue à son tour.
      for (const autre of await listeDesPages(client)) if (!pages.includes(autre)) pages.push(autre);
    }
    return resultats;
  }

  // Le seul champ numérique d'une page : le seuil sur « Contexte », les jours sur les sauvegardes.
  const CHAMP = "const champ = panneau && [...panneau.querySelectorAll('input[type=\"number\"]')].find(visible);";
  const INTERRUPTEURS = "const interrupteurs = panneau ? [...panneau.querySelectorAll('input[role=\"switch\"]')] : [];";
  // `resumeEteint` : les deux derniers interrupteurs de « Contexte » (résumé et élagage automatiques). `allumee` : le dernier
  // interrupteur des sauvegardes (le nettoyage).
  const etatPage = (client) => dans(client, `${CHAMP} ${INTERRUPTEURS} return { nombre: champ ? champ.value : null, texte: panneau ? panneau.textContent : '',
    allumee: interrupteurs.length ? interrupteurs.at(-1).checked : null,
    resumeEteint: interrupteurs.length >= 2 && interrupteurs.slice(-2).every((i) => !i.checked) };`);
  const CLIC_ENREGISTRER = "[...d.querySelectorAll('.settings-save-bar button')].find((b) => b.textContent.trim() === 'Enregistrer')";

  async function montrer(contexte, client, page, nom) {
    if (!(await allerA(client, page))) return null;
    await lectureStable(client);
    await dans(client, `${CHAMP} if (champ) champ.scrollIntoView({ block: 'center' }); return true;`);
    await attendre(PAS_MS);
    await image(contexte.etat, contexte.options, nom);
    return etatPage(client);
  }

  async function saisir(client, valeur) {
    const pret = await dans(client, `${CHAMP} if (!champ) return false; champ.focus(); champ.select(); return true;`);
    if (!pret) return null;
    await client.envoyer("Input.insertText", { text: String(valeur) });
    await attendre(PAS_MS);
    return (await etatPage(client)).nombre;
  }

  async function attendreReponse(client, ou) {
    if (!(await attendreCondition(client, exprEnregistrementRepondu(DOC_AGENT, OUTILS_PAGE), DELAI_ENREGISTREMENT_MS)))
      console.log(`À lire (${ou}) : ${DELAI_ENREGISTREMENT_MS / 1000} s après « Enregistrer », ni barre partie ni erreur affichée`);
  }

  // Le projet se met à écrire le seuil lui-même : ce que l'écran dit à qui essaie d'enregistrer le sien. Rien n'est jugé.
  async function releverCleImposee(contexte, client, lireUtilisateur) {
    const impose = { ...PROJET, compaction: { ...PROJET.compaction, threshold_percent: SEUIL_IMPOSE } };
    writeFileSync(join(contexte.espace.dossier, FICHIER_PROJET), `${JSON.stringify(impose, null, 2)}\n`);
    await pointer(client, "[...d.querySelectorAll('button')].find((b) => b.textContent.trim() === 'Recharger')");
    // Le rechargement se voit quand la page montre le seuil que le projet impose.
    await allerA(client, "context");
    const relu = `(() => { ${debut(DOC_AGENT, OUTILS_PAGE)} ${CHAMP} return champ?.value === ${JSON.stringify(String(SEUIL_IMPOSE))}; })()`;
    if (!(await attendreCondition(client, relu, DELAI_ENREGISTREMENT_MS)))
      console.log(`À lire (même clé) : ${DELAI_ENREGISTREMENT_MS / 1000} s après « Recharger », la page ne montre pas le seuil du projet (${SEUIL_IMPOSE})`);
    const montre = await montrer(contexte, client, "context", "meme-cle-avant");
    await saisir(client, SEUIL_REFUSE);
    const enregistrer = await pointer(client, CLIC_ENREGISTRER);
    if (enregistrer) await attendreReponse(client, "même clé");
    const dit = await dans(client, "return [...doc.querySelectorAll('.settings-save-bar-wrap')].filter(visible).map((e) => e.textContent.replace(/\\s+/g, ' ').trim()).join(' ');");
    await image(contexte.etat, contexte.options, "meme-cle-apres");
    console.log(`À lire (même clé) : le projet impose ${SEUIL_IMPOSE}, la page montrait ${montre?.nombre} ; après « Enregistrer » ${SEUIL_REFUSE}`
      + ` (${enregistrer ? "cliqué" : "introuvable"}) : écran « ${dit || "aucun message"} », fichier de l'utilisateur ${lireUtilisateur().compaction?.threshold_percent}`);
  }

  async function parcoursProjet(contexte, client) {
    const { espace } = contexte;
    const fichier = banc.configuration(espace);
    const lireUtilisateur = () => lireJsonc(readFileSync(fichier, "utf8"));
    const projet = () => readFileSync(join(espace.dossier, FICHIER_PROJET), "utf8");
    const projetAvant = projet();
    const resultats = [];
    const changer = async (nom, valeur) => {
      const saisi = await saisir(client, valeur);
      resultats.push(ligne(`${nom} : valeur changée`, `→ ${valeur}`, saisi ?? "champ introuvable", saisi === String(valeur)));
    };
    const contexteVu = await montrer(contexte, client, "context", "contexte-avant");
    console.log(`la page « Contexte » montrait : seuil ${contexteVu?.nombre}, résumé et élagage ${contexteVu?.resumeEteint ? "éteints" : "allumés"}`);
    resultats.push(ligne("témoin : la page montre que le projet est lu", "une valeur que seul le projet porte",
      contexteVu && projetLu(contexteVu) ? "oui" : "aucune", !!contexteVu && projetLu(contexteVu)));
    await changer("contexte", CHANGEMENTS.seuil);
    const sauvegardes = await montrer(contexte, client, "checkpoints", "sauvegardes-avant");
    resultats.push(...juger(jugerSauvegardes({ jours: sauvegardes?.nombre ?? null, allumee: sauvegardes?.allumee ?? null, texte: sauvegardes?.texte ?? "" })));
    // Jamais la suppression chez l'utilisateur d'essai : montrée allumée, elle est éteinte avant tout enregistrement.
    if (sauvegardes?.allumee) {
      await dans(client, `${INTERRUPTEURS} interrupteurs.at(-1).click(); return true;`);
      await attendre(PAS_MS);
    }
    if ((await etatPage(client)).allumee !== false) return [...resultats, ligne("garde-fou : suppression éteinte avant d'enregistrer", "éteinte", "allumée : rien n'est enregistré", false)];
    await changer("sauvegardes", CHANGEMENTS.jours);

    const avant = lireUtilisateur();
    console.log(`utilisateur avant : ${JSON.stringify(avant)}`);
    const enregistrer = await pointer(client, CLIC_ENREGISTRER);
    resultats.push(ligne("bouton « Enregistrer »", "cliqué", enregistrer ? "cliqué" : "introuvable", !!enregistrer));
    const fin = Date.now() + (contexte.delaiEtapeMs ?? DELAI_ENREGISTREMENT_MS);
    const ecrit = () => { try { const c = lireUtilisateur(); return c.compaction?.threshold_percent === CHANGEMENTS.seuil && c.retention?.maxAgeDays === CHANGEMENTS.jours; } catch { return false; } };
    while (enregistrer && !ecrit() && Date.now() < fin) await attendre(PAS_MS);
    if (enregistrer) await attendreReponse(client, "enregistrement");
    await attendre(REPOS_APRES_ENREGISTREMENT_MS);
    const apres = lireUtilisateur();
    console.log(`utilisateur après : ${JSON.stringify(apres)}`);
    resultats.push(...juger(jugerReglages(avant, apres)));
    resultats.push(ligne(`le ${FICHIER_PROJET} du projet`, "inchangé", projet() === projetAvant ? "inchangé" : "changé", projet() === projetAvant));
    await montrer(contexte, client, "context", "contexte-apres");
    await montrer(contexte, client, "checkpoints", "sauvegardes-apres");
    await releverCleImposee(contexte, client, lireUtilisateur).catch((erreur) => console.log(`À lire (même clé) : relevé non fait : ${erreur.message}`));
    return resultats;
  }

  const mesure = (parcours) => async (_workbench, contexte) => {
    const vue = await banc.ouvrirVueAgent(contexte);
    if (!vue.pret) return [vue.resultat];
    const client = await ouvrirReglages(contexte);
    if (!client) return [vue.resultat, false];
    try {
      return [vue.resultat, ...await parcours(contexte, client)];
    } finally {
      client.fermer();
    }
  };

  const permission = { edit: "allow", bash: "allow" };
  banc.MODES.push(MODE_PAGES, MODE_PROJET);
  banc.MODES_AGENT[MODE_PAGES] = { delaiMs: banc.delaiMs, langue: "fr", moteur: { permission } };
  banc.MODES_AGENT[MODE_PROJET] = { delaiMs: banc.delaiMs, langue: "fr", preparer: preparerProjet, moteur: { permission, reglages: UTILISATEUR } };
  banc.MESURES[MODE_PAGES] = mesure(parcoursPages);
  banc.MESURES[MODE_PROJET] = mesure(parcoursProjet);
  // Repris par reglages-serveurs.mjs et completion-reglages.mjs.
  return { ouvrirReglages, allerA, lectureStable, photographier, CLIC_ENREGISTRER };
}
