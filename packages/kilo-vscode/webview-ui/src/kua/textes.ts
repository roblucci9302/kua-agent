// kua_change: fichier propre à Kua (N3, « le composeur »).
// Dictionnaire de Kua : les textes qui remplacent ceux de Kilo, lus avant eux par `t` (context/language.tsx).
// Kua parle français et anglais : le français pour la langue « fr », l'anglais pour toutes les autres.

type Langue = "fr" | "en"

const TEXTES: Record<Langue, Record<string, string>> = { fr: {}, en: {} }

/** Le texte de Kua pour cette clé dans cette langue, ou undefined pour garder celui de Kilo. */
export function texteKua(langue: string, cle: string): string | undefined {
  const textes = TEXTES[langue === "fr" ? "fr" : "en"]
  return Object.hasOwn(textes, cle) ? textes[cle] : undefined
}
