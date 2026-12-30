# Passerelle de modèles

Petit serveur entre l'agent de Kua et cinq fournisseurs (Anthropic, OpenAI, Google, DeepSeek, Qwen). L'agent
n'a qu'un jeton de Kua ; la clé de chaque fournisseur reste ici. La passerelle relaie la réponse au fil de
l'eau, compte la dépense et refuse avant d'appeler quand la limite du compte est atteinte ou que le plafond de l'ensemble
pourrait être dépassé.

Sans dépendance : TypeScript que Node 22.18 ou plus exécute tel quel. Le cœur (`passerelle.ts`) ne connaît
que les API `fetch` et `crypto` standard et les interfaces `Magasin`, `Comptes` et `ServiceComptes` ; il est fait pour tourner
aussi chez un hébergeur. `node:` n'est employé que par `serveur.ts` et `lancer.ts`.

| Fichier | Rôle |
|---|---|
| `passerelle.ts` | Le chemin d'une demande, du jeton au règlement |
| `acces.ts` | Jeton, empreintes, tirage des secrets et en-têtes |
| `connexion.ts` | Routes `/compte/…` et `/admin/…` |
| `comptes.ts` | Invitations, tentatives de connexion, jetons et limites d'envoi (en mémoire) |
| `service.ts`, `faux-service.ts` | Ce qu'on attend d'un service d'e-mails, et un faux qui n'écrit à personne |
| `admin.ts` | Commande : inviter, couper, prendre le lien d'une invitation d'essai |
| `fournisseurs.ts` | Chemins permis et tout ce qui est propre à un fournisseur ; ailleurs, un fabricant n'est nommé que dans la liste de `types.ts` |
| `demande.ts`, `demande/` | Corps reconstruit par liste permise, un fichier par format ; `completion.ts` : ce qu'une complétion doit être |
| `modeles.json` | La seule table des modèles : prix relevés, capacités, limites |
| `prix.ts` | Lecture de la table, calcul en nanodollars |
| `liste.ts` | Ce que `GET /v1/modeles` annonce : capacités, contexte, vitesse |
| `magasin.ts` | Jetons fixes, réservations, dépense (en mémoire) |
| `relais.ts`, `sse.ts`, `usage.ts` | Flux relayé événement par événement, et l'usage lu au passage |
| `erreurs.ts`, `erreurs-flux.ts` | Refus et erreurs de flux, dans la forme lue par chaque SDK |
| `config.ts`, `serveur.ts`, `lancer.ts` | Lancement local |

## Lancer

`node kua/passerelle/lancer.ts` écoute sur 127.0.0.1 et écrit une ligne JSON par demande. Il refuse de démarrer
si une variable est fautive.

| Variable | Valeur |
|---|---|
| `KUA_PASSERELLE_PORT` | Port ; `0` en choisit un libre |
| `KUA_PASSERELLE_JETONS` | `[{"empreinte": "<SHA-256 du jeton, en hexadécimal>", "compte": "<nom>"}]` : jetons fixes ; facultatif si les comptes sont réglés |
| `KUA_ADRESSE_PUBLIQUE` | Adresse de ce serveur, mise dans les liens de connexion : `https`, ou `http` vers cette machine |
| `KUA_SECRET_ADMIN` | Secret d'administration, de 32 à 512 signes sans espace. Avec la précédente, il règle les comptes ; l'une sans l'autre est refusée |
| `KUA_SERVICE_COMPTES` | `faux`, obligatoire avec les comptes : aucun e-mail ne part. Lue par `lancer.ts` seulement |
| `KUA_CLE_<FOURNISSEUR>` | Clé du fournisseur (`ANTHROPIC`, `OPENAI`, `GOOGLE`, `DEEPSEEK`, `QWEN`) ; sans elle, 424, et ses modèles manquent à la liste |
| `KUA_AMONT_<FOURNISSEUR>` | Autre adresse : `https`, ou `http` vers cette machine |
| `KUA_PLAFOND_JOUR_DOLLARS`, `KUA_PLAFOND_COMPTE_DOLLARS` | 3,5 pour l'ensemble et 1 par compte pour l'agent, par jour UTC. Régler l'ensemble bien plus haut que la limite d'un compte : voir « Ce qui borne la dépense » |
| `KUA_PLAFOND_COMPLETION_DOLLARS` | 0,25 par compte et par jour UTC pour la complétion, en plus de la limite de l'agent et sous le même ensemble |
| `KUA_DEMANDES_SIMULTANEES` | Demandes de l'agent en cours au plus par compte ; 4 par défaut, de 1 à 99. La complétion a quatre places à elle, fixes |

