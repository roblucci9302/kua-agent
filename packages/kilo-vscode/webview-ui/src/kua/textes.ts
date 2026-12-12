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

// Carte d'accord (N4, maquette Page-Agent-Etats, 4e colonne) : titre et boutons.
const ACCORD: Record<Langue, Record<string, string>> = {
  fr: {
    "notification.permission.title": "Attend ton accord",
    "ui.permission.allowOnce": "Autoriser une fois",
    "ui.permission.deny": "Refuser",
  },
  en: {
    "notification.permission.title": "Waiting for your approval",
    "ui.permission.allowOnce": "Allow once",
    "ui.permission.deny": "Deny",
  },
}

// Carte d'erreur (N5a) : le bouton qui relance le tour sur la même demande.
const ERREUR: Record<Langue, Record<string, string>> = {
  fr: { "common.retry": "Réessayer" },
  en: { "common.retry": "Retry" },
}

const TEXTES: Record<Langue, Record<string, string>> = {
  fr: { "prompt.placeholder.default": INVITE.fr, "prompt.placeholder.hint": INVITE.fr, ...ACCORD.fr, ...ERREUR.fr },
  en: { "prompt.placeholder.default": INVITE.en, "prompt.placeholder.hint": INVITE.en, ...ACCORD.en, ...ERREUR.en },
}

/** Le texte de Kua pour cette clé dans cette langue, ou undefined pour garder celui de Kilo. */
export function texteKua(langue: string, cle: string): string | undefined {
  const textes = TEXTES[langue === "fr" ? "fr" : "en"]
  return Object.hasOwn(textes, cle) ? textes[cle] : undefined
}

// Clés de Kilo que la carte d'accord de Kua n'emploie plus depuis le refus en un clic (N4) : le bouton Reject de
// confirmation, l'invite et l'aide du champ de raison. Elles restent dans les dictionnaires de Kilo (suivre
// l'amont : aucun des vingt fichiers de langue n'est réécrit) ; les nommer ici dit à l'essai des clés sans usage de
// Kilo (tests/unit/i18n-unused-keys.test.ts) qu'elles sont gardées exprès.
export const CLES_KILO_GARDEES = [
  "ui.permission.reject",
  "ui.permission.feedbackPlaceholder",
  "ui.permission.feedbackHint",
] as const
