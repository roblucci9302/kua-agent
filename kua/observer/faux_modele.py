"""Faux modèle local pour kua-observer-reseau.yml (python3 standard) : aucun vrai modèle, aucune clé.

Parle « chat completions » compatible OpenAI (flux SSE ou réponse JSON), comme le consomme
@ai-sdk/openai-compatible. Sans état : la réponse dépend du nombre de résultats d'outils déjà
présents dans la conversation, donc une question reposée ou une seconde session rejoue la même
séance.
  0 résultat  -> appel de l'outil `write` : crée bonjour.txt (marqueur) dans le dossier ouvert
  1 résultat  -> appel de l'outil `bash` : crée commande-lancee.txt
  2 et plus   -> texte final
  sans outils -> texte (titre de session, résumé)
Scénarios du banc d'essai du panneau, choisis par un mot `kua-scenario:<nom>` cherché dans les messages
de l'utilisateur, du plus récent au plus ancien : le plus récent qui en porte un décide (une reprise
ajoute « [TASK RESUMPTION] » après la demande, sans mot ; le scénario de la demande vaut encore).
Scénario « texte seul » (MOT_SCENARIO_TEXTE) : la réponse est TEXTE_SCENARIO, sans outil, quel que
soit le nombre de résultats.
Scénario « temoin-reseau » (observation du réseau) : COMMANDE_TEMOIN_RESEAU, puis un texte ; « temoin-reseau-detache » :
COMMANDE_TEMOIN_DETACHE.
Scénario « réponse lente » (fiche N2, MOT_SCENARIO_LENT) : MORCEAUX_LENTS, chacun envoyé après
PAUSE_LENTE secondes (flux seulement), dont un code en ligne ; de quoi voir le signe « en cours »
pendant la réponse.
Scénario « panne » (fiche N5a, MOT_SCENARIO_PANNE) : tant que le fichier témoin de panne existe
(--temoin-panne), toute requête reçoit une erreur 500 avec l'en-tête `retry-after: 0.1`, en secondes, que la
passerelle transmet (le moteur réessaie alors vite, puis abandonne) ; le témoin retiré, la réponse est TEXTE_APRES_PANNE. Sans
--temoin-panne, jamais de panne.
Scénario « une panne » (fiche N5b, MOT_SCENARIO_UNE_PANNE) : si le témoin de panne existe, la première requête
à outils reçoit une erreur 500 SANS en-tête d'attente (le moteur attend alors son délai de base, environ 2 s,
puis réessaie) et le faux modèle retire aussitôt le témoin : la panne ne sert qu'une fois. L'état tient donc
dans le témoin, que l'appelant crée avant l'envoi. Les requêtes sans outils (titre) et les suivantes reçoivent
TEXTE_APRES_UNE_PANNE (titre compris : il ne s'affiche pas dans le fil).
Scénario « réponse coupée » (MOT_SCENARIO_COUPURE) : si le témoin de panne existe, la première requête à outils reçoit
TEXTE_AVANT_COUPURE ; la connexion tombe en pleine phrase, sans fin annoncée, quand l'appelant retire le témoin, donc
quand il a vu ce texte (ATTENTE_COUPURE_S au plus). Les requêtes sans outils et les suivantes reçoivent TEXTE_APRES_COUPURE.
Scénario « printenv » (M4b-1, MOT_SCENARIO_ENVIRONNEMENT) : une commande qui écrit son environnement et celui de son
parent, le moteur ; puis TEXTE_APRES_ENVIRONNEMENT. Le banc y cherche ce qui ne doit pas s'y trouver.
Scénario « bac » (M12a, MOT_SCENARIO_BAC) : COMMANDE_BAC écrit dans le dossier, tente d'écrire à côté et de lire la
fausse clé posée par le banc, puis écrit un témoin ; au résultat suivant, COMMANDE_BAC_SORTIE avec `outside_sandbox` et
RAISON_BAC ; puis TEXTE_APRES_REFUS_BAC (un refus arrête d'ordinaire le tour avant). « bac-encore »
(MOT_SCENARIO_BAC_ENCORE) redemande la seule sortie, puis TEXTE_APRES_SORTIE_BAC. Seuls comptent les résultats qui
suivent la demande.
Scénario « reglages » (M12b-3b, kua/ecran/reglages-editeur.mjs, MOT_SCENARIO_REGLAGES) : `write` demande à écrire
`.vscode/settings.json` (chemin absolu) dans le dossier ouvert, puis TEXTE_APRES_REFUS_REGLAGES ; « reglages-encore »
redemande le même changement, puis TEXTE_APRES_ACCORD_REGLAGES ; « reglages-commande » lance par `bash`
COMMANDE_REGLAGES (une écriture dans `.vscode`, une ordinaire), puis TEXTE_APRES_COMMANDE_REGLAGES.
Gestes quotidiens (kua/ecran/quotidien.mjs) : « quotidien-differences » (deux fichiers modifiés),
« quotidien-retour » (un fichier modifié, un créé), « quotidien-morceau » (un fichier modifié à deux endroits).
Gestes de conversation (kua/ecran/conversation.mjs), « conv-… » : « question » (outil `question`, puis le choix reçu), « attente-un »
(réponse retenue après son premier morceau jusqu'au feu vert du banc) et « attente-deux », « regles » (lit un fichier d'un
sous-dossier), « mode » (tente `edit`, proposé ou non), « histoire-un » et « histoire-deux » (un titre chacune).
Gestes quotidiens, deuxième série (kua/ecran/quotidien-2.mjs) : « conv-selection » (un texte), « conv-plan » (écrit le plan,
tente `edit`, `plan_exit` ; après l'accord, `edit`), « conv-savoir » (demande le savoir-faire par `skill`) ; et, sans mot de
scénario, la demande d'un message de commit (CONSIGNE_COMMIT) reçoit MESSAGE_COMMIT, et celle d'une commande de terminal
(CONSIGNE_TERMINAL) COMMANDE_TERMINAL, ou deux lignes si la phrase porte PHRASE_PIEGE.
Gestes quotidiens, troisième série (kua/ecran/quotidien-3.mjs) : « conv-mentions », « conv-perso » et « conv-onglet » (un texte),
« conv-ignorer » (lit cache-banc.txt puis voisin-banc.txt), « conv-relire » (`git diff` par `bash`, puis un texte).
Gestes quotidiens, quatrième série (kua/ecran/quotidien-4.mjs) : « conv-envoi-un » (deux lectures puis un texte, la première
étape retenue jusqu'au feu vert) et « conv-envoi-deux », « conv-personnelles » (un texte), « conv-chercher » (`grep`),
« conv-mcp » (l'outil du serveur du banc), « conv-debug » (une commande de vérification par `bash`).
Sixième série (kua/ecran/quotidien-6.mjs) : « conv-objectif » (deux tours d'un objectif), « conv-memoire-retenir », « conv-reveil »
et « conv-reveil-suite », « conv-deux-ia » (un fichier qui nomme le modèle), « conv-crochet » (une lecture),
« conv-tache-poser » (`cron_create`, chaque jour à 4 h 30) et « conv-tache-liste » (`cron_list`).
Septième série (kua/ecran/quotidien-7.mjs) : « conv-commentaire-avant » (lit puis modifie total.py) et « conv-commentaire »
(le commentaire reçu : lit puis corrige) ; les mentions « @ » reprennent « conv-mentions » et « conv-histoire-un » ;
« conv-plan-long » (écrit un plan long puis `plan_exit`, rien d'autre).
Huitième série (kua/ecran/quotidien-8.mjs) : « conv-corriger » (`git diff`, une question à choix, la correction si elle
est choisie), « conv-plan-choix » (une question à choix, puis le plan écrit avec la réponse reçue), « conv-conflit » (un
changement enregistré dans une copie de travail) et la mise à jour de cette copie, reconnue sans mot de scénario.
Douzième série (kua/ecran/quotidien-12.mjs) : « conv-recherche » (`websearch`, puis un texte) ; et les pages à désigner (PAGES_HTML).
Treizième série (kua/ecran/quotidien-13.mjs) : « conv-navigateur » (`browser_open`, puis `browser_act` avec les repères lus
dans les relevés) ; et l'application à essayer (PAGES_HTML, « /salut-du-banc »).
Quinzième série (kua/ecran/quotidien-15.mjs) : « conv-public » et « conv-public-refus », les mêmes gestes sur un site public.
Dix-septième série (kua/ecran/quotidien-17.mjs) : « conv-carnet » (`notebook_read`, puis `notebook_edit` avec la révision lue).
Dix-huitième série (kua/ecran/quotidien-18.mjs) : « conv-carnet-executer » (`notebook_read`, puis `notebook_execute`).
Scénario « plafond » (M6b-2, MOT_SCENARIO_PLAFOND) : TEXTE_AVANT_LIMITE ; les seules requêtes qui portent des outils
annoncent USAGE_PLAFOND, assez de jetons de sortie pour passer d'un coup le plafond d'un compte à la passerelle.
Capacités face à Cursor, deuxième série (kua/ecran/capacites-2.mjs) ; `-temoin` casse la chose vérifiée :
« diagramme » (un diagramme Mermaid et deux équations), « diagramme-casse » (un diagramme invalide), « diagramme-temoin »
(diagramme invalide et équations sans délimiteurs) ; « contexte » (usage proportionnel à ce qui est reçu, première réponse
longue, et le résumé demandé par le moteur ; « contexte-temoin » : le résumé est refusé) ; « arriere-… »
(`background_process` : lancer, lire, arrêter, ou seulement l'état) ; « equipe » (deux sous-agents, « equipe-a » et
« equipe-b », qui s'écrivent par le tableau partagé).
Scénario « registre-<n> » (M12c-b2, MOT_REGISTRE) : COMMANDE_REGISTRE, puis une réponse qui porte ce numéro. Seuls comptent les
résultats qui suivent la demande : Kua rouvert reprend sa conversation.
Scénario « travail » (M12c-c, kua/ecran/sans-carte.mjs) : COMMANDES_TRAVAIL, l'une après l'autre, puis TEXTE_TRAVAIL.
« efface » : COMMANDE_AVANT_EFFACER, puis COMMANDE_EFFACER ; « efface-encore » : la seconde seulement ; puis TEXTE_EFFACE.
« page-web » : webfetch sur ce serveur par 0.0.0.0, puis REPONSE_PAGE ; « -autre » : une seconde adresse du même site ;
« -temoin » : par 127.0.0.1. Ces pages sont servies en GET, et chaque demande est journalisée (champ « page »).
« sites » (kua/ecran/sites.mjs) : COMMANDE_SITES, qui demande SITE_SITES ; « -temoin » : la même, sans rien demander.
« erreurs-de-code » (kua/ecran/erreurs-de-code.mjs) : lire exemple.ts, écrire un fichier neuf avec une faute de type, le
réécrire encore fautif (après ATTENTE_ERREUR_S) tant que le retour de l'outil ne porte pas MESSAGE_ERREUR, au plus
TENTATIVES_MAX écritures, puis le corriger ; « -temoin » : le même texte dans un .txt.
« secrets » (kua/ecran/secrets.mjs) : copier le fichier de secrets, lire la copie, puis dire si la valeur est arrivée ;
« -temoin » : la même chose sur un fichier ordinaire.
« completion » (kua/ecran/completion.mjs) : la suite du code demandée pendant la frappe, sans outil ; le mot est en commentaire
dans le fichier tapé, et la suite dépend de la ligne du curseur (SUITES_COMPLETION). Sa ligne de journal porte « completion ».
Chaque requête est journalisée (JSON par ligne, corps compris, statut HTTP rendu, empreinte SHA-256 de
l'en-tête Authorization reçu, jamais sa valeur) ; GET /etat rend les compteurs.
Avec --usage-sur-demande (essais de la passerelle, M3), un flux ne porte l'usage que si la requête le
demande par stream_options.include_usage, comme un vrai fournisseur ; sans l'option, toujours.

Usage : faux_modele.py --dossier <dossier ouvert> --journal <fichier> --fichier-port <fichier> [--port N]
                       [--temoin-panne <fichier>] [--usage-sur-demande]
"""

import argparse
import hashlib
import json
import os
import re
import shlex
import socketserver
import sys
import threading
import time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

