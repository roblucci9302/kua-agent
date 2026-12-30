# kua_change: fichier propre à Kua (banc public). Ce que les agents Kua, OpenCode et Pi partagent dans Harbor 0.32.0 : la pose d'une archive
# contrôlée par empreinte à la place du paquet npm, le fournisseur unique vers la passerelle, et la preuve que la clé est hors de portée.
#
# Variables lues sur la machine qui lance Harbor :
#   KUA_BANC_ADRESSE    adresse du fournisseur, /v1 compris, vue depuis l'exercice
#   KUA_BANC_JETON      vrais exercices (vrai.sh) : jeton de la passerelle, qui ne vaut que pour ce lancement ; KUA_BANC_ADRESSE est alors
#                       la sienne, au format chat, et le modèle « banc/deepseek » a les réglages de modele.json, ceux de l'application
#   KUA_BANC_CONTROLE   avec un jeton : cle.mjs ; sans la preuve que la clé est hors de portée, l'essai s'arrête avant la première demande
#   KUA_BANC_JOURNAUX   avec un jeton : dossier de l'hôte où Harbor range ses essais, le seul que l'exercice puisse avoir de monté
import asyncio
import copy
import hashlib
import json
import os
import shlex
from pathlib import Path
from typing import override

from harbor.agents.installed.base import BaseInstalledAgent
from harbor.agents.installed.opencode import OpenCode
from harbor.environments.base import BaseEnvironment

_MODELE = "deepseek"


def variable(nom: str) -> str:
    valeur = os.environ.get(nom)
    if not valeur:
        raise ValueError(f"Variable absente : {nom}")
    return valeur


def _un_seul_fournisseur(jeton: str | None) -> dict:
    fournisseur = {
        "npm": "@ai-sdk/anthropic",
        "options": {"baseURL": variable("KUA_BANC_ADRESSE"), "apiKey": "cle-factice-du-banc"},
    }
    modeles = {}
    if jeton:
        entree = json.loads(Path(__file__).with_name("modele.json").read_text(encoding="utf-8"))
        fournisseur = {
            "npm": "@ai-sdk/openai-compatible",
            "options": {"baseURL": variable("KUA_BANC_ADRESSE"), "apiKey": jeton},
            "models": {_MODELE: entree},
        }
        modeles = {"model": f"banc/{_MODELE}", "small_model": f"banc/{_MODELE}"}
    return {**modeles, "enabled_providers": ["banc"], "provider": {"banc": fournisseur}}


class PoseDuBanc(BaseInstalledAgent):
    """Un outil posé depuis son archive, la clé prouvée hors de portée avant sa première demande. Commun à tous les agents du banc."""

    # Harbor ne cherche alors ni clé ni adresse dans l'environnement de l'hôte.
    MODEL_CONNECTION = None

    # Donnés par chaque agent.
    COMMANDE: str
    ARCHIVE: tuple[str, str]  # les variables qui donnent l'archive et sa somme
    ENVIRONNEMENT: dict[str, str]
    LANCEUR = ""  # commande jouée après la pose, si l'outil n'accepte pas telle quelle la ligne qu'écrit Harbor
    EXTRACTION = ""  # options de tar, si l'archive range l'outil dans un dossier
    # « opencode » : le nom que run() d'OpenCode appelle, dans la machine de l'exercice seulement.
    AUTRES_NOMS: tuple[str, ...] = ("opencode",)

    def __init__(self, *args, extra_env: dict[str, str] | None = None, **kwargs):
        # Un vrai exercice sans contrôle de la clé ne se crée pas.
        self._controle = (variable("KUA_BANC_CONTROLE"), variable("KUA_BANC_JOURNAUX")) if os.environ.get("KUA_BANC_JETON") else None
        super().__init__(*args, extra_env={**(extra_env or {}), **self.ENVIRONNEMENT}, **kwargs)

    @override
    def get_version_command(self) -> str | None:
        return f"{self.COMMANDE} --version"

    async def _poser(self, environment: BaseEnvironment, fichier: Path, somme: str, depot: str) -> str:
        """Envoie un fichier contrôlé sur l'hôte ; rend la commande qui le contrôle encore dedans."""
        with fichier.open("rb") as flux:
            lue = hashlib.file_digest(flux, "sha256").hexdigest()
        if lue != somme.lower():
            raise RuntimeError(f"{fichier.name} : somme {lue}, attendue {somme}")
        await environment.upload_file(fichier, depot)
        return f"echo {shlex.quote(f'{lue}  {depot}')} | sha256sum -c -; "

    @override
    async def install(self, environment: BaseEnvironment) -> None:
        # run() passe par « stdbuf », que toutes les images n'ont pas.
        await self.ensure_system_dependencies(environment, ("coreutils",))
        depot, dossier = f"/tmp/{self.COMMANDE}.tar.gz", f"/opt/{self.COMMANDE}"
        controle = await self._poser(environment, Path(variable(self.ARCHIVE[0])), variable(self.ARCHIVE[1]), depot)
        rg = "/tmp/rg-du-banc"
        controle_rg = await self._poser(environment, Path(variable("KUA_RG")), variable("KUA_RG_SOMME"), rg)
        await self.exec_as_root(
            environment,
            command=(
                f"set -eu; {controle}{controle_rg}"
                f"rm -rf {dossier}; mkdir -p {dossier}; tar -xzf {depot} {self.EXTRACTION}-C {dossier}; rm -f {depot}; "
                f"chown -R root:root {dossier}; chmod -R u=rwX,go=rX {dossier}; test -x {dossier}/{self.COMMANDE}; "
                f"for nom in {' '.join((self.COMMANDE, *self.AUTRES_NOMS))}; do ln -sfn {dossier}/{self.COMMANDE} /usr/local/bin/$nom; done; {self.LANCEUR}"
                # Celui de l'exercice garde la priorité ; sans aucun rg, l'outil en téléchargerait un.
                f"command -v rg > /dev/null || install -m 755 {rg} /usr/local/bin/rg; rm -f {rg}"
            ),
        )
        await self.exec_as_agent(environment, command=f"{self.COMMANDE} --version")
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


class AgentDuBanc(PoseDuBanc, OpenCode):
    """Un agent bâti sur celui d'OpenCode. Chacun donne ce qui lui est propre, et rien d'autre ne les sépare."""

    CONFIGURATION: dict
    CONFIGURATION_IMPOSEE: str  # lue par l'outil après la configuration livrée avec un exercice, elle l'emporte

    def __init__(self, *args, extra_env: dict[str, str] | None = None, **kwargs):
        jeton = os.environ.get("KUA_BANC_JETON")
        notres = {**copy.deepcopy(self.CONFIGURATION), **_un_seul_fournisseur(jeton)}
        imposee = {self.CONFIGURATION_IMPOSEE: json.dumps(notres)} if jeton else {}
        super().__init__(*args, extra_env={**(extra_env or {}), **imposee}, **kwargs)
        # Les nôtres en dernier : une option de la ligne de commande ne rouvre ni un service ni un autre fournisseur.
        self._opencode_config = self._deep_merge(copy.deepcopy(self._opencode_config), notres)