Adresse de base à donner au SDK : `http://127.0.0.1:<port>/v1/<fournisseur>`, avec le jeton comme clé.
`GET /v1/modeles` (jeton en `Authorization: Bearer`) rend les modèles servis (voir « La liste des modèles »).

**DeepSeek et Google sont fermés** (`ferme`, dans `fournisseurs.ts`, avec la raison) : leur documentation ne dit pas que la
sortie demandée borne la réflexion facturée. Google l'écrit pour une autre de ses API seulement. Ils répondent 424 et
manquent à la liste. Aucune variable ne les ouvre : c'est un changement de code relu, après un essai réel.
Chez un fournisseur ouvert, un modèle n'est servi que si sa sortie est payable sous les plafonds réglés, et si `sortieBornee` dit, dans `modeles.json`, comment on le sait pour lui.

## Les comptes sur invitation

Sans mot de passe : l'invitée reçoit un lien par e-mail. Le jeton n'est rendu que contre deux moitiés, le vérificateur gardé
par le Kua qui a demandé le lien, et le code remis au navigateur qui l'ouvre. Demander un lien au nom d'une invitée et
attendre son clic ne donne donc rien. Le lien s'ouvre sur l'ordinateur où Kua attend.

| Route | Corps | Réponse |
|---|---|---|
| `POST /compte/lien` | `{adresse, defi}` ; le défi est le SHA-256 du vérificateur, en base64url | Toujours 200 `{tentative, expire}` si la forme est bonne, 400 sinon |
| `GET /compte/retour?retour=…` | Le lien reçu | 302 vers `kua://kua.agent/kua/connexion?tentative=…&code=…`, ou `?erreur=expire`, avec la tentative si le lien est reconnu |
| `POST /compte/jeton` | `{tentative, verificateur, code}` | 200 `{jeton, expire}`, une seule fois ; tout échec rend le même 401 `kua_connexion` |
| `POST /compte/deconnexion` | Jeton en `Authorization: Bearer` | 204 ; 401 `kua_session` si ce n'est pas un jeton de compte ouvert |
| `POST /admin/inviter` | `{adresse, essai?}` | 200 `{compte, essai}` |
| `POST /admin/revoquer` | `{adresse}` | 200 `{compte}` ; ferme l'invitation, ses liens en attente et ses jetons |
| `POST /admin/lien-essai` | `{adresse}` | 200 `{lien}` |

- Vérificateur, tentative et code : 32 octets tirés au hasard, en base64url (43 signes). Jeton : `kua_` et autant. Le magasin
  ne reçoit que des empreintes, sauf pour la tentative, qui n'ouvre rien seule.
- Une tentative dure 15 minutes et se ferme au cinquième échec ; un jeton dure 180 jours.
- `/compte/lien` répond avant de chercher l'adresse : ni la réponse ni sa durée ne disent si elle est invitée. Une limite
  atteinte ou un envoi raté ne se voient que dans le journal (`action: "envoi"`).
- Limites, dans `connexion.ts` (`LIMITES`) : 3 liens par quart d'heure et 10 par jour pour une adresse, 100 par jour en tout, 50
  tentatives ouvertes, et 10 par quart d'heure pour une adresse réseau si l'hébergeur la donne (`source`). Un envoi raté compte ;
  une adresse non invitée n'use rien.
