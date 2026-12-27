// Capacités face à Cursor, deuxième série, jouées par le banc (mesurer-coque.mjs, qui passe ses outils en `banc`) :
// agent-diagrammes, agent-contexte, agent-arriere-plan, agent-equipe, agent-citer. Chaque mode juge le résultat réel (dessin dans la
// page, requêtes reçues par le faux modèle, processus comptés par le système) et a son témoin « -temoin », le même
// parcours avec la chose vérifiée cassée, qui DOIT sortir rouge. Les scénarios du faux modèle : kua/observer/faux_modele.py.

import { execFileSync } from "node:child_process";
import { existsSync, readFileSync, unlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";

export const NOMS = ["agent-diagrammes", "agent-contexte", "agent-arriere-plan", "agent-equipe"];

const DELAI_REPONSE_MS = 90_000;
const DELAI_BULLE_MS = 15_000;
const DELAI_DESSIN_MS = 30_000;
const DELAI_MORT_MS = 15_000;
const DELAI_POSE_MS = 5_000;
const DELAI_ETAT_MS = 10_000; // la jauge ou les cartes rejoignent l'état attendu
// L'objet d'une mesure : le temps pendant lequel un envoi indu aurait dû paraître.
const REPOS_SANS_ENVOI_MS = 3_000;
const CONTRASTE_MIN = 3;
const HAUTEUR_TEXTE_MIN = 9;
const THEME_SOMBRE = "Kua sombre";
export const LIBELLES_SCHEMA = ["Demande reçue", "Tests verts ?", "Livraison faite", "oui"];
export const SCRIPT_LONG = "kua-banc-longue.sh";
const PID_SCRIPT = "kua-banc-longue.pid";
// Ce que Kilo écrit en dur en anglais sur la jauge et sur les cartes d'arrière-plan.
export const ETATS_RESUME = { encours: "Résumé de la conversation en cours", faite: "Conversation compactée", echec: "La conversation n'a pas pu être résumée" };
const LIGNE_REPERE = "le fil dit que la conversation est compactée";
// La ligne qu'un témoin DOIT mettre en écart : sans elle, il sort vert, c'est-à-dire qu'il ne prouve rien.
export const LIGNES_TEMOIN = {
  "agent-diagrammes": "thème clair : diagramme dessiné (SVG, 3 boîtes, dimensions)",
  "agent-contexte": LIGNE_REPERE,
  "agent-arriere-plan": "le processus est mort (compté par le système)",
  "agent-equipe": "le message de A arrive chez B (reçu par le faux modèle)",
  "agent-citer": "le passage est cité dans le composeur, le brouillon gardé",
};
export const BROUILLON_CITER = "Mon brouillon";
// Les lignes de la réponse « code » du faux modèle, telles que citées : la première, le code avec son retrait, la dernière.
const MORCEAUX_CITES = ["> CODE-BANC Voici la fonction.", "> def total(prix, taux=0.2):", ">     return", "> FIN-CODE"];
const BOUTON_CITER = 'button[data-kua="citer"]';

/** Ce que le composeur porte après le clic : le brouillon, une ligne vide, le passage entier en citation, une ligne vide. */
export function citationJuste(valeur, brouillon = BROUILLON_CITER) {
  if (!valeur?.startsWith(`${brouillon}\n\n> `) || !valeur.endsWith("\n\n")) return false;
  const lignes = valeur.slice(brouillon.length + 2, -2).split("\n");
  return lignes.every((l) => l.startsWith(">")) && MORCEAUX_CITES.every((m) => lignes.some((l) => l.startsWith(m)));
}
const ATTENTE_JAUGE = "Taille connue à ta prochaine demande";
export const ANGLAIS_TABLEAU = /board_post|board_read|Shared agent board|\b(ASK|INFO|RESULT|HOLD|VETO|ALL|Shell)\b/;
export const ANGLAIS_DIAGRAMME = /Mermaid|Parse error|Expecting/i;
export const ANGLAIS_JAUGE = /tokens used|reserved for output|available|of context/i;
export const ANGLAIS_CARTES = /\b(Start|List|Check|View|Stop|Restart) (background|process)|\b(running|stopped|stopping|starting|exited|failed|lifetime|Shell|Status|Command|Process id|Last output)\b/;

// « 84.0K » → 84000 ; « 950 » → 950 ; sinon null.
export function lireCompte(texte) {
  const lu = /^\s*(\d+(?:[.,]\d+)?)\s*([KM]?)\s*$/i.exec(texte ?? "");
  if (!lu) return null;
  return Math.round(Number(lu[1].replace(",", ".")) * ({ "": 1, K: 1_000, M: 1_000_000 })[lu[2].toUpperCase()]);
}

// Les processus d'une sortie de `ps -axo pid=,ppid=,command=` qui sont ceux de la boucle : le script, tout programme dont
// la ligne le nomme (le bac, le shell), et leurs descendants.
export function processusDeLaBoucle(ps, pid, script = SCRIPT_LONG) {
  const table = ps.split("\n").map((l) => /^\s*(\d+)\s+(\d+)\s+(.*)$/.exec(l)).filter(Boolean)
    .map(([, p, parent, commande]) => ({ pid: Number(p), parent: Number(parent), commande }));
  const pris = new Set(table.filter((p) => p.pid === pid || p.commande.includes(script)).map((p) => p.pid));
  for (let avant = -1; avant !== pris.size;) {
    avant = pris.size;
    for (const p of table) if (pris.has(p.parent)) pris.add(p.pid);
  }
  return table.filter((p) => pris.has(p.pid));
}

// Le fil retire de la page les messages sortis de l'écran : compter les réponses ne dit rien dans une longue conversation.
// `fil` : l'expression du fil.
const exprBulleDe = (fil, question) => `[...(${fil}?.querySelectorAll('[data-component="user-message"]') ?? [])]
  .filter((b) => b.textContent.includes(${JSON.stringify(question)})).at(-1)`;
/** Vrai quand la bulle de cette demande est dans le fil. */
export const exprBulle = (fil, question) => `!!(${exprBulleDe(fil, question)})`;
/** Vrai quand une réponse portant `marque` est sous cette demande, ou dans le fil quand la demande en est déjà sortie. */
export const exprReponse = (fil, question, marque) => `(() => { const bulle = ${exprBulleDe(fil, question)};
  return [...(${fil}?.querySelectorAll('[data-component="text-part"]') ?? [])].some((p) =>
    p.textContent.includes(${JSON.stringify(marque)}) && (!bulle || !!(bulle.compareDocumentPosition(p) & 4))); })()`;

export function installerCapacites2(banc) {
  const { ligne, attendre, attendreCondition, ENVOYEE, DOC_AGENT, SELECTEUR_FIL, OUTILS_PAGE } = banc;
  const rouges = new Set();
  const juge = (resultats) => (nom, attendu, obtenu, ok) => {
    if (!ok) rouges.add(nom);
    resultats.push(ligne(nom, attendu, obtenu, !!ok));
    return !!ok;
  };
  const FIL = `${DOC_AGENT}?.querySelector(${JSON.stringify(SELECTEUR_FIL)})`;
  const PARTIES = `[...(${FIL}?.querySelectorAll('[data-component="text-part"]') ?? [])]`;
  const partie = (marque) => `${PARTIES}.filter((p) => p.textContent.includes(${JSON.stringify(marque)})).at(-1)`;
  const requetes = (espace) => banc.lireJournalFaux(espace);
  const recus = (requete, role) => (requete?.corps?.messages ?? []).filter((m) => m.role === role)
    .map((m) => (Array.isArray(m.content) ? m.content.map((p) => p.text ?? "").join("\n") : String(m.content ?? "")));

  const valeur = (lire, delaiMs = DELAI_DESSIN_MS) => banc.attendreValeur(lire, delaiMs);

  async function ouvrir(contexte) {
    const vue = await banc.ouvrirVueAgent(contexte);
    return { pret: vue.pret, resultats: [vue.resultat] };
  }

  // La demande part par Entrée ; attend sa bulle, puis la réponse sous elle (`exprBulle`, `exprReponse`) et le repos.
  async function envoyer(contexte, juger, nom, question, marque, delaiMs = DELAI_REPONSE_MS) {
    const client = contexte.etat.clientAgent;
    if (await client.evaluer(exprBulle(FIL, question))) return juger(`${nom} : demande`, "jamais posée avant", "déjà dans le fil", false);
    const envoi = await banc.envoyerQuestion(client, question);
    if (envoi !== ENVOYEE) return juger(`${nom} : envoi`, ENVOYEE, envoi, false);
    const posee = await attendreCondition(client, exprBulle(FIL, question), DELAI_BULLE_MS);
    if (!posee) return juger(`${nom} : demande dans le fil`, "visible", `absente après ${DELAI_BULLE_MS / 1000} s`, false);
    const vue = await attendreCondition(client, exprReponse(FIL, question, marque), delaiMs) && await banc.auRepos(client);
    return juger(`${nom} : réponse dans le fil, session au repos`, `« ${marque} »`, vue ? "oui" : `absente après ${delaiMs / 1000} s`, vue);
  }

  const amener = (client, expression) => client.evaluer(`(() => { const e = (${expression}); if (!e) return false; e.scrollIntoView({ block: 'start' }); return true; })()`).catch(() => false);
  // L'élément a fini de défiler et de se redessiner : même place deux fois, polices chargées, plus d'animation qui finit.
  const pose = (client, expression) => banc.attendreStable(() => client.evaluer(`(() => { const e = (${expression}); if (!e) return null;
    const r = e.getBoundingClientRect(); return { immobile: ${banc.immobile.replaceAll("document", "e.ownerDocument")},
      place: [r.x, r.y, r.width, r.height].map(Math.round) }; })()`), { voulu: (lu) => !!lu?.immobile, delaiMs: DELAI_POSE_MS });
  const image = async (contexte, suffixe, expression) => {
    if (expression && await amener(contexte.etat.clientAgent, expression)) await pose(contexte.etat.clientAgent, expression);
    await banc.imageDe(contexte.etat, contexte.options, suffixe);
  };

  // --- Diagrammes et équations -------------------------------------------------------------------------------------
  const EXPR_DESSIN = `(() => { ${OUTILS_PAGE} const p = ${partie("DIAG-BANC")}; if (!p) return null;
    const vue = p.ownerDocument.defaultView;
    const toile = p.ownerDocument.createElement('canvas'); toile.width = toile.height = 1; const c = toile.getContext('2d', { willReadFrequently: true });
    const rvb = (couleur) => { c.clearRect(0, 0, 1, 1); c.fillStyle = 'rgba(0,0,0,0)'; c.fillStyle = couleur; c.fillRect(0, 0, 1, 1); return [...c.getImageData(0, 0, 1, 1).data]; };
    const clarte = (v) => v.slice(0, 3).map((x) => x / 255).map((x) => x <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4)
      .reduce((s, x, i) => s + x * [0.2126, 0.7152, 0.0722][i], 0);
    const contraste = (a, b) => { const [h, l] = [clarte(a), clarte(b)].sort((x, y) => y - x); return Math.round((h + 0.05) / (l + 0.05) * 10) / 10; };
    const racine = vue.getComputedStyle(p.ownerDocument.documentElement);
    const fondDe = (e) => { for (let x = e; x && x.nodeType === 1; x = x.parentElement) { const v = rvb(vue.getComputedStyle(x).backgroundColor); if (v[3] > 200) return v; }
      return rvb(racine.getPropertyValue('--vscode-sideBar-background').trim() || racine.getPropertyValue('--vscode-editor-background').trim()); };
    const panneau = p.querySelector('[data-component="markdown-mermaid"]');
    const svg = panneau?.querySelector('svg:not([data-component="icon"] svg)');
    const dessin = [...(panneau?.querySelectorAll('svg') ?? [])].find((s) => s.querySelector('g.node')) ?? svg;
    const cadreDessin = dessin?.getBoundingClientRect();
    const libelles = ${JSON.stringify(LIBELLES_SCHEMA)}.map((texte) => {
      const e = [...(dessin?.querySelectorAll('*') ?? [])].filter((x) => x.textContent.trim() === texte).at(-1);
      if (!e) return { texte, absent: true };
      const r = e.getBoundingClientRect(); const cadre = e.closest('foreignObject')?.getBoundingClientRect();
      const forme = e.closest('g.node')?.querySelector('rect, polygon, circle, path');
      const s = vue.getComputedStyle(e);
      const couleur = rvb(e instanceof vue.SVGElement ? s.fill : s.color);
      const fondForme = forme ? rvb(vue.getComputedStyle(forme).fill) : null;
      return { texte, largeur: Math.round(r.width), hauteur: Math.round(r.height * 10) / 10,
        coupe: !!cadre && (r.right > cadre.right + 1 || r.left < cadre.left - 1),
        contraste: contraste(couleur, fondForme && fondForme[3] > 200 ? fondForme : fondDe(e)) };
    });
    const fleches = [...(dessin?.querySelectorAll('g.edgePaths path, path.flowchart-link') ?? [])]
      .filter((f, i, toutes) => toutes.indexOf(f) === i).map((f) => ({ longueur: Math.round(f.getTotalLength()), pointe: !!f.getAttribute('marker-end'),
        contraste: contraste(rvb(vue.getComputedStyle(f).stroke), fondDe(panneau)) }));
    const forme = dessin?.querySelector('g.node rect, g.node polygon');
    const fondBoite = forme ? Math.round(clarte(rvb(vue.getComputedStyle(forme).fill)) * 100) / 100 : null;
    const maths = [...p.querySelectorAll('.katex')];
    const enLigne = maths.find((m) => !m.closest('.katex-display')); const bloc = p.querySelector('.katex-display');
    const composee = (m) => { const h = m?.querySelector('.katex-html'); const r = h?.getBoundingClientRect(); return !!r && r.width > 10 && r.height > 8; };
    const mathml = p.querySelector('.katex-mathml');
    const sans = p.cloneNode(true); sans.querySelectorAll('.katex, [data-component="markdown-mermaid"], pre').forEach((e) => e.remove());
    const fil = p.getBoundingClientRect();
    return {
      etat: panneau?.getAttribute('data-state') ?? null,
      svg: cadreDessin ? { largeur: Math.round(cadreDessin.width), hauteur: Math.round(cadreDessin.height), noeuds: dessin.querySelectorAll('g.node').length,
        deborde: cadreDessin.right > fil.right + 1 } : null,
      libelles, fleches, fondBoite,
      sourceCachee: [...p.querySelectorAll('pre code[data-lang="mermaid"]')].every((e) => !visible(e.parentElement)),
      enLigne: composee(enLigne), bloc: composee(bloc),
      blocCoupe: !!bloc && bloc.querySelector('.katex-html').getBoundingClientRect().width > fil.width + 1,
      erreursMaths: p.querySelectorAll('.katex-error').length,
      mathmlCache: mathml ? vue.getComputedStyle(mathml).position === 'absolute' : null,
      police: [...p.ownerDocument.fonts].some((f) => /KaTeX/.test(f.family) && f.status === 'loaded'),
      contrasteMaths: maths[0] ? contraste(rvb(vue.getComputedStyle(maths[0]).color), fondDe(maths[0])) : null,
      restes: (sans.textContent.match(/\\\\\\(|\\\\\\)|\\$\\$|\\\\int|\\\\frac|e\\^\\{/g) ?? []).join(' '),
      sombre: p.ownerDocument.body.classList.contains('vscode-dark'),
    }; })()`;

  function jugerDessin(juger, lu, ou, sombre) {
    juger(`${ou} : le thème affiché`, sombre ? "sombre" : "clair", lu ? (lu.sombre ? "sombre" : "clair") : "rien lu", lu && lu.sombre === sombre);
    juger(`${ou} : diagramme dessiné (SVG, 3 boîtes, dimensions)`, "rendu, 3 boîtes, au moins 80 × 100 px, dans le panneau",
      lu?.svg ? `${lu.etat}, ${lu.svg.noeuds} boîte(s), ${lu.svg.largeur} × ${lu.svg.hauteur} px${lu.svg.deborde ? ", dépasse du panneau" : ""}` : `aucun dessin (${lu?.etat ?? "pas de panneau"})`,
      lu?.etat === "rendered" && lu.svg?.noeuds === 3 && lu.svg.largeur >= 80 && lu.svg.hauteur >= 100 && !lu.svg.deborde);
    const libelles = lu?.libelles ?? [];
    const mauvais = libelles.filter((l) => l.absent || l.largeur < 5 || l.hauteur < HAUTEUR_TEXTE_MIN || l.coupe || l.contraste < CONTRASTE_MIN);
    juger(`${ou} : textes du diagramme lisibles`, `4 textes, ${HAUTEUR_TEXTE_MIN} px au moins, entiers, contraste ≥ ${CONTRASTE_MIN}`,
      libelles.map((l) => (l.absent ? `${l.texte} : absent` : `${l.texte} ${l.hauteur} px, contraste ${l.contraste}${l.coupe ? ", COUPÉ" : ""}`)).join(" ; ") || "aucun",
      libelles.length === LIBELLES_SCHEMA.length && mauvais.length === 0);
    juger(`${ou} : le dessin suit le thème`, sombre ? "boîtes sombres (clarté < 0,3)" : "boîtes claires (clarté > 0,5)",
      `clarté ${lu?.fondBoite ?? "absente"}`, typeof lu?.fondBoite === "number" && (sombre ? lu.fondBoite < 0.3 : lu.fondBoite > 0.5));
    const fleches = lu?.fleches ?? [];
    juger(`${ou} : les deux flèches du dessin`, `2 flèches avec pointe, 10 px au moins, contraste ≥ ${CONTRASTE_MIN}`,
      fleches.map((f) => `${f.longueur} px${f.pointe ? "" : " sans pointe"}, contraste ${f.contraste}`).join(" ; ") || "aucune",
      fleches.length === 2 && fleches.every((f) => f.pointe && f.longueur >= 10 && f.contraste >= CONTRASTE_MIN));
    juger(`${ou} : la source du diagramme n'est pas montrée`, "cachée", lu?.sourceCachee ? "cachée" : "visible", lu?.sourceCachee);
    juger(`${ou} : équation en ligne et équation en bloc composées`, "les deux, sans erreur, police KaTeX, double cachée",
      lu ? `en ligne ${lu.enLigne ? "oui" : "non"}, en bloc ${lu.bloc ? "oui" : "non"}${lu.blocCoupe ? " (dépasse)" : ""}, ${lu.erreursMaths} erreur(s), police ${lu.police ? "chargée" : "absente"}, MathML ${lu.mathmlCache ? "caché" : "visible ou absent"}` : "rien",
      lu?.enLigne && lu.bloc && !lu.blocCoupe && lu.erreursMaths === 0 && lu.police && lu.mathmlCache);
    juger(`${ou} : pas de code d'équation à l'écran`, "aucun", lu ? lu.restes || "aucun" : "rien lu", lu && !lu.restes);
    juger(`${ou} : contraste des équations`, `≥ ${CONTRASTE_MIN}`, String(lu?.contrasteMaths ?? "absent"), lu?.contrasteMaths >= CONTRASTE_MIN);
  }

  const lireDessin = async (client) => {
    await valeur(() => client.evaluer(`(() => { const d = ${partie("DIAG-BANC")}?.querySelector('[data-component="markdown-mermaid"]')?.getAttribute('data-state'); return d === 'rendered' || d === 'error'; })()`));
    await valeur(() => client.evaluer(`${DOC_AGENT}?.fonts.status === 'loaded'`), 5_000);
    return banc.attendreStable(() => client.evaluer(EXPR_DESSIN), { delaiMs: DELAI_DESSIN_MS });
  };

  async function mesurerDiagrammes(_workbench, contexte) {
    const { resultats, pret } = await ouvrir(contexte);
    if (!pret) return resultats;
    const juger = juge(resultats);
    const { etat, espace, modeAgent } = contexte;
    const client = etat.clientAgent;
    const mot = modeAgent.temoin ? "kua-scenario:diagramme-temoin" : "kua-scenario:diagramme";
    const schema = `${partie("DIAG-BANC")}?.querySelector('[data-component="markdown-mermaid"]')`;
    const equations = `${partie("DIAG-BANC")}?.querySelector('.katex')?.closest('p, .katex-display')`;

    if (!await envoyer(contexte, juger, "clair", `${mot} Montre le parcours en clair.`, "FIN-DIAG")) return resultats;
    const clair = await lireDessin(client);
    jugerDessin(juger, clair, "thème clair", false);
    await image(contexte, "clair-diagramme", schema);
    await image(contexte, "clair-equations", equations);

    // Le thème changé en cours de conversation : ce qui est déjà affiché doit rester lisible.
    banc.reglerProfil(espace, { "workbench.colorTheme": THEME_SOMBRE });
    const sombre = await attendreCondition(client, `!!${DOC_AGENT}?.body.classList.contains('vscode-dark')`, DELAI_DESSIN_MS);
    if (!juger("thème sombre appliqué sans relancer", "oui", sombre ? "oui" : "non", sombre)) return resultats;
    // Le dessin déjà affiché est refait dans le nouveau thème.
    const redessine = await banc.attendreStable(() => client.evaluer(EXPR_DESSIN),
      { voulu: (lu) => !!lu?.sombre && typeof lu.fondBoite === "number" && lu.fondBoite < 0.3, delaiMs: DELAI_DESSIN_MS });
    jugerDessin(juger, redessine, "déjà affiché, après passage au sombre", true);
    await image(contexte, "sombre-deja-affiche", schema);

    if (!await envoyer(contexte, juger, "sombre", `${mot} Montre le parcours en sombre.`, "FIN-DIAG")) return resultats;
    const neuf = await lireDessin(client);
    jugerDessin(juger, neuf, "thème sombre", true);
    await image(contexte, "sombre-diagramme", schema);
    await image(contexte, "sombre-equations", equations);

    if (!await envoyer(contexte, juger, "diagramme invalide", "kua-scenario:diagramme-casse Montre un diagramme cassé.", "diagramme cassé.")) return resultats;
    await valeur(() => client.evaluer(`${partie("CASSE-BANC")}?.querySelector('[data-component="markdown-mermaid"]')?.getAttribute('data-state') === 'error'`));
    const casse = await client.evaluer(`(() => { ${OUTILS_PAGE} const p = ${partie("CASSE-BANC")}; if (!p) return null;
      const code = p.querySelector('pre code[data-lang="mermaid"]'); const panneau = p.querySelector('[data-component="markdown-mermaid"]');
      return { source: !!code && visible(code.parentElement) && code.textContent.includes('SOURCE-CASSEE'), etat: panneau?.getAttribute('data-state') ?? null,
        message: panneau?.textContent.replace(/\\s+/g, ' ').trim().slice(0, 200) ?? '', apres: [...p.querySelectorAll('p')].some((e) => visible(e) && e.textContent.includes('Texte après le diagramme cassé.')),
        bombes: [...p.ownerDocument.body.querySelectorAll('svg[aria-roledescription="error"]')].filter(visible).length }; })()`);
    console.log(`diagramme invalide, message affiché : ${casse?.message ?? "rien"}`);
    juger("diagramme invalide : son texte reste lisible et la suite de la réponse s'affiche", "source visible, message d'erreur, texte suivant, aucun dessin d'erreur",
      casse ? `source ${casse.source ? "visible" : "absente"}, état ${casse.etat}, texte suivant ${casse.apres ? "présent" : "absent"}, ${casse.bombes} dessin(s) d'erreur` : "réponse absente",
      casse?.source && casse.etat === "error" && casse.apres && casse.bombes === 0);
    juger("diagramme invalide : le message est dans la langue de Kua", "aucun mot du moteur de dessin", casse?.message || "rien",
      !!casse?.message && !ANGLAIS_DIAGRAMME.test(casse.message));
    await image(contexte, "casse", `${partie("CASSE-BANC")}`);
    await envoyer(contexte, juger, "après le diagramme invalide", "kua-scenario:texte Encore là ?", "Réponse du banc d'essai de Kua.");
    return resultats;
  }

  // --- Jauge du contexte et compactage -----------------------------------------------------------------------------
  const lireJauge = (client) => client.evaluer(`(() => { const d = ${DOC_AGENT}; if (!d) return null;
    const comptes = [...d.querySelectorAll('.context-progress-count')].map((e) => e.textContent);
    return { compte: comptes[0] ?? null, total: comptes[1] ?? null,
      entete: d.querySelector('.task-header-tokens')?.innerText.replace(/\\\\s+/g, ' ') ?? null,
      attente: d.querySelector('[data-slot="context-progress-attente"]')?.textContent ?? null,
      part: d.querySelector('[data-slot="task-header-stats"]')?.textContent.match(/\\d+%/)?.[0] ?? null,
      barre: d.querySelector('.context-progress-used')?.style.width ?? null }; })()`);
  const direJauge = (j) => `${j?.compte ?? "rien"} (${j?.part ?? "sans %"}, barre ${j?.barre ?? "absente"})`;
  // `voulu` : ce que la jauge doit montrer une fois à jour ; au bout du délai, ce qu'elle montre est jugé tel quel.
  const jauge = async (client, voulu) => {
    const lue = await banc.attendreStable(() => lireJauge(client),
      { voulu: (j) => !!j && voulu(lireCompte(j.compte), j), delaiMs: DELAI_ETAT_MS });
    console.log(`jauge : ${direJauge(lue)}`);
    return { ...lue, jetons: lireCompte(lue?.compte) };
  };

  async function mesurerContexte(_workbench, contexte) {
    const { resultats, pret } = await ouvrir(contexte);
    if (!pret) return resultats;
    const juger = juge(resultats);
    const { etat, espace, modeAgent } = contexte;
    const client = etat.clientAgent;
    const mot = modeAgent.temoin ? "kua-scenario:contexte-temoin" : "kua-scenario:contexte";

    if (!await envoyer(contexte, juger, "tour 1", `${mot} CTX-UN première demande`, "CTX-LONGUE fin.")) return resultats;
    const un = await jauge(client, (jetons, j) => jetons !== null && !!j.part);
    if (!await envoyer(contexte, juger, "tour 2", `${mot} CTX-DEUX deuxième demande`, "CTX-REPONSE")) return resultats;
    const deux = await jauge(client, (jetons) => jetons > un.jetons);
    if (!await envoyer(contexte, juger, "tour 3", `${mot} CTX-TROIS troisième demande`, "CTX-REPONSE")) return resultats;
    const annonces = requetes(espace).filter((r) => recus(r, "user").some((t) => t.includes("CTX-TROIS")) && r.outils?.length).at(-1);
    const signes = (annonces?.corps?.messages ?? []).filter((m) => m.role !== "system" && m.role !== "developer")
      .reduce((s, m) => s + (Array.isArray(m.content) ? m.content.map((p) => p.text ?? "").join("\n") : String(m.content ?? "")).length, 0);
    const annoncee = (jetons) => signes > 0 && Math.abs(jetons - (2 * signes + 20)) <= (2 * signes) * 0.02 + 100;
    const trois = await jauge(client, annoncee);
    juger("la jauge monte avec la conversation", "tour 1 < tour 2 ≤ tour 3", `${direJauge(un)} ; ${direJauge(deux)} ; ${direJauge(trois)}`,
      un.jetons !== null && deux.jetons > un.jetons && trois.jetons >= deux.jetons && !!trois.part);
    juger("la jauge dit ce que le modèle annonce", `≈ ${2 * signes + 20} jetons`, String(trois.jetons), annoncee(trois.jetons));
    await image(contexte, "jauge-haute");

    const largeurs = await client.evaluer(`[...['.context-progress-bar', '.context-progress-used']].map((s) => Math.round(${DOC_AGENT}?.querySelector(s)?.getBoundingClientRect().width ?? 0))`);
    juger("la barre de la jauge se voit", "barre d'au moins 60 px, partie utilisée dessinée", `barre ${largeurs[0]} px, utilisé ${largeurs[1]} px`, largeurs[0] >= 60 && largeurs[1] > 0);
    const barre = await banc.pointer(client, `d.querySelector('.context-progress-bar')`, { geste: "survol" });
    const bulle = barre && await valeur(() => client.evaluer(`(() => { ${OUTILS_PAGE} const b = [...(${DOC_AGENT}?.querySelectorAll('[data-component="tooltip"]') ?? [])].filter(visible).at(-1);
      return b ? b.innerText.replace(/\\s+/g, ' ').trim() : null; })()`), 5_000);
    const plat = (t) => String(t ?? "").replace(/\s+/g, " ");
    juger("le détail de la jauge s'ouvre", `porte ${trois.compte} et le total ${trois.total}`, bulle ?? "rien",
      !!bulle && !!trois.total && bulle.includes(plat(trois.compte)) && bulle.includes(plat(trois.total)));
    juger("le détail est en français", "aucun mot anglais", bulle ?? "rien", !!bulle && !ANGLAIS_JAUGE.test(bulle));
    juger("le détail sépare ses informations", "trois informations séparées par « · »", bulle ?? "rien", bulle?.split(" · ").length === 3);
    juger("les comptes s'écrivent à la française", "« 74,9 k »", `${plat(trois.compte)} et ${plat(trois.total)}`,
      /^\d+,\d k$/.test(plat(trois.compte)) && /^\d+,\d k$/.test(plat(trois.total)));
    juger("l'en-tête dit « Jetons »", "Jetons, sans « Tokens »", trois.entete?.slice(0, 120) ?? "rien",
      !!trois.entete && trois.entete.includes("Jetons") && !trois.entete.includes("Tokens"));
    await image(contexte, "detail");

    const bouton = await banc.pointer(client, `d.querySelector('[data-component="task-header"] [aria-label="Compacter la conversation"]')`);
    if (!juger("« Compacter la conversation »", "cliqué", bouton ? "cliqué" : "bouton introuvable", bouton)) return resultats;
    const resume = await valeur(() => requetes(espace).find((r) => recus(r, "system").some((t) => t.includes("context summarization agent"))), DELAI_REPONSE_MS);
    juger("le faux modèle reçoit la demande de résumé, avec le premier message", "oui",
      !resume ? "aucune demande de résumé" : JSON.stringify(resume.corps).includes("CTX-UN") ? "oui" : "sans le premier message",
      resume && JSON.stringify(resume.corps).includes("CTX-UN"));
    const repere = () => client.evaluer(`[...(${FIL}?.querySelectorAll('[data-slot="compaction-part-label"]') ?? [])].at(-1)?.textContent.trim() ?? null`);
    const pendant = await valeur(repere, 5_000);
    juger("pendant le résumé, le fil dit qu'il est en cours", `« ${ETATS_RESUME.encours} »`, pendant ?? "aucun repère", pendant === ETATS_RESUME.encours);
    await valeur(async () => { const lu = await repere(); return lu && lu !== ETATS_RESUME.encours; }, DELAI_REPONSE_MS);
    await banc.auRepos(client);
    const fini = await repere();
    juger(LIGNE_REPERE, `« ${ETATS_RESUME.faite} »`, fini ?? "aucun repère", fini === ETATS_RESUME.faite);
    await image(contexte, "apres-resume");
    if (!modeAgent.temoin) {
      const resumeLu = await client.evaluer(`${partie("RESUME-DU-BANC-7731")}?.innerText ?? null`);
      juger("les titres du résumé sont en français", "« Objectif » et « Prochaine étape », aucun titre anglais",
        resumeLu?.replace(/\s+/g, " ") ?? "résumé absent du fil",
        !!resumeLu && resumeLu.includes("Objectif") && resumeLu.includes("Prochaine étape") && !/Objective|Next Move/.test(resumeLu));
      await image(contexte, "resume-titres", partie("RESUME-DU-BANC-7731"));
    }
    if (modeAgent.temoin) {
      juger("résumé refusé : le fil le dit", `« ${ETATS_RESUME.echec} »`, fini ?? "aucun repère", fini === ETATS_RESUME.echec);
      return resultats;
    }
    const apresResume = await jauge(client, (_jetons, j) => j.compte === null && j.part === null && j.attente === ATTENTE_JAUGE);
    juger("après le résumé, la jauge n'annonce pas l'ancienne taille", `aucun compte ni pourcentage, « ${ATTENTE_JAUGE} »`,
      `${direJauge(apresResume)}, ${apresResume.attente ?? "sans texte d'attente"}`,
      apresResume.compte === null && apresResume.part === null && apresResume.attente === ATTENTE_JAUGE);
    await image(contexte, "jauge-attente");

    if (!await envoyer(contexte, juger, "après le compactage", `${mot} CTX-QUATRE quatrième demande`, "CTX-REPONSE")) return resultats;
    const suite = requetes(espace).filter((r) => r.outils?.length && recus(r, "user").some((t) => t.includes("CTX-QUATRE"))).at(-1);
    const corps = JSON.stringify(suite?.corps?.messages?.filter((m) => m.role !== "system") ?? []);
    juger("la demande suivante porte le résumé à la place du début", "résumé présent, premier message et longue réponse absents",
      !suite ? "aucune demande" : `résumé ${corps.includes("RESUME-DU-BANC-7731") ? "présent" : "absent"}, CTX-UN ${corps.includes("CTX-UN ") ? "présent" : "absent"}, longue réponse ${corps.includes("CTX-LONGUE") ? "présente" : "absente"}`,
      suite && corps.includes("RESUME-DU-BANC-7731") && !corps.includes("CTX-UN ") && !corps.includes("CTX-LONGUE"));
    const quatre = await jauge(client, (jetons) => jetons !== null && jetons < trois.jetons / 2);
    juger("la jauge baisse", `moins de la moitié de ${trois.compte}`, direJauge(quatre), quatre.jetons !== null && quatre.jetons < trois.jetons / 2);
    await image(contexte, "jauge-basse");
    return resultats;
  }

  // --- Commande longue en arrière-plan ------------------------------------------------------------------------------
  const poserBoucle = (espace) => writeFileSync(join(espace.dossier, SCRIPT_LONG),
    `echo $$ > ${PID_SCRIPT}\ni=0\nwhile :; do i=$((i+1)); echo "LIGNE-BANC $i"; sleep 1; done\n`);
  const ps = () => execFileSync("ps", ["-axo", "pid=,ppid=,command="], { encoding: "utf8", maxBuffer: 8 * 1024 * 1024 });
  const titresCartes = (client) => client.evaluer(`[...(${FIL}?.querySelectorAll('[data-slot="basic-tool-tool-title"]') ?? [])].map((e) => e.textContent.trim())`);

  async function mesurerArrierePlan(_workbench, contexte) {
    const { resultats, pret } = await ouvrir(contexte);
    if (!pret) return resultats;
    const juger = juge(resultats);
    const { etat, espace, modeAgent } = contexte;
    const client = etat.clientAgent;
    let pid = null;
    let vus = [];
    try {
      if (!await envoyer(contexte, juger, "lancer", "kua-scenario:arriere-lancer Lance la boucle du banc en arrière-plan.", "BG-LANCER fait.")) return resultats;
      const fichier = join(espace.dossier, PID_SCRIPT);
      pid = await valeur(() => (existsSync(fichier) ? Number(readFileSync(fichier, "utf8").trim()) : null), 10_000);
      vus = pid ? processusDeLaBoucle(ps(), pid) : [];
      console.log(`processus de la boucle : ${vus.map((p) => `${p.pid} ${p.commande.slice(0, 80)}`).join(" | ") || "aucun"}`);
      if (!juger("la commande tourne après la fin du tour (ps)", "au moins le script", `${vus.length} processus`, vus.some((p) => p.pid === pid))) return resultats;
      await image(contexte, "lancee");

      await envoyer(contexte, juger, "la conversation reste utilisable", "kua-scenario:texte BG-PENDANT Tu m'entends ?", "Réponse du banc d'essai de Kua.");
      juger("la commande tourne toujours pendant la conversation (ps)", "oui", processusDeLaBoucle(ps(), pid).some((p) => p.pid === pid) ? "oui" : "non",
        processusDeLaBoucle(ps(), pid).some((p) => p.pid === pid));

      if (!await envoyer(contexte, juger, "lire la sortie", "kua-scenario:arriere-lire Que dit la boucle ?", "BG-LIRE fait.")) return resultats;
      // Seul le résultat de l'appel « logs » : le lancement et l'arrêt portent aussi des lignes.
      const sortie = requetes(espace).flatMap((r) => {
        const messages = r.corps?.messages ?? [];
        const appels = messages.flatMap((m) => m.tool_calls ?? [])
          .filter((a) => a.function?.name === "background_process" && /"action":\s*"logs"/.test(a.function.arguments)).map((a) => a.id);
        return messages.filter((m) => m.role === "tool" && appels.includes(m.tool_call_id)).map((m) => String(m.content));
      }).filter((t) => t.includes("LIGNE-BANC")).at(-1);
      juger("la sortie revient à l'agent", "des lignes « LIGNE-BANC »", sortie ? `${sortie.split("LIGNE-BANC").length - 1} ligne(s)` : "aucune", sortie);
      const carte = `[...d.querySelector(${JSON.stringify(SELECTEUR_FIL)})?.querySelectorAll('[data-slot="basic-tool-tool-title"]') ?? []].at(-1)`;
      const visible = `(() => { ${OUTILS_PAGE} return [...(${FIL}?.querySelectorAll('[data-slot="background-process-output"]') ?? [])].some((e) => visible(e) && e.textContent.includes('LIGNE-BANC')); })()`;
      if (!await client.evaluer(visible)) await banc.pointer(client, carte);
      const lue = await attendreCondition(client, visible, 5_000);
      juger("la sortie se lit à l'écran, carte ouverte", "des lignes « LIGNE-BANC »", lue ? "présentes" : "absentes", lue);
      await image(contexte, "sortie");

      // Toutes les cartes, ouvertes, avec tous leurs textes.
      const CARTES = `[...(${FIL}?.querySelectorAll('[data-component="tool-part-wrapper"]') ?? [])]`;
      // `voulu` : ce que les cartes ouvertes doivent dire une fois l'état du moteur arrivé jusqu'à elles.
      const textesCartes = async (voulu) => {
        await client.evaluer(`${CARTES}.filter((c) => !c.querySelector('[data-component="background-process-details"]'))
          .forEach((c) => c.querySelector('[data-component="tool-trigger"]')?.click())`);
        const lu = await banc.attendreStable(() => client.evaluer(`(() => { const cartes = ${CARTES}; return {
          ouvertes: cartes.every((c) => !c.querySelector('[data-component="tool-trigger"]') || !!c.querySelector('[data-component="background-process-details"]')),
          boutons: ${BOUTONS}.length, textes: cartes.map((c) => c.innerText.replace(/\\s+/g, ' ').trim()).filter(Boolean) }; })()`),
          { voulu: (l) => l.ouvertes && voulu(l.textes.join(" "), l.boutons), delaiMs: DELAI_ETAT_MS });
        return lu.textes;
      };
      const BOUTONS = `[...(${FIL}?.querySelectorAll('[data-slot="kua-arriere-arreter"]') ?? [])]`;
      const boutons = () => client.evaluer(`${BOUTONS}.length`);
      const tournant = await textesCartes((texte, nombre) => texte.includes("en cours") && nombre === 1);
      juger("tant que la commande tourne : « en cours », et un seul bouton « Arrêter »", "« en cours », 1 bouton",
        `${tournant.join(" ").includes("en cours") ? "« en cours »" : "sans « en cours »"}, ${await boutons()} bouton(s)`,
        tournant.join(" ").includes("en cours") && (await boutons()) === 1);

      const arret = modeAgent.temoin ? "kua-scenario:arriere-etat Arrête la boucle." : "kua-scenario:arriere-arreter Arrête la boucle.";
      if (!await envoyer(contexte, juger, "arrêter", arret, "fait.")) return resultats;
      const morts = await valeur(() => processusDeLaBoucle(ps(), pid).length === 0 && vus.every((p) => !vivant(p.pid)), DELAI_MORT_MS);
      const restes = processusDeLaBoucle(ps(), pid);
      juger("le processus est mort (compté par le système)", "aucun processus de la boucle",
        morts ? "aucun" : `${restes.length} encore là : ${restes.map((p) => p.pid).join(", ")}`, morts);
      await image(contexte, "arretee");
      const textes = await textesCartes((texte, nombre) => texte.includes("arrêtée") && !texte.includes("en cours") && nombre === 0);
      console.log(`cartes d'arrière-plan : ${textes.join(" | ")}`);
      juger("les cartes d'arrière-plan sont en français", "3 cartes au moins, aucun mot anglais, « arrêtée »",
        textes.map((t) => ANGLAIS_CARTES.exec(t)?.[0]).filter(Boolean).join(", ") || `${textes.length} carte(s), aucun mot anglais`,
        textes.length >= 3 && !textes.some((t) => ANGLAIS_CARTES.test(t)) && textes.join(" ").includes("arrêtée"));
      juger("après l'arrêt, aucune carte ne dit « en cours » ni ne montre de bouton", "aucune, 0 bouton",
        `${textes.filter((t) => t.includes("en cours")).length} carte(s) « en cours », ${await boutons()} bouton(s)`,
        !textes.some((t) => t.includes("en cours")) && (await boutons()) === 0);
      juger("la ligne d'accord dit la règle en une phrase", "« toute commande », sans « correspondu »",
        textes.join(" ").match(/Approuvé[^)]*\)?/)?.[0] ?? "aucune ligne d'accord",
        textes.join(" ").includes("toute commande") && !textes.join(" ").includes("correspondu"));
      if (modeAgent.temoin) return resultats;

      // La même commande, relancée, puis arrêtée par le bouton de sa carte, sans rien demander à l'agent.
      unlinkSync(fichier);
      if (!await envoyer(contexte, juger, "relancer", "kua-scenario:arriere-lancer Relance la boucle du banc en arrière-plan.", "BG-LANCER fait.")) return resultats;
      pid = await valeur(() => (existsSync(fichier) ? Number(readFileSync(fichier, "utf8").trim()) || null : null), 10_000);
      vus = pid ? processusDeLaBoucle(ps(), pid) : [];
      if (!juger("la commande relancée tourne (ps)", "au moins le script", `${vus.length} processus`, vus.some((p) => p.pid === pid))) return resultats;
      const offert = await attendreCondition(client, `${BOUTONS}.length === 1`, 10_000);
      juger("un seul bouton « Arrêter », sur la carte de la commande relancée", "1 bouton", `${await boutons()} bouton(s)`, offert);
      await image(contexte, "bouton", `${BOUTONS}.at(-1)`);
      const avant = requetes(espace).length;
      const clic = await banc.pointer(client, `[...(d.querySelector(${JSON.stringify(SELECTEUR_FIL)})?.querySelectorAll('[data-slot="kua-arriere-arreter"]') ?? [])].at(-1)`);
      if (!juger("clic sur « Arrêter »", "bouton nommé « Arrêter la commande … »", clic ? `« ${clic.nom} »` : "bouton introuvable",
        !!clic?.nom?.startsWith("Arrêter la commande"))) return resultats;
      const tues = await valeur(() => processusDeLaBoucle(ps(), pid).length === 0 && vus.every((p) => !vivant(p.pid)), DELAI_MORT_MS);
      const encore = processusDeLaBoucle(ps(), pid);
      juger("après le clic, le processus est mort (compté par le système)", "aucun processus de la boucle",
        tues ? "aucun" : `${encore.length} encore là : ${encore.map((p) => p.pid).join(", ")}`, tues);
      const DIT = `[...(${FIL}?.querySelectorAll('[data-slot="kua-arriere-arret"]') ?? [])].map((e) => e.innerText.trim()).join(' ')`;
      const dite = await attendreCondition(client, `${DIT}.includes('arrêtée') && ${BOUTONS}.length === 0`, 10_000);
      juger("la carte dit « arrêtée » et retire le bouton", "« Commande : arrêtée », 0 bouton",
        `« ${await client.evaluer(DIT)} », ${await boutons()} bouton(s)`, dite);
      juger("le bouton n'a rien demandé à l'agent", "aucune requête au modèle", `${requetes(espace).length - avant} requête(s)`,
        requetes(espace).length === avant);
      await image(contexte, "apres-clic", `${FIL}?.querySelector('[data-slot="kua-arriere-arret"]')`);
      return resultats;
    } finally {
      // Rien de la boucle ne survit au parcours, même rouge.
      if (pid) for (const p of [...vus, ...processusDeLaBoucle(ps(), pid)]) if (vivant(p.pid)) { try { process.kill(p.pid, "SIGKILL"); } catch { /* déjà mort */ } }
    }
  }
  const vivant = (pid) => { try { process.kill(pid, 0); return true; } catch { return false; } };

  // --- Deux sous-agents et le tableau partagé -----------------------------------------------------------------------
  async function mesurerEquipe(_workbench, contexte) {
    const { resultats, pret } = await ouvrir(contexte);
    if (!pret) return resultats;
    const juger = juge(resultats);
    const { espace } = contexte;
    const client = contexte.etat.clientAgent;
    if (!await envoyer(contexte, juger, "deux agents", "kua-scenario:equipe Lance deux agents qui se parlent.", "EQUIPE-FINIE", 150_000)) {
      await image(contexte, "bloque");
      return resultats;
    }
    const journal = requetes(espace).filter((r) => r.outils?.length);
    const de = (role) => journal.filter((r) => recus(r, "user").some((t) => t.includes(`kua-scenario:equipe-${role} `)));
    const porte = (role, mot) => de(role).some((r) => recus(r, "tool").some((t) => t.includes(mot)));
    juger("deux sous-agents lancés, chacun avec sa demande", "A et B", `A : ${de("a").length} requête(s), B : ${de("b").length}`, de("a").length && de("b").length);
    console.log(`ordre des requêtes : ${journal.map((r) => (de("a").includes(r) ? "A" : de("b").includes(r) ? "B" : "principal") + ` ${r.reponse}`).join(", ")}`);
    juger("le message de A arrive chez B (reçu par le faux modèle)", "MSG-DE-A-5521 dans un résultat d'outil de B", porte("b", "MSG-DE-A-5521") ? "présent" : "absent", porte("b", "MSG-DE-A-5521"));
    juger("la réponse de B arrive chez A (reçue par le faux modèle)", "REP-DE-B-8842 dans un résultat d'outil de A", porte("a", "REP-DE-B-8842") ? "présent" : "absent", porte("a", "REP-DE-B-8842"));
    const sousCartes = await client.evaluer(`[...(${FIL}?.querySelectorAll('[data-slot="task-tool-item"]') ?? [])].map((e) => e.innerText.replace(/\\s+/g, ' ').trim())`);
    console.log(`lignes des sous-agents : ${sousCartes.join(" | ")}`);
    juger("les cartes des sous-agents sont en français", "des lignes, aucun nom d'outil ni mot anglais",
      sousCartes.filter((t) => ANGLAIS_TABLEAU.test(t)).join(" ; ") || `${sousCartes.length} ligne(s), en français`,
      sousCartes.length >= 4 && !sousCartes.some((t) => ANGLAIS_TABLEAU.test(t)));
    const cartes = await titresCartes(client);
    console.log(`cartes du fil : ${cartes.join(" | ")}`);
    const nomsAgents = await client.evaluer(`[...(${FIL}?.querySelectorAll('[data-component="task-tool-heading"]') ?? [])].map((e) => e.innerText.replace(/\\s+/g, ' ').trim())`);
    juger("les cartes des sous-agents disent « Agent général »", "deux cartes, aucune « Agent general »", nomsAgents.join(" | ") || "aucune carte",
      nomsAgents.length >= 2 && nomsAgents.every((t) => t.includes("Agent général")));
    await image(contexte, "fil", `${FIL}?.querySelector('[data-component="task-tool-heading"]')`);
    // La carte de lecture du tableau, ouverte : les deux messages à l'écran.
    const lus = `(() => { ${OUTILS_PAGE} const t = ${FIL}?.innerText ?? ''; return t.includes('MSG-DE-A-5521') && t.includes('REP-DE-B-8842'); })()`;
    if (!await client.evaluer(lus)) {
      await banc.pointer(client, `[...d.querySelector(${JSON.stringify(SELECTEUR_FIL)})?.querySelectorAll('[data-slot="basic-tool-tool-title"]') ?? []].filter((e) => !e.closest('[data-component="task-tool-heading"]')).at(-1)`);
    }
    const aLEcran = await attendreCondition(client, lus, 5_000);
    juger("les deux messages se lisent à l'écran (tableau lu par l'agent principal)", "les deux", aLEcran ? "les deux" : "absents", aLEcran);
    await image(contexte, "tableau", `${FIL}?.querySelector('[data-slot="basic-tool-details"]')`);
    await banc.releverTextes(client, "fil de l'équipe", SELECTEUR_FIL);
    return resultats;
  }

  // --- Citer un passage d'une réponse -------------------------------------------------------------------------------
  const COMPOSEUR = `${DOC_AGENT}?.querySelector('textarea.prompt-input')`;
  const BOUTON = `${DOC_AGENT}?.querySelector('${BOUTON_CITER}')`;
  // Ce que le bouton montre : son texte, son nom, et s'il est entier dans la fenêtre et au-dessus de tout.
  const lireBouton = (client) => client.evaluer(`(() => { const b = ${BOUTON}; if (!b || b.hidden) return null;
    const d = b.ownerDocument; const r = b.getBoundingClientRect(); const vue = d.defaultView;
    const dessus = d.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
    return { texte: b.textContent, nom: b.getAttribute('aria-label'), largeur: Math.round(r.width), hauteur: Math.round(r.height),
      dedans: r.left >= 0 && r.top >= 0 && r.right <= vue.innerWidth && r.bottom <= vue.innerHeight, dessus: dessus === b }; })()`);
  const selection = (client) => client.evaluer(`${DOC_AGENT}?.getSelection()?.toString() ?? ''`);

  // Une vraie sélection à la souris, du début du texte de `de` à la fin du texte de `a` (expressions d'éléments du fil).
  async function glisser(client, de, a) {
    // Une sélection restée là ferait glisser son texte au lieu d'en commencer une autre.
    await client.evaluer(`${DOC_AGENT}?.getSelection()?.removeAllRanges()`);
    await amener(client, de);
    // Le défilement est fini quand les deux bouts restent à la même place.
    const points = await banc.attendreStable(() => client.evaluer(`(() => { const cadre = document.getElementById('active-frame'); const o = cadre.getBoundingClientRect();
      const bord = (e, dernier) => { const r = e.ownerDocument.createRange(); r.selectNodeContents(e);
        const rects = [...r.getClientRects()].filter((x) => x.width > 0 && x.height > 0); const x = dernier ? rects.at(-1) : rects[0];
        return { x: o.left + (dernier ? x.right - 1 : x.left + 1), y: o.top + x.top + x.height / 2 }; };
      const de = (${de}); const a = (${a}); return de && a ? [bord(de, false), bord(a, true)] : null; })()`), { voulu: (p) => !!p, delaiMs: DELAI_POSE_MS });
    if (!points) return false;
    const [debut, fin] = points;
    const souris = (type, point, buttons) => client.envoyer("Input.dispatchMouseEvent", { type, ...point, button: "left", buttons, clickCount: 1 });
    await souris("mousePressed", debut, 1);
    for (const part of [0.34, 0.67, 1]) await souris("mouseMoved", { x: debut.x + (fin.x - debut.x) * part, y: debut.y + (fin.y - debut.y) * part }, 1);
    await souris("mouseReleased", fin, 0);
    // La page pose ou non son bouton dans la tâche qui suit le relâchement : une tâche mise après la sienne le dit fait.
    await client.evaluer(`new Promise((suite) => ${DOC_AGENT}.defaultView.setTimeout(() => suite(true)))`);
    return true;
  }

  async function mesurerCiter(_workbench, contexte) {
    const { resultats, pret } = await ouvrir(contexte);
    if (!pret) return resultats;
    const juger = juge(resultats);
    const { etat, espace, modeAgent } = contexte;
    const client = etat.clientAgent;
    if (!await envoyer(contexte, juger, "réponse", "kua-scenario:code CITER-UN Montre la fonction.", "FIN-CODE")) return resultats;

    await client.evaluer(`${COMPOSEUR}?.focus()`);
    await client.envoyer("Input.insertText", { text: BROUILLON_CITER });
    const blocs = `[...(${partie("CODE-BANC")}?.querySelectorAll('p') ?? [])]`;
    const premier = `${blocs}.find((p) => p.textContent.includes('CODE-BANC'))`;
    const dernier = `${blocs}.find((p) => p.textContent.includes('FIN-CODE'))`;
    const bulle = `[...(${FIL}?.querySelectorAll('[data-slot="user-message-text"]') ?? [])].at(-1)`;

    // Une sélection à cheval sur la demande et la réponse n'offre rien.
    await glisser(client, bulle, premier);
    const chevauche = { texte: await selection(client), bouton: await lireBouton(client) };
    juger("à cheval sur deux messages : pas de bouton", "une sélection, aucun bouton",
      `${chevauche.texte.length} caractère(s), ${chevauche.bouton ? "bouton" : "aucun bouton"}`, chevauche.texte.includes("CITER-UN") && !chevauche.bouton);

    await glisser(client, bulle, bulle);
    const demande = await lireBouton(client);
    juger("dans sa propre demande aussi, le bouton paraît", "« Citer »", demande ? `« ${demande.texte} »` : "aucun bouton", demande?.texte === "Citer");

    const glissee = await glisser(client, premier, dernier);
    if (!juger("sélection à la souris dans la réponse", "faite", glissee ? "faite" : "réponse introuvable", glissee)) return resultats;
    const choisi = await selection(client);
    const bouton = await lireBouton(client);
    juger("le bouton « Citer » paraît près de la sélection, entier et au-dessus de tout", "« Citer », nommé, dans la fenêtre",
      bouton ? `« ${bouton.texte} » (${bouton.nom}), ${bouton.largeur} × ${bouton.hauteur} px${bouton.dedans ? "" : ", DÉPASSE"}${bouton.dessus ? "" : ", COUVERT"}` : "aucun bouton",
      bouton?.texte === "Citer" && !!bouton.nom && bouton.dedans && bouton.dessus);
    juger("la sélection reste entière sous le bouton", "de CODE-BANC à FIN-CODE", choisi.replace(/\s+/g, " ") || "rien",
      choisi.includes("CODE-BANC") && choisi.includes("FIN-CODE"));
    await image(contexte, "selection");

    // Témoin : le bouton est remplacé par sa copie, qui a son allure et aucune écoute : le clic ne cite plus rien.
    if (modeAgent.temoin) await client.evaluer(`${BOUTON}?.replaceWith(${BOUTON}.cloneNode(true))`);
    const avant = requetes(espace).length;
    const clic = await banc.pointer(client, `d.querySelector('${BOUTON_CITER}')`);
    if (!juger("clic sur « Citer »", "cliqué", clic ? "cliqué" : "bouton introuvable", clic)) return resultats;
    const clique = Date.now();
    await attendreCondition(client, `!!${COMPOSEUR}?.value.includes('> FIN-CODE')`, DELAI_ETAT_MS);
    // Repos voulu, objet de la mesure : « rien n'est envoyé au modèle » est une absence, qu'aucun fait n'annonce.
    await attendre(Math.max(0, REPOS_SANS_ENVOI_MS - (Date.now() - clique)));
    const lu = await client.evaluer(`(() => { const c = ${COMPOSEUR}; return c ? { valeur: c.value, curseur: c.selectionStart, pris: c.ownerDocument.activeElement === c } : null; })()`);
    console.log(`composeur après le clic : ${JSON.stringify(lu?.valeur)}`);
    if (!juger(LIGNES_TEMOIN["agent-citer"], "brouillon, ligne vide, lignes « > », ligne vide", JSON.stringify(lu?.valeur ?? null), citationJuste(lu?.valeur))) return resultats;
    juger("le curseur est après la citation, dans le composeur", `position ${lu.valeur.length}, composeur actif`,
      `position ${lu.curseur}, ${lu.pris ? "actif" : "inactif"}`, lu.curseur === lu.valeur.length && lu.pris);
    juger("le bouton a disparu après le clic", "aucun", await lireBouton(client) ? "encore là" : "aucun", !await lireBouton(client));
    juger("rien n'est envoyé au modèle", "aucune requête", `${requetes(espace).length - avant} requête(s)`, requetes(espace).length === avant);
    await image(contexte, "citee");

    await client.envoyer("Input.insertText", { text: "kua-scenario:texte CITER-SUITE Pourquoi ?" });
    await banc.toucher(client, "Enter", "Enter", 13);
    const recue = await valeur(() => requetes(espace).flatMap((r) => recus(r, "user")).find((t) => t.includes("CITER-SUITE")), DELAI_REPONSE_MS);
    juger("à l'envoi, le faux modèle reçoit la citation et la question", "les lignes citées puis la question",
      recue ? JSON.stringify(recue.slice(0, 400)) : "rien reçu",
      !!recue && MORCEAUX_CITES.every((m) => recue.includes(m)) && recue.indexOf("> FIN-CODE") < recue.indexOf("CITER-SUITE"));
    await attendreCondition(client, exprReponse(FIL, "CITER-SUITE", "Réponse du banc d'essai de Kua."), DELAI_REPONSE_MS);
    await banc.auRepos(client);
    await image(contexte, "envoyee", exprBulleDe(FIL, "CITER-SUITE"));

    // En sombre, sur un seul paragraphe.
    banc.reglerProfil(espace, { "workbench.colorTheme": THEME_SOMBRE });
    const sombre = await attendreCondition(client, `!!${DOC_AGENT}?.body.classList.contains('vscode-dark')`, DELAI_DESSIN_MS);
    if (!juger("thème sombre appliqué sans relancer", "oui", sombre ? "oui" : "non", sombre)) return resultats;
    await pose(client, partie("CODE-BANC")); // le code est recoloré dans le nouveau thème
    await glisser(client, premier, premier);
    const nuit = await lireBouton(client);
    juger("en sombre aussi, le bouton est dans la fenêtre", "« Citer », entier",
      nuit ? `« ${nuit.texte} »${nuit.dedans ? "" : ", DÉPASSE"}` : "aucun bouton", !!nuit?.dedans);
    await image(contexte, "sombre");
    await client.envoyer("Input.dispatchKeyEvent", { type: "rawKeyDown", key: "Escape", code: "Escape", windowsVirtualKeyCode: 27 });
    await client.envoyer("Input.dispatchKeyEvent", { type: "keyUp", key: "Escape", code: "Escape", windowsVirtualKeyCode: 27 });
    juger("Échap retire le bouton", "aucun", await lireBouton(client) ? "encore là" : "aucun", !await lireBouton(client));
    return resultats;
  }

  const SANS_ACCORD = { permission: { edit: "allow", bash: "allow" } };
  for (const temoin of [false, true]) {
    const modes = {
      "agent-diagrammes": { mesure: mesurerDiagrammes, preparer: (espace) => banc.reglerProfil(espace, { "workbench.colorTheme": "Kua clair" }) },
      "agent-contexte": { mesure: mesurerContexte },
      "agent-citer": { mesure: mesurerCiter, preparer: (espace) => banc.reglerProfil(espace, { "workbench.colorTheme": "Kua clair" }) },
      "agent-arriere-plan": { mesure: mesurerArrierePlan, preparer: poserBoucle },
      // Témoin : le tableau partagé coupé par la configuration.
      "agent-equipe": { mesure: mesurerEquipe, moteur: temoin ? { ...SANS_ACCORD, tableau: false } : SANS_ACCORD },
    };
    for (const [nom, { mesure, preparer, moteur = SANS_ACCORD }] of Object.entries(modes)) {
      const mode = temoin ? `${nom}-temoin` : nom;
      banc.MODES.push(mode);
      banc.MODES_AGENT[mode] = { delaiMs: banc.delaiMs, langue: "fr", temoin, preparer, moteur };
      banc.MESURES[mode] = !temoin ? mesure : async (workbench, contexte) => {
        rouges.clear();
        const resultats = await mesure(workbench, contexte);
        const attendue = LIGNES_TEMOIN[nom];
        console.log(`témoin : ligne « ${attendue} » ${rouges.has(attendue) ? "en écart, comme voulu" : "PAS en écart : ce témoin ne prouve rien"}`);
        return rouges.has(attendue) ? resultats : resultats.map(() => true);
      };
    }
  }
}
