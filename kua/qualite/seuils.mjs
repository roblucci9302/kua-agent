// Tous les seuils, à un seul endroit : les changer change le verdict de tous les projets, pas d'un seul.

/** Au-delà, une fonction ne se lit plus d'un coup d'œil sur un écran. Les tables de données comptent pour une ligne. */
export const LIGNES_FONCTION_MAX = 60
/** Chemins à travers une fonction (complexité cyclomatique) : au-delà, les essayer tous devient illusoire. */
export const CHEMINS_MAX = 15
/** Lignes de code d'un fichier, sans les lignes vides ni les commentaires. */
export const LIGNES_FICHIER_MAX = 400
/** Jetons identiques d'affilée qui font un double : en deçà, deux bouts de code se ressemblent sans être recopiés. */
export const JETONS_DOUBLE = 50
/** Part du code en double acceptée, en pour cent : sur un petit projet, un seul bloc recopié est déjà de trop. */
export const PART_DOUBLE_MAX = 0
/** Longueur à partir de laquelle un texte rangé sous un nom de secret est pris pour un secret. */
export const LONGUEUR_SECRET = 8

/** Part des fautes plantées que les essais du projet doivent remarquer. */
export const PART_ATTRAPEE_MIN = 0.8
export const FAUTES_MAX = 40
/** En deçà (ou sous la moitié des prévues quand il y en a peu), le budget a été trop court pour juger. */
export const FAUTES_JOUEES_MIN = 10
export const DELAI_ESSAIS_MS = 20_000
export const BUDGET_MS = 180_000
export const EN_PARALLELE = 4
/** Graine du tirage des fautes : deux mesures du même projet plantent les mêmes. */
export const GRAINE = 20261228
