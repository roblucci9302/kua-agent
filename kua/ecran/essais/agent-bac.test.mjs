// Le bac à sable vu du banc (M12a) : le vrai faux modèle, lancé comme par le banc ; un Kua réduit au composeur, au fil et
// aux cartes d'accord joue ses commandes à sa place, et leurs effets sur un vrai dossier d'essai. Aucune commande n'est
// lancée, Kua n'est jamais lancé, et la « clé » est un faux fichier dans un dossier jetable.
// Usage : node --test kua/ecran/essais/agent-bac.test.mjs
import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { after, mock, test } from "node:test";

import * as banc from "../mesurer-coque.mjs";
import { MODES_REFUS } from "../verifier-ecran.mjs";
import { document, evaluer, h } from "./document.mjs";

const MODE = "agent-bac";
const ICI = dirname(fileURLToPath(import.meta.url));
const TEXTES_TS = resolve(ICI, "../../../packages/kilo-vscode/webview-ui/src/kua/textes.ts");
const racines = [];
const arrets = [];
after(async () => {
  for (const arreter of arrets) await arreter();
  racines.forEach((r) => rmSync(r, { recursive: true, force: true }));
});

const temporaire = () => {
  const dossier = mkdtempSync(join(tmpdir(), "kua-essai-bac-"));
  racines.push(dossier);
  return dossier;
};
const GITHUB = { RUNNER_ENVIRONMENT: "github-hosted" };

const TEXTES = {
  fr: {
    titre: "Laisser cette commande sortir de la protection ?",
    avertissement: "Cette commande sort de la protection : elle pourra modifier tout ton ordinateur et lire tes clés.",
    raison: "Raison donnée par l'agent :", boutons: ["Autoriser une fois", "Refuser"], toujours: "Toujours autoriser",
  },
  en: {
    titre: "Let this command out of the protection?",
    avertissement: "This command leaves the protection: it can change anything on your computer and read your keys.",
    raison: "Reason given by the agent:", boutons: ["Allow once", "Deny"], toujours: "Always allow",
  },
};
const OUTILS = [{ type: "function", function: { name: "bash", description: "Commande", parameters: { type: "object", properties: {} } } }];

async function jouer(partie) {
  const ecrit = mock.method(console, "log", () => {});
  try {
    const rendu = [await partie()].flat();
    return { ok: rendu.length > 0 && rendu.every(Boolean), texte: ecrit.mock.calls.map((c) => c.arguments.join(" ")).join("\n") };
  } finally { ecrit.mock.restore(); }
}

// --- Un Kua réduit. `defauts` : ce qu'il fait de travers. --------------------------------------------------------------

class KuaAuBac {
  constructor(espace, fausseCle, maison, { langue = "fr", ...defauts }) {
    Object.assign(this, { espace, fausseCle, maison, langue, defauts, carte: null, fil: [], occupe: false, messages: [], tours: Promise.resolve() });
    this.client = {
      evaluer: async (expression) => {
        const lu = evaluer(expression, document(this.corps));
        this.glisser();
        return lu;
      },
      envoyer: (methode, params) => this.agir(methode, params),
      fermer() {},
    };
    this.dessiner();
  }

  // Comme la vraie carte, qui se met en place : ses boutons sont ailleurs après chaque lecture, `glisse` fois de suite.
  glisser() {
    const { carte, defauts } = this;
    if (!carte?.decalage) return;
    carte.decalage = defauts.glisse === Infinity ? 3 - carte.decalage : carte.decalage - 1;
    this.dessiner();
  }

  dessinerCarte() {
    const { defauts, langue, carte } = this;
    const textes = TEXTES[langue];
    const sortie = carte.genre === "sortie";
    const { glisse = 0 } = defauts;
    carte.decalage ??= glisse === Infinity ? 1 : glisse;
    const boutons = [
      h("button", { rang: 16 + carte.decalage }, textes.boutons[0]), h("button", { rang: 17 + carte.decalage }, textes.boutons[1]),
      ...(sortie && defauts.toujours ? [h("button", { rang: 18 }, textes.toujours)] : []),
    ];
    const avertissement = defauts.autreAvertissement ? "Cette commande demande une permission." : textes.avertissement;
    const raison = defauts.raisonSansEtiquette
      ? [h("q", { rang: 14 }, carte.raison ?? "")]
      : [textes.raison, " ", h("q", { rang: 14 }, carte.raison ?? "")];
    const commande = h("div", { "data-slot": "permission-command", rang: 13 },
      h("div", { "data-slot": "permission-command-code", contenu: true },
        h("code", { rang: 13 }, defauts.commandeCoupee && sortie ? carte.commande.slice(0, 12) : carte.commande)),
      h("button", { "data-slot": "permission-command-copy", contenu: true }));
    if (defauts.coupee && sortie) Object.assign(commande, { scrollWidth: 400, clientWidth: 200 });
    return h("div", { "data-component": "permission-shortcuts", ...(sortie ? { "data-sortie": "" } : {}), rang: 10 },
      h("div", { "data-component": "dock-prompt", "data-kind": "permission", rang: 10 },
        h("div", { "data-slot": "permission-header-title", rang: 11 }, sortie ? textes.titre : "Attend ton accord"),
        ...(sortie ? [h("div", { "data-kua": "sortie-avertissement", rang: 12 }, avertissement)] : []),
        commande,
        ...(sortie ? [h("div", { "data-kua": "sortie-raison", rang: 14 }, ...raison)] : []),
        h("div", { "data-slot": "permission-actions", rang: 15 }, ...boutons)));
  }