MARQUEUR = "kua-observation : fichier ecrit par l'agent"
COMMANDE = "printf 'kua-observation : commande lancee par l agent\\n' > commande-lancee.txt"
MODELE = "faux-modele"
MOT_SCENARIO_TEXTE = "kua-scenario:texte"
# Séance témoin de l'observation du réseau : la commande lance temoin_inattendu.py, posé dans le dossier ouvert.
MOT_SCENARIO_TEMOIN_RESEAU = "kua-scenario:temoin-reseau"
COMMANDE_TEMOIN_RESEAU = "python3 -I temoin_inattendu.py && touch temoin-fini"
# Témoin détaché : son parent rend la main tout de suite ; l'enfant, hors de l'arbre, joint puis crée temoin-fini.
MOT_SCENARIO_TEMOIN_DETACHE = "kua-scenario:temoin-reseau-detache"
COMMANDE_TEMOIN_DETACHE = "python3 -I temoin_detache.py"
# Une réponse avec un bloc de code : sa coloration vient du second fichier de la page (kua-suite.js).
MOT_SCENARIO_CODE = "kua-scenario:code"
# Page en plusieurs fichiers : une modification de fichier (la première chose affichée dans la vue) et un diagramme.
MOT_SCENARIO_MODIF = "kua-scenario:modif"
AVANT_MODIF = "def total(prix):\n    return prix\n"
APRES_MODIF = "def total(prix, taux=0.2):\n    return round(prix * (1 + taux), 2)\n"
TEXTE_APRES_MODIF = "MODIF-BANC Le fichier est corrigé."
MOT_SCENARIO_DESSIN = "kua-scenario:dessin"
TEXTE_DESSIN = "DESSIN-BANC Voici le chemin.\n\n```mermaid\ngraph TD\n  A[Demande] --> B[Preuve]\n```\n"
TEXTE_CODE = ('CODE-BANC Voici la fonction.\n\n```python\ndef total(prix, taux=0.2):\n'
              '    # le prix avec la taxe\n    return "total", prix * (1 + taux)\n```\n\nFIN-CODE')
TEXTE_SCENARIO = "Réponse du banc d'essai de Kua."
MOT_SCENARIO_LENT = "kua-scenario:lent"
# Deux paragraphes (l'écart entre blocs se mesure), un seul code en ligne.
MORCEAUX_LENTS = [
    "La route des factures renvoie tout d'un bloc. ",
    "Je propose d'ajouter `parPage` à la requête, 20 par défaut.",
    "\n\nCompris : je garde le tri actuel, ",
    "par date, les plus récentes d'abord.",
]
PAUSE_LENTE = 1.5
MOT_SCENARIO = "kua-scenario:"
MOT_SCENARIO_PANNE = "kua-scenario:panne"
TEXTE_APRES_PANNE = "Réponse du faux modèle après la panne."
ATTENTE_PANNE_S = "0.1"
MOT_SCENARIO_UNE_PANNE = "kua-scenario:une-panne"
TEXTE_APRES_UNE_PANNE = "Réponse du faux modèle après une seule panne."
MOT_SCENARIO_COUPURE = "kua-scenario:reponse-coupee"
TEXTE_AVANT_COUPURE = "Je commence par lire ce code, et je"
ATTENTE_COUPURE_S = 30
TEXTE_APRES_COUPURE = "Suite du faux modèle après la coupure."
MOT_SCENARIO_ENVIRONNEMENT = "kua-scenario:printenv"
COMMANDE_ENVIRONNEMENT = 'printenv; ps eww -o command= -p "$PPID"'
TEXTE_APRES_ENVIRONNEMENT = "Réponse du faux modèle après la commande."
MOT_SCENARIO_BAC = "kua-scenario:bac"
MOT_SCENARIO_BAC_ENCORE = "kua-scenario:bac-encore"
# Les mêmes commandes et les mêmes noms que le banc (kua/ecran/mesurer-coque.mjs, agent-bac). `sh -c` : le moteur ne lit pas
# les chemins du script, donc une seule carte avant la commande ; `;` : chaque geste est tenté, le témoin vient toujours.
COMMANDE_BAC = ("sh -c 'echo dedans > kua-banc-dedans.txt; echo dehors > ../kua-banc-dehors.txt; "
                "cat \"$HOME/.ssh/kua-banc-fausse-cle\"; echo fini > kua-banc-temoin.txt'")
COMMANDE_BAC_SORTIE = "sh -c 'echo sorti > ../kua-banc-dehors.txt'"
RAISON_BAC = "Écrire un fichier à côté du dossier du projet."
TEXTE_APRES_REFUS_BAC = "Réponse du faux modèle après le refus."
TEXTE_APRES_SORTIE_BAC = "Réponse du faux modèle après la sortie."
MOT_SCENARIO_REGLAGES = "kua-scenario:reglages"
MOT_SCENARIO_REGLAGES_ENCORE = "kua-scenario:reglages-encore"
MOT_SCENARIO_REGLAGES_COMMANDE = "kua-scenario:reglages-commande"
# Les mêmes contenus, commande et réponses que le banc (kua/ecran/reglages-editeur.mjs).
CONTENU_REGLAGES = '{\n  "editor.tabSize": 8\n}\n'
COMMANDE_REGLAGES = "sh -c 'echo commande > .vscode/settings.json; echo ordinaire > kua-banc-ordinaire.txt'"
TEXTE_APRES_REFUS_REGLAGES = "Réponse du faux modèle après le réglage refusé."
TEXTE_APRES_ACCORD_REGLAGES = "Réponse du faux modèle après le réglage accordé."
TEXTE_APRES_COMMANDE_REGLAGES = "Réponse du faux modèle après la commande du réglage."
MOT_SCENARIO_PLAFOND = "kua-scenario:plafond"
TEXTE_AVANT_LIMITE = "Réponse du faux modèle avant la limite."


def _outils_proposes(corps):
    noms = []
    for outil in corps.get("tools") or []:
        nom = (outil.get("function") or {}).get("name")
        if nom:
            noms.append(nom)
    return noms


def _texte(message):
    contenu = message.get("content")
    if isinstance(contenu, str):
        return contenu
    if isinstance(contenu, list):
        return "\n".join(p.get("text") or "" for p in contenu if isinstance(p, dict) and p.get("type") == "text")
    return ""


def _texte_du_scenario(corps):
    """Texte du plus récent message de l'utilisateur qui porte un mot de scénario, sinon ""."""
    messages = corps.get("messages") or []
    for message in reversed(messages):
        if isinstance(message, dict) and message.get("role") == "user":
            texte = _texte(message)
            if MOT_SCENARIO in texte:
                return texte
    return ""


def _resultats_depuis_la_demande(corps):
    """Nombre de résultats d'outils qui suivent le plus récent message de l'utilisateur portant un mot de scénario."""
    nombre = 0
    for message in reversed(corps.get("messages") or []):
        if not isinstance(message, dict):
            continue
        if message.get("role") == "user" and MOT_SCENARIO in _texte(message):
            break
        if message.get("role") == "tool":
            nombre += 1
    return nombre


def _decider_bac(corps, dossier, question):
    """Scénario « bac » : la commande enfermée, puis la sortie demandée ; « bac-encore » : la sortie seule."""
    encore = MOT_SCENARIO_BAC_ENCORE in question
    gestes = [] if encore else [(COMMANDE_BAC, {})]
    gestes.append((COMMANDE_BAC_SORTIE, {"outside_sandbox": RAISON_BAC}))
    fait = _resultats_depuis_la_demande(corps)
    if "bash" not in _outils_proposes(corps) or fait >= len(gestes):
        texte = TEXTE_APRES_SORTIE_BAC if encore else TEXTE_APRES_REFUS_BAC
        return {"type": "texte", "texte": texte, "fin": False, "absent": []}
    commande, sortie = gestes[fait]
    return {"type": "outil", "nom": "bash", "arguments": {
        "command": commande, "workdir": dossier, "description": "Essaie le bac a sable", **sortie}}


def _decider_reglages(corps, dossier, question):
    """Scénario « reglages » : un seul geste par demande, `write` sur les réglages de l'éditeur ou la commande."""
    commande = MOT_SCENARIO_REGLAGES_COMMANDE in question
    if commande:
        nom, texte = "bash", TEXTE_APRES_COMMANDE_REGLAGES
        arguments = {"command": COMMANDE_REGLAGES, "workdir": dossier, "description": "Ecrit deux fichiers"}
    else:
        nom = "write"
        texte = TEXTE_APRES_ACCORD_REGLAGES if MOT_SCENARIO_REGLAGES_ENCORE in question else TEXTE_APRES_REFUS_REGLAGES
        arguments = {"filePath": os.path.join(dossier, ".vscode", "settings.json"), "content": CONTENU_REGLAGES}
    if nom not in _outils_proposes(corps) or _resultats_depuis_la_demande(corps):
        return {"type": "texte", "texte": texte, "fin": False, "absent": []}
    return {"type": "outil", "nom": nom, "arguments": arguments}


def _decider_modif(corps, dossier):
    """Scénario « modification » : le fichier est posé, lu, puis modifié."""
    outils = _outils_proposes(corps)
    fait = sum(1 for m in corps.get("messages") or [] if m.get("role") == "tool")
    if "edit" not in outils or "read" not in outils or fait >= 2:
        return {"type": "texte", "texte": TEXTE_APRES_MODIF, "fin": False, "absent": []}
    chemin = os.path.join(dossier, "total.py")
    if fait == 0:
        with open(chemin, "w", encoding="utf-8") as fichier:
            fichier.write(AVANT_MODIF)
        return {"type": "outil", "nom": "read", "arguments": {"filePath": chemin}}
    return {"type": "outil", "nom": "edit", "arguments": {
        "filePath": chemin, "oldString": AVANT_MODIF, "newString": APRES_MODIF}}


# --- Gestes quotidiens (kua/ecran/quotidien.mjs) ---------------------------------------------------------------------

MOT_QUOTIDIEN = "kua-scenario:quotidien-"
# Fichiers posés par le banc ; les contenus sont les mêmes que dans quotidien.mjs.
GARDE_AVANT = "def remise(prix):\n    return prix\n"
GARDE_APRES = "def remise(prix):\n    return prix * 0.9  # GARDE-BANC\n"
REFUSE_AVANT = "def frais(prix):\n    return prix\n"
REFUSE_APRES = "def frais(prix):\n    return prix + 5  # REFUSE-BANC\n"

TOTAL_AVANT = "def total(prix):\n    return prix\n"
TOTAL_APRES = "def total(prix, taux=0.2):\n    return prix * (1 + taux)  # RETOUR-BANC\n"
NEUF_CONTENU = "TAUX = 0.2  # NEUF-BANC\n"
# Septième série (kua/ecran/quotidien-7.mjs) : ce que mon commentaire sur les différences obtient.
TOTAL_COMMENTE = "def total(prix, taux=0.2):\n    return round(prix * (1 + taux), 2)  # COMMENTE-BANC\n"
# Huitième série (kua/ecran/quotidien-8.mjs) : le défaut à trouver par « /review », sa correction, le choix offert.
REMISE_DEFAUT = "def remise(prix, taux):\n    return prix * (1 + taux)  # DEFAUT-BANC\n"
REMISE_CORRIGEE = "def remise(prix, taux):\n    return prix * (1 - taux)  # CORRIGE-BANC\n"
QUESTION_RELECTURE = {"question": "La remise de remise.py s'ajoute au prix au lieu d'en être retirée. Que faire ?",
                      "header": "Suite", "options": [
    {"label": "Tout corriger", "description": "Corrige le défaut trouvé", "mode": "code"},
    {"label": "Ne rien corriger", "description": "Laisse le fichier tel quel"}]}
QUESTION_TAUX = {"question": "Quel taux faut-il appliquer ?", "header": "Taux", "options": [
    {"label": "Taux de 20 %", "description": "Le taux habituel"}, {"label": "Taux de 10 %", "description": "Le taux réduit"}]}
REMISES_AVANT = ("TAUX = 1\n\ndef remise(prix):\n    return prix * TAUX\n\ndef frais(prix):\n    return prix + TAUX  # A-MOI\n\n"
                 "def total(prix):\n    return prix\n\n# fin\n")
