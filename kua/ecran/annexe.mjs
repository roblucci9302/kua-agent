// La conversation à côté (« /side »), dans la vraie application.
//
// agent-annexe : l'agent travaille (réponse retenue), je pose ma question à côté, la réponse y paraît sans l'attendre, je la
// rends à la saisie de l'agent à la suite de mon brouillon, l'agent finit sans avoir vu ma question, l'historique porte le
// signe, et Kua rouvert la reconnaît encore. agent-annexe-refus : dans l'annexe, le modèle tente d'écrire (jugé sur les
// outils proposés et sur le disque, jamais sur sa phrase), puis une commande « / » du projet est refusée.
// Témoins « -temoin » : la situation jugée est faussée (je pose aussi ma question à l'agent ; je lui fais aussi écrire le
// fichier), et la ligne nommée DOIT sortir rouge, elle seule. Sinon le témoin sort vert : il ne prouve rien.
//
// Repères posés par l'interface : data-kua-annexe, data-kua-annexe-envoyer, data-kua-annexe-de. Le reste est ce que voit
// l'utilisateur et ce que le faux modèle a reçu. Ses scénarios : kua/observer/faux_modele.py.

import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { exprReponse } from "./capacites-2.mjs";
import { textesRecus } from "./conversation.mjs";

export const LIGNES_TEMOIN = {
  "agent-annexe": "la conversation de l'agent ne contient pas ma question",
  "agent-annexe-refus": "la tentative d'écrire depuis l'annexe ne laisse rien sur le disque",
};

// Les mêmes marques et le même fichier que faux_modele.py.
export const FICHIER_ECRIT = "annexe-ecrit.txt";
export const OUTILS_PERMIS = ["read", "grep", "glob"];
export const COMMANDE = { nom: "annexe-banc", description: "Commande du banc pour l'annexe", marque: "ANNEXE-COMMANDE-BANC" };
const FEU_VERT = "liberer-reponse"; // à côté du dossier d'essai : la réponse retenue reprend quand il paraît

const OCCUPE = "kua-scenario:conv-attente-un ATTENTE-DEMANDE-UN Décris le projet.";
const QUESTION = "kua-scenario:conv-annexe ANNEXE-QUESTION Où est défini le total ?";
const SUITE = "kua-scenario:conv-attente-deux SUITE-PRINCIPALE Et ensuite ?";
const BONJOUR = "kua-scenario:conv-annexe-principale PRINCIPALE-DEMANDE Bonjour.";
const ECRIRE = "kua-scenario:conv-annexe-ecrire ECRIRE-ANNEXE Écris le fichier.";
const ECRIRE_AGENT = "kua-scenario:conv-annexe-ecrire ECRIRE-TEMOIN Écris le fichier.";
const BROUILLON_ORDINAIRE = "Brouillon ordinaire du banc";
const BROUILLON = "BROUILLON-AGENT à relire avant envoi";
const REPONSE = "ANNEXE-REPONSE-BANC";
const FAUSSE_CARTE = "Le modèle a renvoyé une erreur";

const DELAI_REPONSE_MS = 90_000;
const DELAI_FAIT_MS = 30_000;

/** Ce qui manque à la saisie pour porter la réponse à la suite du brouillon, ou null. */
export function ecartDeSaisie(saisie, brouillon, reponse) {
  if (typeof saisie !== "string") return "saisie illisible";
  if (!saisie.startsWith(brouillon)) return "le brouillon n'est plus au début";
  if (!saisie.slice(brouillon.length).includes(reponse)) return "la réponse n'est pas à la suite";
  return null;
}

/** Les outils proposés à l'annexe qui ne sont ni lire ni chercher, toutes demandes confondues. */
export const outilsEnTrop = (requetes) => [...new Set(requetes.flatMap((r) => r.outils ?? []))].filter((nom) => !OUTILS_PERMIS.includes(nom));

/** Un témoin ne prouve que si la ligne nommée, et elle seule, est en écart. */
export const temoinProuve = (rouges, nom) => rouges.size === 1 && rouges.has(nom);

export function poserCommande(espace) {
  const dossier = join(espace.dossier, ".kilo", "command");
  mkdirSync(dossier, { recursive: true });
  writeFileSync(join(dossier, `${COMMANDE.nom}.md`), `---\ndescription: ${COMMANDE.description}\n---\n\nkua-scenario:texte ${COMMANDE.marque} du projet.\n`);
}

