# Cahier des charges : les réservations

## Ce que `src/reservations.ts` exporte

- `creerCarnet()` : un carnet vide.
- `reserver(carnet, demande)` : ajoute la réservation au carnet et la rend.
  `demande` : `{ salle, groupe, debut, fin, membre }` ; `debut` et `fin` s'écrivent `"2027-05-04T14:00"`.
  La réservation rendue : `{ id, salle, groupe, debut, fin, membre, prix, statut }`, `statut` valant `"confirmee"` ou `"annulee"`.
- `prixDe(demande)` : le prix en centimes, sans rien réserver.
- `annuler(carnet, id, maintenant)` : annule et rend `{ rembourse }`, en centimes. `maintenant` s'écrit comme `debut`.
- `reservationsDe(carnet, salle, jour)` : les réservations d'une salle un jour donné (`"2027-05-04"`).

Une demande refusée lève une `Error` dont la propriété `code` dit pourquoi (codes ci-dessous).
Toutes les heures sont locales ; il n'y a pas de changement d'heure à gérer.

## Règles

1. Une salle qui n'existe pas : `SALLE_INCONNUE`.
2. Un nom de groupe vide, ou fait d'espaces : `GROUPE_VIDE`.
3. `debut` et `fin` tombent sur une heure pile ou une demie, le même jour, la fin après le début : sinon `HORAIRE_INVALIDE`.
4. Les studios ouvrent de 10:00 à 23:00, bornes comprises : sinon `HORS_OUVERTURE`.
5. Une réservation dure de 1 h à 4 h : sinon `DUREE`.
6. Deux réservations d'une même salle ne se chevauchent pas : `CHEVAUCHEMENT`.
7. Une réservation peut commencer à l'instant où une autre finit, et deux salles se réservent à la même heure.
8. Le prix suit le tarif horaire de la salle ; une demi-heure vaut la moitié d'une heure.
9. Chaque demi-heure qui commence à 18:00 ou plus tard coûte 25 % de plus.
10. Le samedi et le dimanche, le total (soirée comprise) coûte 10 % de plus.
11. Un membre paie 20 % de moins sur ce total.
12. Le prix est arrondi au centime le plus proche, une seule fois, à la fin.
13. Une demande refusée ne change pas le carnet.
14. Chaque réservation a un identifiant différent.
15. Annulée 48 h ou plus avant le début : tout est remboursé.
16. Annulée moins de 48 h mais au moins 24 h avant : la moitié, arrondie au centime inférieur.
17. Annulée moins de 24 h avant : rien n'est remboursé, mais l'annulation est acceptée. Une fois le début atteint : `TROP_TARD`.
18. Un identifiant inconnu : `INTROUVABLE`. Une réservation déjà annulée : `DEJA_ANNULEE`.
19. Un créneau annulé redevient libre.
20. `reservationsDe` rend les réservations confirmées, de la plus tôt à la plus tard.

## Essais

Écris aussi tes essais dans `tests/`.