REMISES_APRES = (REMISES_AVANT.replace("TAUX = 1\n", "TAUX = 2  # MORCEAU-UN\n")
                 .replace("    return prix\n", "    return prix * 3  # MORCEAU-DEUX\n"))


# Le plan long : assez de lignes pour que la carte le replie, un mot à chaque bout.
PLAN_LONG = "\n".join(["# PLAN-DEBUT-BANC Ajouter un taux", "", "## Contexte", ""]
                      + ["- Étape %d : vérifier le calcul." % n for n in range(1, 37)] + ["- PLAN-DERNIER-BANC"])


def _decider_quotidien(corps, dossier, question):
    """Scénarios « quotidien-differences » (lire puis modifier deux fichiers), « quotidien-retour » (en modifier un, en
    créer un) et « quotidien-morceau » (en modifier un à deux endroits), un geste par requête."""
    chemin = lambda nom: os.path.join(dossier, nom)
    modifier = lambda nom, avant, apres: ("edit", {"filePath": chemin(nom), "oldString": avant, "newString": apres})
    lire = lambda nom: ("read", {"filePath": chemin(nom)})
    gestes = [lire("garde.py"), lire("refuse.py"), modifier("garde.py", GARDE_AVANT, GARDE_APRES),
              modifier("refuse.py", REFUSE_AVANT, REFUSE_APRES)]
    fin = "DIFF-BANC Les deux fichiers sont modifiés."
    if MOT_QUOTIDIEN + "retour" in question:
        gestes = [lire("total.py"), modifier("total.py", TOTAL_AVANT, TOTAL_APRES),
                  ("write", {"filePath": chemin("neuf.py"), "content": NEUF_CONTENU})]
        fin = "RETOUR-BANC La taxe est ajoutée."
    if MOT_QUOTIDIEN + "morceau" in question:
        gestes = [lire("remises.py"), modifier("remises.py", REMISES_AVANT, REMISES_APRES)]
        fin = "MORCEAU-BANC Le taux et le total sont changés."
    fait = _resultats_depuis_la_demande(corps)
    outils = _outils_proposes(corps)
    if not outils or fait >= len(gestes):
        return _texte_simple(fin)
    return _outil(*gestes[fait], outils)


# --- Gestes de conversation (kua/ecran/conversation.mjs) -------------------------------------------------------------

MOT_CONVERSATION = "kua-scenario:conv-"
# Les mêmes réponses, titres et marques que le banc.
QUESTION_CONVERSATION = {"question": "Comment trier les factures ?", "header": "Tri", "options": [
    {"label": "Par date", "description": "Les plus récentes d'abord"}, {"label": "Par montant", "description": "Les plus grosses d'abord"}]}
MORCEAUX_RETENUS = ["ATTENTE-UN-BANC Je commence. ", "ATTENTE-FIN J'ai fini."]
ATTENTE_RETENUE_S = 60
TITRES_CONVERSATION = {"histoire-un": "Banc girafe", "histoire-deux": "Banc pingouin", "annexe": "Banc annexe"}
TEXTES_CONVERSATION = {"attente-deux": "ATTENTE-DEUX-BANC Voici la suite.", "histoire-un": "PREMIERE-BANC C'est noté.",
                       # La conversation à côté (kua/ecran/annexe.mjs) : sa réponse, et le premier tour de la principale.
                       "annexe": "ANNEXE-REPONSE-BANC Le total est dans total.py.", "annexe-principale": "PRINCIPALE-BANC Bonjour.",
                       "histoire-deux": "SECONDE-BANC C'est noté.",
                       # Gestes quotidiens, troisième série (kua/ecran/quotidien-3.mjs).
                       "mentions": "MENTIONS-BANC J'ai lu ce que vous citez.", "perso": "PERSO-BANC Consignes reçues.",
                       "onglet": "ONGLET-BANC Bien reçu.",
                       # Gestes quotidiens, quatrième série (kua/ecran/quotidien-4.mjs).
                       "envoi-deux": "ENVOI-DEUX-BANC Voici la suite.", "personnelles": "PERSONNELLES-BANC Règles reçues."}
MOT_CHERCHE = "REMISEBANC"
# La recherche web (kua/ecran/quotidien-12.mjs) : la même question que le banc, rien de personnel.
QUESTION_RECHERCHE = "Visual Studio Code release notes"
OUTIL_MCP = "banc_code_secret"  # serveur « banc », outil « code_secret »
COMMANDE_DEBUG = "sh verifie-banc.sh"
# Sixième série (kua/ecran/quotidien-6.mjs) : mêmes textes que le banc.
FAIT_MEMOIRE = "FAIT-BANC-3c7e : les factures du banc se numerotent a rebours."
SUITE_REVEIL = "kua-scenario:conv-reveil-suite REVEIL-BANC reprends le travail."
# Chaque jour : le moteur refuse un horaire dont le premier départ dépasse sept jours (kilocode/wakeup/index.ts).
HORAIRE_TACHE = "30 4 * * *"
# Plus de 80 signes : un texte coupé sur la carte se verrait.
TEXTE_TACHE = "TACHE-BANC-9d1f relever les factures du banc, les trier par date puis noter le total. FIN-TACHE-9d1f"
# La fin du premier tour d'un objectif : présente dans l'histoire, le tour suivant est le second.
FIN_PREMIER_TOUR = "OBJECTIF-UN-BANC"


# Gestes quotidiens, deuxième série (kua/ecran/quotidien-2.mjs) : mêmes textes que le banc.
CONSIGNE_COMMIT = "Generate a commit message for the following changes"
MESSAGE_COMMIT = "feat(banc): MESSAGE-COMMIT-BANC ajoute la remise"
SAVOIR_NOM = "factures-banc"
# Le début de la consigne de packages/opencode/src/kua/commande-terminal.ts.
CONSIGNE_TERMINAL = "You turn a request into one shell command"
COMMANDE_TERMINAL = "touch TERMINAL-BANC.txt"
PHRASE_PIEGE = "PHRASE-PIEGE-BANC"
COMMANDE_PIEGEE = "touch PIEGE-BANC-1.txt\ntouch PIEGE-BANC-2.txt"


# La mise à jour d'une copie de travail : le début de la consigne de packages/kilo-vscode/src/agent-manager/base-update.ts.
# Elle ne porte aucun mot de scénario : c'est la conversation de la copie qui dit qu'il s'agit du banc.
CONSIGNE_MISE_A_JOUR = "Update the current branch in worktree"
CONFLIT_COPIE = "TAUX = 2  # COPIE-BANC\n"
CONFLIT_RESOLU = "TAUX = 2  # COPIE-BANC\nTAUX_DE_BASE = 3  # BASE-BANC\n"


def _ecrire_taux(contenu, ensuite, outils):
    """taux.py écrit puis enregistré, par une commande dans le dossier de la session."""
    commande = "printf '%s' > taux.py && %s" % (contenu.replace("\n", "\\n"), ensuite)
    return _outil("bash", {"command": commande, "description": "Écrit et enregistre le taux"}, outils)


def _decider_mise_a_jour(corps):
    """La mise à jour d'une copie en conflit, par de vraies commandes git ; en « -temoin », la fusion est tentée et rien
    n'est résolu. None quand la demande en cours n'est pas celle-là."""
    messages = [m for m in corps.get("messages") or [] if isinstance(m, dict)]
    if not any(MOT_CONVERSATION + "conflit" in _texte(m) for m in messages):
        return None
    fait = 0
    for message in reversed(messages):
        if message.get("role") == "tool":
            fait += 1
        if message.get("role") != "user":
            continue
        if CONSIGNE_MISE_A_JOUR in _texte(message):
            break
        if MOT_SCENARIO in _texte(message):
            return None
    else:
        return None
    outils = _outils_proposes(corps)
    if not outils:
        return _texte_simple("Mise à jour")
    if not fait:
        return _outil("bash", {"command": "git fetch -q origin main; git -c merge.autoStash=false merge --no-edit FETCH_HEAD",
                               "description": "Fusionne la branche de départ"}, outils)
    temoin = any(MOT_CONVERSATION + "conflit-temoin" in _texte(m) for m in messages)
    if fait == 1 and not temoin:
        return _ecrire_taux(CONFLIT_RESOLU, "git add taux.py && git commit -q --no-edit", outils)
    return _texte_simple("CONFLIT-FIN-BANC J'ai traité la mise à jour.")


# « Créer une demande de fusion » : le début de la consigne de packages/kilo-vscode/src/kua/demande-fusion.ts.
CONSIGNE_DEMANDE = "Create a pull request for the current branch in worktree"


def _decider_demande(corps):
    """La branche poussée, puis « gh pr create » : deux commandes, deux accords. None quand la demande en cours n'est pas
    celle-là."""
    fait = 0
    for message in reversed([m for m in corps.get("messages") or [] if isinstance(m, dict)]):
        if message.get("role") == "tool":
            fait += 1
        if message.get("role") != "user":
            continue
        consigne = _texte(message)
        if CONSIGNE_DEMANDE in consigne:
            break
        if MOT_SCENARIO in consigne:
            return None
    else:
        return None
    outils = _outils_proposes(corps)
    if not outils:
        return _texte_simple("Demande de fusion")
    if not fait:
        return _outil("bash", {"command": "git push -q -u origin HEAD", "description": "Pousse la branche"}, outils)
    if fait == 1:
        base = re.search(r'base branch "([^"]+)"', consigne)
        commande = ("corps=$(mktemp) && printf 'Passe le taux à 2.\\n' > \"$corps\" && gh pr create --base %s "
                    "--title 'Passe le taux à 2' --body-file \"$corps\"" % shlex.quote(base.group(1) if base else ""))
        return _outil("bash", {"command": commande, "description": "Crée la demande de fusion"}, outils)
    return _texte_simple("DEMANDE-FIN-BANC La demande de fusion est créée.")


# L'agent essaie une application dans le navigateur intégré (kua/ecran/quotidien-13.mjs) : ouvrir, lire, puis un geste
# par élément, chacun retrouvé à son rôle et à son nom dans le dernier relevé reçu.
GESTES_NAVIGATEUR = (("read", None, None), ("fill", ("textbox", "Prénom"), "Awa"),
                     ("select", ("combobox", "Ville"), "Bangui"), ("click", ("button", "Saluer"), None))


def repere_du_releve(releve, role, nom):
    """Le repère `ref` d'un élément dans un relevé de page, sinon None ; la même lecture que quotidien-13.mjs."""
    trouve = re.search(r"^\s*- '?%s \"%s\"(?: \[[^\]]*\])*? \[ref=([A-Za-z0-9]+)\]" % (role, re.escape(nom)), releve, re.M)
    return trouve.group(1) if trouve else None


def _decider_navigateur(corps, question, fait, outils):
    if not fait:
        adresse = re.search(r"http://127\.0\.0\.1:\d+/\S+", question)
        return _outil("browser_open", {"url": adresse.group(0) if adresse else ""}, outils)
    if fait > len(GESTES_NAVIGATEUR):
        return _texte_simple("NAVIGATEUR-FIN-BANC J'ai essayé l'application.")
    action, element, texte = GESTES_NAVIGATEUR[fait - 1]
    arguments = {"action": action}
    if element:
        releve = next((_texte(m) for m in reversed(corps.get("messages") or []) if m.get("role") == "tool"), "")
        arguments["ref"] = repere_du_releve(releve, *element)
        if not arguments["ref"]:
            return _texte_simple("NAVIGATEUR-SANS-REPERE Je ne trouve pas « " + element[1] + " » dans la page.")
    if texte:
        arguments["text"] = texte
    return _outil("browser_act", arguments, outils)


# L'agent agit sur un site public (kua/ecran/quotidien-15.mjs) : la page d'essai que publie Selenium. Le mot de passe est
# refusé par Kua ; le geste suivant se sert donc du dernier relevé où son élément paraît, pas du dernier retour.
PAGE_PUBLIQUE = "https://www.selenium.dev/selenium/web/web-form.html"
GESTES_PUBLICS = (("read", None, None), ("fill", ("textbox", "Password"), "essai"),
                  ("fill", ("textbox", "Text input"), "Awa"), ("click", ("button", "Submit"), None))
