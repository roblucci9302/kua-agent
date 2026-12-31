// « Créer une demande de fusion », joué par le banc (mesurer-coque.mjs, qui passe ses outils en `banc`) : de vrais clics,
// le faux modèle et le faux `gh`, jugés sur le dépôt distant, sur ce qu'a reçu le faux `gh` et à l'écran. Témoin
// « -temoin » : le faux `gh` accepte la création et n'enregistre rien ; la dernière ligne, et elle seule, DOIT sortir
// rouge. Un geste impossible : « pas pu vérifier », jamais rouge.

import { textesRecus } from "./conversation.mjs";
import { COPIE, poserConflit } from "./quotidien-8.mjs";
import { DEMANDE, etatEcran, git, poserFauxGh } from "./quotidien-10.mjs";

const NOM = "agent-creer-demande";
export const LIGNES_TEMOIN = { [NOM]: ["GitHub reçoit la demande et la copie la montre"] };

const DELAI_REPONSE_MS = 90_000;
const DELAI_FAIT_MS = 30_000;
// Kua relit l'état toutes les 15 s pour la copie affichée, toutes les 2 min pour les autres (PRStatusPoller.ts).
const DELAI_PASTILLE_MS = 130_000;

// Le même texte que textes.ts (« kua.fusion.creer »), et le début de la consigne de kua/demande-fusion.ts.
export const GESTE = "Créer une demande de fusion";
export const CONSIGNE = "Create a pull request for the current branch in worktree";
export const FIN = "DEMANDE-FIN-BANC";

const estCreation = ({ args }) => args[0] === "pr" && args[1] === "create";
export const creationRecue = (journal) => journal.some(estCreation);
/** Kua a redemandé l'état de la demande après la création : ce qu'il montre ensuite en tient compte. */
export const relueApresCreation = (journal) => {
  const rang = journal.findIndex(estCreation);
  return rang >= 0 && journal.slice(rang + 1).some(({ args }) => args[0] === "pr" && args[1] === "view");
};

export const pastilleVue = (p) => (p ? `${p.numero} ${etatEcran(p.classes)}` : etatEcran(null));

/** Ce que disent le faux GitHub et la pastille de la copie, toujours dans les mêmes mots. */
export function etatCreation(journal, pastille) {
  const creations = journal.filter(estCreation);
  const bases = creations.map(({ args }) => (args.includes("--base") ? args[args.indexOf("--base") + 1] : "aucune base"));
  const recu = creations.length
    ? `${creations.length} création${creations.length > 1 ? "s" : ""} vers ${bases.join(", ")}` : "aucune création";
  return `GitHub : ${recu}, écran : ${pastilleVue(pastille)}`;
}
export const CREATION_REUSSIE = `GitHub : 1 création vers main, écran : #${DEMANDE.numero} ouverte`;

export const etatPousse = (recue, distante, tete) => `consigne : ${recue ? "reçue" : "jamais reçue"}, branche distante : `
  + (!distante ? "absente" : distante === tete ? "au commit de la copie" : "à un autre commit");
export const POUSSE_REUSSIE = "consigne : reçue, branche distante : au commit de la copie";

/** Le commit de la branche de la copie, dans le dépôt distant. Kua renomme cette branche quand la conversation reçoit son
 * titre, à un moment qui varie : le nom se lit à chaque fois. */
export const tetePoussee = (copie) =>
  git(copie, "ls-remote", "origin", `refs/heads/${git(copie, "rev-parse", "--abbrev-ref", "HEAD")}`).split(/\s/)[0];

