# Boutique de graines

`src/livraison.ts` calcule les frais de port. Montants en centimes, poids en grammes.

- Le poids est strictement positif : sinon, erreur.
- On livre en France (`FR`) et en Belgique (`BE`) : un autre pays est une erreur.
- Tarif : 490 jusqu'à 500 g compris, 790 jusqu'à 2 000 g compris, 1 290 au-delà.
- La Belgique coûte 300 de plus.
- En France seulement, le port est offert à partir de 5 000 d'achat (compris).
- L'envoi express ajoute 600, même quand le port est offert.

Les essais se jouent avec `npm test` et s'écrivent dans `tests/`, avec `node:test`.