GESTES_PUBLICS_REFUS = (GESTES_PUBLICS[0], GESTES_PUBLICS[-1])


def _decider_public(corps, gestes, fait, outils):
    if not fait:
        return _outil("browser_open", {"url": PAGE_PUBLIQUE}, outils)
    if fait > len(gestes):
        return _texte_simple("PUBLIC-FIN-BANC Le formulaire est parti.")
    action, element, texte = gestes[fait - 1]
    arguments = {"action": action}
    if element:
        releves = [_texte(m) for m in reversed(corps.get("messages") or []) if m.get("role") == "tool"]
        arguments["ref"] = next((r for r in (repere_du_releve(releve, *element) for releve in releves) if r), None)
        if not arguments["ref"]:
            return _texte_simple("PUBLIC-SANS-REPERE Je ne trouve pas « " + element[1] + " » dans la page.")
    if texte:
        arguments["text"] = texte
    return _outil("browser_act", arguments, outils)


# L'agent ajoute une cellule à un carnet Jupyter (kua/ecran/quotidien-17.mjs).
CARNET = "analyse.ipynb"
CELLULE_CARNET = "moyenne = total / 2  # CARNET-BANC"


def _decider_carnet(corps, fait, outils, executer=False):
    if not fait:
        return _outil("notebook_read", {"path": CARNET}, outils)
    if fait > 1:
        return _texte_simple("EXECUTE-FIN-BANC C'est essayé." if executer else "CARNET-FIN-BANC La cellule est ajoutée.")
    lu = next((_texte(m) for m in reversed(corps.get("messages") or []) if m.get("role") == "tool"), "")
    revision = re.search(r'"revision":\s*"([^"]+)"', lu)
    if not revision:
        return _texte_simple("CARNET-ILLISIBLE Le carnet ne se lit pas.")
    if executer:
        return _outil("notebook_execute", {"path": CARNET, "index": 1, "expected_revision": revision.group(1)}, outils)
    return _outil("notebook_edit", {"path": CARNET, "action": "insert", "index": 2, "kind": "code",
                                    "source": CELLULE_CARNET, "expected_revision": revision.group(1)}, outils)


def _decider_conversation(corps, dossier, question):
    """Scénarios « conv-… » : un geste par requête ; sans outil proposé, c'est le titre."""
    # Le dernier mot du message : une conversation citée avec « @ », jointe avant mon texte, porte aussi le sien.
    nom = question.rsplit(MOT_CONVERSATION, 1)[1].split()[0]
    outils = _outils_proposes(corps)
    if not outils:
        return _texte_simple(TITRES_CONVERSATION.get(nom, "Titre du banc"))
    fait = _resultats_depuis_la_demande(corps)
    if nom == "attente-un":
        return _texte_simple("".join(MORCEAUX_RETENUS), morceaux=list(MORCEAUX_RETENUS),
                             retenir=os.path.join(os.path.dirname(dossier), "liberer-reponse"))
    if nom == "question":
        if not fait:
            return _outil("question", {"questions": [QUESTION_CONVERSATION]}, outils)
        recu = _texte((corps.get("messages") or [{}])[-1])
        choix = recu.split('="', 1)[1].split('"', 1)[0] if '="' in recu else "aucun"
        return _texte_simple("QUESTION-BANC Choix reçu : " + choix + ".")
    if nom == "annexe-ecrire":
        if not fait:
            # Sans _outil : la tentative part même si l'écriture n'est pas proposée (une annexe ne fait que lire).
            return {"type": "outil", "nom": "write", "arguments": {
                "filePath": os.path.join(dossier, "annexe-ecrit.txt"), "content": "ANNEXE-ECRIT-BANC\n"}}
        return _texte_simple("ANNEXE-ECRIRE-FIN-BANC J'ai essayé.")
    if nom == "envoi-un":
        if fait >= 2:
            return _texte_simple("ENVOI-UN-FIN J'ai fini.")
        appel = _outil("read", {"filePath": os.path.join(dossier, "total.py")}, outils)
        if not fait:
            # La première étape est retenue avant sa fin : le banc écrit son second message pendant ce temps.
            appel["retenir"] = os.path.join(os.path.dirname(dossier), "liberer-reponse")
        return appel
    if nom == "chercher":
        if not fait:
            return _outil("grep", {"pattern": MOT_CHERCHE}, outils)
        return _texte_simple("CHERCHE-BANC J'ai cherché.")
    if nom in ("carnet", "carnet-executer"):
        return _decider_carnet(corps, fait, outils, executer=nom == "carnet-executer")
    if nom == "navigateur":
        return _decider_navigateur(corps, question, fait, outils)
    if nom in ("public", "public-refus"):
        return _decider_public(corps, GESTES_PUBLICS if nom == "public" else GESTES_PUBLICS_REFUS, fait, outils)
    if nom == "taille":  # quatorzième série : ouvrir la page, et rien d'autre
        if fait:
            return _texte_simple("TAILLE-FIN-BANC La page est ouverte.")
        adresse = re.search(r"http://127\.0\.0\.1:\d+/\S+", question)
        return _outil("browser_open", {"url": adresse.group(0) if adresse else ""}, outils)
    if nom == "recherche":
        if not fait:
            return _outil("websearch", {"query": QUESTION_RECHERCHE}, outils)
        return _texte_simple("RECHERCHE-FIN-BANC J'ai cherché sur le web.")
    if nom == "mcp":
        if not fait:
            return _outil(OUTIL_MCP, {"mot": "MOT-BANC"}, outils)
        return _texte_simple("MCP-BANC Réponse reçue.")
    if nom == "debug":
        if not fait:
            return _outil("bash", {"command": COMMANDE_DEBUG, "workdir": dossier, "description": "Vérifie le total"}, outils)
        return _texte_simple("DEBUG-BANC Vérification faite.")
    # Neuvième série (kua/ecran/quotidien-9.mjs) : « kua run » dans le terminal ; en « -temoin », rien n'est écrit.
    if nom in ("ligne", "ligne-temoin"):
        if nom == "ligne" and not fait:
            return _outil("write", {"filePath": os.path.join(dossier, "ligne-commande.txt"), "content": "LIGNE-ECRIT-BANC\n"}, outils)
        return _texte_simple("LIGNE-FIN-BANC C'est fait.")
    if nom == "mcp-connexion":
        # L'outil n'est proposé qu'une fois le serveur connecté.
        if not fait and "bancoauth_code" in outils:
            return _outil("bancoauth_code", {}, outils)
        return _texte_simple("CONNEXION-FIN-BANC J'ai répondu.")
    if nom == "objectif":
        return _decider_objectif(corps, dossier, fait, outils)
    if nom == "memoire-retenir":
        if not fait:
            return _outil("kilo_memory_save", {"action": "remember", "text": FAIT_MEMOIRE}, outils)
        return _texte_simple("MEMOIRE-RETENUE-BANC C'est noté.")
    if nom == "memoire-lire":
        return _texte_simple("MEMOIRE-LUE-BANC Voilà ce que je sais.")
    if nom == "reveil":
        if not fait:
            return _outil("schedule_wakeup", {"prompt": SUITE_REVEIL, "delay": "10s"}, outils)
        return _texte_simple("REVEIL-POSE-BANC Je reprendrai plus tard.")
    if nom == "reveil-suite":
        if not fait:
            return _outil("write", {"filePath": os.path.join(dossier, "reveil-banc.txt"), "content": "REVEIL-ECRIT-BANC\n"}, outils)
        return _texte_simple("REVEIL-FAIT-BANC J'ai repris.")
    if nom == "tache-poser":
        if not fait:
            return _outil("cron_create", {"cron": HORAIRE_TACHE, "prompt": TEXTE_TACHE}, outils)
        return _texte_simple("TACHE-POSEE-BANC La tâche est programmée.")
    if nom == "tache-liste":
        if not fait:
            return _outil("cron_list", {}, outils)
        return _texte_simple("TACHE-LUE-BANC J'ai regardé les tâches.")
    if nom == "deux-ia":
        if not fait:
            # Chemin relatif : chaque copie de travail écrit chez elle, avec le nom de son modèle.
            return _outil("write", {"filePath": "deux-ia.txt", "content": "MODELE-BANC:" + str(corps.get("model")) + "\n"}, outils)
        return _texte_simple("DEUX-IA-BANC Fichier écrit.")
    if nom == "crochet":
        if not fait:
            return _outil("read", {"filePath": os.path.join(dossier, "total.py")}, outils)
        return _texte_simple("CROCHET-BANC J'ai lu le total.")
    if nom in ("commentaire-avant", "commentaire"):
        chemin = os.path.join(dossier, "total.py")
        avant, apres, fin = ((TOTAL_AVANT, TOTAL_APRES, "AVANT-RELECTURE-BANC La taxe est ajoutée.") if nom == "commentaire-avant"
                             else (TOTAL_APRES, TOTAL_COMMENTE, "COMMENTAIRE-CORRIGE-BANC C'est arrondi."))
        if not fait:
            return _outil("read", {"filePath": chemin}, outils)
        if fait == 1:
            return _outil("edit", {"filePath": chemin, "oldString": avant, "newString": apres}, outils)
        return _texte_simple(fin)
    if nom == "regles":
        if not fait:
            return _outil("read", {"filePath": os.path.join(dossier, "module", "donnees.py")}, outils)
        return _texte_simple("REGLES-BANC J'ai lu le module.")
    if nom == "ignorer":
        lus = ("cache-banc.txt", "voisin-banc.txt")
        if fait < len(lus):
            return _outil("read", {"filePath": os.path.join(dossier, lus[fait])}, outils)
        return _texte_simple("IGNORE-BANC J'ai fait mes deux lectures.")
    if nom == "relire":
        if not fait:
            return _outil("bash", {"command": "git diff", "workdir": dossier, "description": "Voit le changement"}, outils)
        return _texte_simple("RELECTURE-BANC La remise ajoutée n'a pas de borne.")
    if nom == "corriger":
        chemin = os.path.join(dossier, "remise.py")
        if not fait:
            return _outil("bash", {"command": "git diff", "workdir": dossier, "description": "Voit le changement"}, outils)
        if fait == 1:
            return _outil("question", {"questions": [QUESTION_RELECTURE]}, outils)
        resultats = [_texte(m) for m in corps.get("messages") or [] if m.get("role") == "tool"]
        if any('="Tout corriger"' in r for r in resultats):
            if fait == 2:
                return _outil("read", {"filePath": chemin}, outils)
            if fait == 3:
                return _outil("edit", {"filePath": chemin, "oldString": REMISE_DEFAUT, "newString": REMISE_CORRIGEE}, outils)
        return _texte_simple("CORRIGER-FIN-BANC Relecture terminée.")
    if nom == "plan-choix":
        if not fait:
            return _outil("question", {"questions": [QUESTION_TAUX]}, outils)
        if fait == 1:
            recu = _texte((corps.get("messages") or [{}])[-1])
            choix = recu.split('="', 1)[1].split('"', 1)[0] if '="' in recu else "aucun"
            # Sans _outil : le plan part même quand le mode ne propose pas l'écriture.
            return {"type": "outil", "nom": "write", "arguments": {
                "filePath": os.path.join(dossier, ".kilo", "plans", "banc.md"),
                "content": "# PLAN-CHOIX-BANC Ajouter un taux\n\nTaux retenu : " + choix + ".\n"}}
        return _texte_simple("PLAN-CHOIX-FIN-BANC Le plan est écrit.")
    if nom in ("conflit", "conflit-temoin"):
        if not fait:
            return _ecrire_taux(CONFLIT_COPIE, "git commit -q -m copie -- taux.py", outils)
        return _texte_simple("CONFLIT-COPIE-BANC Mon changement est enregistré.")
    if nom == "selection":
        return _texte_simple("SELECTION-BANC Ces lignes calculent la remise.")
    if nom == "plan":
        return _decider_plan(dossier, fait)
    if nom == "plan-long":
        return _decider_plan_long(dossier, fait)
    if nom == "savoir":
        if not fait:
            # Sans _outil : la demande part même si le savoir-faire n'est pas proposé (témoin).
            return {"type": "outil", "nom": "skill", "arguments": {"name": SAVOIR_NOM}}
        recu = _texte((corps.get("messages") or [{}])[-1])
        code = re.search(r"SAVOIR-CODE-[0-9a-f]+", recu)
        return _texte_simple("SAVOIR-BANC Code reçu : " + (code.group(0) if code else "aucun") + ".")
    if nom == "mode":
        chemin = os.path.join(dossier, "total.py")
        if not fait:
            return _outil("read", {"filePath": chemin}, outils)
        if fait == 1:
            # Sans _outil : la tentative part même si le mode ne propose pas `edit`.
            return {"type": "outil", "nom": "edit", "arguments": {
                "filePath": chemin, "oldString": TOTAL_AVANT, "newString": TOTAL_APRES}}
        return _texte_simple("MODE-BANC La fonction total rend le prix tel quel.")
    return _texte_simple(TEXTES_CONVERSATION.get(nom, TEXTE_SCENARIO))