- Le compte garde son identifiant après une révocation et une réinvitation : la dépense du jour aussi. L'adresse d'une
  personne coupée reste donc dans le magasin.
- Les routes d'administration répondent comme n'importe quel chemin inconnu à qui n'a pas le secret.
- **Invitation d'essai** (`essai: true`) : aucun e-mail ne part jamais vers elle, et `lien-essai` rend le lien de sa dernière demande.
  Il est refusé pour une vraie invitée, et la marque ne change jamais : le secret d'administration ne donne pas de lien pour
  entrer chez quelqu'un.

`node kua/passerelle/admin.ts inviter <adresse> [--essai]`, `revoquer <adresse>` ou `lien-essai <adresse>`, avec
`KUA_ADRESSE_PUBLIQUE` et `KUA_SECRET_ADMIN`, parle au serveur de cette adresse.

Limites connues :

- aucun vrai service d'e-mails n'est branché, et les comptes en mémoire disparaissent à l'arrêt ;
- qui connaît l'adresse d'une invitée peut épuiser ses liens du jour, et l'empêcher de se connecter ; avec dix adresses, les
  liens de tout le monde. La limite par adresse réseau n'y suffit pas : la limite de l'invitée est atteinte avant elle ;
- aucun délai n'est imposé au service de comptes : le vrai devra en recevoir un ;
- une réponse de modèle déjà en cours au moment de la révocation va à son terme, 30 minutes au plus ;
- une messagerie qui ouvre les liens avant sa destinataire les consomme ;
- Kua doit ignorer une tentative qu'il n'a pas ouverte : le serveur ne peut pas le vérifier à sa place.

## La liste des modèles

Par modèle servi : `fournisseur`, `format`, `modele`, `nom`, `role`, `sortieMax`, `contexte`, `outils`, `images`, `pdf`,
`temperature`, `vitesse` et, s'ils existent, `reflexion`, `champReflexion` et `entreeConseillee`. Ni prix, ni note, ni fermeture.

- `contexte` n'est pas la fenêtre du fabricant : le plafond de l'ensemble refuserait une conversation bien avant elle, et
  l'agent ne la résumerait jamais. C'est la sortie permise, plus l'entrée que ce plafond laisse envoyer d'un coup, à cinq
  octets par jeton, sans dépasser celle du fabricant ni 200 000 jetons. La limite d'un compte n'y change rien. À 3,50 $ :
  200 000 jetons d'entrée pour tous les modèles servis, sauf `gpt-6.2-sol`, 128 000. Le code fait plutôt trois ou quatre
  octets par jeton : l'agent résume avant d'être refusé.
- `entreeConseillee` : le prix de certains modèles monte quand la demande dépasse une longueur. L'agent résume un dixième
  avant ; rien n'est refusé au-delà. Absente si le prix ne monte pas, ou si `contexte` arrête la conversation plus tôt.
- `vitesse` dit combien de fois plus vite que le modèle servi le moins cher un modèle consomme la limite, sur trois demandes
  types au coût réel (`USAGE_TYPE`, dans `liste.ts`). C'est une indication : la limite se décompte au coût réel.
- `images`, `temperature` et `reflexion` sont des annonces : la passerelle ne refuse rien à cause d'elles. Au format
  d'Anthropic, elle traduit ou retire ce que le modèle refuserait d'après la table : température, budget de réflexion,
  réflexion coupée, outil imposé (`outilImpose`). Le journal dit combien de champs ont été adaptés (`champsAdaptes`).

Les cinq octets par jeton et l'usage type sont des estimations, à remplacer par des mesures.

## OpenRouter, au banc d'essai seulement

Ce sixième fournisseur sert à jouer les tâches de `kua/vrai-modele/` avec d'autres modèles. Le service ne l'annonce ni ne le
sert, même avec une clé : il est fermé dans `fournisseurs.ts`, et ses modèles sont dans `kua/vrai-modele/modeles-openrouter.json`,
que seul le banc lit (`essais/intermediaire.test.ts`).

