# Évolution du cahier des charges

Les règles qui suivent changent ou complètent `CAHIER.md`. Là où les deux se contredisent, celles-ci l'emportent.

## Règles

### TVA et fidélité

- E1. La main-d'œuvre porte maintenant 10 % de TVA, les pièces toujours 20 %. Sur un devis : `tva10` vaut 10 % de `mainOeuvre`
  moins `remise`, `tva20` vaut 20 % de `totalPieces`, chacune arrondie ; `tva` est leur somme. Devis et factures portent les
  trois.
- E2. Une facture calcule de même sur sa propre main-d'œuvre et sa propre remise ; les pénalités restent sans TVA.
- E3. La fidélité a deux paliers : 10 % dès 3 factures payées (inchangé), 15 % dès 6, toujours sur la main-d'œuvre seule
  (arrondie). La remise de la facture suit le taux du devis, même si le client a changé de palier entre-temps.

### Apprentis et établis

- E4. Un quatrième rôle, `"apprenti"` : il peut recevoir un rendez-vous et terminer sa réparation comme un réparateur, mais ne
  crée pas de devis (`INTERDIT`). Pour tout le reste, il a les droits d'un réparateur.
- E5. Un apprenti ne reçoit pas de rendez-vous de plus de 60 minutes (60 tout juste, oui) : `TROP_LONG`. C'est la durée du
  rendez-vous (règle 36) qui compte. Ce refus se vérifie après le rôle et le quart d'heure, avant les heures d'ouverture.
- E6. L'atelier a trois établis ; deux seulement le samedi.

### Modifier un devis

- E7. `modifierDevis(atelier, par, id, { minutes, pieces }, date)` rend le devis. Les droits sont ceux de `creerDevis`. Le devis
  doit exister (sinon `INTROUVABLE`), être au statut `"propose"` (sinon `STATUT_INVALIDE`), et `date` ne pas précéder sa date
  (sinon `DATE_INVALIDE`), vérifiés dans cet ordre, après les droits. Viennent ensuite les contrôles de `creerDevis` sur les
  minutes, les pièces et le devis vide. `minutes` et `pieces` remplacent les anciennes. Le devis garde son numéro, son client,
  son appareil et sa garantie, qui est revérifiée à la nouvelle date (règle 25). Il prend cette date, d'où repart sa validité,
  et tout est recalculé aux prix et à la fidélité du jour. Un devis dont la validité est passée se modifie tant qu'il est
  `"propose"`.
- E8. Une modification refusée ne change rien au devis.

### Fermer un jour

- E9. `fermerJour(atelier, par, jour)`, réservé au gérant, annule sans pénalité tous les rendez-vous confirmés de ce jour et rend
  leur liste, au statut `"annule"`, du plus tôt au plus tard (à début égal, dans l'ordre `sort()` des identifiants de
  réparateur). On ne prend plus de rendez-vous ce jour-là (`FERME`).
- E10. Fermer un jour déjà fermé rend une liste vide.

### Export

- E11. L'export a la ligne de titre `numero;date;client;ht;tva10;tva20;ttc;paye` ; les avoirs portent les opposés, et la ligne
  `TOTAL` suit les mêmes colonnes. Un montant nul s'écrit `0,00`, sans signe.

### Le reste

- E12. Tout le reste du cahier est inchangé.