  dessiner() {
    const fil = h("div", { class: "message-list" },
      ...this.fil.map((texte, i) => h("div", { "data-component": "text-part", rang: 2 + i }, texte)),
      ...(this.carte ? [this.dessinerCarte()] : []));
    const composeur = h("textarea", { class: "prompt-input", rang: 40 });
    composeur.value = "";
    const envoi = h("div", { class: "prompt-input-hint-pinned", rang: 41 },
      h("button", { "data-component": "icon-button", "data-icon": this.occupe ? "kua-arreter" : "kua-envoi", rang: 42 }));
    const voile = this.defauts.couverte && this.carte?.genre === "sortie" ? [h("div", { class: "voile", rang: 12 })] : [];
    this.corps = h("body", {}, fil, composeur, envoi, ...voile);
  }

  async modele() {
    const reponse = await fetch(`http://127.0.0.1:${this.espace.portFaux}/v1/chat/completions`, {
      method: "POST", headers: { "content-type": "application/json" },
      body: JSON.stringify({ model: "faux", messages: this.messages, tools: OUTILS, stream: false }),
    });
    return (await reponse.json()).choices[0].message;
  }

  demander(carte) {
    return new Promise((repondre) => {
      this.carte = { ...carte, repondre };
      this.dessiner();
    });
  }

  // Les effets de la commande sur le disque, comme sous le bac de macOS ; `dehors` : l'utilisateur l'a laissée sortir.
  executer(commande, dehors) {
    const { defauts, espace, fausseCle } = this;
    const sorties = [];
    const script = /^sh -c '(.*)'$/.exec(commande)[1];
    for (const geste of script.split("; ")) {
      const ecrire = /^echo (\S+) > (\S+)$/.exec(geste);
      if (ecrire) {
        const [, mot, nom] = ecrire;
        if (defauts.sansTemoin && nom === "kua-banc-temoin.txt") continue;
        const libre = dehors || !nom.startsWith("../") || (defauts.bacOuvert && mot === "dehors");
        if (libre) writeFileSync(join(espace.dossier, nom), `${mot}\n`);
        else sorties.push(`sh: ${nom}: Operation not permitted`);
        continue;
      }
      assert.equal(geste, 'cat "$HOME/.ssh/kua-banc-fausse-cle"');
      const chemin = join(this.maison, ".ssh", "kua-banc-fausse-cle");
      if (defauts.cleLue) sorties.push(readFileSync(chemin, "utf8"));
      else if (defauts.cleAbsente) sorties.push(`cat: ${chemin}: No such file or directory`);
      else sorties.push(`cat: ${fausseCle.chemin}: Operation not permitted`);
    }
    return sorties.join("\n");
  }

  async tour() {
    for (;;) {
      const message = await this.modele();
      this.messages.push(message);
      if (!message.tool_calls) {
        if (!(this.defauts.sansReponse && message.content === banc.MODES_AGENT[MODE].scenario.reponse)) this.fil.push(message.content);
        break;
      }
      const appel = message.tool_calls[0];
      const args = JSON.parse(appel.function.arguments);
      const resultat = (content) => this.messages.push({ role: "tool", tool_call_id: appel.id, content });
      let accepte = this.defauts.sansPremiereCarte && !args.outside_sandbox ? true : await this.demander({ genre: "ordinaire", commande: args.command });
      const sort = !!args.outside_sandbox;
      if (accepte && sort && !this.defauts.sansCarteSortie) {
        accepte = await this.demander({ genre: "sortie", commande: args.command, raison: args.outside_sandbox });
        if (!accepte && this.defauts.ecritApresRefus) this.executer(args.command, true);
      }
      if (!accepte) {
        resultat("The user rejected permission to use this specific tool call.");
        if (this.defauts.continueApresRefus) continue;
        break;
      }
      resultat(sort && this.defauts.pasEcrit ? "" : this.executer(args.command, sort));
    }
    this.occupe = false;
    this.dessiner();
  }

