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
Scénario « printenv » (M4b-1, MOT_SCENARIO_ENVIRONNEMENT) : une commande qui écrit son environnement et celui de son
parent, le moteur ; puis TEXTE_APRES_ENVIRONNEMENT. Le banc y cherche ce qui ne doit pas s'y trouver.
Scénario « bac » (M12a, MOT_SCENARIO_BAC) : COMMANDE_BAC écrit dans le dossier, tente d'écrire à côté et de lire la
fausse clé posée par le banc, puis écrit un témoin ; au résultat suivant, COMMANDE_BAC_SORTIE avec `outside_sandbox` et
RAISON_BAC ; puis TEXTE_APRES_REFUS_BAC (un refus arrête d'ordinaire le tour avant). « bac-encore »
(MOT_SCENARIO_BAC_ENCORE) redemande la seule sortie, puis TEXTE_APRES_SORTIE_BAC. Seuls comptent les résultats qui
suivent la demande.
Scénario « plafond » (M6b-2, MOT_SCENARIO_PLAFOND) : TEXTE_AVANT_LIMITE ; les seules requêtes qui portent des outils
annoncent USAGE_PLAFOND, assez de jetons de sortie pour passer d'un coup le plafond d'un compte à la passerelle.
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
import socketserver
import sys
import threading
import time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

MARQUEUR = "kua-observation : fichier ecrit par l'agent"
COMMANDE = "printf 'kua-observation : commande lancee par l agent\\n' > commande-lancee.txt"
MODELE = "faux-modele"
MOT_SCENARIO_TEXTE = "kua-scenario:texte"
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


def decider(corps, dossier, temoin_panne=None):
    """Rend {"type": "outil", "nom", "arguments"}, {"type": "texte", "texte", "fin", "absent"} ou
    {"type": "panne", "attente": <retry-after ou None>, "lever": <retirer le témoin après l'envoi>}."""
    question = _texte_du_scenario(corps)
    temoin = bool(temoin_panne) and os.path.exists(temoin_panne)
    if MOT_SCENARIO_UNE_PANNE in question:
        if temoin and _outils_proposes(corps):
            return {"type": "panne", "attente": None, "lever": True, "fin": False, "absent": []}
        return {"type": "texte", "texte": TEXTE_APRES_UNE_PANNE, "fin": False, "absent": []}
    if MOT_SCENARIO_PANNE in question:
        if temoin:
            return {"type": "panne", "attente": ATTENTE_PANNE_S, "lever": False, "fin": False, "absent": []}
        return {"type": "texte", "texte": TEXTE_APRES_PANNE, "fin": False, "absent": []}
    if MOT_SCENARIO_BAC in question:
        return _decider_bac(corps, dossier, question)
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


def evenements_sse(decision, ident, usage=True):
    """Rend la réponse en flux : liste de (pause en secondes avant l'envoi, texte SSE)."""
    sortie = [(0, _morceau(ident, [{"index": 0, "delta": {"role": "assistant", "content": ""}, "finish_reason": None}]))]
    if decision["type"] == "outil":
        appel = {"index": 0, "id": "call_" + ident, "type": "function",
                 "function": {"name": decision["nom"], "arguments": json.dumps(decision["arguments"])}}
        sortie.append((0, _morceau(ident, [{"index": 0, "delta": {"tool_calls": [appel]}, "finish_reason": None}])))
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


def _empreinte(valeur):
    return hashlib.sha256(valeur.encode()).hexdigest() if valeur else None


def _usage_demande(corps):
    options = corps.get("stream_options")
    return isinstance(options, dict) and options.get("include_usage") is True


def reponse_json(decision, ident):
    message = {"role": "assistant", "content": None}
    if decision["type"] == "outil":
        message["tool_calls"] = [{"id": "call_" + ident, "type": "function", "function": {
            "name": decision["nom"], "arguments": json.dumps(decision["arguments"])}}]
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


def _gestionnaire(etat):
    class Gestionnaire(BaseHTTPRequestHandler):
        def log_message(self, *args):
            pass

        def _envoyer(self, code, corps, type_contenu="application/json"):
            donnees = corps.encode() if isinstance(corps, str) else corps
            self.send_response(code)
            self.send_header("Content-Type", type_contenu)
            self.send_header("Content-Length", str(len(donnees)))
            self.end_headers()
            self.wfile.write(donnees)

        def do_GET(self):
            if self.path == "/etat":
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
            decision = decider(corps, etat.dossier, etat.temoin_panne)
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
                "reponse": decision.get("nom") or ("panne" if decision["type"] == "panne" else "texte"),
                "statut": 500 if decision["type"] == "panne" else 200,
                "fin": decision.get("fin", False),
                "absent": decision.get("absent", []),
                # Corps entier : le banc d'essai y cherche ce qui ne doit pas parvenir au modèle.
                "corps": corps,
            })
            ident = "faux-" + str(etat.noter(entree))
            usage = _usage_demande(corps) or not etat.usage_sur_demande
            if decision["type"] == "panne":
                donnees = json.dumps({"error": {"message": "Panne simulée du faux modèle", "type": "server_error"}}).encode()
                self.send_response(500)
                self.send_header("Content-Type", "application/json")
                if decision.get("attente"):
                    self.send_header("retry-after", decision["attente"])
                self.send_header("Content-Length", str(len(donnees)))
                self.end_headers()
                self.wfile.write(donnees)
                self.wfile.flush()
                # Une seule panne : le témoin part dès la 500 envoyée.
                if decision.get("lever") and etat.temoin_panne:
                    try:
                        os.remove(etat.temoin_panne)
                    except FileNotFoundError:
                        pass
            elif corps.get("stream") and decision.get("pause"):
                # Réponse lente : envoyée morceau par morceau, sans longueur annoncée (HTTP/1.0 :
                # la fermeture de la connexion termine le flux).
                self.send_response(200)
                self.send_header("Content-Type", "text/event-stream")
                self.send_header("Cache-Control", "no-cache")
                self.end_headers()
                self.close_connection = True
                for pause, texte in evenements_sse(decision, ident, usage):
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
