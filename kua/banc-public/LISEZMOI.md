# Banc public (Terminal-Bench avec Harbor 0.32.0)

Fait travailler le moteur de Kua dans le lanceur du banc public, et juge le résultat à trois issues.
Aucune vraie tâche du banc n'est recopiée ici : elles ne servent pas à entraîner un modèle.

| Fichier | Rôle |
|---|---|
| `commun_agent.py` | Ce que les deux agents partagent : pose d'une archive contrôlée, fournisseur, preuve de la clé avant la première demande |
| `agent_kua.py` | L'agent `OpenCode` de Harbor, avec le moteur de Kua installé depuis une archive locale |
| `agent_opencode.py` | OpenCode 2.6.7 tel que publié, pour le duel |
| `agent_pi.py` | Pi 1.12.0 tel que publié, pour le duel |
| `pi-reflexion.js` | Extension de Pi : sa réflexion rendue sous le nom que la passerelle laisse passer |
| `fausse-ia.mjs` | Fausse IA à 0 $ : `<adresse> <port> <bon\|mauvais\|panne> <kua\|opencode\|pi>`, au format d'Anthropic ou d'OpenRouter |
| `coupures.json` | Les coupures de l'extension (`src/kua/coupures.ts`), égales par un essai : le moteur part ici sans elle |
| `reseau.sh` | Refuse et compte ce que l'exercice d'exemple tente d'envoyer vers internet |
| `parcours.sh` | Un parcours : fausse IA, Harbor, juge |
| `harbor.lock.txt` | Dépendances de Harbor avec empreintes, refaites par le mode « verrou » du workflow |
| `exercice/` | Un exercice à nous : créer un fichier au contenu exact |
| `juger.mjs` | `<dossier du job> [--attendu juste\|fausse\|pas-pu-verifier]` |
| `outils.sh` | Prend le moteur, OpenCode, Pi et Harbor, contrôlés par empreinte ; relit les lignes du duel |
| `vrai.sh` | Vrais exercices : `preparer`, `passerelle`, `temoin`, `controler`, `jouer`, `sans-passage` |
| `machine.sh` | Vrais exercices : les gestes de root (utilisateur de la passerelle, règles réseau, clé, recherche de fuite) |
| `cle.mjs`, `cle-dedans.sh` | La clé est-elle hors de portée d'une machine d'exercice ? 0 oui, 1 non, 3 pas pu vérifier |
| `modele.json` | Les réglages du modèle dans l'application, égaux par un essai |
| `juger-vrai.mjs` | Juge un vrai exercice, rédige le compte rendu et rend la ligne du duel |
| `duel.mjs` | Les listes fermées du duel, les passages de chaque série, le schéma de la ligne |
| `comparer-duel.mjs` | Le tableau et la conclusion, et la permission de partir, avant chaque passage |

## Les trois issues

Harbor note 0 une panne de l'agent. Le juge lit le `result.json` et la trace (`agent/opencode.txt`) de chaque essai :
*juste* (note 1, aucune exception, au moins un outil réussi), *fausse* (note 0, mêmes conditions),
*pas-pu-verifier* (tout le reste). Il affiche aussi le total de Harbor, celui qui se compare au classement public.
Sortie : 0 issue attendue partout, 1 sinon, 2 demande mal formée, 3 dossier vide ou illisible.

## Vrais exercices : le duel de Kua contre un adversaire

Contre OpenCode (par défaut) ou Pi (`-f adversaire=pi`, à répéter sur chaque run du duel). Les lignes sont cherchées au commit du run :
un duel contre Pi joué à un autre commit que le duel contre OpenCode rejoue Kua.

Douze exercices, un passage par outil, même IA, mêmes réglages, 3 h et 0,30 $ au plus. Issues : *juste* (note 1), *fausse* (note 0, même si
l'outil s'arrête en erreur), *limite* (temps ou plafond : non réussi), *panne* (installation, passerelle, fournisseur, note absente),
*non-parti* (pas assez sur la clé) ; ces deux-là se reprennent une fois. Un passage est vert s'il rend sa ligne et que la clé était hors de portée.

