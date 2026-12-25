// kua_change: module de Kua (chantier 1.6, « les textes affichés »).
// Les noms de Kilo, d'OpenCode et de VS Code sont remplacés au moment de lire un texte à afficher : aucun
// dictionnaire de Kilo n'est réécrit. Partagé par l'extension et le panneau.
// À n'appliquer qu'à un texte de dictionnaire, avant l'insertion des paramètres : un chemin, un message ou un
// nom de modèle venu de l'utilisateur ne doit jamais être réécrit.
//
// Seules les formes à majuscules sont des noms : kilo.jsonc, .kilo, opencode.json, KILO_CONFIG, `kilo import`
// et les identifiants restent tels quels.

// Paramètres {{…}} et adresses : jamais touchés.
const PROTEGES = /(\{\{[^}]*\}\}|https?:\/\/[^\s"'<>)\]]+)/

const AVANT = String.raw`(?<![A-Za-z0-9_./\\$-])`

// Un service de Kilo n'existe pas chez Kua : la marque tombe, on n'invente pas « Kua Gateway ».
const SERVICES = new RegExp(AVANT + String.raw`Kilo(?:['’]s)?[ -](?=(?:Gateway|Pass|Cloud|Remote|Go|Swarm|Auto)\b)`, "g")

const NOMS = new RegExp(
  AVANT +
    String.raw`(?:Kilo Code|Kilo|OpenCode|(?:Microsoft )?Visual Studio Code|(?:Microsoft )?VS ?Code)` +
    // Le génitif danois et norvégien, « VS Codes », laisse son « s » au nom de Kua.
    String.raw`(?:(?<=VS ?Code)(?=s(?![A-Za-z0-9_]))|(?![A-Za-z0-9_]|\.[A-Za-z0-9]|-Org))`,
  "g",
)

/** Le texte tel que Kua l'affiche. */
export function nomsKua(texte: string): string {
  // `split` sur un motif capturant range les morceaux protégés aux rangs impairs.
  return texte
    .split(PROTEGES)
    .map((morceau, rang) => (rang % 2 ? morceau : morceau.replace(SERVICES, "").replace(NOMS, "Kua")))
    .join("")
}

/**
 * La fenêtre à plusieurs agents s'appelle « Agents » chez Kua. À part de `nomsKua` : « Agent Manager » n'est pas la marque
 * d'un autre, il reste dans le code et les journaux de Kilo. Même règle d'emploi : textes de dictionnaire seulement.
 */
export function nomAgents(texte: string): string {
  return texte.replaceAll("Agent Manager", "Agents").replaceAll("AGENT MANAGER", "AGENTS")
}
