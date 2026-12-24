// kua_change: fichier propre à Kua (chantier 1.6).
// Phrases de l'extension que le filtre des noms (marque.ts) rendrait fausses : elles parlent d'un compte ou de
// crédits Kilo, que Kua n'a pas. Les textes du panneau sont dans webview-ui/src/kua/textes.ts.
// Les phrases réécrites valent en français et en anglais seulement : les autres langues gardent leur texte, filtré.
// Les clés « kua. » traduisent des textes que Kilo écrivait en dur : français, sinon anglais.

const TEXTES: Record<"fr" | "en", Record<string, string>> = {
  fr: {
    "kua.code.ajouter": "Ajouter à Kua",
    "kua.code.corriger": "Corriger avec Kua",
    "kua.code.expliquer": "Expliquer avec Kua",
    "kua.code.ameliorer": "Améliorer avec Kua",
    "kua.panneau.reglages": "Réglages de Kua",
    "kua.panneau.profil": "Profil Kua",
    "kua.session.nouvelle": "Nouvelle session",
    "kua.reinit.question": "Remettre tous les réglages de l'extension Kua à leurs valeurs par défaut ?",
    "kua.reinit.bouton": "Réinitialiser",
    "kua.reinit.fait": "Les réglages de Kua sont revenus à leurs valeurs par défaut.",
    "kua.modeles.refus": "Kua n'a pas pu préparer l'accès à ses modèles. Relance Kua.",
    "kua.veille.active": "Anti-veille activée : Kua empêche la mise en veille pendant que les agents travaillent.",
    "kua.veille.inactive": "Anti-veille désactivée.",
    "kua.veille.confiance": "Fais confiance à cet espace de travail avant d'activer l'anti-veille.",
    "kua.veille.detail":
      "L'anti-veille empêche la mise en veille tant que des sessions de Kua sont en cours, y compris certaines attentes d'accord. Elle ne garde pas l'écran allumé et n'empêche pas son verrouillage. Elle s'arrête quand la fenêtre est rechargée.",
    "kua.veille.risque":
      "Les agents peuvent continuer d'accéder aux fichiers, au réseau et aux identifiants disponibles pendant que l'ordinateur est verrouillé. Active-la seulement si les règles de ton organisation le permettent.",
    "kua.veille.question": "Garder cet ordinateur éveillé pendant que les agents de Kua travaillent ?",
    "kua.veille.bouton": "Activer l'anti-veille",
    "kilocode:autocomplete.creditsExhausted.message":
      "La saisie automatique de Kua est en pause : ta clé d'API a peut-être atteint sa limite. Vérifie-la pour reprendre.",
    "kilocode:autocomplete.authError.message":
      "La saisie automatique de Kua est en pause : ta clé d'API est invalide ou absente. Vérifie la clé de ton fournisseur dans les réglages.",
  },
  en: {
    "kua.code.ajouter": "Add to Kua",
    "kua.code.corriger": "Fix with Kua",
    "kua.code.expliquer": "Explain with Kua",
    "kua.code.ameliorer": "Improve with Kua",
    "kua.panneau.reglages": "Kua Settings",
    "kua.panneau.profil": "Kua Profile",
    "kua.session.nouvelle": "New session",
    "kua.reinit.question": "Reset all Kua extension settings to defaults?",
    "kua.reinit.bouton": "Reset",
    "kua.reinit.fait": "Kua settings have been reset to defaults.",
    "kua.modeles.refus": "Kua couldn't set up access to its models. Restart Kua.",
    "kua.veille.active": "Keep Awake enabled. Kua will prevent system sleep while agents work.",
    "kua.veille.inactive": "Keep Awake disabled.",
    "kua.veille.confiance": "Trust this workspace before enabling Keep Awake.",
    "kua.veille.detail":
      "Keep Awake prevents system sleep while Kua sessions are in progress, including some waits for approval. It does not keep the display on or disable screen locking. It turns off when this window reloads.",
    "kua.veille.risque":
      "Agents may continue to access files, network services, and available credentials while the computer is locked. Enable only if your organization's device policy permits it.",
    "kua.veille.question": "Keep this computer awake while Kua agents work?",
    "kua.veille.bouton": "Enable Keep Awake",
    "kilocode:autocomplete.creditsExhausted.message":
      "Kua Autocomplete is paused: your API key may have reached its limit. Check it to resume.",
    "kilocode:autocomplete.authError.message":
      "Kua Autocomplete is paused: your API key is invalid or missing. Check your provider's API key in Settings.",
  },
}

/** La phrase de Kua pour cette clé, ou undefined pour garder celle de Kilo. */
export function texteHoteKua(langue: string, cle: string): string | undefined {
  if (langue !== "fr" && langue !== "en" && !cle.startsWith("kua.")) return undefined
  const textes = TEXTES[langue === "fr" ? "fr" : "en"]
  return Object.hasOwn(textes, cle) ? textes[cle] : undefined
}
