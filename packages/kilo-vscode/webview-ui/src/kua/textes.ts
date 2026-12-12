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

// Carte d'erreur : le bouton qui relance le tour sur la même demande (N5a), puis le titre et la phrase de chaque cas
// (N5b, kua/erreur.ts) et le bouton des réglages, puis la carte de la panne A, connexion perdue (N6, kua/carte-connexion.tsx). Les clés « kua.erreur. » sont propres à Kua : la carte les lit par
// texteKua, jamais par le `t` de Kilo.
const ERREUR: Record<Langue, Record<string, string>> = {
  fr: {
    "common.retry": "Réessayer",
    "kua.erreur.panne.titre": "Le modèle ne répond pas",
    "kua.erreur.panne.phrase": "Kua a réessayé plusieurs fois, sans succès. Ta demande est gardée : réessaie dans un moment.",
    "kua.erreur.cle.titre": "Le fournisseur refuse la clé",
    "kua.erreur.cle.phrase": "Vérifie la clé de ce modèle dans les réglages, puis renvoie ta demande.",
    "kua.erreur.autre.titre": "Le modèle a renvoyé une erreur",
    "kua.erreur.autre.phrase": "Kua n'a pas pu finir cette réponse. Reformule ta demande ou choisis un autre modèle.",
    "kua.erreur.reglages": "Ouvrir les réglages",
    "kua.erreur.connexion.titre": "Kua ne joint pas ses modèles",
    "kua.erreur.connexion.phrase": "Vérifie ta connexion. Ta demande est gardée.",
  },
  en: {
    "common.retry": "Retry",
    "kua.erreur.panne.titre": "The model isn't responding",
    "kua.erreur.panne.phrase": "Kua tried several times without success. Your request is kept: try again in a moment.",
    "kua.erreur.cle.titre": "The provider rejected the key",
    "kua.erreur.cle.phrase": "Check this model's key in Settings, then send your request again.",
    "kua.erreur.autre.titre": "The model returned an error",
    "kua.erreur.autre.phrase": "Kua couldn't finish this answer. Rephrase your request or pick another model.",
    "kua.erreur.reglages": "Open Settings",
    "kua.erreur.connexion.titre": "Kua can't reach its models",
    "kua.erreur.connexion.phrase": "Check your connection. Your request is kept.",
  },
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

// Clés de Kilo que Kua n'emploie plus : la carte d'accord depuis le refus en un clic (N4) (le bouton Reject de
// confirmation, l'invite et l'aide du champ de raison) ; la carte d'erreur et la ligne d'activité de Kua (N5b) (le
// repli « Détails » du texte brut, le bouton rouge d'annulation d'une nouvelle tentative) ; la ligne d'activité hors ligne,
// dite par la carte de la panne A (N6). Elles restent dans les dictionnaires de Kilo (suivre
// l'amont : aucun des vingt fichiers de langue n'est réécrit) ; les nommer ici dit à l'essai des clés sans usage de
// Kilo (tests/unit/i18n-unused-keys.test.ts) qu'elles sont gardées exprès.
export const CLES_KILO_GARDEES = [
  "ui.permission.reject",
  "ui.permission.feedbackPlaceholder",
  "ui.permission.feedbackHint",
  "error.details.show",
  "ui.sessionTurn.cancel",
  "session.status.offline",
] as const