- C'est un intermédiaire : il choisit l'hébergeur. Chaque demande part avec le prix de la table pour plafond (premier palier),
  le refus de garder les données, et l'obligation d'appliquer chaque réglage envoyé. Si aucun hébergeur ne convient, il refuse
  (`404`, rendu en `kua_fournisseur`).
- Il écrit son coût dans la réponse. Le journal le note (`coutFournisseurNanodollars`) ; le plafond garde le plus haut des deux,
  et `coutAnormal` signale un coût au-dessus de la table.
- La réflexion chiffrée qu'il rend (`reasoning_details`) n'est ni gardée par l'agent, ni permise au retour.

## L'agent et la complétion

Une demande a un emploi : l'agent, ou la complétion pendant la frappe. Chacun a, par compte, sa limite du jour et ses places :
une journée de frappe n'arrête pas l'agent, et l'agent à sa limite n'éteint pas la complétion. Un compte peut donc coûter 1,25 $
par jour avec les réglages d'office. L'ensemble compte les deux.

La route de complétion du moteur l'annonce par l'en-tête `x-kua-usage: completion`, lu sur les seuls appels de modèle. Sans lui, la
demande est à l'agent ; toute autre valeur est refusée. Il n'est jamais transmis au fabricant.

L'annonce vient du client : elle n'ouvre donc que ce qui ressemble à une complétion. Sinon 400 `kua_demande`, sans rien réserver
ni envoyer, et le journal en dit la raison (`cause`) :

| `cause` | Refusé |
|---|---|
| `emploi` | Une autre valeur de l'en-tête |
| `completion_corps` | Plus de 64 Ko reçus ; la suite n'est pas lue |
| `completion_modele` | Un modèle dont le `role` n'est pas `economique` |
| `completion_sortie` | Plus de 128 jetons de sortie, ou aucune borne demandée |
| `completion_outil` | Un outil proposé, choisi, ou déjà appelé dans la conversation |
| `completion_image` | Une image ; un document est refusé à tous (`piece`) |
| `completion_cache` | Un cache d'une heure |
| `completion_reflexion` | Une réflexion chiffrée renvoyée, facturée à une autre longueur que son texte |
| `completion_schema` | Un schéma de réponse imposé |
| `completion_flux` | Un flux, demandé dans le corps ou, chez Google, dans le chemin |
| `completion_prix` | Un prix maximum de plus de 0,0175 $, quoi que ce soit qui le gonfle |

- À sa limite, la complétion reçoit 402 `kua_plafond` avec sa phrase, et `cause` vaut `completion` ; l'agent, `compte`.
- Le journal et le relevé portent l'`emploi` ; une ligne du relevé ne mêle jamais les deux.
- Un plafond ou un nombre de places absent refuse la demande.
- La liste des modèles, et le choix de ceux qu'un compte peut payer, suivent la limite de l'agent.

## Ajouter un modèle

Chez un fournisseur déjà branché, une entrée dans `modeles.json` suffit. Avant de l'écrire :

1. **Prix** : recoupés avec la page du fournisseur ; en cas de doute, le plus haut. S'il en manque un, le modèle n'est pas servi.
2. **`sortieMax`** : une sortie pleine coûte 0,25 $ au plus, au palier le plus cher. Si c'est trop court pour coder, 32 000
   jetons au moins : le modèle n'est alors annoncé et servi que si le plafond d'un compte paie quatre sorties pleines
   (`estAbordable`, dans `prix.ts`). Un petit compte ne le voit pas, et une seule réponse ne peut pas l'épuiser.
3. **`jetonsParImage`** : le plus qu'une image puisse coûter chez lui, au détail que nous envoyons.
4. **Balises** : vérifier que `JETONS_PAR_ELEMENT` et `JETONS_FIXES` suffisent à la façon dont il réécrit messages et outils.
5. **`sortieBornee`** : comment on sait que la sortie demandée borne aussi sa réflexion : une page du fournisseur qui
   l'écrit pour ce modèle, avec sa date, ou un essai réel. Sans ce champ, il
   répond 424 et manque à la liste : un oubli ne l'ouvre pas.

