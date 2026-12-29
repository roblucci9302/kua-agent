# kua_change: fichier propre à Kua (banc public). L'agent OpenCode de Harbor 0.32.0, avec le moteur de Kua à la place du
# paquet npm : seuls changent l'installation, la version, le dossier de la configuration et le fournisseur.
#
# Variables lues sur la machine qui lance Harbor :
#   KUA_MOTEUR_ARCHIVE  archive .tar.gz du dossier bin/ du moteur (son contenu à la racine : ./kua)
#   KUA_MOTEUR_SOMME    somme SHA-256 attendue de l'archive
#   KUA_BANC_ADRESSE    adresse d'un fournisseur au format d'Anthropic, /v1 compris, vue depuis l'exercice
# Le modèle se nomme « banc/<modèle> ». La clé est factice : aucune clé de l'hôte n'entre dans l'exercice.
import copy
import hashlib
import json
import os
import shlex
from pathlib import Path
from typing import override

from harbor.agents.installed.opencode import OpenCode
from harbor.environments.base import BaseEnvironment

# Le moteur part sans l'extension, qui pose d'ordinaire ces coupures : les mêmes, tenues égales à src/kua/coupures.ts par
# l'essai coupures.test.ts de l'extension.
_COUPURES = json.loads(Path(__file__).with_name("coupures.json").read_text(encoding="utf-8"))
_ENVIRONNEMENT = {"KILO_FAKE_VCS": "git", **_COUPURES["environnement"]}
_DEPOT = "/tmp/kua-moteur.tar.gz"
_DOSSIER_OPENCODE = "~/.config/opencode"
_DOSSIER_KUA = '"${XDG_CONFIG_HOME:-$HOME/.config}"/kua'


def _variable(nom: str) -> str:
    valeur = os.environ.get(nom)
    if not valeur:
        raise ValueError(f"Variable absente : {nom}")
    return valeur


class AgentKua(OpenCode):
    # Harbor ne cherche alors ni clé ni adresse dans l'environnement de l'hôte.
    MODEL_CONNECTION = None

    def __init__(self, *args, extra_env: dict[str, str] | None = None, **kwargs):
        super().__init__(*args, extra_env={**(extra_env or {}), **_ENVIRONNEMENT}, **kwargs)
        fournisseur = {
            "npm": "@ai-sdk/anthropic",
            "options": {"baseURL": _variable("KUA_BANC_ADRESSE"), "apiKey": "cle-factice-du-banc"},
        }
        # Les nôtres en dernier : une option de la ligne de commande ne rouvre ni un service ni un autre fournisseur.
        self._opencode_config = self._deep_merge(
            copy.deepcopy(self._opencode_config),
            {
                **copy.deepcopy(_COUPURES["configuration"]),
                "enabled_providers": ["banc"],
                "provider": {"banc": fournisseur},
            },
        )

    @staticmethod
    @override
    def name() -> str:
        return "kua"

    @override
    def get_version_command(self) -> str | None:
        return "kua --version"

    @override
    async def install(self, environment: BaseEnvironment) -> None:
        archive = Path(_variable("KUA_MOTEUR_ARCHIVE"))
        somme = _variable("KUA_MOTEUR_SOMME").lower()
        with archive.open("rb") as flux:
            lue = hashlib.file_digest(flux, "sha256").hexdigest()
        if lue != somme:
            raise RuntimeError(f"Archive du moteur : somme {lue}, attendue {somme}")
        # run() passe par « stdbuf », que toutes les images n'ont pas.
        await self.ensure_system_dependencies(environment, ("coreutils",))
        await environment.upload_file(archive, _DEPOT)
        await self.exec_as_root(
            environment,
            command=(
                "set -eu; "
                f"echo {shlex.quote(f'{somme}  {_DEPOT}')} | sha256sum -c -; "
                f"rm -rf /opt/kua; mkdir -p /opt/kua; tar -xzf {_DEPOT} -C /opt/kua; rm -f {_DEPOT}; "
                "chown -R root:root /opt/kua; chmod -R u=rwX,go=rX /opt/kua; test -x /opt/kua/kua; "
                # « opencode » : le nom que run() d'OpenCode appelle, dans la machine de l'exercice seulement.
                "ln -sfn /opt/kua/kua /usr/local/bin/kua; ln -sfn /opt/kua/kua /usr/local/bin/opencode; "
                # Celui de l'exercice garde la priorité ; sans aucun rg, le moteur en téléchargerait un.
                "command -v rg > /dev/null || ln -s /opt/kua/rg /usr/local/bin/rg"
            ),
        )
        await self.exec_as_agent(environment, command="kua --version")

    @override
    def _build_register_config_command(self) -> str | None:
        commande = super()._build_register_config_command()
        if commande is None or _DOSSIER_OPENCODE not in commande:
            raise RuntimeError("OpenCode de Harbor n'écrit plus sa configuration comme attendu")
        return commande.replace(_DOSSIER_OPENCODE, _DOSSIER_KUA)
