// kua_change: fichier propre à Kua (N3, « le composeur »).
// Dictionnaire de Kua : les textes qui remplacent ceux de Kilo, lus avant eux par `t` (context/language.tsx).
// Kua parle français et anglais : le français pour la langue « fr », l'anglais pour toutes les autres.

type Langue = "fr" | "en"

// Invite du composeur (maquettes Page-Agent-Etats et Page-Composeur-Menus) : aucune touche de raccourci. Kilo
// glisse une touche suggérée dans `prompt.placeholder.hint` ({{key}}) ; le texte de Kua n'en a pas, et le
// composeur n'en dessine alors aucune (PromptInput.tsx, `keycaps`).
const INVITE: Record<Langue, string> = {
  fr: "Demande à Kua, @ pour un fichier, / pour une commande",
  en: "Ask Kua, @ for a file, / for a command",
}

const TEXTES: Record<Langue, Record<string, string>> = {
  fr: { "prompt.placeholder.default": INVITE.fr, "prompt.placeholder.hint": INVITE.fr },
  en: { "prompt.placeholder.default": INVITE.en, "prompt.placeholder.hint": INVITE.en },
}

/** Le texte de Kua pour cette clé dans cette langue, ou undefined pour garder celui de Kilo. */
export function texteKua(langue: string, cle: string): string | undefined {
  const textes = TEXTES[langue === "fr" ? "fr" : "en"]
  return Object.hasOwn(textes, cle) ? textes[cle] : undefined
}