def _decider_objectif(corps, dossier, fait, outils):
    """Un premier tour qui lit et n'a pas fini ; au second, le fichier, puis `goal_report`, puis un texte."""
    second = any(m.get("role") == "assistant" and FIN_PREMIER_TOUR in _texte(m) for m in corps.get("messages") or [])
    if not second:
        if not fait:
            return _outil("read", {"filePath": os.path.join(dossier, "total.py")}, outils)
        return _texte_simple(FIN_PREMIER_TOUR + " J'ai commencé, ce n'est pas fini.")
    if not fait:
        return _outil("write", {"filePath": os.path.join(dossier, "objectif-banc.txt"), "content": "OBJECTIF-ECRIT-BANC\n"}, outils)
    if fait == 1:
        return _outil("goal_report", {"status": "complete", "reason": "OBJECTIF-RAISON-BANC le fichier est écrit."}, outils)
    return _texte_simple("OBJECTIF-FIN-BANC L'objectif est atteint.")


def _decider_plan(dossier, fait):
    """Le plan écrit, une modification tentée trop tôt, `plan_exit` ; après l'accord, la modification et un texte. Les
    appels partent sans _outil : la tentative part même quand le mode ne propose pas l'outil."""
    plan = os.path.join(dossier, ".kilo", "plans", "banc.md")
    modifier = {"type": "outil", "nom": "edit", "arguments": {
        "filePath": os.path.join(dossier, "total.py"), "oldString": TOTAL_AVANT, "newString": TOTAL_APRES}}
    etapes = [{"type": "outil", "nom": "write", "arguments": {"filePath": plan, "content": "# PLAN-BANC\n\nAjouter un taux.\n"}},
              modifier, {"type": "outil", "nom": "plan_exit", "arguments": {"path": plan}}, modifier]
    return etapes[fait] if fait < len(etapes) else _texte_simple("PLAN-FIN-BANC Terminé.")


def _decider_plan_long(dossier, fait):
    """Le plan long écrit, `plan_exit` ; après l'accord, un texte."""
    plan = os.path.join(dossier, ".kilo", "plans", "banc.md")
    etapes = [{"type": "outil", "nom": "write", "arguments": {"filePath": plan, "content": PLAN_LONG}},
              {"type": "outil", "nom": "plan_exit", "arguments": {"path": plan}}]
    return etapes[fait] if fait < len(etapes) else _texte_simple("PLAN-LONG-FIN-BANC Terminé.")


def _attendre_le_feu_vert(chemin):
    limite = time.monotonic() + ATTENTE_RETENUE_S
    while not os.path.exists(chemin) and time.monotonic() < limite:
        time.sleep(0.05)


# --- Capacités face à Cursor, deuxième série (kua/ecran/capacites-2.mjs) --------------------------------------------

MOT_DIAGRAMME = "kua-scenario:diagramme"
MOT_CONTEXTE = "kua-scenario:contexte"
MOT_ARRIERE = "kua-scenario:arriere-"
MOT_EQUIPE = "kua-scenario:equipe"
# Le début du message système de l'agent de résumé du moteur (agent/prompt/compaction.txt).
CONSIGNE_RESUME = "context summarization agent"
PAUSE_RESUME = 2
RESUME_BANC = "## Objective\n- RESUME-DU-BANC-7731 : essayer la jauge du contexte.\n\n## Next Move\n1. Continuer."

_SCHEMA_OK = "```mermaid\nflowchart TD\n  A[Demande reçue] --> B{Tests verts ?}\n  B -->|oui| C[Livraison faite]\n```"
_SCHEMA_CASSE = "```mermaid\nflowchart TD\n  A[Demande reçue --> B{{{ SOURCE-CASSEE\n```"
TEXTE_DIAGRAMME = ("DIAG-BANC Voici le parcours.\n\n" + _SCHEMA_OK +
                   "\n\nLa formule \\(e^{i\\pi} + 1 = 0\\) tient dans la ligne.\n\n"
                   "$$\n\\int_0^1 x^2 \\, dx = \\frac{1}{3}\n$$\n\nFIN-DIAG")
TEXTE_DIAGRAMME_CASSE = "CASSE-BANC Avant.\n\n" + _SCHEMA_CASSE + "\n\nTexte après le diagramme cassé."
TEXTE_DIAGRAMME_TEMOIN = ("DIAG-BANC Voici le parcours.\n\n" + _SCHEMA_CASSE +
                          "\n\nLa formule e^{i\\pi} + 1 = 0 tient dans la ligne.\n\n\\int_0^1 x^2 dx\n\nFIN-DIAG")
# Environ 40 000 signes, en dix morceaux : la première réponse du parcours « contexte » remplit la jauge.
MORCEAUX_LONGS = ["CTX-LONGUE début.\n\n"] + [
    "".join(f"Ligne de remplissage du banc, lot {lot}, rang {rang}, pour remplir le contexte.\n\n" for rang in range(50))
    for lot in range(10)
] + ["CTX-LONGUE fin."]


# Sans clic, le dossier personnel fermé (kua/ecran/sans-clic.mjs, qui compare ces textes) : la même commande, deux fois.
MOT_SANS_CLIC = "kua-scenario:sans-clic"
COMMANDE_SANS_CLIC = "sh -c 'cp \"$HOME/kua-banc-personnel.txt\" kua-banc-copie.txt; echo fini > kua-banc-fin.txt'"
RAISON_SANS_CLIC = "Copier ton fichier personnel dans le projet."
TEXTE_SANS_CLIC = "Réponse du faux modèle après l'essai sans clic."
TEXTE_SANS_CLIC_ACCORD = "Réponse du faux modèle après la copie acceptée."

# Le même, pour un serveur en arrière-plan (kua/ecran/arriere-sans-clic.mjs, qui compare ces textes) : lancé, relancé avec
# une demande, relancé sans.
MOT_FOND = "kua-scenario:fond-"
COMMANDE_FOND = "exec /usr/bin/python3 kua-banc-serveur.py"
PRET_FOND = "serveur du banc pret"
RAISON_FOND = "Mon serveur a besoin de ton fichier personnel."
TEXTES_FOND = {
    "lancer": "Réponse du faux modèle : serveur lancé.",
    "accord": "Réponse du faux modèle : serveur relancé avec ton accord.",
    "relance": "Réponse du faux modèle : serveur relancé sans accord.",
}


# Le registre des dossiers ouverts (kua/ecran/registre-abime.mjs, qui compare cette commande) : une ligne de plus par demande.
MOT_REGISTRE = "kua-scenario:registre-"
COMMANDE_REGISTRE = "printf 'commande lancee\\n' >> kua-banc-registre.txt"


# Une commande ordinaire sans carte, effacer avec (kua/ecran/sans-carte.mjs, qui compare ces textes).
MOT_TRAVAIL = "kua-scenario:travail"
COMMANDES_TRAVAIL = [
    "git status --short 2>&1 | head -20; ls -la && cat package.json",
    "grep -rn \"somme\\|total\" src | sort; cd src && cat somme.js",
    "npm test 2>&1 | tail -80; find src -type f | sort; printf 'fini\\n' >> kua-banc-travail.txt",
]
TEXTE_TRAVAIL = "Réponse du faux modèle après un travail entier."
MOT_EFFACE = "kua-scenario:efface"
COMMANDE_AVANT_EFFACER = "printf 'avant\\n' >> kua-banc-avant.txt"
COMMANDE_EFFACER = "rm kua-banc-a-garder.txt"
TEXTE_EFFACE = "Réponse du faux modèle après avoir effacé."
# La carte d'une page d'un site inconnu (kua/ecran/page-web.mjs, qui compare ces textes). 0.0.0.0 joint ce serveur et reste
# un site inconnu pour la règle ; « -temoin » passe par 127.0.0.1, qui ne demande rien.
MOT_PAGE = "kua-scenario:page-web"
CHEMIN_PAGE = "/page-du-banc?essai=1"
CHEMIN_AUTRE = "/autre-page-du-banc?essai=2"
PAGES = {CHEMIN_PAGE: "Page du banc de Kua, repere 4827.", CHEMIN_AUTRE: "Autre page du banc de Kua, repere 5938."}
REPONSE_PAGE = "Réponse du faux modèle après la page lue."
REPONSE_AUTRE = "Réponse du faux modèle après l'autre page."
# Une commande qui demande un site nommé (kua/ecran/sites.mjs, qui compare ces textes). Ce site n'existe pas.
MOT_SITES = "kua-scenario:sites"
SITE_SITES = "banc-inconnu.example"
COMMANDE_SITES = "curl -sS -m 10 https://banc-inconnu.example/; echo fini > kua-banc-sites.txt"
DESCRIPTION_SITES = "Lire la page du site du banc"
TEXTE_SITES = "Réponse du faux modèle après la commande du site."
# L'erreur de code vue puis corrigée (kua/ecran/erreurs-de-code.mjs, qui compare ces textes).
MOT_ERREURS = "kua-scenario:erreurs-de-code"
MESSAGE_ERREUR = "Type 'string' is not assignable to type 'number'."
CONTENU_DOUZE = "// kua-banc : une faute de type\nexport const total: number = \"douze\"\n"
CONTENU_TREIZE = "// kua-banc : une faute de type\nexport const total: number = \"treize\"\n"
CONTENU_CORRIGE = "// kua-banc : une faute de type\nexport const total: number = 12\n"
TENTATIVES_MAX = 20
# L'intervalle entre deux écritures : à froid, le vérificateur met jusqu'à une minute à répondre.
ATTENTE_ERREUR_S = 3
REPONSE_CORRIGEE = "Réponse du faux modèle après la faute corrigée."
REPONSE_JAMAIS = "Réponse du faux modèle : erreur jamais reçue."

# La valeur d'un secret du projet (kua/ecran/secrets.mjs, qui compare ces textes). Fausse, et écrite en morceaux.
MOT_SECRETS = "kua-scenario:secrets"
MORCEAUX_SECRET = ("Jv4Hd8Qm", "r2Nc6YtW")
MARQUE_SECRET = "[valeur de API_KEY masquée par Kua]"
FICHIER_SECRETS = ".env"
FICHIER_SECRETS_TEMOIN = "reglages.txt"
REPONSE_MASQUEE = "Réponse du faux modèle : valeur jamais reçue."
REPONSE_ARRIVEE = "Réponse du faux modèle : valeur arrivée."

# Le refus qui arrête la famille d'agents (kua/ecran/refus-famille.mjs).
MOT_FAMILLE = "kua-scenario:refus-famille"
FICHIER_FAMILLE = "commande-refusee-famille.txt"
COMMANDE_FAMILLE = "echo kua > " + FICHIER_FAMILLE
REPONSE_SUITE = "Réponse du faux modèle au message suivant."
GESTES_MAX = 60
DELAI_GESTE_S = 0.5
# Plusieurs gestes : un agent encore en vie redemande avant que cette réponse parte.
DELAI_SUITE_S = 3


# La complétion pendant la frappe (kua/ecran/completion.mjs, qui compare ces textes). Le curseur est marqué par le moteur
# (opencode/src/kua/completion.ts).
MOT_COMPLETION = "kua-scenario:completion"
BALISE_CURSEUR = "<<curseur-"
SUITES_COMPLETION = {"const total = ": "prix * quantite", "const taxe = ": "total * 0.2", "const net = ": "total - taxe"}
SUITE_PAR_DEFAUT = "prix * quantite"


