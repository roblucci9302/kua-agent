// kua_change: fichier propre à Kua (N3, « le composeur »).
// Noms des modes de l'agent chez Kua (décision 22 : tous les modes restent, seuls leurs noms passent à Kua).
// Lu par formatAgentLabel et le repli du bouton des modes (components/shared/ModeSwitcher.tsx).
// Un mode absent de la table garde le nom que Kilo lui donne.

const LIBELLES: Record<string, string> = {
  code: "Agent", // le même nom en français et en anglais (maquettes Page-Agent-Etats et Page-Composeur-Menus)
}

/** Le nom du mode chez Kua, ou undefined pour garder celui de Kilo. */
export function libelleMode(nom: string): string | undefined {
  return Object.hasOwn(LIBELLES, nom) ? LIBELLES[nom] : undefined
}
