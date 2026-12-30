// kua_change: module propre à Kua (M4b-3, « les restes de Kilo »).
// L'unique interrupteur de l'autocomplétion, lu par l'extension, par la vue et par kua/filtrer-manifeste.ts. Aucune
// dépendance : la vue l'importe aussi.
//
// Coupée parce qu'elle n'a plus aucun service : Kua n'a ni passerelle de Kilo ni clé de fournisseur, et un élément de la
// barre d'état, des réglages et des raccourcis qui ne font rien trompent. Les fichiers de Kilo restent en place.
// Le texte grisé de l'éditeur a de nouveau un service, le nôtre (completion.ts), que seul le banc d'écran allume : cette
// constante n'y change rien.
//
// Pour la rebrancher : faire répondre à notre serveur les demandes de complétion (services/autocomplete/fim.ts et
// chat-autocomplete/), choisir le modèle côté serveur (pas de choix de fournisseur à l'écran : la ligne « modèle
// d'autocomplétion » de ModelsTab et le réglage `provider` sont à revoir), rappeler
// `registerAutocompleteProvider` dans src/extension.ts, puis passer cette constante à `true`. Elle remet seule la saisie
// assistée du composeur, l'onglet des Réglages et les entrées du manifeste ; les essais « kua restes de kilo » qui disent
// le contraire sont alors à réécrire.
export const AUTOCOMPLETION: boolean = false

/** Le préfixe des commandes et des réglages de l'autocomplétion dans le manifeste de l'extension. */
export const PREFIXE_AUTOCOMPLETION = "kilo-code.new.autocomplete."
