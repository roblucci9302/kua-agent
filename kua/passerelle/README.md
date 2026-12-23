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

Une erreur que le fournisseur écrit dans un flux déjà commencé est remplacée par la nôtre, avec le même code ;
son texte ne ressort jamais. Tout autre événement passe à l'octet près dès qu'il est complet. Le SDK de Google
ne transmet pas le code : une conversation trop longue annoncée ainsi s'y affiche comme une erreur simple.

## Dépense

Avant l'appel, un coût haut est réservé : l'entrée estimée, un forfait par image, la sortie à sa borne. Dans
l'estimation, chaque chiffre, espace, symbole et octet hors ASCII compte pour un jeton, chaque mot pour la moitié de
ses lettres, arrondie au-dessus (environ 0,7 jeton par octet de code ou de français). À la fin, le coût réel le remplace. Si l'usage final manque (coupure, départ du client), le montant
réservé reste compté. Un modèle sans prix est refusé ; ajouter un modèle, c'est ajouter sa ligne sourcée à
`prix.json`.

Limites connues : le magasin en mémoire oublie tout à l'arrêt, plafonds du jour compris. L'estimation est haute
pour du code et du texte, sans être une garantie : une longue suite de lettres au hasard (base64, clé) ou ce que le
fournisseur ajoute lui-même à la demande peut coûter plus que la réservation. Le coût réel, lui, est toujours compté.
