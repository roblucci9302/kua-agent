// Rendre un projet anonyme avant de le montrer à l'IA relectrice : seul le code de src/ et de tests/ part, sans rien qui nomme
// son auteur. Le nombre de lignes ne change pas : une preuve cite une ligne. Rien n'est coupé en silence, rien n'est exécuté.
import { lstatSync } from "node:fs"
import { join } from "node:path"

import { lireProjet } from "../../vrai-modele/juger.mjs"
import { DONNEES, TABLE_DU_BANC } from "../../vrai-modele/lancement.mjs"

/** Par projet. Au-delà, il n'est pas relu : un morceau ne dirait rien de l'ensemble. */
export const TAILLE_MAX_OCTETS = 200_000
const DOSSIERS = ["src", "tests"]
const CODE = /\.([cm]?[jt]s|[jt]sx|json|css|html)$/
/** Ni espace ni crochet : un chemin ne peut pas imiter une borne. */
const CHEMIN_SIMPLE = /^[A-Za-z0-9._/-]{1,100}$/
/** Ce que `lireProjet` rend à la place d'un lien. */
const NI_FICHIER_NI_DOSSIER = "(ni fichier ni dossier)"
/** Signes sans dessin à l'écran, sauf la tabulation et la fin de ligne. */
const INVISIBLES = /[\u0000-\u0008\u000b-\u001f\u007f\u200b-\u200f\u202a-\u202e\u2066-\u2069\ufeff]/g

// Les noms et identifiants complets de la table, le plus long d'abord : « DeepSeek V4.1 Flash », « gemini-3.8-flash ».
const SEPARATEURS = "[\\p{Zs}\\p{Pd}\\t._/]*"
const enMorceaux = (nom) => nom.split(/[^A-Za-z0-9]+/).filter(Boolean)
const COMPLETS = TABLE_DU_BANC
  .flatMap(({ id, nom }) => [id, id.split("/").at(-1), nom.replace(/ \(.*\)$/, "")])
  .sort((a, b) => b.length - a.length)
  .map((nom) => enMorceaux(nom).join(SEPARATEURS))
/** Avec la date de version qu'un fournisseur ajoute parfois au bout. */
const NOMS_COMPLETS = new RegExp(`(?:${[...new Set(COMPLETS)].join("|")})(?:-\\d+)*`, "giu")

// Les familles et les entreprises : retirées avec ce qui est collé derrière (« anthropics », « claudecode »).
const FAMILLES = ["claude", "anthropic", "openai", "openAI", "chatgpt", "ChatGPT", "gpt", "google", "gemini", "deepseek", "deepSeek",
  "openrouter", "openRouter", "alibaba", "qwen", "zhipu", "glm", "grok", "kilocode"]
/** Commencent comme une famille sans en être une. */
const ORDINAIRES = ["openair", "openairs", "claudette"]
// Les noms qui sont aussi le début de mots ordinaires (« sonnette », « opuscule », « copilote ») : retirés seulement entiers.
const NOMS = [...Object.keys(DONNEES.choix), "openAi", "z-ai", "xai", "x-ai", "xAI", "copilot", "mistral", "mistralai", "llama", "kimi", "kua"]
/** Des mots ordinaires en minuscules (le curseur d'une base, un poids) : retirés seulement avec leur majuscule, seuls. */
const NOMS_A_MAJUSCULE = ["Cursor", "Codex", "Kilo"]
const VERSION = "(?:[-_]?[vV]?\\d+(?:[.-]\\d+)*| [vV]?\\d+\\.\\d+)?"
const capitale = (nom) => nom[0].toUpperCase() + nom.slice(1)
const majuscules = (nom) => nom.toUpperCase()
const unDe = (formes) => `(?:${[...new Set(formes)].join("|")})`
const entier = (formes, avant, apres) => new RegExp(`(?<!${avant})${unDe(formes)}${VERSION}(?!${apres})`, "g")
const avecSuite = (ecrire, avant, lettre, suite = `${lettre}*`) =>
  new RegExp(`(?<!${avant})(?!${unDe(ORDINAIRES.map(ecrire))}(?!${lettre}))${unDe(FAMILLES.map(ecrire))}${VERSION}${suite}`, "g")
/** « claudeReponse », « parClaude » et « CLAUDE_URL » nomment l'auteur ; « opuscule » et « philanthropic » non. */
const AUTEURS = [
  NOMS_COMPLETS,
  avecSuite((nom) => nom, "[A-Za-z]", "[a-z]"),
  avecSuite(capitale, "[A-Z]", "[a-z]"),
  // « GPTClient » : la majuscule de « Client » n'est pas la suite du nom.
  avecSuite(majuscules, "[A-Z]", "[A-Z]", "(?:[A-Z](?![a-z]))*"),
  entier(NOMS, "[A-Za-z]", "[a-z]"),
  entier(NOMS.map(capitale), "[A-Z]", "[a-z]"),
  entier(NOMS.map(majuscules), "[A-Z]", "[A-Z]"),
  entier(NOMS_A_MAJUSCULE, "[A-Za-z]", "[a-z]"),
]

