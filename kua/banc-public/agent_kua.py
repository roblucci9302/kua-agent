# kua_change: fichier propre à Kua (banc public). L'agent OpenCode de Harbor 0.32.0, avec le moteur de Kua à la place du
# paquet npm : seuls changent l'installation, la version, le dossier de la configuration et le fournisseur (commun_agent.py).
#
# Variables lues sur la machine qui lance Harbor, en plus de celles de commun_agent.py, écrites par outils.sh :
#   KUA_MOTEUR_ARCHIVE  archive .tar.gz du dossier bin/ du moteur (son contenu à la racine : ./kua)
#   KUA_MOTEUR_SOMME    somme SHA-256 attendue de l'archive
# Le modèle se nomme « banc/<modèle> ». La clé est factice : aucune clé de l'hôte n'entre dans l'exercice.
import json
from pathlib import Path
from typing import override

from commun_agent import AgentDuBanc

# Le moteur part sans l'extension, qui pose d'ordinaire ces coupures : les mêmes, tenues égales à src/kua/coupures.ts par
# l'essai coupures.test.ts de l'extension.
_COUPURES = json.loads(Path(__file__).with_name("coupures.json").read_text(encoding="utf-8"))
_DOSSIER_OPENCODE = "~/.config/opencode"
_DOSSIER_KUA = '"${XDG_CONFIG_HOME:-$HOME/.config}"/kua'


class AgentKua(AgentDuBanc):
    COMMANDE = "kua"
    ARCHIVE = ("KUA_MOTEUR_ARCHIVE", "KUA_MOTEUR_SOMME")
    # KILO_CLIENT : comme l'extension. Sans lui, le moteur garde les consignes de Kilo et ce n'est pas Kua qui passe l'examen.
    ENVIRONNEMENT = {"KILO_FAKE_VCS": "git", "KILO_CLIENT": "vscode", **_COUPURES["environnement"]}
    CONFIGURATION = {
        **_COUPURES["configuration"],
        # Les outils qui demandent la fenêtre de l'éditeur : personne n'y répondrait ici. La recherche web passe par un service
        # extérieur : fermée, comme pour OpenCode.
        "permission": {"browser_open": "deny", "agent_manager": "deny", "open_plan": "deny", "websearch": "deny"},
    }
    CONFIGURATION_IMPOSEE = "KILO_CONFIG_CONTENT"

    @staticmethod
    @override
    def name() -> str:
        return "kua"

    @override
    def _build_register_config_command(self) -> str | None:
        commande = super()._build_register_config_command()
        if commande is None or _DOSSIER_OPENCODE not in commande:
            raise RuntimeError("OpenCode de Harbor n'écrit plus sa configuration comme attendu")
        return commande.replace(_DOSSIER_OPENCODE, _DOSSIER_KUA)