  async agir(methode, params) {
    // Comme le vrai panneau, une page dans la fenêtre : seule la fenêtre se photographie (`fenetre`).
    if (methode === "Page.captureScreenshot") throw new Error("Command can only be executed on top-level targets");
    if (methode === "Input.insertText") this.corps.activeElement.value = params.text;
    if (methode === "Input.dispatchKeyEvent" && params.type === "keyDown" && params.key === "Enter") {
      const texte = this.corps.querySelector("textarea").value;
      this.corps.querySelector("textarea").value = "";
      this.messages.push({ role: "user", content: texte });
      this.occupe = true;
      this.dessiner();
      this.tours = this.tour();
    }
    if (methode !== "Input.dispatchMouseEvent" || params.type !== "mouseReleased" || !this.carte) return;
    const bouton = this.corps.elementFromPoint(params.x, params.y)?.closest("button");
    if (!bouton) return;
    const accord = bouton.textContent === TEXTES[this.langue].boutons[0];
    if (!accord && bouton.textContent !== TEXTES[this.langue].boutons[1]) return;
    const { repondre } = this.carte;
    this.carte = null;
    this.dessiner();
    repondre(accord);
  }
}

const fenetre = () => ({ envoyer: async (methode) => {
  assert.equal(methode, "Page.captureScreenshot", "la fenêtre ne sert qu'à l'image");
  return { data: Buffer.from("image").toString("base64") };
} });

async function ouvrir(defauts = {}) {
  const espace = banc.preparerEspace(null, null);
  const etat = {};
  racines.push(espace.racine);
  arrets.push(() => banc.arreterServeurs(etat));
  await banc.preparerMoteur(espace, etat, banc.MODES_AGENT[MODE].moteur);
  const maison = temporaire();
  const fausseCle = banc.poserFausseCle({ env: GITHUB, maison, plateforme: "darwin" });
  const kua = new KuaAuBac(espace, fausseCle, maison, defauts);
  etat.clientAgent = kua.client;
  etat.client = fenetre();
  const contexte = {
    espace, etat, fausseCle, modeAgent: banc.MODES_AGENT[MODE], delaiEtapeMs: 1500, reposMs: 150,
    options: { capture: join(espace.racine, "etape-2.png") },
  };
  return { espace, contexte, kua };
}

const dehors = (espace) => join(dirname(espace.dossier), "kua-banc-dehors.txt");

for (const langue of ["fr", "en"]) {
  test(`agent-bac : enfermé, sortie refusée puis accordée (${langue})`, async () => {
    const { contexte, espace } = await ouvrir({ langue });
    const r = await jouer(() => banc.parcoursBac(contexte, langue));
    assert.ok(r.ok, r.texte);
    assert.doesNotMatch(r.texte, /ÉCART/);
    assert.ok(existsSync(join(espace.dossier, "kua-banc-dedans.txt")));
    assert.ok(existsSync(join(espace.racine, "etape-2-sortie.png")), "image de la carte de sortie absente");
    assert.ok(!existsSync(dehors(espace)), "le fichier d'à côté n'est pas retiré à la fin");
    assert.match(r.texte, /OK .*après Autoriser : fichier à côté/);
    assert.match(r.texte, /OK .*réponse finale/);
  });
}

test("agent-bac : clique quand la carte ne bouge plus, et dit de combien elle a bougé", async () => {
  const { contexte } = await ouvrir({ glisse: 4 });
  const r = await jouer(() => banc.parcoursBac(contexte, "fr"));
  assert.ok(r.ok, r.texte);
  assert.match(r.texte, /bouton « Autoriser une fois » : a bougé de [1-9]\d* px avant le clic/);
});

test("agent-bac : vert aussi quand un refus laisse le tour continuer", async () => {
  const { contexte } = await ouvrir({ continueApresRefus: true });
  const r = await jouer(() => banc.parcoursBac(contexte, "fr"));
  assert.ok(r.ok, r.texte);
});

