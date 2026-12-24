// Parcours agent-textes du banc : lecture des textes affichés, du logo et du refus. Kua n'est jamais lancé : les
// expressions que le banc évalue dans la page sont jouées ici sur un petit document écrit à la main, à la forme du
// vrai panneau (WelcomeEmptyState.tsx, message-part.tsx, PromptInput.tsx).
// Usage : node --test kua/ecran/essais/agent-textes.test.mjs
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { after, mock, test } from "node:test";
import { fileURLToPath } from "node:url";

import {
  EXPR_BARRE_ETAT, EXPR_PANNEAU, EXPR_REFUS, INVITE, PHRASES_REFUS, TEXTES_ECRITS, lignesLogo, lignesRefus, lignesTextes,
} from "../mesurer-coque.mjs";
import * as banc from "../mesurer-coque.mjs";

const DEPOT = join(dirname(fileURLToPath(import.meta.url)), "..", "..", "..");
const PANNEAU = join(DEPOT, "packages", "kilo-vscode", "webview-ui", "src");
const ICONES = join(DEPOT, "packages", "kilo-vscode", "assets", "icons");
const LOGO_KILO = '<svg width="512" height="512" viewBox="0 0 512 512" fill="none" xmlns="http://www.w3.org/2000/svg">\n<path d="M512 0H0V512H512V0Z" fill="black"/>\n<path d="M322 377H377V421H307.857L278 391.143V322H322V377Z" fill="#FFDD00"/>\n</svg>\n';
const REFUS_MOTEUR = "The user rejected permission to use this specific tool call.";
const racines = [];
after(() => racines.forEach((r) => rmSync(r, { recursive: true, force: true })));

// --- Petit document : ce que les expressions du banc demandent au DOM, et rien de plus -----------------------------

function correspond(el, simple) {
  const motif = /^([a-z][a-z0-9]*)|\.([\w-]+)|#([\w-]+)|\[([\w-]+)(\^?=)"([^"]*)"\]|\[([\w-]+)\]/y;
  while (motif.lastIndex < simple.length) {
    const debut = motif.lastIndex;
    const m = motif.exec(simple);
    if (!m) throw new Error(`sélecteur non prévu par l'essai : ${simple.slice(debut)}`);
    const [, balise, classe, id, attribut, signe, valeur, present] = m;
    if (balise && el.localName !== balise) return false;
    if (classe && !(el.getAttribute("class") ?? "").split(" ").includes(classe)) return false;
    if (id && el.getAttribute("id") !== id) return false;
    if (attribut && !(signe === "=" ? el.getAttribute(attribut) === valeur : el.getAttribute(attribut)?.startsWith(valeur))) return false;
    if (present && el.getAttribute(present) === null) return false;
  }
  return true;
}
function correspondAuChemin(el, selecteur) {
  const parties = selecteur.trim().split(/\s+/);
  if (!correspond(el, parties.at(-1))) return false;
  let reste = parties.slice(0, -1);
  for (let p = el.parentElement; p && reste.length > 0; p = p.parentElement) if (correspond(p, reste.at(-1))) reste = reste.slice(0, -1);
  return reste.length === 0;
}

