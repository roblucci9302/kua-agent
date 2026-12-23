# Passerelle de modèles

Petit serveur entre l'agent de Kua et cinq fournisseurs (Anthropic, OpenAI, Google, DeepSeek, Qwen). L'agent
n'a qu'un jeton de Kua ; la clé de chaque fournisseur reste ici. La passerelle relaie la réponse au fil de
l'eau, compte la dépense et refuse avant d'appeler quand un plafond serait dépassé.

Sans dépendance : TypeScript que Node 22.18 ou plus exécute tel quel. Le cœur (`passerelle.ts`) ne connaît
que l'API `fetch` standard et l'interface `Magasin` ; il est fait pour tourner aussi chez un hébergeur.

| Fichier | Rôle |
|---|---|
| `passerelle.ts` | Le chemin d'une demande, du jeton au règlement |
| `acces.ts`, `fournisseurs.ts` | Jeton, en-têtes, chemins permis |
| `demande.ts`, `demande/` | Corps reconstruit par liste permise, un fichier par format |
| `prix.json`, `prix.ts` | Modèles proposés, prix relevés, calcul en nanodollars |
| `magasin.ts` | Comptes, réservations, dépense (en mémoire) |
| `jetons.ts` | Estimation haute de l'entrée |
| `relais.ts`, `sse.ts`, `usage.ts` | Flux relayé événement par événement, et l'usage lu au passage |
| `erreurs.ts`, `erreurs-flux.ts` | Refus et erreurs de flux, dans la forme lue par chaque SDK |
| `config.ts`, `serveur.ts`, `lancer.ts` | Lancement local |

## Lancer

`node kua/passerelle/lancer.ts` écoute sur 127.0.0.1 et écrit une ligne JSON par demande. Il refuse de démarrer
si une variable est fautive.

| Variable | Valeur |
|---|---|
| `KUA_PASSERELLE_PORT` | Port ; `0` en choisit un libre |
| `KUA_PASSERELLE_JETONS` | `[{"empreinte": "<SHA-256 du jeton, en hexadécimal>", "compte": "<nom>"}]` |
| `KUA_CLE_<FOURNISSEUR>` | Clé du fournisseur (`ANTHROPIC`, `OPENAI`, `GOOGLE`, `DEEPSEEK`, `QWEN`) ; sans elle, 424 |
| `KUA_AMONT_<FOURNISSEUR>` | Autre adresse : `https`, ou `http` vers cette machine |
| `KUA_PLAFOND_JOUR_DOLLARS`, `KUA_PLAFOND_COMPTE_DOLLARS` | 3,5 et 1 par défaut, par jour UTC |

Adresse de base à donner au SDK : `http://127.0.0.1:<port>/v1/<fournisseur>`, avec le jeton comme clé.
`GET /v1/modeles` (jeton en `Authorization: Bearer`) rend les modèles proposés.

## Refus

L'en-tête `x-kua-erreur` porte le code.

| Statut | Code | Sens |
|---|---|---|
| 401 | `kua_session` | Jeton absent, inconnu ou révoqué |
| 400 | `kua_demande`, `kua_route` | Demande, chemin ou modèle non permis |
| 402 | `kua_plafond` | Plafond du compte ou plafond global atteint |
| 413 | `kua_contexte` | Demande ou conversation trop longue, pour le modèle ou pour le plafond à elle seule |
| 424 | `kua_fournisseur` | Clé absente ou refusée, solde vide : réessayer ne sert à rien |
| 408, 429, 5xx | `kua_passager` | Panne passagère : l'agent réessaie |

## Flux

Chaque événement part à l'octet près dès qu'il est complet. Sont remplacés par notre erreur, dans la forme du
fournisseur et avec les codes ci-dessus :

- une erreur du fournisseur, classée passagère, définitive ou contexte trop long ;
- un événement illisible (ni objet JSON, ni `[DONE]`, ni commentaire ou champ SSE seul), ou tronqué à la fermeture :
  erreur définitive.

La suite du flux continue de passer, examinée de la même façon : elle peut porter l'usage final, donc le coût réel.

Ce que ce filtre ne fait pas :

- un événement de plus de 16 Mio passe au fil de l'eau, sans être gardé ni examiné ; s'il porte une erreur ou l'usage,
  ni l'un ni l'autre n'est vu ;
- les commentaires et les champs `event`, `id` et `retry` passent tels quels ;
- une réponse 200 sans flux (JSON) n'est pas filtrée ; l'agent demande toujours un flux ;
- le SDK de Google ne transmet pas le code : un contexte trop long annoncé en cours de flux s'y affiche comme une
  erreur simple.

## Dépense

Avant l'appel, un coût haut est réservé : l'entrée estimée, un forfait par image, la sortie à sa borne.

- **Le montant** suit une estimation : chaque chiffre, espace, symbole et octet hors ASCII compte pour un jeton,
  chaque mot pour la moitié de ses lettres, arrondie au-dessus (environ 0,7 jeton par octet de code ou de français).
- **Le palier de prix** suit un majorant : un jeton par octet de texte, les images au forfait, et 2 000 jetons pour ce
  que le fournisseur ajoute. Un modèle plus cher au-delà d'un seuil est donc réservé au prix fort un peu avant ce
  seuil ; le coût réel, lui, suit le palier facturé.

À la fin, le coût réel remplace la réservation. Si l'usage final manque (coupure, départ du client), le montant réservé
reste compté. Un modèle sans prix est refusé ; ajouter un modèle, c'est ajouter sa ligne sourcée à `prix.json`.

Limites connues :

- le magasin en mémoire oublie tout à l'arrêt, plafonds du jour compris ;
- le plafond peut être dépassé par les demandes déjà acceptées. Un texte fait de lettres au hasard peut coûter plus que
  son estimation : l'entrée réelle vaut alors au plus le double de l'entrée réservée, plus ce que le fournisseur ajoute.
  Ce dépassement est compté et ferme le plafond aux demandes suivantes.
