// La connexion par un lien (M6a) vue du banc : le relais, ce que montre le panneau, l'enchaînement de la
// connexion contre la vraie passerelle, la recherche des fuites. Kua n'est jamais lancé : un Kua réduit au contrat de
// l'écran (en tête de la partie « Connexion par un lien » du banc) répond à sa place.
// Usage : node --test kua/ecran/essais/agent-compte.test.mjs
import assert from "node:assert/strict";
import { createHash, randomBytes } from "node:crypto";
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { connect, createServer } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, mock, test } from "node:test";

import * as banc from "../mesurer-coque.mjs";
import { MODES_REFUS } from "../verifier-ecran.mjs";
import { document, evaluer, h } from "./document.mjs";

const racines = [];
const arrets = [];
after(async () => {
  for (const arreter of arrets) await arreter();
  racines.forEach((r) => rmSync(r, { recursive: true, force: true }));
});
const hasard = () => randomBytes(32).toString("base64url");
const FAUX_JETON = `kua_${"aB3-_".repeat(8)}xyz`;
const PROFIL = { permission: { edit: "allow", bash: "allow" } };

async function preparer(profil = PROFIL) {
  const espace = banc.preparerEspace(null, null);
  const etat = {};
  racines.push(espace.racine);
  arrets.push(() => banc.arreterServeurs(etat));
  return { espace, etat, env: await banc.preparerMoteur(espace, etat, profil) };
}
// Joue une partie du banc en gardant ce qu'elle écrit : { ok, texte }.
async function jouer(partie) {
  const ecrit = mock.method(console, "log", () => {});
  try {
    const rendu = [await partie()].flat();
    return { ok: rendu.length > 0 && rendu.every(Boolean), texte: ecrit.mock.calls.map((c) => c.arguments.join(" ")).join("\n") };
  } finally { ecrit.mock.restore(); }
}

// --- Un Kua réduit au contrat de l'écran ----------------------------------------------------------------------------

const TITRES = {
  adresse: { fr: "Connecte-toi à Kua", en: "Sign in to Kua" },
  lien: { fr: "Regarde ta boîte mail", en: "Check your inbox" },
  expire: { fr: "Ce lien a expiré", en: "This link has expired" },
};

// `defauts` : ce que ce Kua fait de travers.
class KuaDEssai {
  constructor(serveur, { langue = "fr", ...defauts } = {}) {
    Object.assign(this, { serveur, langue, defauts, etape: "adresse", adresse: "", jeton: null, tentatives: new Map(), recues: [] });
    this.client = { evaluer: async (expression) => evaluer(expression, document(this.corps)), envoyer: (methode, params) => this.agir(methode, params), fermer() {} };
    this.dessiner();
  }

  dessiner() {
    const { langue, etape, defauts } = this;
    const connecte = this.jeton !== null;
    const chat = h("div", connecte || defauts.chatActif ? {} : { inert: "" }, h("textarea", { class: "prompt-input", rang: 9 }));
    const bouton = (nom, rang) => h("button", { "data-kua": nom, rang }, nom);
    const contenu = etape === "adresse"
      ? [h("input", { "data-kua": "connexion-adresse", rang: 1 }), bouton("connexion-envoyer", 2)]
      : [h("p", { "data-kua": "connexion-destinataire" }, this.adresse), bouton("connexion-renvoyer", 3), bouton("connexion-changer", 4)];
    if (defauts.ditInvitee && etape === "lien") contenu.push(h("p", {}, this.adresse === banc.ADRESSE_INVITEE ? "Lien envoyé" : "Adresse non invitée"));
    const ecran = h("main", { "data-kua": "connexion", "data-etape": etape }, h("h1", { "data-kua": "connexion-titre" }, TITRES[etape][langue]), ...contenu);
    this.corps = h("body", {}, chat, ...(connecte ? [] : [ecran]));
  }

  async agir(methode, params) {
    if (methode === "Input.insertText") this.corps.activeElement.value = params.text;
    if (methode !== "Input.dispatchMouseEvent" || params.type !== "mouseReleased") return;
    const nom = this.corps.elementFromPoint(params.x, params.y)?.getAttribute("data-kua");
    if (nom === "connexion-envoyer") this.adresse = this.corps.querySelector('[data-kua="connexion-adresse"]').value;
    if (nom === "connexion-envoyer" || nom === "connexion-renvoyer") await this.demander();
    if (nom === "connexion-changer") this.montrer("adresse");
  }