class Texte {
  constructor(texte) { this.nodeType = 3; this.textContent = texte; this.childNodes = []; }
  get parentElement() { return this.parentNode; }
  affiche() { return this.textContent.trim() !== "" && this.parentNode.affiche(); }
}
class Element {
  constructor(nom, attributs, enfants) {
    Object.assign(this, { nodeType: 1, localName: nom, attributs, childNodes: enfants, parentElement: null, shadowRoot: null });
    for (const enfant of enfants) { enfant.parentNode = this; if (enfant.nodeType === 1) enfant.parentElement = this; }
    if (nom === "img") Object.assign(this, { complete: true, naturalWidth: attributs.casse ? 0 : 48, currentSrc: attributs.src ?? "" });
  }
  getAttribute(nom) { return this.attributs[nom] ?? null; }
  matches(liste) { return liste.split(",").some((s) => correspondAuChemin(this, s)); }
  closest(liste) { for (let p = this; p; p = p.parentElement) if (p.matches(liste)) return p; return null; }
  descendants() { return this.childNodes.filter((n) => n.nodeType === 1).flatMap((n) => [n, ...n.descendants()]); }
  querySelectorAll(liste) { return this.descendants().filter((el) => el.matches(liste)); }
  querySelector(liste) { return this.querySelectorAll(liste)[0] ?? null; }
  get textContent() { return this.childNodes.map((n) => n.textContent).join(""); }
  get src() { return this.attributs.src ?? ""; }
  // `cache` : display none ; `contenu` : display contents (aucune boîte à soi, les enfants en ont une).
  affiche() { return !this.attributs.cache && (this.parentElement?.affiche() ?? true); }
  getBoundingClientRect() { const n = this.affiche() && !this.attributs.contenu ? 10 : 0; return { top: 0, left: 0, right: n, width: n, height: n }; }
  get ownerDocument() { return { defaultView: { getComputedStyle: (el) => ({ display: el.attributs.cache ? "none" : el.attributs.contenu ? "contents" : "block", visibility: el.attributs.invisible ? "hidden" : "visible" }) },
    createRange: () => { let cible; return { selectNodeContents: (n) => { cible = n; },
      getClientRects: () => (cible.nodeType === 3 ? [cible] : cible.descendants().concat(cible.childNodes)).some((n) => n.affiche()) ? [{ width: 10, height: 10 }] : [] }; } }; }
}
const h = (nom, attributs = {}, ...enfants) => new Element(nom, attributs, enfants.map((e) => (typeof e === "string" ? new Texte(e) : e)));

const evaluer = (expression, document) => new Function("document", `return ${expression}`)(document);
const document = (corps) => {
  if (corps) corps.body = corps;
  return { getElementById: (id) => (id === "active-frame" && corps ? { contentDocument: corps } : null) };
};
const lirePanneau = (corps) => evaluer(EXPR_PANNEAU, document(corps));

// --- Écrans d'essai ------------------------------------------------------------------------------------------------

const adresse = (nom) => `https://file%2B.vscode-resource.vscode-cdn.net/x/Kua.app/Contents/Resources/app/extensions/kua.agent/assets/icons/${nom}`;
const logo = ({ alt = "Kua", nom = "kilo-light.svg", ...autres } = {}) =>
  h("div", { class: "kilo-logo" }, h("div", { class: "kilo-logo-layer kilo-logo-static" }, h("img", { src: adresse(nom), alt, ...autres })));
const composeur = () => h("div", { class: "prompt-input-ghost-wrapper" }, h("textarea", { class: "prompt-input", placeholder: INVITE.fr }));
const accueil = ({ image = logo(), bienvenue = "Kua est ton assistant." } = {}, ...autres) =>
  h("body", {}, h("div", { class: "message-list-empty" }, image, h("p", { class: "kilo-about-text" }, bienvenue)), ...autres, composeur());
const fil = (...parties) => h("body", {}, h("div", { class: "message-list" }, ...parties), composeur());
const outilRefuse = (message) => h("div", { "data-component": "tool-part-wrapper" },
  h("div", { "data-component": "tool-error" }, h("span", { "data-slot": "message-part-tool-error-message" }, message)));

// Joue une mesure du banc en gardant ce qu'elle écrit : { ok, texte }.
function mesurer(lignes) {
  const ecrit = mock.method(console, "log", () => {});
  try {
    const resultats = lignes();
    return { ok: resultats.length > 0 && resultats.every(Boolean), texte: ecrit.mock.calls.map((c) => c.arguments.join(" ")).join("\n") };
  } finally { ecrit.mock.restore(); }
}
const jugerTextes = (corps) => mesurer(() => lignesTextes(lirePanneau(corps), "accueil", INVITE.fr));

// Une fausse application, dont l'icône du thème clair a ce contenu.
function icones(contenu) {
  const dossier = join(mkdtempSync(join(tmpdir(), "essai-logo-")), "icons");
  racines.push(dirname(dossier));
  mkdirSync(dossier);
  writeFileSync(join(dossier, "kilo-light.svg"), contenu);
  return dossier;
}
const jugerLogo = (corps, { dossier = ICONES, sombre = false, exige = true } = {}) =>
  mesurer(() => lignesLogo(lirePanneau(corps), "accueil", { dossier, sombre, exige }));