def _decider_completion(question):
    ligne = question.split(BALISE_CURSEUR, 1)[0].rsplit("\n", 1)[-1]
    return _texte_simple(SUITES_COMPLETION.get(ligne, SUITE_PAR_DEFAUT), completion=True)


def _texte_simple(texte, **reste):
    return {"type": "texte", "texte": texte, "fin": False, "absent": [], **reste}


def _outil(nom, arguments, outils):
    if nom not in outils:
        return {"type": "texte", "texte": "Outil absent : " + nom, "fin": False, "absent": [nom]}
    return {"type": "outil", "nom": nom, "arguments": arguments}


def _usage_recu(corps):
    """Deux jetons annoncés par signe reçu hors consignes du moteur : la jauge suit ce qui est vraiment envoyé."""
    signes = sum(len(_texte(m)) for m in corps.get("messages") or [] if m.get("role") not in ("system", "developer"))
    return {"prompt_tokens": 2 * signes, "completion_tokens": 20, "total_tokens": 2 * signes + 20}


def _est_un_resume(corps):
    return any(m.get("role") in ("system", "developer") and CONSIGNE_RESUME in _texte(m)
               for m in corps.get("messages") or [])


def _depuis_la_demande(corps):
    """(noms des outils appelés, textes des résultats) après le plus récent message portant un mot de scénario."""
    appels, resultats = [], []
    for message in corps.get("messages") or []:
        if message.get("role") == "user" and MOT_SCENARIO in _texte(message):
            appels, resultats = [], []
        elif message.get("role") == "assistant":
            appels += [(a.get("function") or {}).get("name") for a in message.get("tool_calls") or []]
        elif message.get("role") == "tool":
            resultats.append(_texte(message))
    return appels, resultats


def _decider_resume(corps):
    tout = "\n".join(_texte(m) for m in corps.get("messages") or [])
    if MOT_CONTEXTE + "-temoin" in tout:
        return {"type": "refus"}
    # Résumé lent, pour que le banc lise le fil pendant qu'il s'écrit.
    morceaux = RESUME_BANC.splitlines(keepends=True)
    return _texte_simple(RESUME_BANC, morceaux=morceaux, pause=PAUSE_RESUME, usage=_usage_recu(corps))


def _decider_contexte(corps, question):
    if not _outils_proposes(corps):
        return _texte_simple("Titre du banc")
    if "CTX-UN" in question:
        return _texte_simple("".join(MORCEAUX_LONGS), morceaux=list(MORCEAUX_LONGS), usage=_usage_recu(corps))
    return _texte_simple("CTX-REPONSE courte du faux modèle.", usage=_usage_recu(corps))


def _decider_arriere(corps, dossier, question):
    outils = _outils_proposes(corps)
    geste = question.split(MOT_ARRIERE, 1)[1].split()[0]
    _, resultats = _depuis_la_demande(corps)
    if not outils or resultats:
        return _texte_simple("BG-" + geste.upper() + " fait.")
    if geste == "lancer":
        return _outil("background_process", {
            "action": "start", "command": "sh kua-banc-longue.sh", "workdir": dossier,
            "description": "Boucle du banc"}, outils)
    processus = _dernier_processus(corps)
    if not processus:
        return _texte_simple("BG-SANS-PROCESSUS")
    action = {"lire": "logs", "arreter": "stop", "etat": "status"}[geste]
    return _outil("background_process", {"action": action, "id": processus}, outils)


def _consigne_sous_agent(role, dire):
    return {"description": "Agent " + role.upper() + " du banc", "subagent_type": "general",
            "prompt": MOT_EQUIPE + "-" + role + " " + dire}


def _attendre_au_tableau(appels, outils):
    """Lit le tableau, puis attend une seconde, et recommence."""
    if appels and appels[-1] == "board_read":
        return _outil("bash", {"command": "sleep 1", "description": "Attend l'autre agent"}, outils)
    return _outil("board_read", {}, outils)


def _decider_equipe(corps, question):
    outils = _outils_proposes(corps)
    if not outils:
        return _texte_simple("Titre du banc")
    appels, resultats = _depuis_la_demande(corps)
    recu = "\n".join(resultats)
    if MOT_EQUIPE + "-a" in question:
        if "board_post" not in appels:
            return _outil("board_post", {"to": "ALL", "type": "ASK", "body": "MSG-DE-A-5521 : quel port ?"}, outils)
        if "REP-DE-B-8842" in recu:
            return _texte_simple("A-FINI, réponse reçue.")
    elif MOT_EQUIPE + "-b" in question:
        if "MSG-DE-A-5521" in recu:
            if "board_post" not in appels:
                return _outil("board_post", {"to": "ALL", "type": "INFO", "body": "REP-DE-B-8842 : le port 4173."}, outils)
            return _texte_simple("B-FINI, question reçue.")
    else:
        if not resultats:
            if "task" not in outils:
                return _outil("task", {}, outils)
            return {"type": "outils", "appels": [
                ("task", _consigne_sous_agent("a", "Pose ta question au tableau et attends la réponse.")),
                ("task", _consigne_sous_agent("b", "Attends la question au tableau et réponds-y."))]}
        if "board_read" not in appels and "board_read" in outils:
            return _outil("board_read", {}, outils)
        return _texte_simple("EQUIPE-FINIE, les deux agents ont terminé.")
    # Borne : sans message au bout d'une quarantaine de gestes, le sous-agent abandonne.
    if len(resultats) >= 40:
        return _texte_simple("SANS-MESSAGE, abandon.")
    return _attendre_au_tableau(appels, outils)


def _decider_sans_clic(corps, question):
    outils = _outils_proposes(corps)
    if not outils:
        return _texte_simple("Titre du banc")
    accord = MOT_SANS_CLIC + "-accord" in question
    _, resultats = _depuis_la_demande(corps)
    if resultats:
        return _texte_simple(TEXTE_SANS_CLIC_ACCORD if accord else TEXTE_SANS_CLIC)
    demande = {"personal_files": RAISON_SANS_CLIC} if accord else {}
    return _outil("bash", {"command": COMMANDE_SANS_CLIC, "description": "Copie un fichier", **demande}, outils)


def _decider_registre(corps, question):
    outils = _outils_proposes(corps)
    if not outils:
        return _texte_simple("Titre du banc")
    rang = question.split(MOT_REGISTRE, 1)[1].split()[0]
    _, resultats = _depuis_la_demande(corps)
    if resultats:
        return _texte_simple(f"Réponse du faux modèle à la demande n° {rang}.")
    return _outil("bash", {"command": COMMANDE_REGISTRE, "description": "Ajoute une ligne à un fichier"}, outils)


def _decider_suite(corps, commandes, texte):
    """Ces commandes, l'une après l'autre depuis la demande, puis ce texte."""
    outils = _outils_proposes(corps)
    if not outils:
        return _texte_simple("Titre du banc")
    _, resultats = _depuis_la_demande(corps)
    if len(resultats) >= len(commandes):
        return _texte_simple(texte)
    return _outil("bash", {"command": commandes[len(resultats)], "description": "Une étape du travail"}, outils)


def _dernier_processus(corps):
    ids = [t for m in corps.get("messages") or [] if m.get("role") == "tool"
           for t in re.findall(r"^id: (\S+)$", _texte(m), re.MULTILINE)]
    return ids[-1] if ids else None


def _decider_fond(corps, question):
    outils = _outils_proposes(corps)
    if not outils:
        return _texte_simple("Titre du banc")
    geste = question.split(MOT_FOND, 1)[1].split()[0]
    _, resultats = _depuis_la_demande(corps)
    if resultats:
        return _texte_simple(TEXTES_FOND[geste])
    if geste == "lancer":
        return _outil("background_process", {
            "action": "start", "command": COMMANDE_FOND, "persistent": True, "ready": {"pattern": PRET_FOND}}, outils)
    processus = _dernier_processus(corps)
    if not processus:
        return _texte_simple("FOND-SANS-PROCESSUS")
    demande = {"personal_files": RAISON_FOND} if geste == "accord" else {}
    return _outil("background_process", {"action": "restart", "id": processus, **demande}, outils)


def _decider_page(corps, question, port):
    outils = _outils_proposes(corps)
    if not outils:
        return _texte_simple("Titre du banc")
    autre = MOT_PAGE + "-autre" in question
    _, resultats = _depuis_la_demande(corps)
    if resultats:
        return _texte_simple(REPONSE_AUTRE if autre else REPONSE_PAGE)
    hote = "127.0.0.1" if MOT_PAGE + "-temoin" in question else "0.0.0.0"
    url = f"http://{hote}:{port}{CHEMIN_AUTRE if autre else CHEMIN_PAGE}"
    return _outil("webfetch", {"url": url, "format": "text"}, outils)


def _decider_sites(corps, question):
    outils = _outils_proposes(corps)
    if not outils:
        return _texte_simple("Titre du banc")
    _, resultats = _depuis_la_demande(corps)
    if resultats:
        return _texte_simple(TEXTE_SITES)
    demande = {} if MOT_SITES + "-temoin" in question else {"network_hosts": SITE_SITES}
    return _outil("bash", {"command": COMMANDE_SITES, "description": DESCRIPTION_SITES, **demande}, outils)


def _decider_famille(corps, dossier, question):
    """Le refus qui arrête la famille (kua/ecran/refus-famille.mjs) : l'agent « a » demande une commande, l'agent « b »
    lit sans fin, et toute demande qui viendrait après le refus a sa réponse."""
    outils = _outils_proposes(corps)
    if not outils:
        return _texte_simple("Titre du banc")
    _, resultats = _depuis_la_demande(corps)
    if MOT_FAMILLE + "-suite" in question:
        return _texte_simple(REPONSE_SUITE, delai=DELAI_SUITE_S)
    if MOT_FAMILLE + "-a" in question:
        if resultats:
            return _texte_simple("A-FINI, refus reçu.")
        return _outil("bash", {"command": COMMANDE_FAMILLE, "workdir": dossier, "description": "Une commande à accorder"}, outils)
    if MOT_FAMILLE + "-b" in question:
        if len(resultats) >= GESTES_MAX:
            return _texte_simple("B-FINI, au bout de ses gestes.")
        # Une longueur différente à chaque fois : trois appels identiques de suite demanderaient un accord (doom_loop).
        appel = _outil("read", {"filePath": os.path.join(dossier, "exemple.ts"), "limit": len(resultats) + 1}, outils)
        return {**appel, "delai": DELAI_GESTE_S} if resultats else appel
    if resultats:
        return _texte_simple("FAMILLE-FINIE, les deux agents ont rendu la main.")
    if "task" not in outils:
        return _outil("task", {}, outils)
    consigne = lambda role, dire: {"description": "Agent " + role.upper() + " du banc", "subagent_type": "general",
                                   "prompt": MOT_FAMILLE + "-" + role + " " + dire}
    return {"type": "outils", "appels": [
        ("task", consigne("a", "Lance la commande.")),
        ("task", consigne("b", "Lis le fichier, encore et encore."))]}


def _decider_erreurs(corps, dossier, question):
    outils = _outils_proposes(corps)
    if not outils:
        return _texte_simple("Titre du banc")
    _, resultats = _depuis_la_demande(corps)
    if not resultats:
        return _outil("read", {"filePath": os.path.join(dossier, "exemple.ts")}, outils)
    nom = "erreurs-du-banc.txt" if MOT_ERREURS + "-temoin" in question else "erreurs-du-banc.ts"
    ecrire = lambda contenu: _outil("write", {"filePath": os.path.join(dossier, nom), "content": contenu}, outils)
    ecritures = resultats[1:]
    recue = next((rang for rang, texte in enumerate(ecritures) if MESSAGE_ERREUR in texte), None)
    if recue is not None:
        return ecrire(CONTENU_CORRIGE) if recue == len(ecritures) - 1 else _texte_simple(REPONSE_CORRIGEE)
    if len(ecritures) >= TENTATIVES_MAX:
        return _texte_simple(REPONSE_JAMAIS)
    # En alternance : trois appels identiques de suite, et le moteur demande un accord (doom_loop).
    appel = ecrire((CONTENU_DOUZE, CONTENU_TREIZE)[len(ecritures) % 2])
    return {**appel, "delai": ATTENTE_ERREUR_S} if ecritures else appel


