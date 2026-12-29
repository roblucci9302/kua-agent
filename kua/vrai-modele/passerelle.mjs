#!/usr/bin/env node
// La passerelle de Kua (kua/passerelle/) devant le fabricant du modèle choisi, pour les essais avec un vrai modèle.
// Usage : node --disable-sigusr1 kua/vrai-modele/passerelle.mjs <dossier d'échanges>   (la clé sur l'entrée standard)
// Ce processus est le SEUL à recevoir la clé : ni argument, ni environnement, ni fichier. Il tourne sous son propre
// utilisateur système (kua/vrai-modele/installer.sh).
// Ne sert que le modèle nommé par KUA_BANC_MODELE (choix.json), ou les deux d'une équipe sous le même plafond, et refuse de
// démarrer si le plafond du lancement manque ou dépasse le sien. Devant un intermédiaire, la clé doit porter elle-même une limite
// de dépense, et de quoi payer ce lancement (credit.mjs).
// Variables : celles de kua/passerelle/config.ts, sans aucune clé, KUA_BANC_MODELE, et KUA_VRAI_MODELE=oui pour joindre le
// vrai fournisseur ; sans elle, l'amont doit être sur cette machine.
// Pour le banc public (kua/banc-public/machine.sh), en plus : KUA_BANC_HOTE, l'adresse d'écoute, qui n'est que cette machine ou un pont
// de Docker ; KUA_PASSERELLE_JETONS, un jeton fixe à la place des comptes ; KUA_BANC_COUT_ECRIT=oui, pour régler au coût qu'écrit
// OpenRouter ; KUA_BANC_PLANCHER_DOLLARS, ce que la clé doit garder après ce lancement.
// Il cherche aussi la clé dans les résultats avant leur dépôt : la redonner à une autre étape l'exposerait de nouveau.
// Un fichier `controler` posé dans le dossier d'échanges porte le chemin à fouiller ; la réponse est écrite dans
// `verdict.json`, puis la passerelle s'arrête.
import { existsSync, readFileSync, realpathSync, renameSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

import { chercherFuite } from "../garde-fuite.mjs";
import { creerComptesMemoire } from "../passerelle/comptes.ts";
import { lireConfiguration } from "../passerelle/config.ts";
import { creerFauxService } from "../passerelle/faux-service.ts";
import { FOURNISSEURS, OUVERTS } from "../passerelle/fournisseurs.ts";
import { creerMagasinMemoire } from "../passerelle/magasin.ts";
import { creerPasserelle } from "../passerelle/passerelle.ts";
import { creerServeur } from "../passerelle/serveur.ts";
import { lireCredit } from "./credit.mjs";
import { DONNEES, choisir } from "./lancement.mjs";

const PLAFONDS = ["KUA_PLAFOND_JOUR_DOLLARS", "KUA_PLAFOND_COMPTE_DOLLARS"];
const LOCAL = "127.0.0.1";
/** Un pont de Docker : joignable depuis ses machines, jamais depuis l'extérieur. */
const PONT = /^172\.(1[6-9]|2\d|3[01])(\.(25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)){2}$/;
const PLANCHER = /^\d{1,3}(\.\d{1,2})?$/;
const PAS_ECHANGE_MS = 200;
const LONGUEUR_ERREUR = 400;
const ERREUR_LUE_OCTETS = 16_384;

/** Les comptes d'essai ne servent que sur cette machine : hors d'elle, un jeton fixe. */
function lireHote(valeur, comptes) {
  if (valeur === undefined || valeur === LOCAL) return LOCAL;
  if (!PONT.test(valeur) || comptes) throw new Error(`KUA_BANC_HOTE : ${LOCAL}, ou l'adresse d'un pont de Docker (172.16 à 172.31) sans comptes`);
  return valeur;
}

function lirePlancher(valeur, obligatoire) {
  if (valeur === undefined && !obligatoire) return {};
  if (!PLANCHER.test(valeur ?? "") || Number(valeur) === 0) throw new Error("KUA_BANC_PLANCHER_DOLLARS : un montant à garder sur la clé, comme 3.79, est attendu");
  return { plancher: Number(valeur) };
}

/** La configuration de la passerelle et sa table, réduite au modèle ou à l'équipe choisis ; ou une erreur qui nomme la variable fautive. */
export function preparerReglages(environnement, cle) {
  if (Object.keys(environnement).some((nom) => nom.startsWith("KUA_CLE_"))) throw new Error("une clé est dans l'environnement : elle se donne par l'entrée standard");
  const { modele, petit, plafondDollars, reel } = choisir(environnement.KUA_BANC_MODELE);
  const { fournisseur } = modele;
  const { secret, forme } = DONNEES.cles[fournisseur];
  if (!cle) throw new Error(`aucune clé sur l'entrée standard : secret ${secret} absent`);
  for (const nom of PLAFONDS) {
    if (!(Number(environnement[nom]) > 0 && Number(environnement[nom]) <= plafondDollars)) throw new Error(`${nom} : un montant de ${plafondDollars} $ au plus est obligatoire`);
  }
  const configuration = lireConfiguration({ ...environnement, [`KUA_CLE_${fournisseur.toUpperCase()}`]: cle });
  const { adresse } = configuration.reglages.fournisseurs[fournisseur];
  const demande = environnement.KUA_VRAI_MODELE === "oui";
  if (demande && !reel) throw new Error("KUA_VRAI_MODELE : jamais avec le faux modèle");
  const vrai = adresse === FOURNISSEURS[fournisseur].adresse;
  if (vrai !== demande) throw new Error("KUA_VRAI_MODELE : « oui » avec le vrai fournisseur, absent avec un faux sur cette machine");
  if (!vrai && new URL(adresse).hostname !== LOCAL) throw new Error("adresse du fournisseur : le faux fournisseur doit être sur cette machine");
  // Une clé d'un autre fournisseur ne doit pas partir chez celui-ci.
  if (vrai && !new RegExp(forme).test(cle)) throw new Error(`le secret ${secret} n'a pas la forme d'une clé de ${fournisseur}`);
  const { intermediaire } = FOURNISSEURS[fournisseur];
  // Sans comptes, config.ts a déjà exigé un jeton fixe : banc public, ou relecture à l'aveugle.
  const hote = lireHote(environnement.KUA_BANC_HOTE, configuration.comptes);
  // Écouter sur un pont, c'est servir les machines d'exercice du banc public : là, une réserve est obligatoire.
  const plancher = lirePlancher(environnement.KUA_BANC_PLANCHER_DOLLARS, vrai && hote !== LOCAL);
  return {
    ...configuration, table: petit ? [modele, petit] : [modele], hote,
    coutEcritFaitFoi: environnement.KUA_BANC_COUT_ECRIT === "oui",
    ouverts: intermediaire ? [fournisseur] : OUVERTS,
    credit: intermediaire ? { adresse, cle, limiteMax: DONNEES.creditMaxDollars, plafond: Number(environnement.KUA_PLAFOND_JOUR_DOLLARS), ...plancher } : null,
  };
}

/** Celui du service, où le plafond repart chaque jour ; ici un lancement entier compte pour un seul jour, même à cheval sur deux. */
export function magasinDuLancement(jetons) {
  const magasin = creerMagasinMemoire(jetons);
  return { ...magasin, reserver: (demande) => magasin.reserver({ ...demande, jour: "lancement" }) };
}

/** Ce qu'une demande a de particulier, sans un mot de son texte. */
export function formeDe(corps) {
  const demande = JSON.parse(corps);
  return {
    modele: demande.model, octets: Buffer.byteLength(corps), messages: demande.messages?.length ?? 0, outils: demande.tools?.length ?? 0,
    sortieMax: demande.max_tokens,
    reflexion: demande.thinking?.type ?? (demande.reasoning?.enabled === false ? "disabled" : "par défaut"),
    effort: demande.output_config?.effort ?? demande.reasoning?.effort ?? "par défaut",
    reperesDeCache: corps.split('"cache_control"').length - 1,
  };
}

/** Tout ce qui a l'air d'une clé, coupé ou entier : une erreur peut citer la nôtre, et le journal est lu par l'agent. */
const CLES = /sk-[\w-]*/g;

/** Une erreur du fournisseur, pour le journal, sans clé. Un intermédiaire range dans `metadata.raw` ce que l'hébergeur a répondu. */
function direErreur({ type, code, message, metadata } = {}) {
  const textes = [message, metadata?.raw].filter((texte) => typeof texte === "string");
  return `${type ?? code ?? "sans type"} : ${textes.join(" ; ")}`.replace(CLES, "[clé]").slice(0, LONGUEUR_ERREUR);
}

/** `fetch`, suivi : ce que le fournisseur a répondu, quand, et pourquoi il a refusé. */
export function suivre(appeler, noter, horloge = () => performance.now()) {
  let numero = 0;
  return async (adresse, options) => {
    const n = (numero += 1);
    const depart = horloge();
    const ecoule = () => Math.round(horloge() - depart);
    const forme = formeDe(options.body);
    noter({ evenement: "depart", n, forme });
    const clore = (reste) => noter({ evenement: "arrivee", n, forme, dureeMs: ecoule(), ...reste });
    let reponse;
    try {
      reponse = await appeler(adresse, options);
    } catch (erreur) {
      clore({ panne: erreur.cause?.code ?? erreur.name });
      throw erreur;
    }
    if (!reponse.ok) {
      const texte = await reponse.text();
      let dit = {};
      try { dit = JSON.parse(texte.slice(0, ERREUR_LUE_OCTETS)).error ?? {}; } catch { /* pas du JSON : le statut suffit */ }
      clore({ statut: reponse.status, erreur: direErreur(dit) });
      return new Response(texte, { status: reponse.status, headers: reponse.headers });
    }
    return new Response(ReadableStream.from(observer(reponse.body, ecoule, (vu) => clore({ statut: reponse.status, ...vu, ...(vu.sortie > forme.sortieMax ? { sortieDepassee: true } : {}) }))), { status: reponse.status, headers: reponse.headers });
  };
}

/** Lit au passage les deux formats du banc : celui d'Anthropic, et `chat` (`choices`). */
async function* observer(corps, ecoule, clore) {
  const decodeur = new TextDecoder();
  const vu = { premierOctetMs: null, premierTexteMs: null, arret: null, outils: [] };
  let reste = "";
  try {
    for await (const morceau of corps) {
      vu.premierOctetMs ??= ecoule();
      const lignes = (reste + decodeur.decode(morceau, { stream: true })).split("\n");
      reste = lignes.pop();
      for (const ligne of lignes) {
        if (!ligne.startsWith("data:")) continue;
        let evenement;
        try { evenement = JSON.parse(ligne.slice(5)); } catch { continue; }
        const choix = evenement.choices?.[0];
        if (evenement.delta?.type === "text_delta" || choix?.delta?.content) vu.premierTexteMs ??= ecoule();
        if (evenement.content_block?.type === "tool_use") vu.outils.push(evenement.content_block.name);
        for (const appel of choix?.delta?.tool_calls ?? []) if (appel.function?.name) vu.outils.push(appel.function.name);
        vu.arret = evenement.delta?.stop_reason ?? choix?.finish_reason ?? vu.arret;
        vu.sortie = evenement.usage?.completion_tokens ?? evenement.usage?.output_tokens ?? vu.sortie;
        if (evenement.error) vu.erreur = direErreur(evenement.error);
      }
      yield morceau;
    }
  } finally {
    clore(vu);
  }
}

function attendreControle(dossier, cle, arreter) {
  const demande = join(dossier, "controler");
  const minuterie = setInterval(() => {
    if (!existsSync(demande)) return;
    clearInterval(minuterie);
    const verdict = chercherFuite(cle, readFileSync(demande, "utf8").trim());
    // Écrit à côté puis renommé : qui attend ce fichier ne le lit jamais à moitié.
    writeFileSync(join(dossier, "verdict.tmp"), JSON.stringify(verdict));
    renameSync(join(dossier, "verdict.tmp"), join(dossier, "verdict.json"));
    arreter();
  }, PAS_ECHANGE_MS);
}

async function demarrer(dossier, cle) {
  const { port, hote, jetons, reglages, comptes, table, ouverts, credit, coutEcritFaitFoi } = preparerReglages(process.env, cle);
  if (comptes && process.env.KUA_SERVICE_COMPTES !== "faux") throw new Error("comptes sur invitation d'essai obligatoires");
  const journal = (entree) => process.stdout.write(`${JSON.stringify({ date: new Date().toISOString(), ...entree })}\n`);
  if (credit) {
    const { verdict, raison, limiteDollars, resteDollars } = await lireCredit(credit);
    if (verdict !== "bon") throw new Error(`crédit de la clé, ${verdict === "refuse" ? "refusé" : "pas pu vérifier"} : ${raison}`);
    journal({ evenement: "credit", limiteDollars, resteDollars });
  }
  const connexion = comptes ? { connexion: { ...comptes, comptes: creerComptesMemoire(), service: creerFauxService(), apresReponse: () => undefined } } : {};
  const appeler = suivre((adresse, options) => fetch(adresse, options), journal);
  const serveur = creerServeur(creerPasserelle({ reglages, magasin: magasinDuLancement(jetons), journal, ...connexion, appeler, table, ouverts, coutEcritFaitFoi }));
  serveur.on("error", (erreur) => {
    process.stderr.write(`passerelle arrêtée : ${erreur.code ?? erreur.name}\n`);
    process.exit(1);
  });
  serveur.listen(port, hote, () => {
    process.stdout.write(`passerelle sur ${hote}:${serveur.address().port}\n`);
    attendreControle(dossier, cle, () => process.exit(0));
  });
}

if (process.argv[1] && realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    await demarrer(process.argv[2] ?? "", readFileSync(0, "utf8").trim());
  } catch (erreur) {
    process.stderr.write(`passerelle refusée : ${erreur.message}\n`);
    process.exitCode = 1;
  }
}