// --- Textes --------------------------------------------------------------------------------------------------------

test("un écran de Kua passe : tous les textes lus, l'invite du composeur comprise", () => {
  const r = jugerTextes(accueil());
  assert.ok(r.ok, r.texte);
  const lus = lirePanneau(accueil()).textes;
  for (const attendu of [{ source: "texte", texte: "Kua est ton assistant." }, { source: "alt", texte: "Kua" }, { source: "placeholder", texte: INVITE.fr }]) {
    assert.ok(lus.some((t) => t.source === attendu.source && t.texte === attendu.texte), JSON.stringify(attendu));
  }
});

for (const [nom, fautif, motif] of [
  ["texte", h("p", {}, "Bienvenue dans Kilo"), /texte « Bienvenue dans Kilo »/],
  ["title", h("button", { title: "Réglages de Kilo Code" }), /title « Réglages de Kilo Code »/],
  ["aria-label", h("button", { "aria-label": "Ouvrir OpenCode" }), /aria-label « Ouvrir OpenCode »/],
  ["alt", h("img", { alt: "Kilo Code", src: "data:image/png;base64,AA" }), /alt « Kilo Code »/],
  ["placeholder", h("input", { placeholder: "Ask KILO" }), /placeholder « Ask KILO »/],
  ["texte sous un élément sans boîte", h("span", { contenu: true }, "via kilo"), /« via kilo »/],
  ["title d'un élément sans boîte", h("span", { contenu: true, title: "par Kilo" }, "ok"), /title « par Kilo »/],
  ["texte d'un outil", h("div", { "data-component": "bash-output" }, h("button", { "aria-label": "Copier pour Kilo" })), /Copier pour Kilo/],
]) {
  test(`un « kilo » ou « opencode » affiché fait échouer : ${nom}`, () => {
    const r = jugerTextes(accueil({}, fautif));
    assert.ok(!r.ok, r.texte);
    assert.match(r.texte, motif);
  });
}

test("tous les textes fautifs sont nommés, pas seulement le premier", () => {
  const r = jugerTextes(accueil({}, h("p", {}, "Kilo un"), h("p", {}, "Kilo deux")));
  assert.match(r.texte, /Kilo un.*Kilo deux/);
});

test("un texte caché n'est pas lu", () => {
  const r = jugerTextes(accueil({}, h("p", { cache: true, title: "Kilo" }, "Kilo"), h("p", { invisible: true, title: "Kilo" }, "Kilo")));
  assert.ok(r.ok, r.texte);
});

test("un texte sous une racine fantôme est lu", () => {
  const hote = h("diffs-container");
  hote.shadowRoot = { nodeType: 11, childNodes: [h("p", {}, "Kilo caché là")] };
  assert.match(jugerTextes(accueil({}, hote)).texte, /Kilo caché là/);
});

const ecrit = "explique-moi Kilo Code et opencode";
for (const [qui, zone] of [
  ["bulle de l'utilisateur", h("div", { "data-component": "user-message" }, h("div", { "data-slot": "user-message-text" }, h("span", {}, ecrit)))],
  ["réponse du modèle", h("div", { "data-component": "text-part" }, h("div", { "data-slot": "text-part-body" }, h("p", {}, h("a", { title: ecrit }, ecrit))))],
  ["titre de la session", h("div", { "data-slot": "task-header-title" }, h("span", { "data-slot": "task-header-title-label" }, ecrit))],
  ["session récente", h("button", { class: "recent-session-item" }, h("span", { class: "recent-session-title" }, ecrit))],
  ["repère d'une demande", h("button", { class: "prompt-rail-tick", "aria-label": `1 sur 2 : ${ecrit}` })],
  ["commande", h("div", { "data-slot": "bash-section-code" }, h("code", {}, ecrit))],
  ["fichier écrit par le modèle", h("span", { "data-slot": "message-part-meta-line", title: "kilo.ts src" }, h("span", { "data-slot": "message-part-title-filename" }, "kilo.ts"))],
  ["texte en cours de saisie", h("div", { class: "prompt-input-highlight-overlay" }, h("span", {}, ecrit))],
]) {
  test(`un texte écrit par l'utilisateur ou le modèle ne fait pas échouer : ${qui}`, () => {
    const r = jugerTextes(accueil({}, zone));
    assert.ok(r.ok, r.texte);
  });
}

