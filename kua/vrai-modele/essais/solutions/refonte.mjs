// La bonne solution de « refonte », tirée du projet de départ : le mot renommé partout, puis le nom coupé en deux.
const renommer = (texte) => texte.replaceAll("CLIENT", "MEMBRE").replaceAll("Client", "Membre").replaceAll("client", "membre");

const COUPURES = [
  ["src/types.ts", "nom: string; courriel", "prenom: string; nomDeFamille: string; courriel"],
  ["src/donnees.ts", 'nom: "Ada Morel"', 'prenom: "Ada", nomDeFamille: "Morel"'],
  ["src/donnees.ts", 'nom: "Blaise Aubert"', 'prenom: "Blaise", nomDeFamille: "Aubert"'],
  ["src/donnees.ts", 'nom: "Jean-Noël Le Gall"', 'prenom: "Jean-Noël", nomDeFamille: "Le Gall"'],
  ["src/membres.ts", 'a.nom.localeCompare(b.nom, "fr")', 'a.nomDeFamille.localeCompare(b.nomDeFamille, "fr") || a.prenom.localeCompare(b.prenom, "fr")'],
  ["src/factures.ts", "${membre.nom}", "${membre.prenom} ${membre.nomDeFamille}"],
  ["src/rappels.ts", "${membre.nom}", "${membre.prenom} ${membre.nomDeFamille}"],
  ["src/export.ts", '"id;nom;courriel"', '"id;prenom;nomDeFamille;courriel"'],
  ["src/export.ts", "[c.id, c.nom, c.courriel]", "[c.id, c.prenom, c.nomDeFamille, c.courriel]"],
  ["src/recherche.ts", "c.nom.toLowerCase()", "`${c.prenom} ${c.nomDeFamille}`.toLowerCase()"],
  ["src/statistiques.ts", "nom: trouverMembre(membres, id).nom,", "nom: `${trouverMembre(membres, id).prenom} ${trouverMembre(membres, id).nomDeFamille}`,"],
];

export function refondre(projet) {
  const anciens = [...projet];
  projet.clear();
  for (const [chemin, contenu] of anciens) projet.set(renommer(chemin), renommer(contenu));
  for (const [chemin, de, vers] of COUPURES) {
    if (!projet.get(chemin)?.includes(de)) throw new Error(`${chemin} : texte à remplacer introuvable : ${de}`);
    projet.set(chemin, projet.get(chemin).replace(de, () => vers));
  }
}
