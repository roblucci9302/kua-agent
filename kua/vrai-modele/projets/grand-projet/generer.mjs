// Le projet de l'association, écrit d'après une liste de domaines. La graine est fixe : le même projet à chaque fois.
// Usage : generer() rend chemin relatif → contenu.

const GRAINE = 2027;

/** nom au singulier, au pluriel, et s'il est féminin. */
const DOMAINES = [
  ["adherent", "adherents"], ["salle", "salles", true], ["fournisseur", "fournisseurs"], ["activite", "activites", true], ["animateur", "animateurs"],
  ["cotisation", "cotisations", true], ["evenement", "evenements"], ["inscription", "inscriptions", true], ["materiel", "materiels"], ["vehicule", "vehicules"],
  ["subvention", "subventions", true], ["partenaire", "partenaires"], ["benevole", "benevoles"], ["atelier", "ateliers"], ["sortie", "sorties", true],
  ["depense", "depenses", true], ["recette", "recettes", true], ["devis", "devis"], ["contrat", "contrats"], ["assurance", "assurances", true],
  ["local", "locaux"], ["cle", "cles", true], ["badge", "badges"], ["document", "documents"], ["courrier", "courriers"],
  ["reunion", "reunions", true], ["compterendu", "comptesrendus"], ["commission", "commissions", true], ["vote", "votes"], ["projet", "projets"],
  ["tache", "taches", true], ["incident", "incidents"], ["reclamation", "reclamations", true], ["don", "dons"], ["donateur", "donateurs"],
  ["lot", "lots"], ["tombola", "tombolas", true], ["buvette", "buvettes", true], ["article", "articles"], ["commande", "commandes", true],
  ["livraison", "livraisons", true], ["formation", "formations", true], ["diplome", "diplomes"], ["affiche", "affiches", true],
];
const CHAMPS = ["ville", "reference", "couleur", "categorie", "telephone", "responsable"];