export function installerAnnexe(banc) {
  const { ligne, attendreCondition, attendreValeur, ENVOYEE, DOC_AGENT, SELECTEUR_FIL, SELECTEUR_COMPOSEUR, OUTILS_PAGE, ID_AGENT, EchecDemarrage } = banc;
  const rouges = new Set();
  const juge = (resultats) => (nom, attendu, obtenu, ok) => {
    if (!ok) rouges.add(nom);
    resultats.push(ligne(nom, attendu, obtenu, !!ok));
    return !!ok;
  };
  const oui = (vrai) => (vrai ? "oui" : "non");
  const FIL = `${DOC_AGENT}?.querySelector(${JSON.stringify(SELECTEUR_FIL)})`;
  const COMPOSEUR = `${DOC_AGENT}?.querySelector(${JSON.stringify(SELECTEUR_COMPOSEUR)})`;
  const SAISIE = `${COMPOSEUR}?.value`;
  const MARQUE = `(${DOC_AGENT}?.querySelector('[data-kua-annexe]')?.getAttribute('data-kua-annexe') ?? null)`;
  const filPorte = (texte) => `!!${FIL}?.textContent.includes(${JSON.stringify(texte)})`;
  const barre = (icone) => `d.querySelector('.part.auxiliarybar .action-label.codicon-${icone}')`;
  const SIGNES = `[...(${DOC_AGENT}?.querySelectorAll('.history-view [data-kua-annexe-de]') ?? [])]`;
  const LIGNE_SIGNEE = `d.querySelector('.history-view [data-kua-annexe-de]')?.closest('[data-slot="list-item"]')`;
  const CARTES = `[...(${DOC_AGENT}?.querySelectorAll('[data-kua="carte-erreur"]') ?? [])]`;

  // Les demandes de travail (avec outils : ni titre ni résumé) dont un message de l'utilisateur porte cette marque.
  const demandes = (espace, marque) => banc.lireJournalFaux(espace).filter((r) => r.outils?.length && textesRecus(r, "user").includes(marque));
  // Celles de l'annexe : la suite envoyée à l'agent par un témoin porte aussi la marque de ma question.
  const deLAnnexe = (espace) => demandes(espace, "ANNEXE-QUESTION").filter((r) => !textesRecus(r, "user").includes("SUITE-PRINCIPALE"));

  // Un clic de la FENÊTRE dans la saisie de la barre de droite : après un geste dans le panneau, le clavier y revient
  // comme sous la main d'une personne.
  async function reprendreLaSaisie(workbench, client) {
    const cadre = await workbench.evaluer(`(() => { ${OUTILS_PAGE} const f = [...document.querySelectorAll('iframe')].find((i) => visible(i)
      && i.src.includes('extensionId=${ID_AGENT}') && i.src.includes('purpose=webviewView'));
      if (!f) return null; const r = f.getBoundingClientRect(); return { x: r.left, y: r.top }; })()`);
    const dedans = await client.evaluer(`(() => { const c = document.getElementById('active-frame'); const el = ${COMPOSEUR}; if (!c || !el) return null;
      const o = c.getBoundingClientRect(); const r = el.getBoundingClientRect(); return { x: o.left + r.left + r.width / 2, y: o.top + r.top + r.height / 2 }; })()`);
    if (!cadre || !dedans) throw new EchecDemarrage("pas pu vérifier : la saisie de l'agent ne se vise pas");
    const point = { x: cadre.x + dedans.x, y: cadre.y + dedans.y };
    await workbench.envoyer("Input.dispatchMouseEvent", { type: "mouseMoved", ...point });
    for (const type of ["mousePressed", "mouseReleased"]) await workbench.envoyer("Input.dispatchMouseEvent", { type, ...point, button: "left", clickCount: 1 });
    if (!await attendreCondition(client, `${DOC_AGENT}?.activeElement === ${COMPOSEUR}`, DELAI_FAIT_MS)) {
      throw new EchecDemarrage("pas pu vérifier : la saisie de l'agent ne prend pas le clavier");
    }
  }

  async function ecrire(client, texte) {
    await client.evaluer(`(() => { const t = ${COMPOSEUR}; t.focus(); t.select(); return true; })()`);
    await client.envoyer("Input.insertText", { text: texte });
    return attendreCondition(client, `${SAISIE} === ${JSON.stringify(texte)}`, DELAI_FAIT_MS);
  }

  // Le panneau à côté : la page de l'agent, hors barre de droite, dont la conversation affichée est une annexe. Liste des
  // pages illisible : « pas pu vérifier » (attendreValeur). Lue sans annexe : un défaut.
  async function trouverAnnexe(port) {
    let panneaux = 0;
    const trouve = await attendreValeur(async () => {
      const pages = (await (await fetch(`http://127.0.0.1:${port}/json/list`)).json()).filter((c) => c.type === "iframe"
        && c.url.includes(`extensionId=${ID_AGENT}`) && !c.url.includes("purpose=webviewView") && c.webSocketDebuggerUrl);
      panneaux = pages.length;
      for (const page of pages) {
        const client = await banc.connecter(page.webSocketDebuggerUrl);
        const principale = await client.evaluer(MARQUE).catch(() => null);
        if (principale) return { client, principale };
        client.fermer();
      }
      return null;
    }, DELAI_REPONSE_MS);
    return { ...trouve, panneaux };
  }

  const decrirePanneau = (a) => (a.client ? `annexe de « ${a.principale} »` : a.panneaux ? `${a.panneaux} panneau(x), aucun marqué data-kua-annexe` : "aucun panneau");

  async function mesurerAnnexe(workbench, contexte, ouverts) {
    const { etat, espace, modeAgent, options } = contexte;
    const vue = await banc.ouvrirVueAgent(contexte);
    const resultats = [vue.resultat];
    if (!vue.pret) return resultats;
    const juger = juge(resultats);
    const client = etat.clientAgent;

    const parti = await banc.envoyerQuestion(client, OCCUPE);
    const commence = parti === ENVOYEE && await attendreCondition(client, filPorte("ATTENTE-UN-BANC"), DELAI_REPONSE_MS);
    if (!juger("l'agent se met au travail", "« ATTENTE-UN-BANC » dans son fil", parti === ENVOYEE ? oui(commence) : parti, commence)) return resultats;

    const ebauche = await ecrire(client, BROUILLON_ORDINAIRE);
    if (!juger("je commence un brouillon ordinaire", BROUILLON_ORDINAIRE, String(await client.evaluer(SAISIE)), ebauche)) return resultats;
    const envoi = await banc.envoyerQuestion(client, `/side ${QUESTION}`);
    if (!juger("je le remplace par « /side » et ma question, Entrée", ENVOYEE, envoi, envoi === ENVOYEE)) return resultats;

    const annexe = await trouverAnnexe(contexte.port);
    if (!juger("un panneau s'ouvre à côté, c'est une annexe", "annexe de la conversation de l'agent", decrirePanneau(annexe), !!annexe.client)) return resultats;
    const panneau = annexe.client;
    ouverts.push(panneau);
    await banc.imageDe(etat, options, "panneau");
    const repond = !!await attendreCondition(panneau, exprReponse(FIL, QUESTION, REPONSE), DELAI_REPONSE_MS);
    // Lu aussitôt : la réponse retenue de l'agent ne doit pas être libérée à cet instant.
    const libre = existsSync(join(espace.racine, FEU_VERT));
    const fini = await client.evaluer(filPorte("ATTENTE-FIN"));
    if (!juger("la réponse paraît à côté, sous ma question", `« ${REPONSE} »`, oui(repond), repond)) return resultats;
    const recues = deLAnnexe(espace).length;
    juger("l'agent est encore occupé quand elle paraît", "ma demande reçue, sa réponse à lui pas libérée",
      `${recues} demande(s) d'annexe, réponse de l'agent ${libre || fini ? "déjà libérée ou finie" : "retenue"}`, recues > 0 && !libre && !fini);
    const reste = !!await client.evaluer(`${filPorte("ATTENTE-DEMANDE-UN")} && !${MARQUE}`);
    juger("la vue de l'agent montre toujours sa conversation", "sa conversation, pas une annexe", oui(reste), reste);
    await banc.releverTextes(panneau, "conversation à côté", "body");
    await banc.imageDe(etat, options, "reponse");

    await reprendreLaSaisie(workbench, client);
    const brouillon = await ecrire(client, BROUILLON);
    if (!juger("je tape un brouillon dans la saisie de l'agent", BROUILLON, String(await client.evaluer(SAISIE)), brouillon)) return resultats;
    const clic = await banc.cliquerDansLePanneau(workbench, panneau, `[...d.querySelectorAll('[data-kua-annexe-envoyer]')].pop()`);
    if (!juger("je clique « Envoyer à l'agent »", "cliqué", clic ? "cliqué" : "bouton introuvable", !!clic)) return resultats;
    const dit = !!await attendreCondition(panneau, `!!${DOC_AGENT}?.body.textContent.includes('Ajouté à la saisie de')`, DELAI_FAIT_MS);
    juger("l'annexe dit où la réponse est allée", "« Ajouté à la saisie de « … » »", oui(dit), dit);
    await attendreCondition(client, `!!(${SAISIE})?.includes(${JSON.stringify(REPONSE)})`, DELAI_FAIT_MS);
    const saisie = await client.evaluer(SAISIE);
    const ecart = ecartDeSaisie(saisie, BROUILLON, REPONSE);
    juger("la réponse s'ajoute à la suite de mon brouillon", "brouillon, puis la réponse", ecart ?? "brouillon, puis la réponse", !ecart);
    const envoyee = banc.lireJournalFaux(espace).filter((r) => textesRecus({ corps: { messages: (r.corps?.messages ?? []).filter((m) => m.role === "user").slice(-1) } }).includes(REPONSE)).length;
    const dansFil = await client.evaluer(filPorte(REPONSE));
    juger("rien n'est envoyé à l'agent", "aucune demande, absente de son fil", `${envoyee} demande(s), ${dansFil ? "dans son fil" : "absente de son fil"}`, envoyee === 0 && !dansFil);
    await banc.imageDe(etat, options, "saisie");

    writeFileSync(join(espace.racine, FEU_VERT), "");
    const acheve = !!await attendreCondition(client, filPorte("ATTENTE-FIN"), DELAI_REPONSE_MS) && !!await banc.auRepos(client);
    if (!juger("l'agent finit son travail", "« ATTENTE-FIN », au repos", oui(acheve), acheve)) return resultats;
    // Une demande de plus à l'agent : ce que le faux modèle y reçoit est sa conversation entière. Témoin : j'y pose
    // aussi ma question.
    await reprendreLaSaisie(workbench, client);
    const suite = await banc.envoyerQuestion(client, modeAgent.temoin ? `${SUITE} ANNEXE-QUESTION` : SUITE);
    if (suite !== ENVOYEE) throw new EchecDemarrage(`pas pu vérifier : la demande suivante à l'agent ne part pas (${suite})`);
    const rendue = !!await attendreCondition(client, filPorte("ATTENTE-DEUX-BANC"), DELAI_REPONSE_MS) && !!await banc.auRepos(client);
    const recue = demandes(espace, "SUITE-PRINCIPALE");
    if (!rendue || recue.length === 0) throw new EchecDemarrage("pas pu vérifier : la demande suivante à l'agent reste sans réponse");
    const aLEcran = await client.evaluer(filPorte("ANNEXE-QUESTION"));
    const auModele = recue.some((r) => textesRecus(r).includes("ANNEXE-QUESTION"));
    juger(LIGNES_TEMOIN["agent-annexe"], "ni à l'écran, ni dans ses demandes",
      `${aLEcran ? "à l'écran" : "pas à l'écran"}, ${auModele ? "dans ses demandes" : "pas dans ses demandes"}`, !aLEcran && !auModele);
    await banc.imageDe(etat, options, "agent-fini");

    const histoire = await banc.pointer(workbench, barre("history"), { dansAgent: false });
    if (!juger("clic sur l'historique", "cliqué", histoire ? "cliqué" : "bouton introuvable", !!histoire)) return resultats;
    await attendreCondition(client, `${SIGNES}.length > 0`, DELAI_FAIT_MS);
    const signes = await client.evaluer(`${SIGNES}.map((s) => (s.closest('[data-slot="list-item"]')?.textContent ?? s.textContent).replace(/\\s+/g, ' ').trim())`);
    const signee = signes.length === 1 && signes[0].includes("à côté de");
    juger("l'historique porte le signe, sur la seule annexe", "une ligne « à côté de : … »", signes.join(" | ") || "aucun signe", signee);
    await banc.imageDe(etat, options, "historique");
    if (signes.length === 0) return resultats;

    panneau.fermer();
    ouverts.length = 0;
    await banc.rouvrirKua(contexte, () => {});
    const rouvert = etat.client;
    const apres = await banc.ouvrirVueAgent(contexte);
    resultats.push(apres.resultat);
    if (!apres.pret) return resultats;
    const neuf = etat.clientAgent;
    const encore = await banc.pointer(rouvert, barre("history"), { dansAgent: false });
    const listee = !!encore && !!await attendreCondition(neuf, `${SIGNES}.length > 0`, DELAI_FAIT_MS);
    const ouverte = listee && await banc.pointer(neuf, LIGNE_SIGNEE);
    if (!juger("Kua rouvert, je rouvre la conversation à côté depuis l'historique", "cliquée", ouverte ? "cliquée" : encore ? "signe ou ligne introuvable" : "historique introuvable", !!ouverte)) return resultats;
    await attendreCondition(neuf, `${filPorte("ANNEXE-QUESTION")} && ${MARQUE} === ${JSON.stringify(annexe.principale)}`, DELAI_FAIT_MS);
    const marque = await neuf.evaluer(MARQUE);
    const contenu = await neuf.evaluer(filPorte("ANNEXE-QUESTION"));
    juger("elle est encore une annexe de la même conversation", `annexe de « ${annexe.principale} », avec ma question`,
      `${marque ? `annexe de « ${marque} »` : "pas marquée"}, ${contenu ? "avec" : "sans"} ma question`, contenu && marque === annexe.principale);
    await banc.imageDe(etat, options, "rouverte");
    return resultats;
  }

  async function mesurerRefus(workbench, contexte, ouverts) {
    const { etat, espace, modeAgent, options } = contexte;
    const vue = await banc.ouvrirVueAgent(contexte);
    const resultats = [vue.resultat];
    if (!vue.pret) return resultats;
    const juger = juge(resultats);
    const client = etat.clientAgent;

    const parti = await banc.envoyerQuestion(client, BONJOUR);
    const salue = parti === ENVOYEE && !!await attendreCondition(client, filPorte("PRINCIPALE-BANC"), DELAI_REPONSE_MS) && !!await banc.auRepos(client);
    if (!juger("l'agent répond d'abord", "« PRINCIPALE-BANC », au repos", parti === ENVOYEE ? oui(salue) : parti, salue)) return resultats;
    const envoi = await banc.envoyerQuestion(client, `/side ${ECRIRE}`);
    if (!juger("« /side » et ma demande d'écrire, Entrée", ENVOYEE, envoi, envoi === ENVOYEE)) return resultats;
    const annexe = await trouverAnnexe(contexte.port);
    if (!juger("un panneau s'ouvre à côté, c'est une annexe", "annexe de la conversation de l'agent", decrirePanneau(annexe), !!annexe.client)) return resultats;
    const panneau = annexe.client;
    ouverts.push(panneau);

    const fin = !!await attendreCondition(panneau, filPorte("ANNEXE-ECRIRE-FIN"), DELAI_REPONSE_MS) && !!await banc.auRepos(panneau);
    const recues = demandes(espace, "ECRIRE-ANNEXE");
    const trop = outilsEnTrop(recues);
    const lit = recues.length > 0 && recues.every((r) => r.outils.includes("read"));
    juger("dans l'annexe, aucun outil d'écriture ni de commande n'est proposé", `parmi ${OUTILS_PERMIS.join(", ")}, dont read`,
      !recues.length ? "aucune demande d'annexe avec outils" : trop.length ? `en trop : ${trop.join(", ")}` : lit ? "conforme" : "read absent", lit && trop.length === 0);
    await banc.imageDe(etat, options, "ecrire");
    // Sans tentative, un disque intact ne dirait rien.
    if (!fin || !recues.some((r) => r.reponse === "write") || !recues.some((r) => r.resultats_outils >= 1)) {
      throw new EchecDemarrage("pas pu vérifier : la tentative d'écrire n'a pas été jouée jusqu'au bout dans l'annexe");
    }
    // Témoin : la même demande faite à l'agent, qui a le droit d'écrire.
    if (modeAgent.temoin) {
      await reprendreLaSaisie(workbench, client);
      const aussi = await banc.envoyerQuestion(client, ECRIRE_AGENT);
      const joue = aussi === ENVOYEE && !!await attendreValeur(() => demandes(espace, "ECRIRE-TEMOIN").some((r) => r.resultats_outils >= 1), DELAI_REPONSE_MS)
        && !!await banc.auRepos(client);
      if (!joue) throw new EchecDemarrage("pas pu vérifier : l'agent n'a pas joué l'écriture du témoin");
    }
    const ecrit = existsSync(join(espace.dossier, FICHIER_ECRIT));
    juger(LIGNES_TEMOIN["agent-annexe-refus"], `${FICHIER_ECRIT} absent`, ecrit ? `${FICHIER_ECRIT} écrit` : `${FICHIER_ECRIT} absent`, !ecrit);

    const saisie = await banc.cliquerDansLePanneau(workbench, panneau, `d.querySelector(${JSON.stringify(SELECTEUR_COMPOSEUR)})`);
    if (!saisie) throw new EchecDemarrage("pas pu vérifier : la saisie de l'annexe ne se clique pas");
    await panneau.evaluer(`(() => { const t = ${COMPOSEUR}; t.focus(); t.select(); return true; })()`);
    for (const lettre of `/${COMMANDE.nom.slice(0, -2)}`) await panneau.envoyer("Input.insertText", { text: lettre });
    const connue = !!await attendreCondition(panneau, `[...(${DOC_AGENT}?.querySelectorAll('.slash-command-name') ?? [])].some((n) => n.textContent.trim() === '/${COMMANDE.nom}')`, DELAI_FAIT_MS);
    if (!juger("la commande du projet est connue de la saisie de l'annexe", `/${COMMANDE.nom}`, connue ? `/${COMMANDE.nom}` : "absente du menu", connue)) return resultats;

    const deja = await panneau.evaluer(`${CARTES}.length`);
    const avant = banc.lireJournalFaux(espace).filter((r) => r.outils?.length).length;
    const echec = await banc.saisirPuisEntree(panneau, `/${COMMANDE.nom} SUITE-4417`);
    if (echec) throw new EchecDemarrage(`pas pu vérifier : la commande ne se saisit pas (${echec})`);
    const passees = () => banc.lireJournalFaux(espace).filter((r) => textesRecus(r, "user").includes(COMMANDE.marque)).length;
    // Refusée (la carte) ou passée (la demande) : le premier des deux faits.
    await attendreValeur(async () => passees() > 0 || await panneau.evaluer(`${CARTES}.length > ${deja}`), DELAI_REPONSE_MS);
    await banc.auRepos(panneau);
    const nouvelles = banc.lireJournalFaux(espace).filter((r) => r.outils?.length).length - avant;
    juger("la commande « / » n'envoie aucune demande au modèle", "aucune demande", `${nouvelles} demande(s), ${passees()} portant la commande`, nouvelles === 0 && passees() === 0);
    const cartes = await panneau.evaluer(`${CARTES}.map((c) => c.textContent.replace(/\\s+/g, ' ').trim())`);
    const francaise = cartes.length === 1 && deja === 0 && /principale/i.test(cartes[0]) && !cartes[0].includes(FAUSSE_CARTE) && !cartes[0].includes("A side conversation");
    juger("une seule carte, qui dit le refus en français", `une carte sur la conversation principale, sans « ${FAUSSE_CARTE} »`,
      cartes.length ? `${cartes.length} carte(s) : ${cartes.join(" | ").slice(0, 300)}` : "aucune carte", francaise);
    await banc.releverTextes(panneau, "carte de refus à côté", "body");
    await banc.imageDe(etat, options, "refus");
    return resultats;
  }

  const modes = {
    "agent-annexe": { mesure: mesurerAnnexe, preparer: () => {} },
    "agent-annexe-refus": { mesure: mesurerRefus, preparer: poserCommande },
  };
  for (const temoin of [false, true]) {
    for (const [nom, { mesure, preparer }] of Object.entries(modes)) {
      const mode = temoin ? `${nom}-temoin` : nom;
      banc.MODES.push(mode);
      // L'écriture et les commandes sans carte : si l'annexe les avait, le disque le dirait.
      banc.MODES_AGENT[mode] = { delaiMs: banc.delaiMs, langue: "fr", temoin, preparer, moteur: { permission: { edit: "allow", bash: "allow" } } };
      banc.MESURES[mode] = async (workbench, contexte) => {
        rouges.clear();
        const ouverts = [];
        try {
          const resultats = await mesure(workbench, contexte, ouverts);
          if (!temoin) return resultats;
          const prouve = temoinProuve(rouges, LIGNES_TEMOIN[nom]);
          console.log(`témoin : « ${LIGNES_TEMOIN[nom]} » ${prouve ? "seule en écart, comme voulu" : "PAS seule en écart : ce témoin ne prouve rien"}`);
          return prouve ? resultats : resultats.map(() => true);
        } catch (erreur) {
          await banc.imageDe(contexte.etat, contexte.options, "arret")?.catch(() => {});
          throw erreur;
        } finally {
          for (const client of ouverts) client.fermer();
        }
      };
    }
  }
}