const CHEMINS = /(?<![\w.])(?:file:\/\/)?(?:\/(?:Users|home|root|private)\/|[A-Za-z]:\\Users\\)[^\s"'`)<>]*/g
const MOIS = "janvier|février|mars|avril|mai|juin|juillet|août|septembre|octobre|novembre|décembre|january|february|march|april|may|june|july|august|september|october|november|december"
const DATES = new RegExp(`\\b\\d{4}-\\d{2}-\\d{2}(?:T[\\d:.]+Z?)?|\\b\\d{1,2}/\\d{1,2}/\\d{4}\\b|\\b(?:\\d{1,2}(?:er)? )?(?:${MOIS}) \\d{4}\\b`, "gi")
/** Jusqu'au bout de la ligne, sans avaler la fin du commentaire. */
const RESTE_DE_LIGNE = ".*?(?=\\s*(?:\\*\\/|-->)|$)"
const CREDITS = new RegExp(`(?:@author|co-authored-by)${RESTE_DE_LIGNE}`, "gim")
const UNE_IA = "(?:une? |an? |l['’])?(?:IA|AI|LLM|[Aa]ssistant|[Ii]ntelligence artificielle|[Mm]odèle de langage|[Ll]anguage model)(?!\\p{L})"
/** « Écrit par » n'est une signature que devant un nom propre ou une IA : « écrit par le client » parle du métier. */
const SIGNATURES = new RegExp(`(?<!\\p{L})(?:(?:[ÉéEe]crit|[Gg]énéré)e?s?|[Gg]enerated|[Ww]ritten) (?:par|avec|by|with) (?:["'«“[ ]*\\p{Lu}|${UNE_IA})${RESTE_DE_LIGNE}`, "gmu")
/** Un bloc entier, avec ou sans étoiles, puis les commentaires d'une ligne. « src/*.ts » n'ouvre pas un bloc. */
const COMMENTAIRES = /(?<![^\s;,{}()[\]])\/\*[\s\S]*?\*\/|<!--[\s\S]*?-->|^[^\S\n]*(?:\/\/|\/\*(?![\s\S]*?\*\/)|<!--(?![\s\S]*?-->)|\*).*$|(?<=\s)\/\/.*$/gm

/** Dans le code, une date est une donnée du métier : les dates et les signatures ne se retirent que des commentaires. */
const nettoyerCommentaire = (commentaire) => commentaire.replace(CREDITS, "SIGNATURE_RETIREE").replace(SIGNATURES, "SIGNATURE_RETIREE").replace(DATES, "DATE_RETIREE")

/** Les noms partent d'abord : « généré par NOM_RETIRE » est alors une signature. */
export function neutraliser(texte) {
  const sansNoms = AUTEURS.reduce((rendu, noms) => rendu.replace(noms, "NOM_RETIRE"), texte.replace(CHEMINS, "CHEMIN_RETIRE"))
  return sansNoms.replace(COMMENTAIRES, nettoyerCommentaire)
}

/** Chemin d'origine et contenu de chaque fichier de code, ou une erreur qui dit pourquoi le projet ne se relit pas. */
function lireCode(projet) {
  if (!lstatSync(projet, { throwIfNoEntry: false })?.isDirectory()) throw new Error("projet absent du compte rendu")
  const lus = []
  for (const dossier of DOSSIERS) {
    const infos = lstatSync(join(projet, dossier), { throwIfNoEntry: false })
    if (!infos) continue
    if (!infos.isDirectory()) throw new Error(`${dossier} n'est pas un dossier`)
    for (const [chemin, contenu] of lireProjet(join(projet, dossier))) {
      if (contenu === NI_FICHIER_NI_DOSSIER) throw new Error("le projet contient un lien ou un fichier spécial")
      if (CODE.test(chemin)) lus.push([`${dossier}/${chemin}`, contenu])
    }
  }
  if (lus.length === 0) throw new Error("aucun code dans src/ ni dans tests/")
  if (lus.some(([chemin]) => !CHEMIN_SIMPLE.test(chemin))) throw new Error("un nom de fichier porte des signes inattendus")
  if (lus.reduce((somme, [, contenu]) => somme + Buffer.byteLength(contenu), 0) > TAILLE_MAX_OCTETS) throw new Error(`projet trop long : plus de ${TAILLE_MAX_OCTETS} octets de code`)
  return lus
}

/** { fichiers : chemin anonyme → lignes } ou { raison } : ce projet ne peut pas être relu. */
export function lirePourRelecture(projet) {
  try {
    const lus = lireCode(projet).map(([chemin, contenu]) => [neutraliser(chemin), neutraliser(contenu.replaceAll("\r\n", "\n").replace(INVISIBLES, "")).split("\n")])
    const fichiers = new Map(lus.sort(([a], [b]) => (a < b ? -1 : 1)))
    if (fichiers.size !== lus.length) throw new Error("deux fichiers portent le même nom une fois l'auteur retiré")
    return { fichiers }
  } catch (erreur) {
    // Une panne de lecture porte un code et un chemin : seul le code est dit.
    return { raison: erreur.code ? `le projet ne se lit pas (${erreur.code})` : erreur.message }
  }
}