test("les boutons de Kua autour d'un texte écrit restent lus", () => {
  const bulle = h("div", { "data-component": "user-message" }, h("div", { "data-slot": "user-message-text" }, ecrit), h("button", { "aria-label": "Copier dans Kilo" }));
  const r = jugerTextes(accueil({}, bulle));
  assert.ok(!r.ok);
  assert.match(r.texte, /Copier dans Kilo/);
  assert.doesNotMatch(r.texte, /explique-moi/);
});

for (const [nom, corps] of [
  ["document illisible", null],
  ["panneau vide", h("body")],
  ["tout est caché", h("body", { cache: true }, h("p", {}, "Kua"), composeur())],
  ["du texte, mais pas le composeur", h("body", {}, h("p", {}, "Chargement"))],
]) {
  test(`un écran vide ou illisible échoue : ${nom}`, () => {
    const r = jugerTextes(corps);
    assert.ok(!r.ok, r.texte);
    assert.match(r.texte, /ÉCART/);
  });
}

test("barre d'état : lue avec ses étiquettes ; vide ou absente, elle échoue", () => {
  const juger = (barre) => mesurer(() => lignesTextes(evaluer(EXPR_BARRE_ETAT, { querySelector: (s) => (s === ".part.statusbar" ? barre : null) }), "barre d'état"));
  assert.ok(juger(h("div", {}, h("a", { "aria-label": "Kua · Saisie automatique" }, "Kua · Saisie automatique"))).ok);
  assert.match(juger(h("div", {}, h("a", { "aria-label": "Kilo Code" }, "ok"))).texte, /ÉCART.*aria-label « Kilo Code »/);
  assert.ok(!juger(h("div")).ok);
  assert.ok(!juger(null).ok);
});

test("barre d'état : aucun élément de saisie automatique, dans les deux langues ; vide ou absente, elle échoue", () => {
  assert.equal(typeof banc.lignesSaisieAutomatique, "function", "le banc ne juge pas encore la saisie automatique");
  const juger = (barre) => mesurer(() => banc.lignesSaisieAutomatique(evaluer(EXPR_BARRE_ETAT, { querySelector: (s) => (s === ".part.statusbar" ? barre : null) }), "barre d'état"));
  const element = (texte, etiquette = texte) => h("div", {}, h("a", { "aria-label": etiquette }, texte));
  assert.ok(juger(element("Ln 1, Col 1")).ok);
  assert.ok(!juger(element("Kua · Saisie automatique")).ok);
  assert.ok(!juger(element("Kua · Autocomplete")).ok);
  assert.ok(!juger(element("Kua", "Saisie automatique")).ok);
  assert.ok(!juger(h("div")).ok);
  assert.ok(!juger(null).ok);
});

// --- Logo ----------------------------------------------------------------------------------------------------------

test("le logo de Kua passe, en clair et en sombre", () => {
  assert.ok(jugerLogo(accueil()).ok);
  assert.ok(jugerLogo(accueil({ image: logo({ nom: "kilo-dark.svg" }) }), { sombre: true }).ok);
});

test("le logo de Kilo est refusé, même sous le même nom de fichier et le nom de Kua", () => {
  const r = jugerLogo(accueil(), { dossier: icones(LOGO_KILO) });
  assert.ok(!r.ok);
  assert.match(r.texte, /ÉCART.*logo/);
});

for (const [nom, corps, options] of [
  ["aucun logo à l'accueil", h("body", {}, h("div", { class: "message-list-empty" }, h("p", {}, "Kua")), composeur())],
  ["logo caché", accueil({ image: h("div", { cache: true }, logo()) })],
  ["image qui n'a pas chargé", accueil({ image: logo({ casse: true }) })],
  ["logo du thème clair en thème sombre", accueil(), { sombre: true }],
  ["fichier hors de l'agent", accueil({ image: h("div", { class: "kilo-logo" }, h("img", { src: "https://ailleurs.example/logo.svg", alt: "Kua" })) })],
  ["fichier absent de l'application", accueil({ image: logo({ nom: "autre.svg" }) })],
  ["nom de fichier qui sort du dossier", accueil({ image: logo({ nom: "..%2F..%2Fpackage.json" }) })],
  ["document illisible", null],
]) {
  test(`logo : échec, ${nom}`, () => {
    const r = jugerLogo(corps, options);
    assert.ok(!r.ok, r.texte);
    assert.match(r.texte, /ÉCART/);
  });
}