  montrer(etape) { this.etape = etape; this.dessiner(); }
  poster(chemin, corps) { return fetch(`${this.serveur}${chemin}`, { method: "POST", body: JSON.stringify(corps) }); }

  async demander() {
    if (this.defauts.boutonMort) return;
    const verificateur = hasard();
    const reponse = await this.poster("/compte/lien", { adresse: this.adresse, defi: createHash("sha256").update(verificateur).digest("base64url") });
    this.tentatives.set((await reponse.json()).tentative, verificateur);
    this.montrer("lien");
  }

  // Ce que fait Kua d'une adresse kua:// arrivée jusqu'à lui.
  async recevoir(adresse) {
    this.recues.push(adresse);
    const { tentative, code, erreur } = Object.fromEntries(new URL(adresse).searchParams);
    const verificateur = this.tentatives.get(tentative);
    if (this.defauts.croitTout) { this.jeton = FAUX_JETON; return this.dessiner(); }
    if (verificateur === undefined) return this.defauts.montreInconnue ? this.montrer("expire") : undefined;
    this.tentatives.delete(tentative);
    const reponse = erreur ? null : await this.poster("/compte/jeton", { tentative, verificateur, code });
    if (!reponse?.ok) return this.montrer("expire");
    this.jeton = (await reponse.json()).jeton;
    this.dessiner();
  }
}

async function ouvrirKua(defauts) {
  const { espace, etat, env } = await preparer();
  const kua = new KuaDEssai(env.KUA_PASSERELLE_URL, defauts);
  etat.clientAgent = kua.client;
  const remises = [];
  // `voies` : celles par lesquelles une adresse arrive à ce Kua.
  const remettre = async (_contexte, adresse, voie) => {
    remises.push(voie);
    if ((defauts?.voies ?? ["systeme", "profil"]).includes(voie)) await kua.recevoir(adresse);
    return true;
  };
  return { espace, etat, env, kua, remises, contexte: { espace, etat, remettre, delaiEtapeMs: 1_500, reposMs: 50 } };
}
const secretsDe = ({ espace, kua }) => [kua.jeton, espace.secretAdmin, ...espace.codes, ...kua.tentatives.values()].filter(Boolean);

// --- Relais ---------------------------------------------------------------------------------------------------------

test("relais fermé : port fermé, connexions en cours coupées ; rouvert : même adresse, comptes toujours là", async () => {
  const { espace, etat, env } = await preparer();
  const kua = new KuaDEssai(env.KUA_PASSERELLE_URL);
  etat.clientAgent = kua.client;
  const contexte = { espace, etat, remettre: async (_c, adresse) => { await kua.recevoir(adresse); return true; } };
  assert.ok((await jouer(() => banc.tenter(() => banc.seConnecter(contexte)))).ok);
  const lire = () => fetch(`${env.KUA_PASSERELLE_URL}/v1/modeles`, { headers: { authorization: `Bearer ${kua.jeton}` } });
  assert.equal((await lire()).status, 200);

  const ouverte = connect({ host: "127.0.0.1", port: Number(new URL(env.KUA_PASSERELLE_URL).port) });
  await new Promise((fin) => ouverte.once("connect", fin));
  const coupee = new Promise((fin) => ouverte.once("close", () => fin("coupée")).on("error", () => {}));
  await etat.relais.fermer();
  assert.equal(await coupee, "coupée");
  await assert.rejects(lire());

  await etat.relais.ouvrir();
  // La passerelle garde ses comptes en mémoire : arrêtée puis relancée, elle refuserait ce jeton.
  assert.equal((await lire()).status, 200);
});

test("relais : une longue réponse passe entière et dans l'ordre, dans les deux sens", async () => {
  const echo = createServer({ allowHalfOpen: true }, (s) => { s.pipe(s); });
  await new Promise((fin) => echo.listen(0, "127.0.0.1", fin));
  arrets.push(() => echo.close());
  const relais = banc.creerRelais(() => echo.address().port);
  arrets.push(() => relais.fermer());
  const port = await relais.ouvrir();
  const envoye = randomBytes(3_000_000);
  const recu = await new Promise((fin, echec) => {
    const morceaux = [];
    const client = connect({ host: "127.0.0.1", port, allowHalfOpen: true }, () => client.end(envoye));
    client.on("data", (m) => morceaux.push(m)).on("end", () => fin(Buffer.concat(morceaux))).on("error", echec);
  });
  assert.ok(recu.equals(envoye));
});

