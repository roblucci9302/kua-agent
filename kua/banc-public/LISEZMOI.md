# Banc public (Terminal-Bench avec Harbor 0.32.0)

Fait travailler le moteur de Kua dans le lanceur du banc public, et juge le résultat à trois issues.
Aucune vraie tâche du banc n'est recopiée ici : elles ne servent pas à entraîner un modèle.

| Fichier | Rôle |
|---|---|
| `agent_kua.py` | L'agent `OpenCode` de Harbor, avec le moteur de Kua installé depuis une archive locale |
| `fausse-ia.mjs` | Fausse IA à 0 $ : `<adresse> <port> <bon\|mauvais\|panne>`, au format d'Anthropic ou d'OpenRouter |
| `coupures.json` | Les coupures de l'extension (`src/kua/coupures.ts`), égales par un essai : le moteur part ici sans elle |
| `reseau.sh` | Refuse et compte ce que l'exercice d'exemple tente d'envoyer vers internet |
| `parcours.sh` | Un parcours : fausse IA, Harbor, juge |
| `harbor.lock.txt` | Dépendances de Harbor avec empreintes, refaites par le mode « verrou » du workflow |
| `exercice/` | Un exercice à nous : créer un fichier au contenu exact |
| `juger.mjs` | `<dossier du job> [--attendu juste\|fausse\|pas-pu-verifier]` |
| `outils.sh` | Prend le moteur et installe Harbor, contrôlés par empreinte |
| `vrai.sh` | Vrais exercices : `preparer`, `passerelle`, `temoin`, `controler`, `jouer` |
| `machine.sh` | Vrais exercices : les gestes de root (utilisateur de la passerelle, règles réseau, clé, recherche de fuite) |
| `cle.mjs`, `cle-dedans.sh` | La clé est-elle hors de portée d'une machine d'exercice ? 0 oui, 1 non, 3 pas pu vérifier |
| `modele.json` | Les réglages du modèle dans l'application, égaux par un essai |
| `juger-vrai.mjs` | Juge un vrai exercice et rédige le compte rendu, montré avec le relevé de la clé et le code de sortie de Harbor |

## Les trois issues

Harbor note 0 une panne de l'agent. Le juge lit le `result.json` et la trace (`agent/opencode.txt`) de chaque essai :
*juste* (note 1, aucune exception, au moins un outil réussi), *fausse* (note 0, mêmes conditions),
*pas-pu-verifier* (tout le reste). Il affiche aussi le total de Harbor, celui qui se compare au classement public.
Sortie : 0 issue attendue partout, 1 sinon, 2 demande mal formée, 3 dossier vide ou illisible.

## Vrais exercices

Note 1 : *juste*. Note 0 : *fausse*, même sans outil utilisé ou si le moteur s'arrête en erreur. *pas-pu-verifier* : installation, passerelle
ou fournisseur en panne, plafond de 1 $ ou limite de 3 h atteints, note absente. Sans coût écrit par OpenRouter, l'étape est rouge.

    gh workflow run kua-banc-public.yml -f mode=vrais -f extension_run=<run de kua-extension.yml>                      # 0 $
    gh workflow run kua-banc-public.yml -f mode=vrais -f modele=deepseek -f extension_run=<run de kua-extension.yml>   # 3 $ au plus

La réserve à garder sur la clé (`PLANCHER` dans `machine.sh`) vaut pour ces trois exercices : une nouvelle série demande de la changer.
Pas prouvé : Harbor et ses dépendances ont Docker, donc la machine entière ; elles sont fixées par empreinte et la clé a sa propre limite.

## Lancer l'exercice d'exemple

`KUA_MOTEUR_ARCHIVE`, `KUA_MOTEUR_SOMME` et `KUA_BANC_ADRESSE` (voir en tête de `agent_kua.py`), puis :

    PYTHONPATH=kua/banc-public harbor run -p kua/banc-public/exercice --agent agent_kua:AgentKua \
      -m banc/faux -o "$SORTIE" --job-name banc -k 1 -n 1 -y
    node kua/banc-public/juger.mjs "$SORTIE/banc"

Essais (juges, contrôle de la clé, fausse IA, règles du workflow) : `kua-essais.yml`.
