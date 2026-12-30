# kua_change: fichier propre à Kua (banc public). Pi (earendil-works/pi, MIT) tel qu'il est publié, dans Harbor 0.32.0, pour le duel : son
# archive officielle au lieu du paquet npm, la passerelle pour seul fournisseur et les réglages du modèle de modele.json. Il garde ses
# consignes et ses outils ; ne sont coupées que ses demandes à ses propres services. L'agent « Pi » de Harbor installe Node et filtre la
# sortie avec lui : nos exercices n'ont ni l'un ni l'autre, d'où run() réécrit ici, filtré par grep.
#
# Variables lues sur la machine qui lance Harbor, en plus de celles de commun_agent.py, écrites par outils.sh :
#   KUA_PI_ARCHIVE, KUA_PI_SOMME   pi-linux-x64.tar.gz et sa somme SHA-256
# Pi ne se joue qu'à travers la passerelle (KUA_BANC_JETON) : le parcours de parcours.sh, au format d'Anthropic, est celui de Kua seul.
import json
import shlex
from pathlib import Path, PurePosixPath
from typing import override

from harbor.agents.installed.base import with_prompt_template
from harbor.agents.installed.pi import Pi
from harbor.environments.base import BaseEnvironment
from harbor.models.agent.context import AgentContext

from commun_agent import PoseDuBanc, variable

_DOSSIER = PurePosixPath("/tmp/kua-banc-pi")
_JETON = "KUA_BANC_PI_JETON"
_EXTENSION = "pi-reflexion.js"
_ARRET = "pi-arret.sh"
# Les mêmes que ceux que l'agent de Harbor écarte : chaque morceau redit tout ce qui précède, la trace enflerait sans fin.
_ECARTES = ("message_update", "tool_execution_update")


def _modeles() -> dict:
    """models.json : https://github.com/earendil-works/pi/blob/v1.12.0/packages/coding-agent/docs/models-configuration.md"""
    entree = json.loads(Path(__file__).with_name("modele.json").read_text(encoding="utf-8"))
    modele = {
        "id": entree["id"],
        "name": entree["name"],
        "reasoning": True,
        "input": entree["modalities"]["input"],
        "contextWindow": entree["limit"]["context"],
        "maxTokens": entree["limit"]["output"],
    }
    fournisseur = {
        "baseUrl": variable("KUA_BANC_ADRESSE"),
        "apiKey": f"${_JETON}",
        "api": "openai-completions",
        # Aucun niveau de réflexion dans la demande : l'effort par défaut du modèle, comme pour les autres.
        "compat": {"supportsReasoningEffort": False, "supportsDeveloperRole": False, "maxTokensField": "max_tokens"},
        "models": [modele],
    }
    return {"providers": {"banc": fournisseur}}


class AgentPi(PoseDuBanc, Pi):
    COMMANDE = "pi"
    ARCHIVE = ("KUA_PI_ARCHIVE", "KUA_PI_SOMME")
    EXTRACTION = "--strip-components=1 "
    AUTRES_NOMS = ()
    # Ni recherche de version, ni liste de modèles prise ailleurs, ni téléchargement d'outils. Sa mesure d'usage est fermée d'origine,
    # le partage n'existe que sur commande, et il n'a pas de recherche web.
    ENVIRONNEMENT = {"PI_OFFLINE": "1"}

    @override
    @with_prompt_template
    async def run(self, instruction: str, environment: BaseEnvironment, context: AgentContext) -> None:
        jeton = variable("KUA_BANC_JETON")
        reglages = _modeles()
        extension, arret = ((_DOSSIER / nom).as_posix() for nom in (_EXTENSION, _ARRET))
        sources = [Path(__file__).with_name(nom).read_text(encoding="utf-8") for nom in (_EXTENSION, _ARRET)]
        ecrire = (
            f"set -eu; mkdir -p {_DOSSIER}; "
            f"printf %s {shlex.quote(json.dumps(reglages))} > {_DOSSIER}/models.json; "
            f"printf %s {shlex.quote(sources[0])} > {extension}; "
            f"printf %s {shlex.quote(sources[1])} > {arret}"
        )
        await self.exec_as_agent(environment, command=ecrire)
        competences = self._build_register_skills_command()
        if competences:
            await self.exec_as_agent(environment, command=competences)

        sessions = shlex.quote(str(self.environment_logs_dir / self._SESSIONS_DIRECTORY))
        trace = shlex.quote(str(self.environment_logs_dir / self._OUTPUT_FILENAME))
        ecartes = " ".join(f"""-e '^{{"type":"{nom}"'""" for nom in _ECARTES)
        modele = shlex.quote(reglages["providers"]["banc"]["models"][0]["id"])
        # La consigne sur l'entrée standard, comme chez Harbor. La sortie de pi reste celle de la chaîne ; grep sort 1 s'il n'a rien gardé.
        await self.exec_as_agent(
            environment,
            command=(
                f'set -o pipefail; mkdir -p {sessions}; consigne="$KUA_BANC_CONSIGNE"; unset KUA_BANC_CONSIGNE; '
                f'printf %s "$consigne" | PI_CODING_AGENT_DIR={_DOSSIER} pi --print --mode json --session-dir {sessions} '
                f"--provider banc --model {modele} --extension {extension} 2>&1 "
                f'| {{ grep -a -v {ecartes} > {trace} || [ "$?" = 1 ]; }} '
                # pi sort 0 même arrêté par une erreur de l'IA ; Kua et OpenCode sortent 1.
                f"&& sh {arret} {trace}"
            ),
            env={"KUA_BANC_CONSIGNE": instruction, _JETON: jeton},
        )