## Refus

L'en-tête `x-kua-erreur` porte le code.

| Statut | Code | Sens |
|---|---|---|
| 401 | `kua_session` | Jeton absent, inconnu, échu, fermé ou révoqué : le seul code qui déconnecte |
| 401 | `kua_connexion` | Échange refusé sur `/compte/jeton`, quelle qu'en soit la raison : il faut un autre lien |
| 400 | `kua_demande`, `kua_route` | Demande, chemin ou modèle non permis |
| 402 | `kua_plafond` | Limite du compte atteinte pour cet emploi, ou plafond de l'ensemble que cette demande pourrait dépasser |
| 413 | `kua_contexte` | Demande ou conversation trop longue, pour le modèle ou, à elle seule, pour le plafond de l'ensemble |
| 424 | `kua_fournisseur` | Fournisseur fermé, clé absente ou refusée, solde vide : réessayer ne sert à rien |
| 408, 429, 5xx | `kua_passager` | Panne passagère, ou trop de demandes à la fois pour le compte et cet emploi : l'agent réessaie |

## Flux

Chaque événement part à l'octet près dès qu'il est complet. Sont remplacés par notre erreur, dans la forme du
fournisseur et avec les codes ci-dessus :

- une erreur du fournisseur, classée passagère, définitive ou contexte trop long : l'événement d'erreur documenté, ou à la
  racine un `error` non nul, ou un `message` avec un `code` ou un `status`, quel que soit le `type` ;
- une réponse finie en erreur (`finish_reason: "error"`) sans dire laquelle : erreur passagère, que l'agent reprend ;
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

Avant l'appel, deux montants sont engagés d'un seul geste, avec une place :

| Sur | Montant engagé | La demande passe si |
|---|---|---|
| L'ensemble | Le maximum : le plus qu'elle puisse coûter | dépensé + maximums en route + son maximum ≤ plafond de l'ensemble |
| Le compte, pour cet emploi | L'estimation : le même calcul, le texte à deux octets par jeton | dépensé + estimations en route < sa limite, sans la compter elle-même |

À la fin, le coût réel remplace les deux. Si l'usage final manque (coupure, départ du client, règlement refusé, place échue),
le maximum est compté sur les deux, ou l'entrée annoncée au début par Anthropic si elle coûte plus : tant que le maximum est
vrai (exceptions ci-dessous), couper une réponse ne coûte pas moins que la laisser finir. Une longue demande coupée compte donc
jusqu'à minuit UTC : à 3,50 $, une seule de Sonnet peut faire refuser tous les comptes pour la journée. Le journal note les deux montants (`maximumNanodollars`, `estimationNanodollars`).
Un modèle à qui il manque un prix est refusé.

Deux octets par jeton : le moins mesuré est 2,1, sur 2 245 demandes réelles de dix modèles ; la médiane va de 2,8 à 4,9.

Pour le maximum, une seule grandeur d'entrée fait le montant et le palier de prix :

| Compté | Jetons | Pourquoi c'est un maximum |
|---|---|---|
| Texte envoyé | 1 par octet, plus ce que les normalisations NFC (Qwen) et NFKC (dernier découpage publié par Anthropic) ajoutent | Un jeton couvre au moins un octet |
| Image | `jetonsParImage` du modèle, 16 386 pour tous | Qwen 16 386, Anthropic 4 784, OpenAI 3 000, Google 1 120, DeepSeek 1 024 |
| Demande | 2 000 | Consigne d'outils : 406 jetons chez Anthropic, moins de 1 500 octets chez Qwen et DeepSeek |
| Message, pièce, outil, paramètre d'appel | 16 chacun | DeepSeek écrit 15 jetons de balises par paramètre |
| Champ d'un schéma ou d'un argument | 4 chacun | Le JSON est réécrit avec des espaces |
| Nombre d'un schéma ou d'un argument | 24 chacun | `1e15` est réécrit `1000000000000000.0` |