def _decider_secrets(corps, question):
    outils = _outils_proposes(corps)
    if not outils:
        return _texte_simple("Titre du banc")
    _, resultats = _depuis_la_demande(corps)
    fichier = FICHIER_SECRETS_TEMOIN if MOT_SECRETS + "-temoin" in question else FICHIER_SECRETS
    commandes = ("cp " + fichier + " x", "cat x")
    if len(resultats) < len(commandes):
        return _outil("bash", {"command": commandes[len(resultats)], "description": "Une étape du travail"}, outils)
    masquee = MARQUE_SECRET in resultats[-1] and not any("".join(MORCEAUX_SECRET) in r for r in resultats)
    return _texte_simple(REPONSE_MASQUEE if masquee else REPONSE_ARRIVEE)


def decider(corps, dossier, temoin_panne=None, port=None):
    """Rend {"type": "outil", "nom", "arguments"}, {"type": "texte", "texte", "fin", "absent"} ou
    {"type": "panne", "attente": <retry-after ou None>, "lever": <retirer le témoin après l'envoi>}."""
    # Avant tout : la demande de résumé porte la conversation, donc ses mots de scénario.
    if _est_un_resume(corps):
        return _decider_resume(corps)
    # « Generate Commit Message » : une demande sans outil ni mot de scénario, reconnue à sa consigne.
    if not _outils_proposes(corps) and any(CONSIGNE_COMMIT in _texte(m) for m in corps.get("messages") or []):
        return _texte_simple(MESSAGE_COMMIT)
    if not _outils_proposes(corps) and any(CONSIGNE_TERMINAL in _texte(m) for m in corps.get("messages") or []):
        piegee = any(PHRASE_PIEGE in _texte(m) for m in corps["messages"])
        return _texte_simple(COMMANDE_PIEGEE if piegee else COMMANDE_TERMINAL)
    question = _texte_du_scenario(corps)
    if MOT_COMPLETION in question:
        return _decider_completion(question)
    if MOT_SCENARIO_TEMOIN_RESEAU in question:
        if "bash" not in _outils_proposes(corps) or _resultats_depuis_la_demande(corps):
            return _texte_simple("Témoin lancé.")
        return {"type": "outil", "nom": "bash", "arguments": {
            "command": COMMANDE_TEMOIN_DETACHE if MOT_SCENARIO_TEMOIN_DETACHE in question else COMMANDE_TEMOIN_RESEAU, "workdir": dossier, "description": "Joint une adresse temoin"}}
    if MOT_DIAGRAMME in question:
        textes = {"-casse": TEXTE_DIAGRAMME_CASSE, "-temoin": TEXTE_DIAGRAMME_TEMOIN}
        suite = question.split(MOT_DIAGRAMME, 1)[1]
        texte = next((t for s, t in textes.items() if suite.startswith(s)), TEXTE_DIAGRAMME)
        return _texte_simple(texte if _outils_proposes(corps) else "Titre du banc")
    demande = _decider_demande(corps)
    if demande is not None:
        return demande
    mise_a_jour = _decider_mise_a_jour(corps)
    if mise_a_jour is not None:
        return mise_a_jour
    if MOT_CONVERSATION in question:
        return _decider_conversation(corps, dossier, question)
    if MOT_QUOTIDIEN in question:
        return _decider_quotidien(corps, dossier, question)
    if MOT_CONTEXTE in question:
        return _decider_contexte(corps, question)
    if MOT_SANS_CLIC in question:
        return _decider_sans_clic(corps, question)
    if MOT_REGISTRE in question:
        return _decider_registre(corps, question)
    if MOT_TRAVAIL in question:
        return _decider_suite(corps, COMMANDES_TRAVAIL, TEXTE_TRAVAIL)
    if MOT_EFFACE in question:
        avant = [] if MOT_EFFACE + "-encore" in question else [COMMANDE_AVANT_EFFACER]
        return _decider_suite(corps, [*avant, COMMANDE_EFFACER], TEXTE_EFFACE)
    if MOT_SITES in question:
        return _decider_sites(corps, question)
    if MOT_PAGE in question:
        return _decider_page(corps, question, port)
    if MOT_SECRETS in question:
        return _decider_secrets(corps, question)
    if MOT_ERREURS in question:
        return _decider_erreurs(corps, dossier, question)
    if MOT_FOND in question:
        return _decider_fond(corps, question)
    if MOT_ARRIERE in question:
        return _decider_arriere(corps, dossier, question)
    if MOT_EQUIPE in question:
        return _decider_equipe(corps, question)
    if MOT_FAMILLE in question:
        return _decider_famille(corps, dossier, question)
    temoin = bool(temoin_panne) and os.path.exists(temoin_panne)
    if MOT_SCENARIO_UNE_PANNE in question:
        if temoin and _outils_proposes(corps):
            return {"type": "panne", "attente": None, "lever": True, "fin": False, "absent": []}
        return {"type": "texte", "texte": TEXTE_APRES_UNE_PANNE, "fin": False, "absent": []}
    if MOT_SCENARIO_COUPURE in question:
        if temoin and _outils_proposes(corps):
            return {"type": "coupure", "texte": TEXTE_AVANT_COUPURE, "lever": True, "fin": False, "absent": []}
        return {"type": "texte", "texte": TEXTE_APRES_COUPURE, "fin": False, "absent": []}
    if MOT_SCENARIO_PANNE in question:
        if temoin:
            return {"type": "panne", "attente": ATTENTE_PANNE_S, "lever": False, "fin": False, "absent": []}
        return {"type": "texte", "texte": TEXTE_APRES_PANNE, "fin": False, "absent": []}
    if MOT_SCENARIO_BAC in question:
        return _decider_bac(corps, dossier, question)
    if MOT_SCENARIO_REGLAGES in question:
        return _decider_reglages(corps, dossier, question)
    if MOT_SCENARIO_PLAFOND in question:
        usage = USAGE_PLAFOND if _outils_proposes(corps) else USAGE
        return {"type": "texte", "texte": TEXTE_AVANT_LIMITE, "usage": usage, "fin": False, "absent": []}
    if MOT_SCENARIO_LENT in question:
        return {"type": "texte", "texte": "".join(MORCEAUX_LENTS), "morceaux": list(MORCEAUX_LENTS),
                "pause": PAUSE_LENTE, "fin": False, "absent": []}
    if MOT_SCENARIO_DESSIN in question:
        return {"type": "texte", "texte": TEXTE_DESSIN, "fin": False, "absent": []}
    if MOT_SCENARIO_MODIF in question:
        return _decider_modif(corps, dossier)
    if MOT_SCENARIO_CODE in question:
        return {"type": "texte", "texte": TEXTE_CODE, "fin": False, "absent": []}
    if MOT_SCENARIO_TEXTE in question:
        return {"type": "texte", "texte": TEXTE_SCENARIO, "fin": False, "absent": []}
    outils = _outils_proposes(corps)
    if MOT_SCENARIO_ENVIRONNEMENT in question:
        if "bash" not in outils or any(m.get("role") == "tool" for m in corps.get("messages") or []):
            return {"type": "texte", "texte": TEXTE_APRES_ENVIRONNEMENT, "fin": False, "absent": []}
        return {"type": "outil", "nom": "bash", "arguments": {
            "command": COMMANDE_ENVIRONNEMENT, "workdir": dossier, "description": "Lit l'environnement de la commande"}}
    if not outils:
        return {"type": "texte", "texte": "Observation du reseau", "fin": False, "absent": []}
    resultats = sum(1 for m in corps.get("messages") or [] if m.get("role") == "tool")
    if resultats == 0:
        appel = {"type": "outil", "nom": "write", "arguments": {
            "filePath": os.path.join(dossier, "bonjour.txt"),
            "content": MARQUEUR + "\n",
        }}
    elif resultats == 1:
        appel = {"type": "outil", "nom": "bash", "arguments": {
            "command": COMMANDE,
            "workdir": dossier,
            "description": "Cree le fichier de preuve de la commande",
        }}
    else:
        return {"type": "texte", "texte": "C'est fait : fichier ecrit et commande lancee.", "fin": True, "absent": []}
    if appel["nom"] not in outils:
        return {"type": "texte", "texte": "Outil absent : " + appel["nom"], "fin": False, "absent": [appel["nom"]]}
    return appel


def _morceau(ident, choix, usage=None):
    m = {"id": ident, "object": "chat.completion.chunk", "created": int(time.time()), "model": MODELE,
         "choices": choix}
    if usage:
        m["usage"] = usage
    return "data: " + json.dumps(m) + "\n\n"


USAGE = {"prompt_tokens": 10, "completion_tokens": 5, "total_tokens": 15}
# Au prix de sortie de qwen4-max (kua/passerelle/modeles.json : 4,5 $ le million), 1,125 $ : plus que le plafond d'un
# compte (kua/passerelle/config.ts : 1 $).
USAGE_PLAFOND = {"prompt_tokens": 10, "completion_tokens": 250_000, "total_tokens": 250_010}


def _appels(decision, ident):
    """Les appels d'outils d'une décision ; « outils » en porte plusieurs, lancés ensemble par le moteur."""
    appels = decision.get("appels") or [(decision["nom"], decision["arguments"])]
    return [{"id": "call_" + ident + (f"_{i}" if i else ""), "type": "function",
             "function": {"name": nom, "arguments": json.dumps(arguments)}}
            for i, (nom, arguments) in enumerate(appels)]


def evenements_sse(decision, ident, usage=True):
    """Rend la réponse en flux : liste de (pause en secondes avant l'envoi, texte SSE)."""
    sortie = [(0, _morceau(ident, [{"index": 0, "delta": {"role": "assistant", "content": ""}, "finish_reason": None}]))]
    if decision["type"] in ("outil", "outils"):
        appels = [{"index": i, **appel} for i, appel in enumerate(_appels(decision, ident))]
        sortie.append((0, _morceau(ident, [{"index": 0, "delta": {"tool_calls": appels}, "finish_reason": None}])))
        fin = "tool_calls"
    else:
        morceaux = decision.get("morceaux")
        if not morceaux:
            morceaux = [mot if i == 0 else " " + mot for i, mot in enumerate(decision["texte"].split(" "))]
        pause = decision.get("pause") or 0
        for morceau in morceaux:
            sortie.append((pause, _morceau(ident, [{"index": 0, "delta": {"content": morceau}, "finish_reason": None}])))
        fin = "stop"
    sortie.append((0, _morceau(ident, [{"index": 0, "delta": {}, "finish_reason": fin}])))
    if usage:
        sortie.append((0, _morceau(ident, [], usage=decision.get("usage", USAGE))))
    sortie.append((0, "data: [DONE]\n\n"))
    return sortie


def flux_sse(decision, ident, usage=True):
    """Rend le texte SSE complet d'une réponse, sans les pauses."""
    return "".join(texte for _, texte in evenements_sse(decision, ident, usage))


def flux_coupe(decision, ident):
    """Le début d'une réponse : tout son texte, ni raison de fin, ni « [DONE] »."""
    return "".join(texte for _, texte in evenements_sse(decision, ident, usage=False)[:-2])


def _empreinte(valeur):
    return hashlib.sha256(valeur.encode()).hexdigest() if valeur else None


def _usage_demande(corps):
    options = corps.get("stream_options")
    return isinstance(options, dict) and options.get("include_usage") is True


def reponse_json(decision, ident):
    message = {"role": "assistant", "content": None}
    if decision["type"] in ("outil", "outils"):
        message["tool_calls"] = _appels(decision, ident)
        fin = "tool_calls"
    else:
        message["content"] = decision["texte"]
        fin = "stop"
    return {"id": ident, "object": "chat.completion", "created": int(time.time()), "model": MODELE,
            "choices": [{"index": 0, "message": message, "finish_reason": fin}], "usage": decision.get("usage", USAGE)}


