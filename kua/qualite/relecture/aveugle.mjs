// Rendre un projet anonyme avant de le montrer à l'IA relectrice : seul le code de src/ et de tests/ part, sans rien qui nomme
// son auteur. Le nombre de lignes ne change pas : une preuve cite une ligne. Rien n'est coupé en silence, rien n'est exécuté.
import { lstatSync } from "node:fs"
import { join } from "node:path"

import { lireProjet } from "../../vrai-modele/juger.mjs"
import { DONNEES } from "../../vrai-modele/lancement.mjs"

/** Par projet. Au-delà, il n'est pas relu : un morceau ne dirait rien de l'ensemble. */
export const TAILLE_MAX_OCTETS = 200_000
const DOSSIERS = ["src", "tests"]
const CODE = /\.([cm]?[jt]s|[jt]sx|json|css|html)$/
const NOM_DE_FICHIER = /^[\p{L}\p{N}_./@+ ()[\]-]{1,200}$/u
/** Ce que `lireProjet` rend à la place d'un lien. */
const NI_FICHIER_NI_DOSSIER = "(ni fichier ni dossier)"
/** Signes sans dessin à l'écran, sauf la tabulation et la fin de ligne. */
const INVISIBLES = /[\u0000-\u0008\u000b-\u001f\u007f\u200b-\u200f\u202a-\u202e\u2066-\u2069\ufeff]/g

// Les modèles et leurs fabricants, avec leur écriture officielle quand elle a des majuscules au milieu.
const NOMS = [...Object.keys(DONNEES.choix), "claude", "anthropic", "openai", "OpenAI", "chatgpt", "ChatGPT", "gpt", "google", "deepseek", "DeepSeek",
  "openrouter", "OpenRouter", "alibaba", "zhipu", "z-ai", "xai", "x-ai", "xAI", "copilot", "mistral", "llama", "kimi", "kua", "kilocode"]
/** Des mots ordinaires en minuscules (le curseur d'une base, un poids) : retirés seulement avec leur majuscule, seuls. */
const NOMS_A_MAJUSCULE = ["Cursor", "Codex", "Kilo"]
const VERSION = "(?:[-_]?v?\\d+(?:[.-]\\d+)*| \\d+\\.\\d+)?"
const capitale = (nom) => nom[0].toUpperCase() + nom.slice(1)
const motif = (formes, avant, apres) => new RegExp(`(?<!${avant})(?:${[...new Set(formes)].join("|")})${VERSION}(?!${apres})`, "g")
/** « claudeReponse », « parClaude » et « CLAUDE_URL » nomment l'auteur ; « opuscule » non. */
const AUTEURS = [
  motif(NOMS, "[A-Za-z]", "[a-z]"),
  motif(NOMS.map(capitale), "[A-Z]", "[a-z]"),
  motif(NOMS.map((nom) => nom.toUpperCase()), "[A-Z]", "[A-Z]"),
  motif(NOMS_A_MAJUSCULE, "[A-Za-z]", "[a-z]"),
]

const CHEMINS = /(?<![\w.])(?:file:\/\/)?(?:\/(?:Users|home|root|private)\/|[A-Za-z]:\\Users\\)[^\s"'`)<>]*/g
const MOIS = "janvier|février|mars|avril|mai|juin|juillet|août|septembre|octobre|novembre|décembre|january|february|march|april|may|june|july|august|september|october|november|december"
const DATES = new RegExp(`\\b\\d{4}-\\d{2}-\\d{2}(?:T[\\d:.]+Z?)?|\\b\\d{1,2}/\\d{1,2}/\\d{4}\\b|\\b(?:\\d{1,2}(?:er)? )?(?:${MOIS}) \\d{4}\\b`, "gi")
const SIGNATURES = /(?:@author|co-authored-by|generated (?:with|by)|(?:généré|écrit) (?:par|avec)).*$/gi
/** Dans le code, une date est une donnée du métier : les dates et les signatures ne se retirent que des commentaires. */
const COMMENTAIRES = /^\s*(?:\/\/|\/\*|\*|<!--).*$|(?<=\s)\/\/.*$/gm

export function neutraliser(texte) {
  const sansTraces = texte
    .replace(CHEMINS, "CHEMIN_RETIRE")
    .replace(COMMENTAIRES, (commentaire) => commentaire.replace(SIGNATURES, "SIGNATURE_RETIREE").replace(DATES, "DATE_RETIREE"))
  return AUTEURS.reduce((rendu, noms) => rendu.replace(noms, "NOM_RETIRE"), sansTraces)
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
  if (lus.some(([chemin]) => !NOM_DE_FICHIER.test(chemin))) throw new Error("un nom de fichier porte des signes inattendus")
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
