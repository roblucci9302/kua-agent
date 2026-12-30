// kua_change: fichier propre à Kua. Ce qui peut être posé dans un terminal, jugé juste avant la pose sans croire le moteur ; même
// règle que `raisonDuRefus` (packages/opencode/src/kua/commande-terminal.ts). Pur.

/** Au-delà, une commande ne se relit plus d'un coup d'œil. */
export const SIGNES_MAX = 1_000

/** Une seule ligne de signes visibles. Refusés : contrôles (tabulation comprise), invisibles, espaces autres que U+0020. */
const LIGNE_VISIBLE = /^(?: |[^\p{C}\p{Z}\p{Default_Ignorable_Code_Point}\u2800])+$/u

export const commandeSure = (texte: string): boolean =>
  texte.length <= SIGNES_MAX && texte.trim() !== "" && LIGNE_VISIBLE.test(texte)