test("dans la conversation, aucun logo n'est exigé, mais un logo présent doit être celui de Kua", () => {
  const dossier = icones(LOGO_KILO);
  assert.ok(jugerLogo(fil(), { dossier, exige: false }).ok);
  assert.ok(!jugerLogo(fil(logo()), { dossier, exige: false }).ok);
});

// --- Refus ---------------------------------------------------------------------------------------------------------

test("refus : la phrase de Kua, seule, dans la langue demandée", () => {
  const juger = (corps, langue = "fr") => mesurer(() => lignesRefus(evaluer(EXPR_REFUS, document(corps)), langue));
  assert.ok(juger(fil(outilRefuse("Tu as refusé cette action."))).ok);
  assert.ok(juger(fil(outilRefuse("You denied this action.")), "en").ok);
  assert.ok(!juger(fil(outilRefuse("You denied this action."))).ok);
  assert.match(juger(fil(outilRefuse(REFUS_MOTEUR))).texte, /ÉCART.*The user rejected permission/);
  assert.ok(!juger(fil(outilRefuse("Tu as refusé cette action."), outilRefuse(REFUS_MOTEUR))).ok);
  assert.ok(!juger(fil()).ok);
  assert.ok(!juger(fil(h("div", { cache: true }, outilRefuse("Tu as refusé cette action.")))).ok);
  assert.ok(!juger(null).ok);
});

test("les écrans d'avant le chantier 1.6 échouent : textes, logo et refus", () => {
  const avant = accueil({ image: logo({ alt: "Kilo Code" }), bienvenue: "Kilo Code est un assistant de programmation IA." });
  const textes = jugerTextes(avant);
  assert.ok(!textes.ok);
  assert.match(textes.texte, /alt « Kilo Code ».*assistant de programmation/);
  assert.ok(!jugerLogo(avant, { dossier: icones(LOGO_KILO) }).ok);
  assert.ok(!mesurer(() => lignesRefus(evaluer(EXPR_REFUS, document(fil(outilRefuse(REFUS_MOTEUR)))), "fr")).ok);
});

// --- Le banc et le panneau disent la même chose --------------------------------------------------------------------

const lireDossier = (dossier) => readdirSync(dossier, { recursive: true, encoding: "utf8" }).filter((n) => /\.tsx?$/.test(n) && !/i18n|stories/.test(n))
  .map((n) => readFileSync(join(dossier, n), "utf8")).join("\n");

test("chaque repère cherché dans la page existe dans le code du panneau", () => {
  const code = lireDossier(PANNEAU) + lireDossier(join(DEPOT, "packages", "kilo-ui", "src"));
  const reperes = [...TEXTES_ECRITS, ".message-list-empty", ".message-list", ".kilo-logo", '[data-component="tool-error"]', '[data-slot="message-part-tool-error-message"]'];
  for (const repere of reperes) {
    const [, classe, attribut, valeur] = /^(?:\.([\w-]+)|\[([\w-]+)="([^"]+)"\])$/.exec(repere) ?? assert.fail(`repère composé : ${repere}`);
    const vu = classe ? new RegExp(`["'\`\\s]${classe}["'\`\\s]`).test(code) : code.includes(`${attribut}="${valeur}"`) || code.includes(`"${valeur}"`);
    assert.ok(vu, `${repere} absent du code du panneau`);
  }
});

test("la phrase de refus et l'invite attendues sont celles du panneau", () => {
  const textes = readFileSync(join(PANNEAU, "kua", "textes.ts"), "utf8");
  for (const langue of ["fr", "en"]) {
    assert.ok(textes.includes(`"kua.refus.seul": "${PHRASES_REFUS[langue]}"`), langue);
    assert.ok(textes.includes(`${langue}: "${INVITE[langue]}"`), langue);
  }
});
