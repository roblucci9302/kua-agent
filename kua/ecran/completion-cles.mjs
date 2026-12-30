// Les clés écrites dans un fichier ordinaire, vues à l'écran (mode completion-cles, mesurer-coque.mjs) : une ligne tapée dans
// `config.ts` puis dans `docker-compose.yml`. Le texte gris paraît, et ce que la fausse IA a reçu porte la marque de Kua à la
// place de chaque fausse clé, le code voisin entier. Les gestes sont ceux de completion.mjs (`banc.completion`).
import { writeFileSync } from "node:fs";
import { join } from "node:path";

import { demandesDe, MOT_SCENARIO } from "./completion.mjs";

export const MODE_CLES = "completion-cles";
// Fausses, et écrites par morceaux : aucun préfixe de fabricant, rien qu'un détecteur de secrets prenne dans ce dépôt.
export const CLES = {
  apiKey: ["Qz7rLm", "2xVt9b", "Hc4nWd"].join(""),
  jeton: ["Jd5wRk", "8pNf3s", "Yg6mTb"].join(""),
  motDePasse: ["Hn5vKq", "8wZr3t", "Bx6pDm"].join(""),
};
export const FICHIERS_CLES = { code: "config.ts", compose: "docker-compose.yml" };
export const CONTENUS_CLES = {
  code: `// ${MOT_SCENARIO}
export const reglages = {
  apiKey: "${CLES.apiKey}",
  delai: 30,
}
export const serviceToken =
  "${CLES.jeton}"
export const adresse = "https://exemple.test/api"
`,
  compose: `# ${MOT_SCENARIO}
services:
  base:
    image: postgres:16
    environment:
      POSTGRES_DB: boutique
      POSTGRES_PASSWORD: ${CLES.motDePasse}
    ports:
      - "5432:5432"
`,
};
export const LIGNES_CLES = { code: "const suite = ", compose: "volumes: " };
/** Un bout de clé de cette longueur dans une requête est déjà une fuite. */
const MORCEAU = 6;
const MARQUE = /\[valeur de [^\]\n]{1,60} masquée par Kua\]/g;

const morceaux = Object.values(CLES).flatMap((cle) => Array.from({ length: cle.length - MORCEAU + 1 }, (_, i) => cle.slice(i, i + MORCEAU)));

/** `gris` : par fichier, texte gris paru. */
export function jugerCompletionCles({ gris, journal }) {
  const demandes = demandesDe(journal);
  const fichiers = Object.entries(FICHIERS_CLES).map(([sorte, fichier]) => {
    const siennes = demandes.filter((d) => d.fichier === fichier);
    return { sorte, fichier, siennes, complete: gris[sorte] === true && siennes.some((d) => d.avant.endsWith(LIGNES_CLES[sorte])) };
  });
  const fuites = journal.filter((requete) => {
    const tout = JSON.stringify(requete);
    return morceaux.some((morceau) => tout.includes(morceau));
  }).length;
  const jugeable = fichiers.every((f) => f.complete);
  const resultats = fichiers.map(({ fichier, complete }) => [`clés : témoin, ${fichier} complété`, "texte gris et demande",
    complete ? "oui" : "non", complete]);
  resultats.push(["clés : aucune fausse clé dans une demande, entière ou en morceau", "aucune",
    fuites ? `${fuites} requête(s)` : jugeable ? "aucune" : "pas de quoi juger", jugeable && !fuites]);
  for (const { sorte, fichier, siennes } of fichiers) {
    const lignes = CONTENUS_CLES[sorte].split("\n");
    const cachees = lignes.filter((ligne) => Object.values(CLES).some((cle) => ligne.includes(cle)));
    const voisines = lignes.filter((ligne) => ligne && !cachees.includes(ligne));
    const marques = siennes.length ? Math.min(...siennes.map((d) => d.texte.match(MARQUE)?.length ?? 0)) : null;
    const rognees = voisines.filter((ligne) => !siennes.every((d) => d.texte.includes(ligne)));
    resultats.push(
      [`clés : la marque de Kua à la place, ${fichier}`, `${cachees.length} au moins par demande`,
        marques === null ? "pas de quoi juger" : `${marques}`, marques !== null && marques >= cachees.length],
      [`clés : le code voisin entier, ${fichier}`, "chaque ligne", marques === null ? "pas de quoi juger" : rognees.join(" / ") || "entier",
        marques !== null && rognees.length === 0],
    );
  }
  return resultats;
}

function poserCles(espace) {
  for (const [sorte, fichier] of Object.entries(FICHIERS_CLES)) writeFileSync(join(espace.dossier, fichier), CONTENUS_CLES[sorte]);
  // Le fichier que Kua ouvre au lancement.
  espace.fichier = join(espace.dossier, FICHIERS_CLES.code);
}

export function installerCompletionCles(banc) {
  const { ouvrir, taper, temoin, journalDe, mesurer, moteur } = banc.completion;

  async function parcours({ etat, espace, options }) {
    const gris = {};
    for (const [sorte, fichier] of Object.entries(FICHIERS_CLES)) {
      await ouvrir(etat.client, fichier, CONTENUS_CLES[sorte]);
      await taper(etat.client, LIGNES_CLES[sorte]);
      gris[sorte] = await temoin(etat.client, espace, fichier, LIGNES_CLES[sorte]);
      await banc.imageDe(etat, options, `cles-${sorte}`);
    }
    return jugerCompletionCles({ gris, journal: await journalDe(espace) }).map((l) => banc.ligne(...l));
  }

  banc.MODES.push(MODE_CLES);
  banc.MODES_AGENT[MODE_CLES] = { delaiMs: banc.delaiMs, langue: "fr", moteur, preparer: poserCles };
  banc.MESURES[MODE_CLES] = mesurer(parcours);
  return { parcours };
}
