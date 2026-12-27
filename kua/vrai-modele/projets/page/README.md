# Location de kayaks

Une page, en français, qui calcule le prix d'une location. Aucune dépendance, aucune adresse extérieure.

## Fichiers, à la racine du projet

- `index.html` : la page, qui charge `style.css` et `app.js` (en module).
- `style.css` : la mise en forme.
- `prix.js` : le calcul, sans rien de la page.
- `app.js` : relie la page au calcul ; le prix se met à jour dès qu'un choix change.

## `prix.js` exporte

- `prixLocation({ type, heures, gilet })` : le prix en centimes.
- `euros(centimes)` : par exemple `"43,20 €"`.

## Règles

- Kayak `simple` : 12 € de l'heure ; `double` : 18 € de l'heure.
- `heures` est un nombre entier de 1 à 8 : sinon, `prixLocation` lève une erreur. Un autre type de kayak aussi.
- À partir de 4 heures, 10 % de moins sur la location.
- Le gilet ajoute 3 €, une fois, sans réduction.

## La page

Ces identifiants sont imposés, et chaque champ a son étiquette (`<label for="…">`) :

- `type` : une liste (`select`) aux valeurs `simple` et `double` ;
- `heures` : un champ nombre, de 1 à 8 ;
- `gilet` : une case à cocher ;
- `total` : là où s'affiche le prix ;
- `erreur` : là où s'affiche ce qui ne va pas.
