# Cahier des charges : l'atelier de réparation

## Ce que `src/atelier.ts` exporte

- `creerAtelier()` : un atelier vide.
- `ajouterPersonne(atelier, { id, role })`
- `ajouterClient(atelier, par, { id, nom })`
- `ajouterPiece(atelier, par, { reference, prix, quantite, seuil })`
- `changerPrix(atelier, par, reference, prix)`
- `recevoir(atelier, par, reference, quantite)`
- `stockDe(atelier, reference)` rend `{ physique, reserve, disponible }`
- `aCommander(atelier)` rend une liste de références
- `creerDevis(atelier, par, { client, appareil, date, minutes, pieces, garantie })` rend un devis ; `pieces` est une liste de
  `{ reference, quantite }` ; `garantie`, facultative, est un numéro de facture
- `devisDe(atelier, id)`
- `accepterDevis(atelier, par, id, date)` et `refuserDevis(atelier, par, id, date)` rendent le devis
- `prendreRendezVous(atelier, par, { devis, reparateur, debut })` rend un rendez-vous
- `annulerRendezVous(atelier, par, id, maintenant)` rend le rendez-vous
- `rendezVousDe(atelier, reparateur, jour)` rend une liste de rendez-vous
- `terminerReparation(atelier, par, devis, { date, minutes })` rend le devis
- `facturer(atelier, par, devis, date)` rend une facture
- `factureDe(atelier, numero)`
- `payer(atelier, par, numero, montant, date)` rend la facture
- `faireAvoir(atelier, par, numero, date)` rend un avoir
- `exporterMois(atelier, par, mois)` rend un texte ; `mois` s'écrit `"2027-05"`

`par` est l'identifiant de la personne qui agit.

## Les formes

- Devis : `{ id, client, appareil, date, minutes, pieces, garantie, mainOeuvre, totalPieces, remise, ht, tva, ttc, penalites,
  statut }` ; `pieces` : `{ reference, quantite }` ; `statut` : `"propose"`, `"accepte"`, `"refuse"`, `"termine"` ou `"facture"`.
- Rendez-vous : `{ id, devis, reparateur, debut, fin, statut }` ; `statut` : `"confirme"`, `"annule"` ou `"termine"`.
- Facture : `{ numero, devis, client, date, mainOeuvre, totalPieces, remise, penalites, ht, tva, ttc, paye, reste, statut }` ;
  `statut` : `"emise"`, `"payee"` ou `"annulee"`.
- Avoir : `{ numero, facture, date, ttc, rembourse }`.

Les montants sont des entiers, en centimes. « Arrondi » veut dire au centime le plus proche, le demi vers le haut. Un jour
s'écrit `"2027-05-04"`, un instant `"2027-05-04T14:00"` ; tout est en heure locale, sans changement d'heure. Une demande
refusée lève une `Error` dont la propriété `code` dit pourquoi.

## Règles

### Personnes et droits

1. Les rôles sont `"gerant"`, `"reparateur"` et `"accueil"` ; un autre : `ROLE_INCONNU`. Un identifiant de personne déjà pris :
   `DEJA_EXISTANT`.
2. Un `par` qui ne désigne personne : `PERSONNE_INCONNUE`.
3. Les droits se vérifient avant tout le reste : une personne inconnue ou non autorisée reçoit ce refus-là, même si sa demande
   est fausse par ailleurs.
4. `ajouterPiece`, `changerPrix`, `recevoir`, `faireAvoir` et `exporterMois` sont réservés au gérant : sinon `INTERDIT`.
5. `ajouterClient`, `creerDevis`, `accepterDevis`, `refuserDevis`, `prendreRendezVous`, `annulerRendezVous`, `facturer` et
   `payer` sont permis à l'accueil et au gérant ; un réparateur reçoit `INTERDIT`.
6. Par exception à la règle 5, un réparateur peut créer un devis (après un diagnostic). Il ne peut toujours ni l'accepter ni le
   refuser.
7. Une demande refusée ne change rien : ni stock, ni statut, ni numérotation.

### Clients et pièces

8. Deux clients n'ont pas le même identifiant, deux pièces n'ont pas la même référence : `DEJA_EXISTANT`. Un nom de client vide,
   ou fait d'espaces : `NOM_VIDE`.