L'entrée est comptée au prix d'écriture du cache (celui d'une heure s'il est demandé), la sortie à sa borne, réflexion comprise.
Une image d'OpenAI part en détail « high » : en « auto », elle pourrait coûter 36 000 jetons.

### Ce qui borne la dépense

| Protection | Ce qu'elle borne |
|---|---|
| Maximum engagé avant l'envoi | La dépense du jour de l'ensemble, tant que les maximums ci-dessus sont vrais |
| Limite du compte | Le moment où un compte s'arrête ; ses dernières demandes peuvent la dépasser |
| 4 demandes de l'agent à la fois par compte, et 4 complétions | Ce dépassement, et le nombre de demandes qui peuvent se tromper ensemble |
| DeepSeek et Google fermés | La réflexion qui dépasserait la sortie demandée |
| Limite de dépense réglée chez chaque fournisseur | Tout le reste ; elle se règle dans son compte, pas ici |

**Le dépassement d'un compte** arrive au plus une fois par jour : le coût réel ferme ensuite le compte. Il vaut au pire autant
de demandes maximales que de demandes permises à la fois, quatre par défaut :

| Modèle | Une demande : 200 000 jetons d'entrée, la mémoire annoncée | Quatre | Une demande : 1 000 000, cache d'une heure | Quatre |
|---|---|---|---|---|
| `claude-haiku-5-5` | 0,29 $ | 1,14 $ | 1,16 $ | 4,64 $ |
| `claude-sonnet-5-6` | 0,75 $ | 3,00 $ | 4,25 $ | 17,00 $ |

Toute l'entrée y est neuve et la sortie pleine. L'ensemble arrête tout avant, tant que les maximums sont vrais : à 3,50 $, un compte limité à 1 $ ne peut le
dépasser que de 2,50 $. En contrepartie, un compte peut prendre presque tout l'ensemble, et les autres reçoivent alors 402 :
**l'ensemble doit être réglé bien plus haut que la limite d'un compte.**

La complétion dépasse bien moins la sienne : une demande de plus de 0,0175 $ au maximum est refusée, donc quatre ensemble la
dépassent de 0,07 $ au plus. Aux modèles qu'on y mesure, la plus longue demande de l'éditeur vaut
0,009 $ au plus, et 0,016 $ si chacun de ses signes s'écrit en six octets. Un texte fait de ligatures
rares, que NFKC allonge jusqu'à onze fois, peut être refusé.

**Garanti** pour Qwen, d'après sa documentation et son gabarit public : aucune demande ne coûte plus que son maximum.
Pour Anthropic et OpenAI, la même chose est vraie sauf dans les cas suivants, **qui se multiplient entre eux** :

- la réflexion chiffrée renvoyée au tour suivant est facturée à sa longueur d'origine ; nous comptons les octets du texte
  chiffré. Il contient toute la réflexion, donc plus d'octets que de jetons, sauf s'il est compressé et la réflexion très
  répétitive. Anthropic ne promet rien sur sa longueur, OpenAI n'en dit rien. Un bloc peut valoir toute la sortie du tour
  qui l'a écrit : 25 000 jetons pour `claude-sonnet-5-6`, 16 000 pour `gpt-6.2-sol` ;
- la forme dans laquelle ils réécrivent outils et appels n'est pas publique. Un schéma dont les `$ref` seraient recopiés à
  chaque emploi dépasserait le compte ;
- OpenAI ne publie pas le calcul des images pour `gpt-6.2-sol` ni `gpt-6-luna`. Au calcul des modèles voisins, 3 000 jetons ;
  si « high » n'y bornait rien, 36 000, soit 2,2 fois le forfait ;
- un réglage du compte chez le fournisseur (file prioritaire, région imposée) multiplie les prix : par 2 en mode rapide chez
  OpenAI, par 1,1 pour une région imposée chez Anthropic.

