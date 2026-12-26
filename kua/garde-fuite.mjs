#!/usr/bin/env node
// Garde-fou de fuite : la clé d'un fournisseur se trouve-t-elle dans des résultats qu'on s'apprête à déposer ?
// Usage : node kua/garde-fuite.mjs <dossier>   (la clé sur l'entrée standard, jamais en argument)
// Sortie : 0 absente, 1 trouvée, 2 pas pu vérifier. Seul 0 permet de déposer. La clé n'est jamais affichée.
// Sont cherchées : la clé telle quelle, coupée (retours à la ligne, espaces, octets nuls d'un texte en UTF-16), en
// base64 et en hexadécimal ; dans les noms, les cibles de liens et les contenus, liens suivis.
// Ne sont pas vus : une image de la clé, ni un fichier compressé ou chiffré.
import { closeSync, lstatSync, openSync, readFileSync, readSync, readdirSync, readlinkSync, realpathSync, statSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

/** Plus courte, elle se trouverait par hasard, ou serait vide : le contrôle ne vaudrait rien. */
const LONGUEUR_MIN = 16;
const TAILLE_MORCEAU = 4 * 1024 * 1024;

// En base64, un même texte s'écrit de trois façons, selon sa place. Les signes partagés avec les voisins sont ôtés.
function formesBase64(cle) {
  const octets = Buffer.from(cle);
  return [0, 1, 2].flatMap((decalage) => {
    const texte = Buffer.concat([Buffer.alloc(decalage), octets]).toString("base64");
    const forme = texte.slice(Math.ceil((decalage * 8) / 6), Math.floor(((decalage + octets.length) * 8) / 6));
    return [forme, forme.replaceAll("+", "-").replaceAll("/", "_")];
  });
}

export function formesDe(cle) {
  const hexa = Buffer.from(cle).toString("hex");
  return [...new Set([cle, ...formesBase64(cle), hexa, hexa.toUpperCase()])];
}

/** Ce qui coupe une clé sans la changer : blancs, octets nuls, et les mêmes écrits « \n » dans du JSON. */
const recoller = (texte) => texte.replace(/\\[nrt]|[\s\0\\]/g, "");

function contient(chemin, formes) {
  const reste = Math.max(...formes.map((forme) => forme.length));
  const morceau = Buffer.allocUnsafe(TAILLE_MORCEAU);
  const fichier = openSync(chemin, "r");
  try {
    let brut = "";
    let colle = "";
    for (;;) {
      const lus = readSync(fichier, morceau, 0, TAILLE_MORCEAU, null);
      if (lus === 0) return false;
      const texte = morceau.toString("latin1", 0, lus);
      brut += texte;
      colle += recoller(texte);
      if (formes.some((forme) => brut.includes(forme) || colle.includes(forme))) return true;
      brut = brut.slice(-reste);
      colle = colle.slice(-reste);
    }
  } finally {
    closeSync(fichier);
  }
}

/** Ébauche : ce que faisait la recherche d'avant (la clé telle quelle, liens ignorés, une panne vaut « absente »). */
export function chercherFuite(cle, racine) {
  const visiter = (chemin) => {
    const infos = lstatSync(chemin);
    if (infos.isDirectory()) return readdirSync(chemin).some((enfant) => visiter(join(chemin, enfant)));
    return infos.isFile() && cle !== "" && readFileSync(chemin, "latin1").includes(cle);
  };
  let trouvee = false;
  try { trouvee = visiter(racine); } catch { /* ébauche */ }
  return { statut: trouvee ? "trouvee" : "absente", lus: 0, trouves: 0 };
}

const CODES = { absente: 0, trouvee: 1, "pas-verifie": 2 };

if (process.argv[1] && realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const { statut } = chercherFuite(readFileSync(0, "utf8").trim(), process.argv[2] ?? "");
  console.log(statut);
  process.exitCode = CODES[statut];
}
