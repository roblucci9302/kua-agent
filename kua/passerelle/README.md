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

- une erreur du fournisseur, classée passagère, définitive ou contexte trop long : l'événement d'erreur documenté, ou à la
  racine un `error` non nul, ou un `message` avec un `code` ou un `status`, quel que soit le `type` ;
- un objet qui n'a pas la forme d'une réponse (chez Google : ni `candidates`, ni `usageMetadata`, ni `promptFeedback`) :
  erreur définitive ;
- un événement illisible (ni objet JSON, ni `[DONE]`, ni commentaire ou champ SSE seul), ou tronqué à la fermeture :
  erreur définitive.

La suite du flux continue de passer, examinée de la même façon : elle peut porter l'usage final, donc le coût réel.

Ce que ce filtre ne fait pas :

- un événement de plus de 16 Mio passe au fil de l'eau, sans être gardé ni examiné ; s'il porte une erreur ou l'usage,
  ni l'un ni l'autre n'est vu ;
- les commentaires et les champs `event`, `id` et `retry` passent tels quels ;
- une réponse 200 sans flux (JSON) est comptée, jamais jugée ni remplacée ; l'agent demande toujours un flux ;
- le SDK de Google ne transmet pas le code : un contexte trop long annoncé en cours de flux s'y affiche comme une
  erreur simple.

## Dépense

Avant l'appel, le plus que la demande puisse coûter est réservé, d'un seul geste, sur le compte et sur l'ensemble. À la fin,
le coût réel remplace la réservation. Si l'usage final manque (coupure, départ du client), le montant réservé reste compté.
Un modèle sans prix est refusé ; ajouter un modèle, c'est ajouter sa ligne sourcée à `prix.json`.

Une seule grandeur d'entrée fait le montant et le palier de prix :

| Compté | Jetons | Pourquoi c'est un maximum |
|---|---|---|
| Texte envoyé | 1 par octet | Un jeton couvre au moins un octet, après la normalisation NFC de Qwen |
| Image | 16 386 | Qwen 16 386, Anthropic 4 784, OpenAI 3 000, Google 1 120, DeepSeek 1 024 |
| Demande | 2 000 | Consigne d'outils : 406 jetons chez Anthropic, moins de 1 500 octets chez Qwen et DeepSeek |
| Message, pièce, outil, paramètre d'appel | 16 chacun | DeepSeek écrit 15 jetons de balises par paramètre |
| Champ d'un schéma ou d'un argument | 4 chacun | Le JSON est réécrit avec des espaces |

L'entrée est comptée au prix d'écriture du cache (celui d'une heure s'il est demandé), la sortie à sa borne, réflexion comprise.
Une image d'OpenAI part en détail « high » : en « auto », elle pourrait coûter 36 000 jetons.

**Garanti**, tant que le fournisseur suit sa documentation : aucune demande ne coûte plus que sa réservation, donc la dépense du
jour ne dépasse ni le plafond du compte ni le plafond global, même avec des demandes simultanées.

**Pas garanti**, faute d'un maximum documenté :

- la réflexion chiffrée renvoyée au tour suivant (Anthropic, OpenAI, Google) est facturée à sa longueur d'origine, alors que
  nous comptons les octets du texte chiffré. Il contient toute la réflexion, mais Anthropic ne promet rien sur sa longueur. Au
  pire, un bloc vaut la borne de sortie du tour qui l'a écrit : 25 000 jetons pour `claude-sonnet-5-6`, soit 0,06 $ ;
- DeepSeek n'écrit pas noir sur blanc que `max_tokens` borne aussi la réflexion. Sinon elle pourrait atteindre 128 000 jetons
  (sa valeur par défaut la plus haute), soit 0,51 $ avec `deepseek-v4-pro` ;
- OpenAI ne publie pas le calcul des images pour `gpt-6.2-sol` ni `gpt-6-luna` : 3 000 est celui des modèles voisins, et le
  forfait vaut cinq fois plus ;
- la forme dans laquelle Anthropic, OpenAI et Google réécrivent les outils n'est pas publique. Un schéma dont les `$ref`
  seraient recopiés à chaque emploi pourrait dépasser le compte ;
- un réglage du compte chez le fournisseur (file prioritaire, région imposée) change les prix sans que la demande le dise.

### Tailles

Le maximum dépasse de loin le coût réel (le code fait environ un jeton pour trois à quatre octets) : une longue conversation
peut donc être refusée alors qu'elle aurait coûté bien moins. Mesuré sur une session de 25 outils et 40 appels, cache de cinq
minutes, sortie à sa borne, plafond de 1 $ par compte ; tailles du corps envoyé, sans image :

| Modèle fort | Réservé à 100 Ko | à 200 Ko | Prix fort réservé dès | Demande refusée seule (plus de 1 $) dès |
|---|---|---|---|---|
| `claude-sonnet-5-6` | 0,52 $ | 0,78 $ | pas de prix fort | 292 Ko |
| `gpt-6.2-sol` | 0,43 $ | 0,69 $ | 265 Ko | 265 Ko |
| `gemini-4-neon` | 0,65 $ | 1,03 $ | pas de prix fort | 194 Ko |
| `deepseek-v4-pro` | 0,27 $ | 0,41 $ | pas de prix fort | 654 Ko |
| `qwen4-max` | 0,35 $ | 0,54 $ | pas de prix fort | 449 Ko |

Modèles économiques : prix fort dès 92 Ko pour `claude-haiku-5-5`, 265 Ko pour `gpt-6-luna` ; aucun n'atteint 1 $ avant
1,3 Mo. Chaque image retire environ 16 Ko à ces tailles. Le reste du plafond compte aussi : à 0,50 $ déjà dépensés, une demande
qui en réserve 0,52 est refusée (402).

Limite connue : le magasin en mémoire oublie tout à l'arrêt, plafonds du jour compris.