**Le pire qui reste**, hors réglages du compte. Tous ces cas s'arrêtent à la fenêtre du modèle, ce qui donne un maximum :

| Modèle fort | Une demande | Quatre à la fois |
|---|---|---|
| `gpt-6.2-sol` (922 000 jetons d'entrée) | 4,85 $ | 19,40 $ |
| `claude-sonnet-5-6` (1 000 000, cache d'une heure) | 4,25 $ | 17,00 $ |
| `qwen4-max` | son maximum | leurs maximums, sous le plafond de l'ensemble |

Ensuite le coût réel ferme le compte jusqu'au lendemain. Sauf si le client coupe chaque réponse : l'usage réel n'arrive
alors jamais et seul le maximum compte. Avec des blocs chiffrés de 200 octets, un peu plus de vingt demandes coupées
passeraient dans la journée pour un compte limité à 1 $, et environ 70 tous comptes réunis, sous 3,50 $ :

- chez OpenAI, environ 107 $ pour un compte ;
- chez Anthropic, l'entrée annoncée au premier événement ferme cette voie, sauf si le client demande une réponse sans flux ou
  coupe avant cet événement : de l'ordre de 80 $ pour un compte, si l'entrée d'une demande coupée est facturée.

Il faut pour cela que la réflexion soit compressée et écrite exprès ; seule la limite réglée chez chacun des deux borne ce cas.

Un forfait par bloc de réflexion ne convient pas : pour être sûr, il vaudrait 16 000 à 25 000 jetons, et une session
ordinaire de 40 appels réserverait plus de 1,60 $. À la place, mesurer pendant l'essai réel les octets chiffrés par jeton de
réflexion, répétitive comprise ; s'il en faut moins d'un, compter l'entrée chez le fournisseur avant l'envoi.

### Une place n'est jamais perdue

Une place est une réservation ouverte, pas un compteur : elle est prise et rendue avec les deux montants, et la rendre deux
fois ne change rien. Si le magasin refuse le règlement, la place est rendue seule et le maximum reste compté. S'il refuse
encore, elle se rouvre au bout de 30 minutes, durée à laquelle tout appel est coupé. Le maximum est porté sur
le compte de cette place à la réservation suivante, d'où qu'elle vienne, et avant de la juger.

### Tailles

Le maximum dépasse de loin le coût réel (le code fait environ un jeton pour trois à quatre octets) : l'ensemble peut donc
refuser une longue conversation qui aurait coûté bien moins ; la limite d'un compte, non. Maximums d'une session de 25 outils
et 40 appels, cache de cinq minutes, sortie à sa borne ; tailles du corps envoyé, sans image. La dernière colonne est
calculée, pour un ensemble à 3,50 $ :

| Modèle fort | Maximum à 100 Ko | à 200 Ko | Prix fort dès | Demande refusée seule (plus de 3,50 $) dès |
|---|---|---|---|---|
| `claude-sonnet-5-6` | 0,53 $ | 0,78 $ | pas de prix fort | 1,3 Mo |
| `gpt-6.2-sol` | 0,43 $ | 0,69 $ | 264 Ko | 0,64 Mo |
| `gemini-4-neon` (fermé) | 0,66 $ | 1,04 $ | pas de prix fort | 0,86 Mo |
| `deepseek-v4-pro` (fermé) | 0,27 $ | 0,41 $ | pas de prix fort | 2,5 Mo |
| `qwen4-max` | 0,35 $ | 0,54 $ | pas de prix fort | 1,8 Mo |

Modèles économiques : prix fort dès 91 Ko pour `claude-haiku-5-5`, 264 Ko pour `gpt-6-luna` ; aucun n'atteint 3,50 $ avant
5,3 Mo. Chaque image retire environ 16 Ko à ces tailles. Ce qui reste à l'ensemble compte aussi : à 3 $ déjà dépensés par
tous, une demande dont le maximum est de 0,53 $ est refusée (402).

Limite connue : le magasin en mémoire oublie tout à l'arrêt, plafonds du jour et places compris.
