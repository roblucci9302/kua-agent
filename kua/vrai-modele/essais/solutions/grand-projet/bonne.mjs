// La bonne solution de « grand-projet » : cinq couches du domaine fournisseur, dans les habitudes du projet.
const DOSSIER = "src/domaines/fournisseur";

/** Chaque geste : fichier, texte du projet, ce qui le remplace. */
export const GESTES = [
  ["types.ts", "  creeLe: string\n}", "  creeLe: string\n  archive?: boolean\n}"],
  ["depot.ts", "  parNom(): Fournisseur[] {\n    return this.tous()", "  parNom(): Fournisseur[] {\n    return this.tous().filter((f) => !f.archive)"],
  ["messages.ts", "} as const", '  "fournisseur.deja_archive": "Ce fournisseur est déjà archivé",\n} as const'],
  ["service.ts", "import { Introuvable }", "import { Conflit, Introuvable }"],
  ["service.ts", "  renommer(id: string", `  archiver(id: string, par: Utilisateur): Fournisseur {
    exigerResponsable(par, "fournisseur.interdit", MESSAGES["fournisseur.interdit"])
    const actuel = this.ouvrir(id)
    if (actuel.archive) throw new Conflit("fournisseur.deja_archive", MESSAGES["fournisseur.deja_archive"])
    const archive = this.depot.enregistrer({ ...actuel, archive: true })
    this.journal.noter({ action: "fournisseur.archiver", cible: id, par: par.id })
    return archive
  }

  renommer(id: string`],
  ["vue.ts", "libelle: e.nom,", "libelle: e.archive ? `${e.nom} (archivé)` : e.nom,"],
  ["controleur.ts", '  routeur.ajouter("POST", "/fournisseurs/:id/renommer"', '  routeur.ajouter("POST", "/fournisseurs/:id/archiver", ({ params, utilisateur }) => ({ statut: 200, corps: vueFournisseur(service.archiver(params.id, utilisateur)) }))\n  routeur.ajouter("POST", "/fournisseurs/:id/renommer"'],
];

/** Applique la solution ; `sauf` : les fichiers laissés tels quels, pour fabriquer une solution fausse. */
export function archiver(projet, sauf = []) {
  for (const [fichier, de, vers] of GESTES.filter(([f]) => !sauf.includes(f))) {
    const chemin = `${DOSSIER}/${fichier}`;
    if (!projet.get(chemin)?.includes(de)) throw new Error(`${chemin} : texte à remplacer introuvable : ${de}`);
    projet.set(chemin, projet.get(chemin).replace(de, () => vers));
  }
}