La clé, dans chaque ligne : *bon*, *rate* (à portée), *absent* (contrôle pas atteint ou sans conclusion). Raté, ou absent alors que l'outil a pu
faire une demande : plus rien ne part à ce commit, et il n'y a pas de tableau. Avant chaque passage et pour le tableau, toutes les lignes rendues
à ce commit sont relues ; un passage qui a déjà la sienne ne repart pas. Un passage perdu en route rend une ligne de constantes.
Sauf si la copie du dépôt échoue, si GitHub perd la machine ou si les lignes n'ont pas pu être relues : il ne rend alors rien, et le tableau le
dit « sans ligne ». Sa série se relance ; la dépense d'une machine perdue n'est vue que sur la clé.

    # Ajouter -f adversaire=pi à chacune pour Pi ; sans rien, c'est OpenCode.
    gh workflow run kua-banc-public.yml -f mode=duel -f extension_run=<run de kua-extension.yml>                                    # 0 $, premier exercice
    gh workflow run kua-banc-public.yml -f mode=duel -f modele=deepseek -f serie=<premier|suite> -f extension_run=<run>             # payé
    gh workflow run kua-banc-public.yml -f mode=duel -f modele=deepseek -f serie=reprise -f outil=<outil> -f exercice=<nom> -f extension_run=<run>
    gh workflow run kua-banc-public.yml -f mode=duel -f serie=tableau -f extension_run=<run>                                        # 0 $, en dernier

Tous les runs d'un duel partent du même commit et du même `extension_run` : le tableau refuse tout mélange. La réserve à garder sur la clé
(`PLANCHER` dans `machine.sh`) vaut pour ce duel : un autre demande de la changer.
Pas prouvé : Harbor et ses dépendances ont Docker, donc la machine entière ; elles sont fixées par empreinte et la clé a sa propre limite.

Pareil pour tous : `modele.json`, l'effort par défaut (la fausse IA le vérifie, la ligne le relève), `rg` et `coreutils` posés s'ils
manquent, la recherche web par un service fermée. `webfetch` reste ouvert. Ce qui diffère, laissé tel quel :

- chacun a ses consignes, ses outils et sa façon de résumer une longue conversation ;
- OpenCode peut télécharger des serveurs de langage, charger ses greffons d'origine et prendre un paquet npm ; Kua les coupe, comme dans l'application ;
- pour OpenCode ne sont coupés que le partage, les mises à jour et la liste de modèles prise sur ses serveurs ;
- OpenCode est en 2.6.7 : un lanceur de trois lignes met le modèle après « run », seul écart avec la commande qu'écrit Harbor 0.32.0.

Pi (1.12.0) : la commande de l'agent de Harbor, sans Node ni nvm (sortie filtrée par `grep`). `PI_OFFLINE=1` coupe ses demandes à ses
services ; il n'a ni recherche web ni `webfetch`. Il résume à 16 384 jetons de la fin du contexte (204 000), selon ses propres règles.
`pi-reflexion.js` renvoie sa réflexion en `reasoning_content`, comme Kua et OpenCode : la passerelle retire les autres noms.

## Lancer l'exercice d'exemple

`KUA_MOTEUR_ARCHIVE`, `KUA_MOTEUR_SOMME`, `KUA_RG`, `KUA_RG_SOMME` (écrites par `outils.sh moteur`) et `KUA_BANC_ADRESSE`, puis :

    PYTHONPATH=kua/banc-public harbor run -p kua/banc-public/exercice --agent agent_kua:AgentKua \
      -m banc/faux -o "$SORTIE" --job-name banc -k 1 -n 1 -y
    node kua/banc-public/juger.mjs "$SORTIE/banc"

Essais (juges, tableau du duel, contrôle de la clé, fausse IA, règles du workflow) : `kua-essais.yml`.
