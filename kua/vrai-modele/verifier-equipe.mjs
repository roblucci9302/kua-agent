#!/usr/bin/env node
// Les deux modèles d'une équipe ont-ils travaillé dans chaque tâche ? Lu dans le compte rendu du juge, qui compte pour chacun les
// demandes portant des outils et servies. Le contrôle de la clé, qui ne délègue rien, n'est pas regardé.
// Usage : node kua/vrai-modele/verifier-equipe.mjs <rapport.json>
// Sortie : 0 les deux partout, 1 l'un des deux n'a rien fait dans une tâche, 3 pas pu vérifier.
import { readFileSync } from "node:fs";

import { equipeDe } from "./rapport.mjs";
import { TACHE_CONTROLE } from "./taches.mjs";

/** { code, lignes } : la réponse, et ce qu'il faut en dire. */
function verifier({ mode, taches }) {
  const equipe = equipeDe(mode);
  if (!equipe) throw new Error("ce lancement n'est pas celui d'une équipe");
  const jouees = taches.filter(({ id }) => id !== TACHE_CONTROLE.id);
  if (jouees.length === 0) throw new Error("aucune tâche jouée");
  const faits = jouees.flatMap(({ id, parModele }) => [equipe.grand, equipe.petit].map((modele) => ({ id, nom: modele.nom, nombre: parModele?.[modele.id]?.avecOutils ?? 0 })));
  return {
    code: faits.every(({ nombre }) => nombre > 0) ? 0 : 1,
    lignes: faits.map(({ id, nom, nombre }) => (nombre > 0 ? `${id} : ${nom}, ${nombre} demande(s) avec outils` : `::error::${id} : ${nom} n'a fait aucune demande avec outils`)),
  };
}

try {
  const { code, lignes } = verifier(JSON.parse(readFileSync(process.argv[2] ?? "", "utf8")));
  console.log(lignes.join("\n"));
  process.exitCode = code;
} catch (erreur) {
  console.log(`::error::pas pu vérifier l'équipe : ${erreur.message}`);
  process.exitCode = 3;
}
