#!/usr/bin/env node
// Médiane et étendue des mesures de démarrage, par préparation, lancement et étape.
// Usage : node kua/ecran/resumer-demarrage.mjs <etapes.tsv>...
import { readFileSync } from "node:fs";

const valeurs = new Map();
for (const fichier of process.argv.slice(2)) {
  for (const ligne of readFileSync(fichier, "utf8").split("\n").filter(Boolean)) {
    const [preparation, situation, etape, s] = ligne.split("\t");
    const cle = `${preparation}\t${situation}\t${etape}`;
    valeurs.set(cle, [...(valeurs.get(cle) ?? []), Number(s)]);
  }
}
console.log("preparation\tlancement\tetape\tn\tmediane\tmin\tmax");
for (const [cle, v] of [...valeurs].sort()) {
  v.sort((a, b) => a - b);
  const mediane = v.length % 2 ? v[(v.length - 1) / 2] : (v[v.length / 2 - 1] + v[v.length / 2]) / 2;
  console.log(`${cle}\t${v.length}\t${mediane.toFixed(2)}\t${v[0].toFixed(2)}\t${v.at(-1).toFixed(2)}`);
}