test("la passerelle prend son port elle-même et l'annonce ; d'ici là, le relais ferme au lieu de chercher", async () => {
  assert.equal(banc.portAnnonce("autre ligne\npasserelle sur 127.0.0.1:43210\n"), 43210);
  assert.equal(banc.portAnnonce("passerelle arrêtée : EADDRINUSE\n"), null);
  assert.equal(banc.portAnnonce("passerelle sur 127.0.0.1:432"), null); // ligne pas encore finie
  const relais = banc.creerRelais(() => null);
  arrets.push(() => relais.fermer());
  const client = connect({ host: "127.0.0.1", port: await relais.ouvrir() });
  assert.equal(await new Promise((fin) => client.once("close", () => fin("fermée")).on("error", () => {})), "fermée");
});

test("Kua ne reçoit que l'adresse du relais ; le secret d'administration change à chaque lancement et ne lui est pas donné", async () => {
  const [un, deux] = [await preparer(), await preparer()];
  assert.ok(un.espace.secretAdmin.length >= 32);
  assert.notEqual(un.espace.secretAdmin, deux.espace.secretAdmin);
  assert.ok(!JSON.stringify(un.env).includes(un.espace.secretAdmin));
  assert.equal(un.env.KUA_PASSERELLE_URL, `http://127.0.0.1:${un.espace.portRelais}`);
  assert.notEqual(un.espace.portRelais, un.espace.portPasserelle);
});

// --- Ce que montre le panneau ---------------------------------------------------------------------------------------

test("panneau : l'écran de connexion, le chat prêt, ou rien encore", () => {
  const composeur = (attributs = {}) => h("textarea", { class: "prompt-input", ...attributs });
  const ecran = (attributs = {}) => h("main", { "data-kua": "connexion", "data-etape": "adresse", ...attributs });
  const version = (corps) => banc.choisirVersion(evaluer(banc.EXPR_CONNEXION, document(corps)));
  assert.equal(version(h("body", {}, composeur())), "pret", "connecté");
  assert.equal(version(h("body", {}, h("div", { inert: "" }, composeur()), ecran())), "connexion");
  assert.equal(version(h("body", {}, ecran())), "connexion", "avant le chat");
  for (const [nom, corps] of Object.entries({
    "document illisible": null,
    "panneau vide": h("body"),
    "composeur désactivé": h("body", {}, composeur({ class: "prompt-input prompt-input--disabled" })),
    "Kua ne sait pas encore s'il est connecté": h("body", {}, h("div", { inert: "" }, composeur())),
    "écran caché": h("body", {}, h("div", { inert: "" }, composeur()), ecran({ cache: true })),
  })) assert.equal(version(corps), null, nom);
});

test("chat utilisable sans connexion : un écart au lancement, normal une fois connecté", async () => {
  const juger = (espace) => jouer(() => banc.jugerPanneau({ version: "pret", introuvable: false }, espace).resultat);
  const avant = await juger({});
  assert.ok(!avant.ok);
  assert.match(avant.texte, /ÉCART .*écran de connexion attendu/);
  const apres = await juger({ connecte: true });
  assert.ok(apres.ok, apres.texte);
});

// --- Se connecter ---------------------------------------------------------------------------------------------------

test("connexion : du champ au chat, contre la vraie passerelle, sans rien écrire de secret", async () => {
  const seance = await ouvrirKua();
  const { kua, espace, contexte } = seance;
  const r = await jouer(() => banc.tenter(() => banc.seConnecter(contexte)));
  assert.ok(r.ok, r.texte);
  assert.match(kua.jeton, banc.MOTIF_JETON);
  assert.equal(espace.codes.length, 1);
  assert.ok(kua.recues[0].includes(espace.codes[0]));
  assert.match(r.texte, /macOS/, "dit par où l'adresse est passée");
  assert.doesNotMatch(r.texte, /ÉCART/);
  for (const secret of [...secretsDe(seance), kua.recues[0]]) assert.ok(!r.texte.includes(secret));
  // Le compte invité est connu, pour le reconnaître dans les demandes.
  const reponse = await fetch(`${seance.env.KUA_PASSERELLE_URL}/v1/modeles`, { headers: { authorization: `Bearer ${kua.jeton}` } });
  assert.equal(reponse.status, 200);
  assert.equal(banc.lireJournalPasserelle(espace).at(-1).compte, espace.compte);
});

