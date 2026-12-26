// Petit document des essais du banc : ce que ses expressions demandent au DOM, et rien de plus. Elles y sont jouées telles
// quelles, sans navigateur. `cache`, `contenu`, `invisible` : display none, display contents, visibility hidden.
// `rang` : la place d'un élément sur l'écran, pour qu'un clic de souris ne touche que lui.

function correspond(el, simple) {
  if (simple === "*") return true;
  const motif = /^([a-z][a-z0-9]*)|\.([\w-]+)|#([\w-]+)|\[([\w-]+)([\^*]?=)"([^"]*)"\]|\[([\w-]+)\]/y;
  while (motif.lastIndex < simple.length) {
    const debut = motif.lastIndex;
    const m = motif.exec(simple);
    if (!m) throw new Error(`sélecteur non prévu par l'essai : ${simple.slice(debut)}`);
    const [, balise, classe, id, attribut, signe, valeur, present] = m;
    if (balise && el.localName !== balise) return false;
    if (classe && !(el.getAttribute("class") ?? "").split(" ").includes(classe)) return false;
    if (id && el.getAttribute("id") !== id) return false;
    const lu = attribut ? el.getAttribute(attribut) : null;
    if (attribut && !(signe === "=" ? lu === valeur : signe === "^=" ? lu?.startsWith(valeur) : lu?.includes(valeur))) return false;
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
    // `trop` : un contenu plus large que la boîte, de tant.
    if (attributs.trop) Object.assign(this, { clientWidth: attributs.large ?? 10, scrollWidth: (attributs.large ?? 10) + attributs.trop });
    if (nom === "img") Object.assign(this, { complete: true, naturalWidth: attributs.casse ? 0 : 48, currentSrc: attributs.src ?? "" });
  }
  getAttribute(nom) { return this.attributs[nom] ?? null; }
  get children() { return this.childNodes.filter((n) => n.nodeType === 1); }
  matches(liste) { return liste.split(",").some((s) => correspondAuChemin(this, s)); }
  contains(autre) { for (let p = autre; p; p = p.parentElement) if (p === this) return true; return false; }
  closest(liste) { for (let p = this; p; p = p.parentElement) if (p.matches(liste)) return p; return null; }
  // Seul « placé après » (4) est demandé.
  compareDocumentPosition(autre) { const tous = this.racine.descendants(); return tous.indexOf(autre) > tous.indexOf(this) ? 4 : 2; }
  descendants() { return this.childNodes.filter((n) => n.nodeType === 1).flatMap((n) => [n, ...n.descendants()]); }
  querySelectorAll(liste) { return this.descendants().filter((el) => el.matches(liste)); }
  querySelector(liste) { return this.querySelectorAll(liste)[0] ?? null; }
  get textContent() { return this.childNodes.map((n) => n.textContent).join(""); }
  get disabled() { return this.getAttribute("disabled") !== null; }
  get classList() { return { contains: (classe) => (this.getAttribute("class") ?? "").split(" ").includes(classe) }; }
  get racine() { return this.parentElement?.racine ?? this; }
  // Le navigateur ne donne ni le clavier ni la souris à un élément inerte.
  focus() { if (!this.disabled && !this.closest("[inert]")) this.racine.activeElement = this; }
  select() {}
  scrollIntoView() {}
  elementFromPoint(x, y) {
    return this.descendants().findLast((el) => { const b = el.getBoundingClientRect();
      return b.width > 0 && x >= b.left && x <= b.left + b.width && y >= b.top && y <= b.top + b.height && !el.closest("[inert]"); }) ?? null;
  }
  get src() { return this.attributs.src ?? ""; }
  // `cache` : display none ; `contenu` : display contents (aucune boîte à soi, les enfants en ont une).
  affiche() { return !this.attributs.cache && (this.parentElement?.affiche() ?? true); }
  // `gauche` et `large` : une boîte posée ailleurs ou plus large ; `defile` et `rogne` : overflow-x auto ou hidden.
  getBoundingClientRect() { const n = this.affiche() && !this.attributs.contenu ? 10 : 0; const top = (this.attributs.rang ?? 0) * 20; const left = this.attributs.gauche ?? 0; const width = n && (this.attributs.large ?? n);
    return { top, bottom: top + n, left, right: left + width, width, height: n }; }
  get ownerDocument() { return { defaultView: { innerWidth: 400, innerHeight: 800, getComputedStyle: (el) => ({ display: el.attributs.cache ? "none" : el.attributs.contenu ? "contents" : "block", visibility: el.attributs.invisible ? "hidden" : "visible",
    overflowX: el.attributs.defile ? "auto" : el.attributs.rogne ? "hidden" : "visible" }) },
    createRange: () => { let cible; return { selectNodeContents: (n) => { cible = n; },
      getClientRects: () => (cible.nodeType === 3 ? [cible] : cible.descendants().concat(cible.childNodes)).some((n) => n.affiche()) ? [{ width: 10, height: 10 }] : [] }; } }; }
}
export const h = (nom, attributs = {}, ...enfants) => new Element(nom, attributs, enfants.map((e) => (typeof e === "string" ? new Texte(e) : e)));

export const evaluer = (expression, document) => new Function("document", `return ${expression}`)(document);
export const document = (corps) => {
  if (corps) corps.body = corps;
  return { getElementById: (id) => (id === "active-frame" && corps ? { contentDocument: corps, getBoundingClientRect: () => ({ top: 0, left: 0 }) } : null) };
};
