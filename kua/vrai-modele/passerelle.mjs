#!/usr/bin/env node
// La passerelle de Kua (kua/passerelle/) devant Anthropic, pour les essais avec un vrai modèle.
// Usage : node --disable-sigusr1 kua/vrai-modele/passerelle.mjs <dossier d'échanges>   (la clé sur l'entrée standard)
// Ce processus est le SEUL à recevoir la clé : ni argument, ni environnement, ni fichier. Il tourne sous son propre
// utilisateur système (kua/vrai-modele/installer.sh).
// Ne sert que claude-haiku-5-5, et refuse de démarrer si le plafond du lancement manque ou dépasse 0,50 $.
// Variables : celles de kua/passerelle/config.ts, sans aucune clé, et KUA_VRAI_MODELE=oui pour joindre le vrai fournisseur ;
// sans elle, l'amont doit être sur cette machine.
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
import { creerMagasinMemoire } from "../passerelle/magasin.ts";
import { creerPasserelle } from "../passerelle/passerelle.ts";
import { TABLE } from "../passerelle/prix.ts";
import { creerServeur } from "../passerelle/serveur.ts";

export const MODELE = "claude-haiku-5-5";
export const PLAFOND_MAX_DOLLARS = 0.5;
export const FOURNISSEUR_VRAI = "https://api.anthropic.com/v1";
const PLAFONDS = ["KUA_PLAFOND_JOUR_DOLLARS", "KUA_PLAFOND_COMPTE_DOLLARS"];
const HOTE = "127.0.0.1";
const PAS_ECHANGE_MS = 200;
const LONGUEUR_ERREUR = 400;
const ERREUR_LUE_OCTETS = 16_384;

// Ébauche : ni modèle restreint, ni plafond, ni contrôle de la clé.
export const TABLE_OUVERTE = TABLE;
export function preparerReglages(environnement, cle) {
  return lireConfiguration({ ...environnement, KUA_CLE_ANTHROPIC: cle });
}

/** Ce qu'une demande a de particulier, sans un mot de son texte. */
export function formeDe(corps) {
  const demande = JSON.parse(corps);
  return {
    octets: Buffer.byteLength(corps), messages: demande.messages?.length ?? 0, outils: demande.tools?.length ?? 0,
    sortieMax: demande.max_tokens, reflexion: demande.thinking?.type ?? "par défaut", effort: demande.output_config?.effort ?? "par défaut",
    reperesDeCache: corps.split('"cache_control"').length - 1,
  };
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
      clore({ statut: reponse.status, erreur: `${dit.type ?? "sans type"} : ${String(dit.message ?? "").slice(0, LONGUEUR_ERREUR)}` });
      return new Response(texte, { status: reponse.status, headers: reponse.headers });
    }
    return new Response(ReadableStream.from(observer(reponse.body, ecoule, (vu) => clore({ statut: reponse.status, ...vu }))), { status: reponse.status, headers: reponse.headers });
  };
}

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
        if (evenement.delta?.type === "text_delta") vu.premierTexteMs ??= ecoule();
        if (evenement.content_block?.type === "tool_use") vu.outils.push(evenement.content_block.name);
        vu.arret = evenement.delta?.stop_reason ?? vu.arret;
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

function demarrer(dossier, cle) {
  const { port, jetons, reglages, comptes } = preparerReglages(process.env, cle);
  if (!comptes || process.env.KUA_SERVICE_COMPTES !== "faux") throw new Error("comptes sur invitation d'essai obligatoires");
  const journal = (entree) => process.stdout.write(`${JSON.stringify({ date: new Date().toISOString(), ...entree })}\n`);
  const connexion = { ...comptes, comptes: creerComptesMemoire(), service: creerFauxService(), apresReponse: () => undefined };
  const appeler = suivre((adresse, options) => fetch(adresse, options), journal);
  const serveur = creerServeur(creerPasserelle({ reglages, magasin: creerMagasinMemoire(jetons), journal, connexion, appeler, table: TABLE_OUVERTE }));
  serveur.on("error", (erreur) => {
    process.stderr.write(`passerelle arrêtée : ${erreur.code ?? erreur.name}\n`);
    process.exit(1);
  });
  serveur.listen(port, HOTE, () => {
    process.stdout.write(`passerelle sur ${HOTE}:${serveur.address().port}\n`);
    attendreControle(dossier, cle, () => process.exit(0));
  });
}

if (process.argv[1] && realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    demarrer(process.argv[2] ?? "", readFileSync(0, "utf8").trim());
  } catch (erreur) {
    process.stderr.write(`passerelle refusée : ${erreur.message}\n`);
    process.exitCode = 1;
  }
}
