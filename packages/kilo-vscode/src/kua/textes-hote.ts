// kua_change: fichier propre à Kua (chantier 1.6).
// Phrases de l'extension que le filtre des noms (marque.ts) rendrait fausses : elles parlent d'un compte ou de
// crédits Kilo, que Kua n'a pas. Les textes du panneau sont dans webview-ui/src/kua/textes.ts.
// Français et anglais seulement : les autres langues gardent leur texte, filtré.

const TEXTES: Record<"fr" | "en", Record<string, string>> = {
  fr: {
    "kilocode:autocomplete.creditsExhausted.message":
      "La saisie automatique de Kua est en pause : ta clé d'API a peut-être atteint sa limite. Vérifie-la pour reprendre.",
    "kilocode:autocomplete.authError.message":
      "La saisie automatique de Kua est en pause : ta clé d'API est invalide ou absente. Vérifie la clé de ton fournisseur dans les réglages.",
  },
  en: {
    "kilocode:autocomplete.creditsExhausted.message":
      "Kua Autocomplete is paused: your API key may have reached its limit. Check it to resume.",
    "kilocode:autocomplete.authError.message":
      "Kua Autocomplete is paused: your API key is invalid or missing. Check your provider's API key in Settings.",
  },
}

/** La phrase de Kua pour cette clé, ou undefined pour garder celle de Kilo. */
export function texteHoteKua(langue: string, cle: string): string | undefined {
  if (langue !== "fr" && langue !== "en") return undefined
  return Object.hasOwn(TEXTES[langue], cle) ? TEXTES[langue][cle] : undefined
}
