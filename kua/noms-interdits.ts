// kua_change: module propre à Kua (chantier 1.6).
// La règle large des noms d'autres produits dans un texte affiché, et sa seule liste d'exceptions. Lue par
// kua/filtrer-manifeste.ts (--verifier) et par les essais (packages/kilo-vscode/tests/unit/kua/noms.test.ts). Elle ne
// s'appuie pas sur `nomsKua` : un contrôle qui ne chercherait que ce que le filtre sait remplacer ne verrait pas ses
// oublis.

const NOMS = /kilo|opencode|vs ?code|microsoft/i

// Les seules mentions gardées : des noms que l'utilisateur tape ou retrouve tels quels sur son disque.
const EXCEPTIONS: ReadonlyArray<readonly [motif: RegExp, raison: string]> = [
  [/\bkilo\.jsonc?\b/g, "fichier de réglages, lu sous ce nom par le moteur"],
  [/\bopencode\.jsonc?\b/g, "fichier de réglages hérité, lu sous ce nom par le moteur"],
  [/\.(?:kilocode|kilo|opencode)\b/g, "dossiers de réglages sur le disque"],
  [/\bKILO_CONFIG(?:_DIR)?\b/g, "variables d'environnement"],
  [/\bkilo import\b/g, "commande collée par l'utilisateur"],
  [/\$\(kilo-logo\)/g, "identifiant d'une icône, jamais lu comme un texte"],
]

/** Vrai si le texte nomme Kilo, OpenCode, VS Code ou Microsoft hors des exceptions. */
export function nommeAutreProduit(texte: string): boolean {
  return NOMS.test(EXCEPTIONS.reduce((reste, [motif]) => reste.replace(motif, ""), texte))
}

/** Pareil pour un mot-clé, où « open code » vaut « opencode ». */
export function motCleAutreProduit(mot: string): boolean {
  return nommeAutreProduit(mot) || nommeAutreProduit(mot.replaceAll(" ", ""))
}
