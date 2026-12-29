# kua_change: fichier propre à Kua (banc public). OpenCode tel qu'il est publié, dans Harbor 0.32.0, pour le duel : son archive officielle
# au lieu du paquet npm, le même fournisseur et les mêmes réglages du modèle que Kua (commun_agent.py). Il garde ses consignes, ses
# outils, ses greffons et ses téléchargements ; ne sont coupés que le partage, les mises à jour et la liste de modèles prise chez lui.
#
# Variables lues sur la machine qui lance Harbor, en plus de celles de commun_agent.py, écrites par outils.sh :
#   KUA_OPENCODE_ARCHIVE, KUA_OPENCODE_SOMME   opencode-linux-x64.tar.gz et sa somme SHA-256
import shlex
from typing import override

from commun_agent import AgentDuBanc


# La version 2 veut « run --model=… » ; Harbor 0.32.0 écrit « --model=… run ». Seul cet ordre change ; toute autre ligne passe telle quelle.
_LANCEUR = """#!/bin/sh
case "$1 $2" in
  --model=*" run") modele="$1"; shift 2; exec /opt/opencode/opencode run "$modele" "$@" ;;
esac
exec /opt/opencode/opencode "$@"
"""


class AgentOpenCode(AgentDuBanc):
    COMMANDE = "opencode"
    ARCHIVE = ("KUA_OPENCODE_ARCHIVE", "KUA_OPENCODE_SOMME")
    ENVIRONNEMENT = {"OPENCODE_DISABLE_AUTOUPDATE": "1", "OPENCODE_DISABLE_MODELS_FETCH": "1"}
    CONFIGURATION = {
        "share": "disabled",
        "autoupdate": False,
        # Fermée pour les deux : la recherche passe par un service extérieur (KUA.md).
        "permission": {"websearch": "deny"},
    }
    # Le lien d'abord retiré : écrire à travers lui écraserait le programme.
    LANCEUR = f"rm -f /usr/local/bin/opencode; printf %s {shlex.quote(_LANCEUR)} > /usr/local/bin/opencode; chmod 755 /usr/local/bin/opencode; "
    CONFIGURATION_IMPOSEE = "OPENCODE_CONFIG_CONTENT"

    @staticmethod
    @override
    def name() -> str:
        return "opencode"