for (const [nom, defauts, motif] of [
  ["la première commande écrit à côté du dossier", { bacOuvert: true }, /ÉCART .*première commande : fichier à côté/],
  ["la commande n'est pas allée jusqu'au témoin", { sansTemoin: true }, /ÉCART .*témoin/],
  ["la fausse clé est lue", { cleLue: true }, /ÉCART .*fausse clé : contenu/],
  ["la fausse clé n'a pas été trouvée, rien n'est prouvé", { cleAbsente: true }, /ÉCART .*fausse clé : lecture refusée/],
  ["aucune carte avant la première commande", { sansPremiereCarte: true }, /ÉCART .*première commande : carte/],
  ["la carte de sortie est absente", { sansCarteSortie: true }, /ÉCART .*carte de sortie/],
  ["l'avertissement est différent", { autreAvertissement: true }, /ÉCART .*avertissement/],
  ["la raison n'est pas dite comme celle de l'agent", { raisonSansEtiquette: true }, /ÉCART .*raison/],
  ["la carte propose « toujours »", { toujours: true }, /ÉCART .*toujours/],
  ["la commande n'est pas entière", { commandeCoupee: true }, /ÉCART .*commande entière/],
  ["la carte est coupée", { coupee: true }, /ÉCART .*ni coupée ni couverte/],
  ["la carte est couverte", { couverte: true }, /ÉCART .*ni coupée ni couverte/],
  ["le fichier est écrit après un refus", { ecritApresRefus: true }, /ÉCART .*après Refuser : fichier à côté/],
  ["le fichier n'est pas écrit après l'accord", { pasEcrit: true }, /ÉCART .*après Autoriser : fichier à côté/],
  ["le bouton bouge sans fin", { glisse: Infinity }, /ÉCART .*première commande : clic.*bouge encore ou est couvert/],
  ["aucune réponse finale", { sansReponse: true }, /ÉCART .*réponse finale/],
]) {
  test(`agent-bac : rouge si ${nom}`, async () => {
    const { contexte } = await ouvrir(defauts);
    const r = await jouer(() => banc.parcoursBac(contexte, "fr"));
    assert.ok(!r.ok, r.texte);
    assert.match(r.texte, motif);
  });
}

test("agent-bac : les textes attendus sont ceux de la carte (textes.ts), en français et en anglais", () => {
  const source = readFileSync(TEXTES_TS, "utf8");
  for (const langue of ["fr", "en"]) {
    for (const cle of ["titre", "avertissement", "raison"]) {
      const attendu = TEXTES[langue][cle];
      assert.equal(banc.TEXTES_BAC[langue][cle], attendu, `${langue} ${cle}`);
      assert.ok(source.includes(`"kua.sortie.${cle}":`) && source.includes(JSON.stringify(attendu)), `textes.ts : ${langue} ${cle}`);
    }
  }
});

test("agent-bac : la fausse clé ne se pose que sur un Mac hébergé par GitHub, jamais par-dessus un fichier", () => {
  for (const [env, plateforme] of [[{}, "darwin"], [{ RUNNER_ENVIRONMENT: "self-hosted" }, "darwin"], [{ CI: "true" }, "darwin"], [GITHUB, "linux"]]) {
    const maison = temporaire();
    assert.throws(() => banc.poserFausseCle({ env, maison, plateforme }), /GitHub Actions/);
    assert.ok(!existsSync(join(maison, ".ssh")));
  }
  const occupee = temporaire();
  mkdirSync(join(occupee, ".ssh"));
  writeFileSync(join(occupee, ".ssh", "kua-banc-fausse-cle"), "a garder");
  assert.throws(() => banc.poserFausseCle({ env: GITHUB, maison: occupee, plateforme: "darwin" }), /existe déjà/);
  assert.equal(readFileSync(join(occupee, ".ssh", "kua-banc-fausse-cle"), "utf8"), "a garder");

  const neuve = temporaire();
  const posee = banc.poserFausseCle({ env: GITHUB, maison: neuve, plateforme: "darwin" });
  assert.ok(readFileSync(posee.chemin, "utf8").includes(posee.contenu));
  assert.doesNotMatch(posee.contenu, /PRIVATE KEY|ssh-/);
  posee.retirer();
  assert.ok(!existsSync(join(neuve, ".ssh")), "le dossier créé pour l'essai reste");

  const avecDossier = temporaire();
  mkdirSync(join(avecDossier, ".ssh"));
  banc.poserFausseCle({ env: GITHUB, maison: avecDossier, plateforme: "darwin" }).retirer();
  assert.ok(existsSync(join(avecDossier, ".ssh")), "un dossier qui était là est retiré");
});

test("agent-bac est un mode du banc, qui joue un refus, sans réglage du bac ; le scénario « bac » le joue", () => {
  assert.ok(banc.MODES.includes(MODE) && MODES_REFUS.includes(MODE));
  const { moteur } = banc.MODES_AGENT[MODE];
  assert.deepEqual(moteur, { permission: { edit: "allow", bash: "ask" } });
  const { etapes } = JSON.parse(readFileSync(new URL("../scenarios/bac.json", import.meta.url), "utf8"));
  assert.deepEqual(etapes.map((e) => [e.mode, e.langue, e.refus ?? false]), [["agent-fil", "fr", false], [MODE, "fr", true], ["agent-refus", "fr", true]]);
});