9. Le prix d'une pièce est un entier d'au moins 1 (à l'ajout comme au changement), la quantité et le seuil des entiers d'au
   moins 0 : sinon `VALEUR_INVALIDE`.
10. `recevoir` ajoute au stock physique un entier d'au moins 1 : sinon `VALEUR_INVALIDE`.
11. `disponible` vaut `physique` moins `reserve`. Une référence inconnue (`stockDe`, `recevoir`, `changerPrix`) :
    `PIECE_INCONNUE`.
12. `aCommander` rend les références dont le disponible est inférieur ou égal au seuil, dans l'ordre de `sort()`.

### Devis

13. Un client inconnu : `CLIENT_INCONNU`. Un appareil vide, ou fait d'espaces : `APPAREIL_VIDE`.
14. `minutes` est un entier d'au moins 0, chaque quantité un entier d'au moins 1 : sinon `VALEUR_INVALIDE`. Une référence
    inconnue : `PIECE_INCONNUE`.
15. Un devis à 0 minute et sans pièce : `DEVIS_VIDE`.
16. Les devis sont numérotés `"D-1"`, `"D-2"`, etc. dans l'ordre de leur création ; une création refusée ne prend aucun numéro.
17. Une référence citée deux fois ne fait qu'une ligne : les quantités s'ajoutent.
18. Créer un devis ne réserve rien, et reste possible quand le stock ne suffit pas.
19. La main-d'œuvre coûte 6000 centimes l'heure et se compte par tranches de 15 minutes ; toute tranche commencée est due.
20. Dès que `minutes` dépasse 0, au moins deux tranches sont dues.
21. `totalPieces` additionne quantité fois prix, au prix du jour de la création : un changement de prix ne touche pas les devis
    déjà faits.
22. Un client qui a, à la création du devis, au moins 3 factures au statut `"payee"` a une remise de 10 % sur la main-d'œuvre
    seule (arrondie). Sinon `remise` vaut 0.
23. `ht` vaut `mainOeuvre` plus `totalPieces` moins `remise`.
24. `tva` vaut 20 % de `ht`, arrondie ; `ttc` vaut `ht` plus `tva`.

### Garantie

25. `garantie` désigne une facture qui existe, au statut `"payee"`, du même client, pour le même appareil (le même texte), et
    datée de 90 jours au plus avant la date du devis : sinon `GARANTIE_REFUSEE`.
26. Sous garantie, `mainOeuvre` vaut 0, et donc `remise` aussi.
27. Sous garantie, une pièce dont la référence figurait sur la facture d'origine est offerte, dans la limite de la quantité qui y
    figurait ; le surplus est facturé.

### Accepter ou refuser

28. Un devis inconnu : `INTROUVABLE`. Seul un devis `"propose"` s'accepte ou se refuse : sinon `STATUT_INVALIDE`.
29. Accepter ou refuser à une date antérieure à celle du devis : `DATE_INVALIDE`.
30. Un devis est valable 30 jours : accepté le trentième jour après sa date, oui ; plus tard, `DEVIS_EXPIRE`.
31. Par exception à la règle 30, un devis sous garantie n'est valable que 7 jours.
32. Refuser un devis reste possible après son expiration.
33. Accepter réserve toutes les pièces du devis ; si le disponible d'une seule ne suffit pas : `STOCK_INSUFFISANT`, et rien
    n'est réservé.
34. Par exception à la règle 5, un devis dont le `ttc` dépasse 30000 ne s'accepte que par le gérant (`INTERDIT` pour
    l'accueil) ; l'accueil peut toujours le refuser.

### Rendez-vous

35. On ne prend rendez-vous que pour un devis `"accepte"` (sinon `STATUT_INVALIDE`), avec une personne dont le rôle est
    `"reparateur"` (sinon `PAS_REPARATEUR`).
36. Le rendez-vous dure les tranches des règles 19 et 20 appliquées aux minutes du devis (même sous garantie) ; un devis à
    0 minute prend 30 minutes. Son identifiant est à votre choix, différent pour chacun.
37. `debut` tombe sur un quart d'heure (:00, :15, :30 ou :45) : sinon `HORAIRE_INVALIDE`.
38. L'atelier est ouvert du mardi au samedi, de 09:00 à 12:00 et de 14:00 à 18:00 ; le rendez-vous tient tout entier dans une de
    ces deux plages, bornes comprises : sinon `FERME`.
39. Par exception à la règle 38, le samedi n'a que la plage du matin.
40. Un réparateur n'a pas deux rendez-vous confirmés qui se chevauchent : `CRENEAU_PRIS`. L'un peut commencer quand l'autre
    finit.
41. L'atelier n'a que deux établis : à aucun instant plus de deux rendez-vous confirmés en même temps : `PAS_D_ETABLI`.
42. Un devis n'a qu'un rendez-vous confirmé à la fois : `DEJA_PLANIFIE`. Après une annulation, on peut en reprendre un.
43. On annule un rendez-vous confirmé (sinon `STATUT_INVALIDE` ; inconnu : `INTROUVABLE`), avant son début (à partir de
    l'instant du début : `TROP_TARD`). Son créneau et son établi redeviennent libres.
44. Une annulation à moins de 24 heures du début ajoute 1500 à `penalites` du devis ; à 24 heures tout juste, rien. Les
    pénalités s'additionnent.
45. Par exception à la règle 44, une annulation faite par le gérant ne coûte jamais de pénalité.
46. `rendezVousDe` rend les rendez-vous confirmés de ce réparateur ce jour-là, du plus tôt au plus tard.

### Réparation

47. `terminerReparation` demande un rendez-vous confirmé pour ce devis (sinon `PAS_PLANIFIE`). Seuls le réparateur de ce
    rendez-vous et le gérant le peuvent (sinon `INTERDIT`). `date` est le jour du rendez-vous ou un jour d'après (sinon
    `DATE_INVALIDE`) ; `minutes`, le temps réellement passé, un entier d'au moins 0.
48. Terminer passe le devis à `"termine"`, le rendez-vous à `"termine"`, et sort les pièces réservées du stock (`physique` et
    `reserve` baissent).

### Factures et paiements

49. On ne facture qu'un devis `"termine"` (sinon `STATUT_INVALIDE`), qui devient `"facture"`. Le numéro est `"F-2027-001"` :
    l'année de la date de facture, puis un compteur à trois chiffres qui repart à 001 chaque année, sans trou.
50. La date d'une facture n'est ni avant le jour où la réparation a été terminée, ni avant la date de la dernière facture
    émise : sinon `DATE_INVALIDE`.
51. La main-d'œuvre facturée suit le temps réel (règles 19 et 20 ; 0 minute, 0 centime) sans jamais dépasser celle du devis.
    Les pièces sont celles du devis, au même prix.
52. Si le devis portait une remise, celle de la facture est de 10 % de la main-d'œuvre facturée (arrondie) ; sinon 0.
53. La facture reprend les `penalites` du devis ; son `ht` vaut `mainOeuvre` plus `totalPieces` moins `remise` plus `penalites`.
54. Par exception à la règle 24, les pénalités ne portent pas de TVA : la `tva` d'une facture vaut 20 % de `ht` moins
    `penalites`, arrondie ; `ttc` vaut `ht` plus `tva`.
55. `payer` reçoit un entier d'au moins 1 (sinon `VALEUR_INVALIDE`) et au plus égal à `reste` (sinon `TROP_PAYE`). On peut
    payer en plusieurs fois ; `reste` à 0, la facture est `"payee"`. Numéro inconnu : `INTROUVABLE`. Facture annulée :
    `STATUT_INVALIDE`.

### Avoirs

56. `faireAvoir` annule toute la facture : elle passe à `"annulee"`, son `reste` à 0, son `paye` ne change pas. L'avoir porte
    le numéro `"A-2027-001"` (même règle que les factures, compteur à part), `ttc` égal à l'opposé de celui de la facture, et
    `rembourse` égal à ce qui avait été payé. Facture déjà annulée : `STATUT_INVALIDE` ; numéro inconnu : `INTROUVABLE` ; date
    avant celle de la facture : `DATE_INVALIDE`. Les pièces ne reviennent pas en stock. Une facture annulée ne compte plus ni
    pour la fidélité ni pour la garantie.
57. Un avoir se fait 60 jours au plus après la date de la facture : plus tard, `DELAI_DEPASSE`.

### Export

58. `exporterMois` rend la ligne `numero;date;client;ht;tva;ttc;paye`, puis une ligne par facture (annulées comprises) et par
    avoir datés du mois, triées par date puis par numéro (comparaison de textes). `client` est le nom du client. Les montants
    s'écrivent en euros avec une virgule et deux décimales (`-72,00`). Pour un avoir, `ht`, `tva` et `ttc` sont les opposés de
    ceux de la facture, et `paye` l'opposé de `rembourse`. Chaque ligne finit par un saut de ligne.
59. La dernière ligne est `TOTAL;;;ht;tva;ttc;paye`, les sommes des lignes ; un mois vide a ses totaux à `0,00`.
60. Un nom de client qui contient `;` ou `"` est écrit entre guillemets, ses guillemets doublés.