test("adresse kua:// perdue par macOS : remise à la même instance par son profil, et c'est dit", async () => {
  const seance = await ouvrirKua({ voies: ["profil"] });
  const r = await jouer(() => banc.tenter(() => banc.seConnecter(seance.contexte)));
  assert.ok(r.ok, r.texte);
  assert.deepEqual(seance.remises, ["systeme", "profil"]);
  assert.match(r.texte, /--open-url.*ne prouve pas/);
});

for (const [nom, defauts, motif] of [
  ["le bouton n'envoie rien", { boutonMort: true }, /ÉCART .*lien demandé.*« lien ».*« adresse »/],
  ["l'adresse kua:// n'arrive jamais", { voies: [] }, /ÉCART .*kua:\/\/.*\n.*à l'échec.*étape « lien ».*retour fin 302/],
]) {
  test(`connexion manquée, l'étape est nommée sans rien de secret : ${nom}`, async () => {
    const seance = await ouvrirKua(defauts);
    const r = await jouer(() => banc.tenter(() => banc.seConnecter(seance.contexte)));
    assert.ok(!r.ok);
    assert.match(r.texte, motif);
    assert.equal(r.texte.match(/ÉCART/g).length, 1, r.texte);
    for (const secret of secretsDe(seance)) assert.ok(!r.texte.includes(secret));
  });
}

test("connexion manquée : passerelle injoignable, dite sans attendre la fin du délai de l'écran", async () => {
  const seance = await ouvrirKua();
  await seance.etat.relais.fermer();
  const r = await jouer(() => banc.tenter(() => banc.seConnecter(seance.contexte)));
  assert.ok(!r.ok);
  assert.match(r.texte, /ÉCART .*invitation/);
});

test("un second Kua se reconnaît à son exécutable ; les auxiliaires d'un Kua, son moteur et la commande open n'en sont pas", () => {
  const app = "/Users/essai/Kua.app";
  for (const commande of [`${app}/Contents/MacOS/Kua`, `${app}/Contents/MacOS/Kua --user-data-dir /x`]) assert.ok(banc.estKua(commande), commande);
  for (const commande of [
    `${app}/Contents/Frameworks/Kua Helper (Plugin).app/Contents/MacOS/Kua Helper (Plugin) --type=utility`,
    `${app}/Contents/Frameworks/Kua Helper.app/Contents/MacOS/Kua Helper --type=gpu-process`,
    `${app}/Contents/Resources/app/extensions/kua.agent/bin/kua serve --port 0`,
    `open -a ${app} kua://kua.agent/kua/connexion`,
  ]) assert.ok(!banc.estKua(commande), commande);
});

test("ce qui ressemble à un secret est masqué avant d'être écrit", () => {
  const lu = banc.masquer(`échec sur kua://kua.agent/kua/connexion?tentative=abc&code=court puis ${FAUX_JETON} et ${hasard()}`);
  assert.doesNotMatch(lu, /court|[\w-]{43}/);
  assert.match(lu, /échec sur kua:\/\/kua\.agent\/kua\/connexion/);
});

// --- Parcours agent-compte et agent-compte-refus --------------------------------------------------------------------

for (const langue of ["fr", "en"]) {
  test(`agent-compte : non invitée, puis invitée, jusqu'au chat (${langue})`, async () => {
    const { contexte, kua } = await ouvrirKua({ langue });
    const r = await jouer(() => banc.parcoursCompte(contexte, langue));
    assert.ok(r.ok, r.texte);
    assert.match(kua.jeton, banc.MOTIF_JETON);
  });
}
for (const [nom, defauts, motif] of [
  ["chat utilisable sous l'écran", { chatActif: true }, /ÉCART .*chat/],
  ["écran qui dit qui est invité", { ditInvitee: true }, /ÉCART .*même écran/],
  ["autre langue", { langue: "en" }, /ÉCART .*titre/],
]) {
  test(`agent-compte : rouge si l'écran est faux : ${nom}`, async () => {
    const { contexte } = await ouvrirKua(defauts);
    const r = await jouer(() => banc.parcoursCompte(contexte, "fr"));
    assert.ok(!r.ok);
    assert.match(r.texte, motif);
  });
}

test("agent-compte-refus : tentative inconnue, code faux, lien déjà servi ; jamais connecté, fini sur « Ce lien a expiré »", async () => {
  const { contexte, kua } = await ouvrirKua();
  const r = await jouer(() => banc.parcoursCompteRefus(contexte, "fr"));
  assert.ok(r.ok, r.texte);
  assert.equal(kua.jeton, null);
  assert.equal(kua.etape, "expire");
  assert.equal(kua.recues.length, 3);
  assert.match(kua.recues.at(-1), /erreur=expire/);
});
test("agent-compte-refus : la tentative inconnue est rejouée si macOS ne l'avait pas remise", async () => {
  const { contexte, remises, kua } = await ouvrirKua({ voies: ["profil"] });
  const r = await jouer(() => banc.parcoursCompteRefus(contexte, "fr"));
  assert.ok(r.ok, r.texte);
  assert.deepEqual(remises, ["systeme", "systeme", "profil", "profil", "profil"]);
  assert.equal(kua.recues.filter((a) => !/erreur=/.test(a)).length, 2, "code faux, puis tentative inconnue");
});
for (const [nom, defauts] of [["un Kua qui croit toute adresse", { croitTout: true }], ["une tentative inconnue qui change l'écran", { montreInconnue: true }]]) {
  test(`agent-compte-refus : rouge avec ${nom}`, async () => {
    const { contexte } = await ouvrirKua(defauts);
    const r = await jouer(() => banc.parcoursCompteRefus(contexte, "fr"));
    assert.ok(!r.ok);
    assert.match(r.texte, /ÉCART/);
  });
}

// --- Fuites ---------------------------------------------------------------------------------------------------------

test("fuites sur le disque : rouge dès qu'un jeton ou un code est posé dans le profil, même noyé dans du binaire", async () => {
  const racine = mkdtempSync(join(tmpdir(), "essai-fuites-"));
  racines.push(racine);
  mkdirSync(join(racine, "profil", "logs"), { recursive: true });
  writeFileSync(join(racine, "profil", "logs", "main.log"), `kua_change ${"x".repeat(60)} kua_${"court"} rien ici`);
  const code = hasard();
  const verdict = () => jouer(() => banc.lignesDisque(racine, [code]));
  assert.ok((await verdict()).ok, (await verdict()).texte);
  for (const [nom, contenu] of [["jeton", FAUX_JETON], ["code", code]]) {
    const fichier = join(racine, "profil", `${nom}.db`);
    writeFileSync(fichier, Buffer.concat([Buffer.from([0, 255, 200]), Buffer.from(contenu), Buffer.from([0, 1])]));
    const r = await verdict();
    assert.ok(!r.ok, nom);
    assert.match(r.texte, new RegExp(`${nom}\\.db`));
    assert.ok(!r.texte.includes(contenu));
    rmSync(fichier);
  }
  assert.ok((await verdict()).ok);
  assert.ok(!(await jouer(() => banc.lignesDisque(mkdtempSync(join(racine, "vide-")), [code]))).ok, "rien de lu ne prouve rien");
});

test("fuites après une vraie connexion : le profil du banc est propre, et rouge si Kua y laissait son jeton", async () => {
  const { contexte, espace, kua } = await ouvrirKua();
  assert.ok((await jouer(() => banc.tenter(() => banc.seConnecter(contexte)))).ok);
  const verdict = () => jouer(() => banc.lignesDisque(espace.racine, banc.secretsConnus(espace)));
  assert.ok((await verdict()).ok, (await verdict()).texte);
  writeFileSync(join(espace.profil, "settings.json"), JSON.stringify({ jeton: kua.jeton }));
  assert.match((await verdict()).texte, /ÉCART.*settings\.json/);
});

test("fuites vers le modèle et le moteur : un jeton inconnu du banc est reconnu à sa forme", async () => {
  const resultat = (content) => [{ resultats_outils: 0, corps: {} }, { resultats_outils: 1, corps: { messages: [{ role: "tool", content }] } }];
  assert.ok((await jouer(() => banc.lignesCommande(resultat("PATH=/usr/bin\n"), []))).ok);
  assert.ok(!(await jouer(() => banc.lignesCommande(resultat(`PATH=/usr/bin\nX=${FAUX_JETON}\n`), []))).ok);
  const moteur = (ajout = "") => `kua serve KUA_PASSERELLE_URL=http://127.0.0.1:1 ${ajout}`;
  assert.ok((await jouer(() => banc.lignesEnvironnement([moteur()], []))).ok);
  assert.ok(!(await jouer(() => banc.lignesEnvironnement([moteur(`X=${FAUX_JETON}`)], []))).ok);
  assert.ok(!(await jouer(() => banc.lignesEnvironnement([], []))).ok, "aucun moteur lu");
  const relayee = { evenement: "fin", modele: "qwen4-max", statut: 200 };
  const recue = (corps) => ({ autorisation: createHash("sha256").update(`Bearer ${banc.CLE_SERVEUR}`).digest("hex"), corps });
  const liste = { evenement: "fin", statut: 200 };
  assert.ok((await jouer(() => banc.lignesDemandes([liste, relayee], [recue({})], []))).ok);
  assert.ok(!(await jouer(() => banc.lignesDemandes([liste, relayee], [recue({ x: FAUX_JETON })], []))).ok);
});

test("les gestes de connexion ne passent pas pour une lecture de la liste des modèles", async () => {
  const relayee = { evenement: "fin", modele: "qwen4-max", statut: 200 };
  const recue = { autorisation: createHash("sha256").update(`Bearer ${banc.CLE_SERVEUR}`).digest("hex"), corps: {} };
  const geste = { evenement: "fin", action: "jeton", statut: 200 };
  assert.ok(!(await jouer(() => banc.lignesDemandes([geste, relayee], [recue], []))).ok);
});

// --- Modes et scénario ----------------------------------------------------------------------------------------------

test("les deux modes sont ceux du banc, et le scénario les joue", () => {
  for (const mode of ["agent-compte", "agent-compte-refus"]) assert.ok(banc.MODES.includes(mode) && banc.MODES_AGENT[mode].moteur, mode);
  assert.ok(MODES_REFUS.includes("agent-compte-refus") && !MODES_REFUS.includes("agent-compte"));
  const { etapes } = JSON.parse(readFileSync(new URL("../scenarios/connexion.json", import.meta.url), "utf8"));
  assert.deepEqual(etapes.map((e) => [e.mode, e.langue, e.theme, e.refus ?? false]), [
    ["agent-compte", "fr", "Kua sombre", false],
    ["agent-compte", "en", "Kua clair", false],
    ["agent-fil", "fr", undefined, false],
    ["agent-refus", "fr", undefined, true],
    ["agent-compte-refus", "fr", undefined, true],
  ]);
});

test("le contrat de l'écran est écrit dans le banc : chaque repère qu'il cherche y est nommé", () => {
  const source = readFileSync(new URL("../mesurer-coque.mjs", import.meta.url), "utf8");
  const contrat = /\/\/ CONTRAT DE L'ÉCRAN DE CONNEXION[\s\S]*?\n\/\/ FIN DU CONTRAT/.exec(source)?.[0] ?? "";
  const cherches = [...source.replace(contrat, "").matchAll(/connexion-[a-z]+(?=["'`\]])/g)].map((m) => m[0]);
  assert.ok(new Set(cherches).size >= 5, "contrat introuvable ou repères absents");
  for (const repere of cherches) assert.ok(contrat.includes(`"${repere}"`), repere);
  assert.ok(readdirSync(new URL("../scenarios/", import.meta.url)).includes("connexion.json"));
});

// --- Parcours agent-compte-retrait (M6b) ----------------------------------------------------------------------------

const PAGE = {
  fr: { titre: "Compte", bouton: "Se déconnecter", absent: "Connecte-toi dans le panneau de l'agent.", raison: "Ta session est fermée. Reconnecte-toi." },
  en: { titre: "Account", bouton: "Sign out", absent: "Sign in from the agent panel.", raison: "Your session has ended. Sign in again." },
};
const SCENARIO = banc.MODES_AGENT["agent-compte-retrait"]?.scenario;

// Le Kua réduit, avec sa page « Compte », ses modèles, et un fil : une question va à la passerelle avec son jeton.
class KuaQuiSeDeconnecte extends KuaDEssai {
  dessiner() {
    super.dessiner();
    const { defauts, langue } = this;
    const [chat, ...reste] = this.corps.childNodes;
    const composeur = chat.querySelector("textarea");
    composeur.value = "";
    const modele = h("div", { class: "prompt-selector", "data-part": "model" }, h("span", { class: "model-selector-trigger-label" }, banc.MODELES_ANNONCES[0]));
    const fil = h("div", { class: "message-list" }, ...(this.reponse ? [h("div", { "data-component": "text-part" }, this.reponse)] : []));
    const raison = this.fermee && !defauts.sansRaison ? [h("p", { "data-kua": "connexion-raison" }, PAGE[langue].raison)] : [];
    for (const ecran of reste) {
      for (const phrase of raison) {
        phrase.parentNode = phrase.parentElement = ecran;
        ecran.childNodes.push(phrase);
      }
    }
    const vues = h("div", chat.getAttribute("inert") === null ? {} : { inert: "" }, fil, composeur, modele);
    this.corps = h("body", {}, vues, ...reste);
  }

  get clientCompte() {
    const page = () => {
      const { defauts, langue } = this;
      const connecte = this.jeton !== null || defauts.pageFigee;
      const contenu = connecte
        ? [...(defauts.sansAdresse ? [] : [h("span", { "data-kua": "compte-courriel" }, banc.ADRESSE_INVITEE)]),
          h("button", { "data-kua": "compte-deconnecter", rang: 11 }, PAGE[langue].bouton)]
        : [h("p", { "data-kua": "compte-absent" }, PAGE[langue].absent)];
      return h("body", {}, h("div", defauts.pageCouverte && !connecte ? { inert: "" } : {},
        h("div", { "data-kua": "compte" }, h("h1", { "data-kua": "compte-titre" }, PAGE[langue].titre), ...contenu)));
    };
    return {
      evaluer: async (expression) => evaluer(expression, document(page())),
      envoyer: async (methode, params) => {
        if (methode !== "Input.dispatchMouseEvent" || params.type !== "mouseReleased") return;
        const nom = page().elementFromPoint(params.x, params.y)?.getAttribute("data-kua");
        if (nom === "compte-deconnecter" && !this.defauts.boutonCompteMort) await this.deconnecter();
      },
      fermer() {},
    };
  }

  oublier(fermee) {
    Object.assign(this, { jeton: null, fermee, etape: "adresse", adresse: "", reponse: null });
    this.dessiner();
  }

  async deconnecter() {
    if (!this.defauts.serveurOublie) await fetch(`${this.serveur}/compte/deconnexion`, { method: "POST", headers: { authorization: `Bearer ${this.jeton}` }, body: "{}" });
    this.oublier(false);
  }

  async agir(methode, params) {
    if (methode !== "Input.dispatchKeyEvent") return super.agir(methode, params);
    if (params.type !== "keyDown" || params.key !== "Enter") return;
    const reponse = await fetch(`${this.serveur}/v1/modeles`, { headers: { authorization: `Bearer ${this.jeton}` } });
    if (reponse.status === 401 && !this.defauts.ignoreCoupure) return this.oublier(true);
    this.reponse = SCENARIO.reponse;
    this.dessiner();
  }

  async recevoir(adresse) {
    await super.recevoir(adresse);
    if (this.jeton !== null) this.fermee = false;
    this.dessiner();
  }
}

async function ouvrirKuaRetrait({ langue = "fr", ...defauts } = {}) {
  const { espace, etat, env } = await preparer();
  const kua = new KuaQuiSeDeconnecte(env.KUA_PASSERELLE_URL, { langue, ...defauts });
  etat.clientAgent = kua.client;
  const remettre = async (_contexte, adresse) => { await kua.recevoir(adresse); return true; };
  const contexte = { espace, etat, remettre, delaiEtapeMs: 1_500, reposMs: 50, modeAgent: { scenario: SCENARIO }, ouvrirCompte: async () => kua.clientCompte };
  return { espace, kua, contexte };
}

for (const langue of ["fr", "en"]) {
  test(`agent-compte-retrait : bouton, reconnexion, réponse, compte coupé, la raison à l'écran (${langue})`, async () => {
    const { contexte, kua, espace } = await ouvrirKuaRetrait({ langue });
    const r = await jouer(() => banc.parcoursRetrait(contexte, langue));
    assert.ok(r.ok, r.texte);
    assert.doesNotMatch(r.texte, /ÉCART/);
    assert.equal(kua.jeton, null);
    assert.equal(kua.fermee, true);
    const actions = banc.lireJournalPasserelle(espace).map((e) => e.action);
    assert.ok(actions.includes("deconnexion") && actions.includes("revoquer"));
  });
}

for (const [nom, defauts, motif] of [
  ["page sans l'adresse", { sansAdresse: true }, /ÉCART .*adresse/],
  ["bouton sans effet", { boutonCompteMort: true }, /ÉCART .*étape « adresse »/],
  ["serveur jamais prévenu", { serveurOublie: true }, /ÉCART .*serveur/],
  ["page qui se croit toujours connectée", { pageFigee: true }, /ÉCART .*page « Compte »/],
  ["page couverte par l'écran de connexion", { pageCouverte: true }, /ÉCART .*page « Compte »/],
  ["chat utilisable après la déconnexion", { chatActif: true }, /ÉCART .*chat/],
  ["compte coupé sans effet", { ignoreCoupure: true }, /ÉCART .*étape « adresse »/],
  ["écran revenu sans sa raison", { sansRaison: true }, /ÉCART .*raison/],
]) {
  test(`agent-compte-retrait : rouge si l'écran est faux : ${nom}`, async () => {
    const { contexte } = await ouvrirKuaRetrait(defauts);
    const r = await jouer(() => banc.parcoursRetrait(contexte, "fr"));
    assert.ok(!r.ok, r.texte);
    assert.match(r.texte, motif);
  });
}

test("agent-compte-retrait est un mode du banc, qui joue un refus ; le scénario « compte » le joue", () => {
  assert.ok(banc.MODES.includes("agent-compte-retrait") && banc.MODES_AGENT["agent-compte-retrait"].moteur);
  assert.ok(MODES_REFUS.includes("agent-compte-retrait"));
  const { etapes } = JSON.parse(readFileSync(new URL("../scenarios/compte.json", import.meta.url), "utf8"));
  assert.deepEqual(etapes.map((e) => [e.mode, e.langue, e.theme, e.refus ?? false]), [
    ["agent-compte", "en", "Kua clair", false],
    ["agent-fil", "fr", undefined, false],
    ["agent-compte-retrait", "fr", "Kua sombre", true],
  ]);
});

// --- À l'échec, ce que disait l'extension ---------------------------------------------------------------------------

const dite = (type, ...textes) => ({ method: "Runtime.consoleAPICalled", params: { type, timestamp: 0, args: [{ value: "%c[Extension Host] %c" }, { value: "color: blue" }, { value: "color:" }, ...textes.map((value) => ({ value }))] } });
const hote = (messages) => jouer(async () => {
  const espace = { secretAdmin: "secret-du-banc", codes: ["code-du-lien"] };
  await banc.decrireHote({ etat: {}, espace }, async (recevoir) => { if (messages instanceof Error) throw messages; messages.forEach(recevoir); });
  return true;
});

test("à l'échec, le journal de l'extension est gardé, ses dernières lignes, sans celles des autres", async () => {
  const { texte } = await hote([dite("log", "une autre extension"), { method: "Log.entryAdded", params: {} }, ...Array.from({ length: 70 }, (_, i) => dite("warn", "[Kua] modèles :", `ligne ${i}`))]);
  assert.match(texte, /extension, à l'échec : 60 dernières lignes sur 70/);
  assert.match(texte, /00:00:00\.000 warn \[Kua\] modèles : ligne 69$/);
  assert.doesNotMatch(texte, /ligne 9$|une autre extension/m);
});
test("à l'échec, le journal de l'extension ne porte aucun secret", async () => {
  const { texte } = await hote([
    dite("error", `[Kua] jeton ${FAUX_JETON}`), dite("log", "[Kilo New] lien code-du-lien"), dite("log", "[Kilo New] secret-du-banc"),
    dite("log", "[Kilo New] retour kua://x?code=abc&tentative=def"), dite("log", `[Kilo New] mot de passe ${"0a".repeat(32)}`),
  ]);
  assert.equal(texte.match(/ligne retirée : elle porte un secret/g)?.length, 3);
  for (const secret of [FAUX_JETON, "code-du-lien", "secret-du-banc", "code=abc", "tentative=def", "0a0a0a"]) assert.ok(!texte.includes(secret), secret);
});
test("à l'échec, un journal illisible ou vide est dit, sans rien changer au verdict", async () => {
  assert.match((await hote(new Error("connexion refusée"))).texte, /journal illisible \(connexion refusée\)/);
  assert.match((await hote([])).texte, /aucune ligne/);
});
