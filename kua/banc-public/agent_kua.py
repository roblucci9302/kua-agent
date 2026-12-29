# kua_change: fichier propre à Kua (banc public). L'agent OpenCode de Harbor 0.32.0, avec le moteur de Kua à la place du
# paquet npm : seuls changent l'installation, la version, le dossier de la configuration et le fournisseur.
#
# Variables lues sur la machine qui lance Harbor :
#   KUA_MOTEUR_ARCHIVE  archive .tar.gz du dossier bin/ du moteur (son contenu à la racine : ./kua)
#   KUA_MOTEUR_SOMME    somme SHA-256 attendue de l'archive
#   KUA_BANC_ADRESSE    adresse d'un fournisseur au format d'Anthropic, /v1 compris, vue depuis l'exercice
# Le modèle se nomme « banc/<modèle> ». La clé est factice : aucune clé de l'hôte n'entre dans l'exercice.
# Vrais exercices, en plus (vrai.sh) :
#   KUA_BANC_JETON      jeton de la passerelle, qui ne vaut que pour ce lancement ; KUA_BANC_ADRESSE est alors la sienne, au format
#                       chat, et le modèle « banc/deepseek » a les réglages de modele.json, ceux de l'application
#   KUA_BANC_CONTROLE   cle.mjs : sans la preuve que la clé est hors de portée, l'essai s'arrête avant la première demande
#   KUA_BANC_JOURNAUX   dossier de l'hôte où Harbor range ses essais, le seul que l'exercice puisse avoir de monté
import asyncio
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
# KILO_CLIENT : comme l'extension. Sans lui, le moteur garde les consignes de Kilo et ce n'est pas Kua qui passe l'examen.
_ENVIRONNEMENT = {"KILO_FAKE_VCS": "git", "KILO_CLIENT": "vscode", **_COUPURES["environnement"]}
# Les outils qui demandent la fenêtre de l'éditeur : personne n'y répondrait ici.
_SANS_FENETRE = {"browser_open": "deny", "agent_manager": "deny", "open_plan": "deny"}
_MODELE = "deepseek"
_DEPOT = "/tmp/kua-moteur.tar.gz"
_DOSSIER_OPENCODE = "~/.config/opencode"
_DOSSIER_KUA = '"${XDG_CONFIG_HOME:-$HOME/.config}"/kua'


def _variable(nom: str) -> str:
    valeur = os.environ.get(nom)
    if not valeur:
        raise ValueError(f"Variable absente : {nom}")
    return valeur


def _configuration(jeton: str | None) -> dict:
    """Nos réglages du moteur : les coupures, et un seul fournisseur."""
    fournisseur = {
        "npm": "@ai-sdk/anthropic",
        "options": {"baseURL": _variable("KUA_BANC_ADRESSE"), "apiKey": "cle-factice-du-banc"},
    }
    modeles = {}
    if jeton:
        entree = json.loads(Path(__file__).with_name("modele.json").read_text(encoding="utf-8"))
        fournisseur = {
            "npm": "@ai-sdk/openai-compatible",
            "options": {"baseURL": _variable("KUA_BANC_ADRESSE"), "apiKey": jeton},
            "models": {_MODELE: entree},
        }
        modeles = {"model": f"banc/{_MODELE}", "small_model": f"banc/{_MODELE}"}
    return {
        **copy.deepcopy(_COUPURES["configuration"]),
        **modeles,
        "enabled_providers": ["banc"],
        "permission": _SANS_FENETRE,
        "provider": {"banc": fournisseur},
    }


# Mesure : l'application redemande un contrôle avant d'accepter « fini ». Le texte ne dit rien d'un exercice.
_SECOND_REGARD = """Before this work is accepted as finished, check it as a sceptical reviewer would.
1. Reread my request word for word and list every requirement, including the implicit ones.
2. For each requirement, run a check that could fail. Do not only use the data already in the project: change the inputs (other names, values, files, orders, limits, refusals) and confirm the result still holds.
3. Fix what fails, then run the checks again until none fails.
4. Remove your temporary files and restore any input you changed. Then say what you checked and what you could not check."""


class AgentKua(OpenCode):
    # Harbor ne cherche alors ni clé ni adresse dans l'environnement de l'hôte.
    MODEL_CONNECTION = None

    def __init__(self, *args, extra_env: dict[str, str] | None = None, **kwargs):
        jeton = os.environ.get("KUA_BANC_JETON")
        # Un vrai exercice sans contrôle de la clé ne se crée pas.
        self._controle = (_variable("KUA_BANC_CONTROLE"), _variable("KUA_BANC_JOURNAUX")) if jeton else None
        notres = _configuration(jeton)
        # Comme dans l'application : lue après la configuration livrée avec un exercice, elle l'emporte.
        imposee = {"KILO_CONFIG_CONTENT": json.dumps(notres)} if jeton else {}
        super().__init__(*args, extra_env={**(extra_env or {}), **_ENVIRONNEMENT, **imposee}, **kwargs)
        # Les nôtres en dernier : une option de la ligne de commande ne rouvre ni un service ni un autre fournisseur.
        self._opencode_config = self._deep_merge(copy.deepcopy(self._opencode_config), notres)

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
        if self._controle:
            await self._controler_la_cle(*self._controle)

    async def _controler_la_cle(self, controle: str, journaux: str) -> None:
        """Joué par l'hôte, sur cette machine d'exercice ; run() ne vient qu'après."""
        processus = await asyncio.create_subprocess_exec(
            "node", controle, "controler", stdout=asyncio.subprocess.PIPE, stderr=asyncio.subprocess.STDOUT
        )
        releve, _ = await processus.communicate()
        # À côté des essais, jamais dans un dossier que l'exercice peut changer.
        (Path(journaux) / "controle-cle.txt").write_bytes(releve)
        if processus.returncode != 0:
            raise RuntimeError(f"La clé n'est pas prouvée hors de portée de l'exercice (sortie {processus.returncode})")

    @override
    async def run(self, instruction, environment, context) -> None:
        await super().run(instruction, environment, context)
        self._resume = True
        await super().run(_SECOND_REGARD, environment, context)

    @override
    def _build_register_config_command(self) -> str | None:
        commande = super()._build_register_config_command()
        if commande is None or _DOSSIER_OPENCODE not in commande:
            raise RuntimeError("OpenCode de Harbor n'écrit plus sa configuration comme attendu")
        return commande.replace(_DOSSIER_OPENCODE, _DOSSIER_KUA)