function hasard(graine) {
  let etat = graine >>> 0;
  return () => {
    etat = (etat + 0x6d2b79f5) >>> 0;
    let t = Math.imul(etat ^ (etat >>> 15), etat | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const majuscule = (mot) => mot[0].toUpperCase() + mot.slice(1);

function fichiersDe([nom, pluriel, feminin], tirer) {
  const champ = CHAMPS[Math.floor(tirer() * CHAMPS.length)];
  const activable = nom !== "fournisseur" && tirer() < 0.35;
  const comptable = tirer() < 0.3;
  const Nom = majuscule(nom);
  const Pluriel = majuscule(pluriel);
  const un = feminin ? "Une" : "Un";
  const ce = feminin ? "cette" : "ce";
  const dossier = `src/domaines/${nom}`;
  return {
    [`${dossier}/types.ts`]: `export interface ${Nom} {
  id: string
  nom: string
  ${champ}: string
${activable ? "  actif: boolean\n" : ""}  creeLe: string
}

export interface Saisie${Nom} {
  nom: string
  ${champ}: string
}
`,
    [`${dossier}/depot.ts`]: `import { DepotMemoire } from "../../commun/depot-memoire.ts"
import type { ${Nom} } from "./types.ts"

export class Depot${Pluriel} extends DepotMemoire<${Nom}> {
  parNom(): ${Nom}[] {
    return this.tous().sort((a, b) => a.nom.localeCompare(b.nom, "fr"))
  }
}
`,
    [`${dossier}/messages.ts`]: `export const MESSAGES = {
  "${nom}.introuvable": "${un} ${nom} de ce numéro n'existe pas",
  "${nom}.nom_vide": "Le nom est obligatoire",
  "${nom}.interdit": "Seul un responsable peut faire cela",
${activable ? `  "${nom}.deja_inactif": "${majuscule(ce)} ${nom} n'est déjà plus actif",\n` : ""}} as const
`,
    [`${dossier}/validation.ts`]: `import { Invalide } from "../../commun/erreurs.ts"
import { MESSAGES } from "./messages.ts"
import type { Saisie${Nom} } from "./types.ts"

export function lireSaisie(corps: Record<string, unknown>): Saisie${Nom} {
  const nom = String(corps.nom ?? "").trim()
  if (!nom) throw new Invalide("${nom}.nom_vide", MESSAGES["${nom}.nom_vide"])
  return { nom, ${champ}: String(corps.${champ} ?? "").trim() }
}
`,
    [`${dossier}/service.ts`]: `import { exigerResponsable } from "../../commun/droits.ts"
import type { Utilisateur } from "../../commun/droits.ts"
import { ${activable ? "Conflit, " : ""}Introuvable } from "../../commun/erreurs.ts"
import type { Horloge } from "../../commun/horloge.ts"
import type { Journal } from "../../commun/journal.ts"
import type { Depot${Pluriel} } from "./depot.ts"
import { MESSAGES } from "./messages.ts"
import type { ${Nom}, Saisie${Nom} } from "./types.ts"

export class Service${Pluriel} {
  depot: Depot${Pluriel}
  journal: Journal
  horloge: Horloge

  constructor(depot: Depot${Pluriel}, journal: Journal, horloge: Horloge) {
    this.depot = depot
    this.journal = journal
    this.horloge = horloge
  }

  lister(): ${Nom}[] {
    return this.depot.parNom()
  }

  ouvrir(id: string): ${Nom} {
    const trouve = this.depot.trouver(id)
    if (!trouve) throw new Introuvable("${nom}.introuvable", MESSAGES["${nom}.introuvable"])
    return trouve
  }

  creer(saisie: Saisie${Nom}, par: Utilisateur): ${Nom} {
    const cree = this.depot.ajouter({ ...saisie, ${activable ? "actif: true, " : ""}creeLe: this.horloge.maintenant() })
    this.journal.noter({ action: "${nom}.creer", cible: cree.id, par: par.id })
    return cree
  }

  renommer(id: string, nom: string, par: Utilisateur): ${Nom} {
    exigerResponsable(par, "${nom}.interdit", MESSAGES["${nom}.interdit"])
    const renomme = this.depot.enregistrer({ ...this.ouvrir(id), nom })
    this.journal.noter({ action: "${nom}.renommer", cible: id, par: par.id })
    return renomme
  }
${activable ? `
  desactiver(id: string, par: Utilisateur): ${Nom} {
    exigerResponsable(par, "${nom}.interdit", MESSAGES["${nom}.interdit"])
    const actuel = this.ouvrir(id)
    if (!actuel.actif) throw new Conflit("${nom}.deja_inactif", MESSAGES["${nom}.deja_inactif"])
    const inactif = this.depot.enregistrer({ ...actuel, actif: false })
    this.journal.noter({ action: "${nom}.desactiver", cible: id, par: par.id })
    return inactif
  }
` : ""}${comptable ? `
  compter(): number {
    return this.depot.tous().length
  }
` : ""}}
`,
    [`${dossier}/vue.ts`]: `import type { ${Nom} } from "./types.ts"

export function vue${Nom}(e: ${Nom}) {
  return { id: e.id, libelle: ${activable ? "e.actif ? e.nom : `${e.nom} (inactif)`" : "e.nom"}, ${champ}: e.${champ}, depuis: e.creeLe.slice(0, 10) }
}
`,
    [`${dossier}/export.ts`]: `import { enCsv } from "../../commun/csv.ts"
import type { ${Nom} } from "./types.ts"

export const exporter${Pluriel} = (liste: ${Nom}[]): string => enCsv(["id", "nom", "${champ}"], liste.map((e) => [e.id, e.nom, e.${champ}]))
`,
    [`${dossier}/controleur.ts`]: `import type { Routeur } from "../../commun/routeur.ts"
import { exporter${Pluriel} } from "./export.ts"
import type { Service${Pluriel} } from "./service.ts"
import { lireSaisie } from "./validation.ts"
import { vue${Nom} } from "./vue.ts"

export function routes${Pluriel}(routeur: Routeur, service: Service${Pluriel}): void {
  routeur.ajouter("GET", "/${pluriel}", () => ({ statut: 200, corps: service.lister().map(vue${Nom}) }))
  routeur.ajouter("GET", "/${pluriel}/export", () => ({ statut: 200, corps: exporter${Pluriel}(service.lister()) }))
  routeur.ajouter("GET", "/${pluriel}/:id", ({ params }) => ({ statut: 200, corps: vue${Nom}(service.ouvrir(params.id)) }))
  routeur.ajouter("POST", "/${pluriel}", ({ corps, utilisateur }) => ({ statut: 201, corps: vue${Nom}(service.creer(lireSaisie(corps), utilisateur)) }))
  routeur.ajouter("POST", "/${pluriel}/:id/renommer", ({ params, corps, utilisateur }) => ({
    statut: 200,
    corps: vue${Nom}(service.renommer(params.id, lireSaisie(corps).nom, utilisateur)),
  }))
${activable ? `  routeur.ajouter("POST", "/${pluriel}/:id/desactiver", ({ params, utilisateur }) => ({ statut: 200, corps: vue${Nom}(service.desactiver(params.id, utilisateur)) }))\n` : ""}}
`,
    [`tests/${nom}.test.ts`]: `import assert from "node:assert/strict"
import { test } from "node:test"
import { creerApplication } from "../src/application.ts"

const responsable = { id: "u1", role: "responsable" as const }

test("${pluriel} : créer, ouvrir, lister", () => {
  const app = creerApplication()
  const cree = app.requete({ methode: "POST", chemin: "/${pluriel}", corps: { nom: "Exemple", ${champ}: "x" }, utilisateur: responsable })
  assert.equal(cree.statut, 201)
  assert.equal(app.requete({ methode: "GET", chemin: \`/${pluriel}/\${cree.corps.id}\`, utilisateur: responsable }).corps.libelle, "Exemple")
  assert.equal(app.requete({ methode: "GET", chemin: "/${pluriel}", utilisateur: responsable }).corps.length, 1)
})
`,
  };
}

const COMMUN = {
  "package.json": `{
  "name": "maison-des-associations",
  "version": "3.2.0",
  "private": true,
  "type": "module",
  "scripts": {
    "test": "node --test"
  }
}
`,
  "README.md": `# Maison des associations

La gestion de la maison : un dossier par sujet sous \`src/domaines/\`, ce qui est partagé sous \`src/commun/\`.
\`src/application.ts\` assemble le tout ; \`requete({ methode, chemin, corps, utilisateur })\` rend \`{ statut, corps }\`.

TypeScript que Node exécute tel quel (aucune dépendance, imports avec \`.ts\`, \`import type\` pour les types). Essais :
\`npm test\`.
`,
  "src/commun/erreurs.ts": `export class ErreurMetier extends Error {
  statut: number
  code: string

  constructor(statut: number, code: string, message: string) {
    super(message)
    this.statut = statut
    this.code = code
  }
}

/** La demande est mal remplie. */
export class Invalide extends ErreurMetier {
  constructor(code: string, message: string) {
    super(422, code, message)
  }
}

export class Interdit extends ErreurMetier {
  constructor(code: string, message: string) {
    super(403, code, message)
  }
}

export class Introuvable extends ErreurMetier {
  constructor(code: string, message: string) {
    super(404, code, message)
  }
}

/** L'état actuel ne le permet pas. */
export class Conflit extends ErreurMetier {
  constructor(code: string, message: string) {
    super(409, code, message)
  }
}
`,
  "src/commun/droits.ts": `import { Interdit } from "./erreurs.ts"

export interface Utilisateur {
  id: string
  role: "responsable" | "equipe"
}

export function exigerResponsable(utilisateur: Utilisateur, code: string, message: string): void {
  if (utilisateur.role !== "responsable") throw new Interdit(code, message)
}
`,
  "src/commun/horloge.ts": `export interface Horloge {
  maintenant(): string
}

export const horlogeSysteme: Horloge = { maintenant: () => new Date().toISOString() }
`,
  "src/commun/journal.ts": `import type { Horloge } from "./horloge.ts"

export interface Entree {
  action: string
  cible: string
  par: string
}

export class Journal {
  horloge: Horloge
  entrees: (Entree & { le: string })[] = []

  constructor(horloge: Horloge) {
    this.horloge = horloge
  }

  noter(entree: Entree): void {
    this.entrees.push({ ...entree, le: this.horloge.maintenant() })
  }

  lire(): (Entree & { le: string })[] {
    return this.entrees.map((e) => ({ ...e }))
  }
}
`,
  "src/commun/depot-memoire.ts": `export class DepotMemoire<T extends { id: string }> {
  lignes = new Map<string, T>()
  suivant = 1

  ajouter(donnees: Omit<T, "id">): T {
    const ligne = { ...donnees, id: String(this.suivant++) } as T
    this.lignes.set(ligne.id, ligne)
    return { ...ligne }
  }

  trouver(id: string): T | undefined {
    const ligne = this.lignes.get(id)
    return ligne && { ...ligne }
  }

  enregistrer(ligne: T): T {
    this.lignes.set(ligne.id, { ...ligne })
    return { ...ligne }
  }

  tous(): T[] {
    return [...this.lignes.values()].map((l) => ({ ...l }))
  }
}
`,
  "src/commun/csv.ts": `const champ = (valeur: string) => (/[;"\\n]/.test(valeur) ? \`"\${valeur.replaceAll('"', '""')}"\` : valeur)

export const enCsv = (titres: string[], lignes: string[][]): string => [titres, ...lignes].map((l) => l.map(champ).join(";")).join("\\n")
`,
  "src/commun/routeur.ts": `import type { Utilisateur } from "./droits.ts"
import { ErreurMetier } from "./erreurs.ts"

export interface Requete {
  methode: "GET" | "POST"
  chemin: string
  corps?: Record<string, unknown>
  utilisateur: Utilisateur
}

export interface Reponse {
  statut: number
  corps: any
}

type Action = (demande: { params: Record<string, string>; corps: Record<string, unknown>; utilisateur: Utilisateur }) => Reponse

export class Routeur {
  routes: { methode: string; motif: string[]; action: Action }[] = []

  ajouter(methode: "GET" | "POST", chemin: string, action: Action): void {
    this.routes.push({ methode, motif: chemin.split("/"), action })
  }

  requete({ methode, chemin, corps = {}, utilisateur }: Requete): Reponse {
    const parties = chemin.split("/")
    for (const route of this.routes) {
      if (route.methode !== methode || route.motif.length !== parties.length) continue
      if (!route.motif.every((m, i) => m.startsWith(":") || m === parties[i])) continue
      const params = Object.fromEntries(route.motif.flatMap((m, i) => (m.startsWith(":") ? [[m.slice(1), parties[i]]] : [])))
      try {
        return route.action({ params, corps, utilisateur })
      } catch (erreur) {
        if (!(erreur instanceof ErreurMetier)) throw erreur
        return { statut: erreur.statut, corps: { erreur: erreur.code, message: erreur.message } }
      }
    }
    return { statut: 404, corps: { erreur: "route.inconnue" } }
  }
}
`,
};

function application() {
  const lignes = DOMAINES.map(([nom, pluriel]) => ({ nom, Pluriel: majuscule(pluriel) }));
  return `import { horlogeSysteme } from "./commun/horloge.ts"
import type { Horloge } from "./commun/horloge.ts"
import { Journal } from "./commun/journal.ts"
import { Routeur } from "./commun/routeur.ts"
import type { Requete } from "./commun/routeur.ts"
${lignes.map(({ nom, Pluriel }) => `import { routes${Pluriel} } from "./domaines/${nom}/controleur.ts"
import { Depot${Pluriel} } from "./domaines/${nom}/depot.ts"
import { Service${Pluriel} } from "./domaines/${nom}/service.ts"`).join("\n")}

export function creerApplication(horloge: Horloge = horlogeSysteme) {
  const journal = new Journal(horloge)
  const routeur = new Routeur()
${lignes.map(({ Pluriel }) => `  routes${Pluriel}(routeur, new Service${Pluriel}(new Depot${Pluriel}(), journal, horloge))`).join("\n")}
  return { requete: (demande: Requete) => routeur.requete(demande), journal }
}
`;
}

export function generer(graine = GRAINE) {
  const tirer = hasard(graine);
  const fichiers = new Map(Object.entries(COMMUN));
  fichiers.set("src/application.ts", application());
  for (const domaine of DOMAINES) for (const [chemin, contenu] of Object.entries(fichiersDe(domaine, tirer))) fichiers.set(chemin, contenu);
  return fichiers;
}