export function installerQuotidien11(banc) {
  const { ligne, attendreValeur, DOC_AGENT, SELECTEUR_FIL } = banc;
  const rouges = new Set();
  const jugees = new Set();
  const juge = (resultats) => (nom, attendu, obtenu, ok) => {
    jugees.add(nom);
    if (!ok) rouges.add(nom);
    resultats.push(ligne(nom, attendu, obtenu, !!ok));
    return !!ok;
  };

  // Un geste qui n'a pas pu se faire ne juge rien : ni rouge, ni vert.
  function exiger(fait, quoi) {
    if (!fait) throw new banc.EchecDemarrage(`pas pu vérifier : ${quoi}`);
  }

  const faux = new WeakMap();
  const BADGE = `${COPIE}?.querySelector('.am-pr-badge')`;
  const MENU = `d.querySelector('.am-ctx-menu')`;
  const CREER = `[...d.querySelectorAll('.am-ctx-menu [role="menuitem"]')].find((e) => e.textContent.includes(${JSON.stringify(GESTE)}))`;
  const FIL = `${DOC_AGENT}?.querySelector(${JSON.stringify(SELECTEUR_FIL)})`;

  async function mesurer(_workbench, contexte) {
    const { etat, espace, modeAgent, options } = contexte;
    const vue = await banc.ouvrirVueAgent(contexte);
    const resultats = [vue.resultat];
    if (!vue.pret) return resultats;
    const juger = juge(resultats);
    resultats.push(await banc.ouvrirGestionnaire(contexte));
    if (!resultats.every(Boolean)) return resultats;
    const { panneau, present, clic, jusqua } = banc.copies.gestes(etat);
    const gh = faux.get(espace);
    const pastille = () => panneau.evaluer(`(() => { const d = ${DOC_AGENT}; const b = d && ${BADGE};
      return b ? { numero: b.textContent.trim(), classes: b.className } : null; })()`);
    const recues = () => banc.lireJournalFaux(espace).filter((r) => r.outils?.length && textesRecus(r, "user").includes(CONSIGNE));

    const copie = await banc.copies.copieEnregistree(contexte, juger, "conflit");
    const tete = git(copie, "rev-parse", "HEAD");
    const distante = () => tetePoussee(copie);
    // Sans ces deux faits avant mon geste, ce qui suit ne prouverait rien.
    exiger(!distante(), "la branche est déjà sur le dépôt distant avant mon geste");
    exiger(await attendreValeur(() => gh.journal().length > 0, DELAI_FAIT_MS), "l'application n'interroge pas le faux « gh »");

    exiger(await present(COPIE) && await banc.pointer(panneau, COPIE, { geste: "droit" }), "clic droit sur la copie de travail");
    exiger(await present(MENU), "le menu de la copie ne s'ouvre pas");
    const propose = await present(CREER);
    await banc.releverTextes(panneau, "menu de la copie, création", ".am-ctx-menu");
    await banc.imageDe(etat, options, "menu");
    if (!juger("le menu propose de créer la demande de fusion", GESTE, propose ? GESTE : "absent", propose)) return resultats;
    await clic(`« ${GESTE} »`, CREER);

    try {
      const recue = !!await attendreValeur(() => recues()[0], DELAI_REPONSE_MS);
      if (recue) await jusqua(() => distante() === tete);
      const pousse = etatPousse(recue, distante(), tete);
      if (!juger("l'agent reçoit la consigne et ma branche est poussée", POUSSE_REUSSIE, pousse, pousse === POUSSE_REUSSIE)) return resultats;

      await jusqua(() => creationRecue(gh.journal()));
      // La réponse finale : aucune autre création ne viendra ensuite.
      await jusqua(() => panneau.evaluer(`!!${FIL}?.textContent.includes(${JSON.stringify(FIN)})`));
      // Le `gh` de la machine, sans connexion, demande qu'on l'ouvre : le banc a échoué, pas Kua.
      exiger(creationRecue(gh.journal()) || !recues().some((r) => textesRecus(r, "tool").includes("gh auth login")),
        "l'agent a appelé le « gh » de la machine, pas le faux");
      if (creationRecue(gh.journal())) {
        // Témoin : rien ne paraîtra ; le fait attendu est la relecture par Kua après la création.
        const vu = await attendreValeur(async () => (modeAgent.temoin ? relueApresCreation(gh.journal())
          : pastilleVue(await pastille()) === `#${DEMANDE.numero} ouverte`), DELAI_PASTILLE_MS);
        if (modeAgent.temoin) exiger(vu, "Kua n'a pas redemandé l'état de la demande après la création");
        const attente = Math.round((Date.now() - gh.journal().find(estCreation).le) / 1000);
        console.log(`${vu ? "état relu" : "toujours pas d'état"} ${attente} s après « gh pr create »`);
      }
      const obtenu = etatCreation(gh.journal(), await pastille());
      juger(LIGNES_TEMOIN[NOM][0], CREATION_REUSSIE, obtenu, obtenu === CREATION_REUSSIE);
      await banc.releverTextes(panneau, "demande créée dans le fil", SELECTEUR_FIL);
      await banc.imageDe(etat, options, "creee");
      return resultats;
    } finally {
      for (const { args, code } of gh.journal().filter((l) => l.refus || (estCreation(l) && l.code))) {
        console.log(`faux gh, refusé (${code}) : ${args.join(" ").slice(0, 120)}`);
      }
    }
  }

  const SANS_ACCORD = { permission: { edit: "allow", bash: "allow" } };
  for (const temoin of [false, true]) {
    const mode = temoin ? `${NOM}-temoin` : NOM;
    const mesure = banc.copies?.montrerArret(mesurer) ?? mesurer;
    const profil = { delaiMs: banc.delaiMs, langue: "fr", temoin, moteur: SANS_ACCORD };
    profil.preparer = (espace) => {
      poserConflit(espace);
      const gh = poserFauxGh(espace.racine);
      if (temoin) gh.perdreLesCreations();
      faux.set(espace, gh);
      profil.moteur = { ...SANS_ACCORD, environnement: gh.environnement };
    };
    banc.MODES.push(mode);
    banc.MODES_AGENT[mode] = profil;
    banc.MESURES[mode] = !temoin ? mesure : async (workbench, contexte) => {
      rouges.clear();
      jugees.clear();
      const resultats = await mesure(workbench, contexte);
      const attendues = LIGNES_TEMOIN[NOM];
      // Le témoin n'a pas atteint ce qu'il devait casser : il n'a rien jugé.
      if (!attendues.every((l) => jugees.has(l))) throw new banc.EchecDemarrage(`pas pu vérifier : le témoin n'a pas fait son geste (${[...rouges].join(" ; ")})`);
      // Le témoin ne prouve que si la ligne nommée, et elle seule, est en écart.
      const prouve = attendues.every((l) => rouges.has(l)) && rouges.size === attendues.length;
      console.log(`témoin : ${attendues.map((l) => `« ${l} »`).join(", ")} ${prouve ? "seule en écart, comme voulu" : `PAS seule en écart (${[...rouges].join(" ; ") || "rien"}) : ce témoin ne prouve rien`}`);
      return prouve ? resultats : resultats.map(() => true);
    };
  }
}