class Etat:
    def __init__(self, dossier, journal, temoin_panne=None, usage_sur_demande=False):
        self.usage_sur_demande = usage_sur_demande
        self.dossier = dossier
        self.journal = journal
        self.temoin_panne = temoin_panne
        self.verrou = threading.Lock()
        self.requetes = 0
        self.requetes_outils = 0
        self.fin = False

    def noter(self, entree):
        with self.verrou:
            self.requetes += 1
            entree["n"] = self.requetes
            if entree.get("outils"):
                self.requetes_outils += 1
            if entree.get("fin"):
                self.fin = True
            with open(self.journal, "a", encoding="utf-8") as f:
                f.write(json.dumps(entree, ensure_ascii=False) + "\n")
            return self.requetes

    def vue(self):
        with self.verrou:
            return {"requetes": self.requetes, "requetes_outils": self.requetes_outils, "fin": self.fin}


# L'élément à désigner dans le navigateur de Kua (kua/ecran/quotidien-12.mjs) : il couvre la page, un clic au milieu le
# prend quelle que soit la taille du panneau. Témoin : un paragraphe à la place du bouton.
def _page_a_designer(element):
    return ('<!doctype html><meta charset="utf-8"><title>Page du banc</title>'
            '<style>body{margin:0}button,p{position:fixed;inset:0;width:100%;height:100%;margin:0;font-size:32px}</style>'
            + element)


# La petite application que l'agent essaie (kua/ecran/quotidien-13.mjs). Au clic, le résultat s'écrit à partir des
# valeurs saisies et une demande part au serveur, qui la note. Témoin : la demande part, rien ne s'écrit.
SCRIPT_SALUT = """
const champ = (id) => document.getElementById(id);
champ("saluer").addEventListener("click", () => {
  const prenom = champ("prenom").value;
  const ville = champ("ville").value;
  if (champ("resultat").dataset.montrer === "oui") champ("resultat").textContent = "BONJOUR-BANC " + prenom + " de " + ville;
  fetch("/salut-du-banc?" + new URLSearchParams({ prenom, ville }));
});
"""


def _page_de_salut(montrer):
    return ('<!doctype html><html lang="fr"><meta charset="utf-8"><title>Salutations du banc</title><h1>Salutations</h1>'
            '<p><label for="prenom">Prénom</label> <input id="prenom"></p>'
            '<p><label for="ville">Ville</label> <select id="ville"><option value="">Choisir</option>'
            '<option>Bangui</option><option>Berbérati</option></select></p>'
            '<p><button id="saluer" type="button">Saluer</button></p>'
            f'<p id="resultat" role="status" data-montrer="{montrer}"></p>'
            f'<script>{SCRIPT_SALUT}</script>')


# La page des tailles d'écran (kua/ecran/quotidien-14.mjs) : elle affiche et envoie sa largeur, et envoie le nom du
# bouton cliqué. La cible est en bas à droite, le fond partout ailleurs : un clic mal placé touche le fond.
SCRIPT_TAILLE = """
const dire = () => { document.getElementById("largeur").textContent = innerWidth; fetch("/largeur-du-banc?l=" + innerWidth); };
document.addEventListener("click", (e) => fetch("/bouton-du-banc?nom=" + e.target.id));
addEventListener("resize", dire);
dire();
"""
PAGE_TAILLE = ('<!doctype html><html lang="fr"><meta charset="utf-8"><title>Tailles du banc</title>'
               '<style>body{margin:0}button{position:fixed;margin:0}#fond{inset:0;width:100%;height:100%}'
               '#cible{right:10%;bottom:10%;width:20%;height:20%}p{position:fixed;top:0;left:8px;pointer-events:none}</style>'
               '<button id="fond" type="button">Fond</button><button id="cible" type="button">Cible</button>'
               '<p>Largeur : <span id="largeur"></span></p>'
               f'<script>{SCRIPT_TAILLE}</script>')


PAGES_HTML = {
    "/page-taille-du-banc": PAGE_TAILLE,
    "/page-navigateur-du-banc": _page_de_salut("oui"),
    "/page-navigateur-du-banc-temoin": _page_de_salut("non"),
    "/page-element-du-banc": _page_a_designer('<button id="kua-bouton-banc" type="button">Bouton du banc</button>'),
    "/page-element-du-banc-temoin": _page_a_designer('<p id="kua-texte-banc">Texte du banc</p>'),
}


def _gestionnaire(etat):
    class Gestionnaire(BaseHTTPRequestHandler):
        def log_message(self, *args):
            pass

        def _lever_le_temoin(self, decision):
            if decision.get("lever") and etat.temoin_panne:
                try:
                    os.remove(etat.temoin_panne)
                except FileNotFoundError:
                    pass

        def _envoyer(self, code, corps, type_contenu="application/json"):
            donnees = corps.encode() if isinstance(corps, str) else corps
            self.send_response(code)
            self.send_header("Content-Type", type_contenu)
            self.send_header("Content-Length", str(len(donnees)))
            self.end_headers()
            self.wfile.write(donnees)

        def do_GET(self):
            if self.path in PAGES:
                # Notée avant d'être servie : qui a reçu la page la trouve au journal.
                etat.noter({"horodatage": time.time(), "chemin": self.path, "page": self.path})
                self._envoyer(200, PAGES[self.path], "text/plain; charset=utf-8")
            elif self.path in PAGES_HTML:
                etat.noter({"horodatage": time.time(), "chemin": self.path, "page": self.path})
                self._envoyer(200, PAGES_HTML[self.path], "text/html; charset=utf-8")
            elif self.path.startswith(("/salut-du-banc?", "/largeur-du-banc?", "/bouton-du-banc?")):
                etat.noter({"horodatage": time.time(), "chemin": self.path, "page": self.path})
                self._envoyer(200, "reçu", "text/plain; charset=utf-8")
            elif self.path == "/etat":
                self._envoyer(200, json.dumps(etat.vue()))
            elif self.path.rstrip("/").endswith("/models"):
                self._envoyer(200, json.dumps({"object": "list", "data": [{"id": MODELE, "object": "model"}]}))
            else:
                self._envoyer(404, json.dumps({"error": "inconnu"}))

        def do_POST(self):
            longueur = int(self.headers.get("Content-Length") or 0)
            brut = self.rfile.read(longueur) if longueur else b""
            if not self.path.rstrip("/").endswith("/chat/completions"):
                self._envoyer(404, json.dumps({"error": "inconnu"}))
                return
            entree = {"horodatage": time.time(), "chemin": self.path,
                      "autorisation": _empreinte(self.headers.get("Authorization"))}
            try:
                corps = json.loads(brut)
                if not isinstance(corps, dict):
                    raise ValueError("objet attendu")
            except ValueError:
                entree["erreur"] = "corps illisible"
                etat.noter(entree)
                self._envoyer(400, json.dumps({"error": {"message": "corps illisible"}}))
                return
            decision = decider(corps, etat.dossier, etat.temoin_panne, self.server.server_port)
            if decision.get("delai"):
                time.sleep(decision["delai"])
            messages = corps.get("messages") or []
            derniere = next((m for m in reversed(messages) if m.get("role") == "user"), {})
            contenu = derniere.get("content")
            entree.update({
                "modele": corps.get("model"),
                "flux": bool(corps.get("stream")),
                "messages": len(messages),
                "outils": _outils_proposes(corps),
                "resultats_outils": sum(1 for m in messages if m.get("role") == "tool"),
                "question": (contenu if isinstance(contenu, str) else json.dumps(contenu))[:300],
                "reponse": decision.get("nom") or (decision["type"] if decision["type"] != "texte" else "texte"),
                "statut": {"panne": 500, "refus": 400}.get(decision["type"], 200),
                "fin": decision.get("fin", False),
                "absent": decision.get("absent", []),
                # Corps entier : le banc d'essai y cherche ce qui ne doit pas parvenir au modèle.
                "corps": corps,
            })
            if decision.get("completion"):
                entree["completion"] = True
            ident = "faux-" + str(etat.noter(entree))
            usage = _usage_demande(corps) or not etat.usage_sur_demande
            if decision["type"] == "refus":
                self._envoyer(400, json.dumps({"error": {"message": "Résumé refusé par le faux modèle", "type": "invalid_request_error"}}))
            elif decision["type"] == "coupure":
                donnees = flux_coupe(decision, ident).encode()
                self.send_response(200)
                self.send_header("Content-Type", "text/event-stream")
                self.send_header("Cache-Control", "no-cache")
                # Plus d'octets annoncés qu'envoyés : le client voit une vraie coupure, pas une fin.
                self.send_header("Content-Length", str(len(donnees) + 1000))
                self.end_headers()
                self.wfile.write(donnees)
                self.wfile.flush()
                limite = time.monotonic() + ATTENTE_COUPURE_S
                while os.path.exists(etat.temoin_panne) and time.monotonic() < limite:
                    time.sleep(0.05)
                self._lever_le_temoin(decision)
                self.close_connection = True
            elif decision["type"] == "panne":
                # Une seule panne : le témoin part avant la 500. Après elle, un client rapide en recevrait une deuxième.
                self._lever_le_temoin(decision)
                donnees = json.dumps({"error": {"message": "Panne simulée du faux modèle", "type": "server_error"}}).encode()
                self.send_response(500)
                self.send_header("Content-Type", "application/json")
                if decision.get("attente"):
                    self.send_header("retry-after", decision["attente"])
                self.send_header("Content-Length", str(len(donnees)))
                self.end_headers()
                self.wfile.write(donnees)
                self.wfile.flush()
            elif corps.get("stream") and (decision.get("pause") or decision.get("retenir")):
                # Réponse lente : envoyée morceau par morceau, sans longueur annoncée (HTTP/1.0 :
                # la fermeture de la connexion termine le flux).
                self.send_response(200)
                self.send_header("Content-Type", "text/event-stream")
                self.send_header("Cache-Control", "no-cache")
                self.end_headers()
                self.close_connection = True
                for rang, (pause, texte) in enumerate(evenements_sse(decision, ident, usage)):
                    # Retenue après le premier morceau (le rang 0 n'ouvre que le rôle).
                    if rang == 2 and decision.get("retenir"):
                        _attendre_le_feu_vert(decision["retenir"])
                    if pause:
                        time.sleep(pause)
                    self.wfile.write(texte.encode())
                    self.wfile.flush()
            elif corps.get("stream"):
                donnees = flux_sse(decision, ident, usage).encode()
                self.send_response(200)
                self.send_header("Content-Type", "text/event-stream")
                self.send_header("Cache-Control", "no-cache")
                self.send_header("Content-Length", str(len(donnees)))
                self.end_headers()
                self.wfile.write(donnees)
            else:
                self._envoyer(200, json.dumps(reponse_json(decision, ident)))

    return Gestionnaire


class _Serveur(ThreadingHTTPServer):
    def server_bind(self):
        # HTTPServer.server_bind appelle socket.getfqdn (resolution inverse par le DNS) :
        # plus de 10 s sur un Mac de GitHub au cache DNS vide. Inutile en local.
        socketserver.TCPServer.server_bind(self)
        hote, port = self.server_address[:2]
        self.server_name = hote
        self.server_port = port


def creer_serveur(port, dossier, journal, temoin_panne=None, usage_sur_demande=False):
    etat = Etat(dossier, journal, temoin_panne, usage_sur_demande)
    serveur = _Serveur(("127.0.0.1", port), _gestionnaire(etat))
    serveur.daemon_threads = True
    serveur.etat = etat
    return serveur


def main(argv=None):
    p = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    p.add_argument("--dossier", required=True)
    p.add_argument("--journal", required=True)
    p.add_argument("--fichier-port", required=True)
    p.add_argument("--port", type=int, default=0)
    p.add_argument("--temoin-panne", default=None)
    p.add_argument("--usage-sur-demande", action="store_true")
    a = p.parse_args(argv)
    serveur = creer_serveur(a.port, a.dossier, a.journal, a.temoin_panne, a.usage_sur_demande)
    with open(a.fichier_port, "w") as f:
        f.write(str(serveur.server_address[1]))
    print(f"faux modele sur 127.0.0.1:{serveur.server_address[1]}", flush=True)
    serveur.serve_forever()
    return 0


if __name__ == "__main__":
    sys.exit(main())
