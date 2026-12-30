#!/bin/bash
# kua_change: fichier propre à Kua (banc public). Un vrai exercice de Terminal-Bench, ou celui d'exemple par le même chemin, à travers la
# passerelle. Usage, sur un Linux de GitHub, dans cet ordre :
#   vrai.sh preparer                       la séparation (machine.sh), sans clé
#   vrai.sh passerelle <faux|deepseek>     pour deepseek, la clé sur l'entrée standard ; faute de réserve, « motif=reserve » pour la suite
#   vrai.sh temoin | controler             cle.mjs : une clé à portée est vue ; celle-ci est hors de portée ; à portée, « controle=rate »
#   vrai.sh jouer <kua|opencode|pi> <exercice> [--attendu <issue>]
#   vrai.sh sans-passage                   la ligne d'un passage perdu, avant ou pendant : des constantes, avec MOTIF et CONTROLE
# Attend SORTIES, RUNNER_TEMP et OUTIL ; pour « jouer », ce qu'écrit outils.sh, et Harbor. Pour la ligne du duel, SERIE et MODELE.
# Rien d'un exercice n'entre dans le journal du run, qui est public : la sortie de Harbor va dans un fichier. Sont montrés son code de
# sortie, le relevé de cle.mjs, pris avant que l'agent parte, et le compte rendu de juger-vrai.mjs, une fois la clé cherchée dedans.
# La ligne du duel sort par ${RUNNER_TEMP}/depot-duel, la clé cherchée ; « ligne=oui » dit alors qu'on peut la déposer.
# Sortie de « jouer » : 0 ligne rendue et clé hors de portée, 1 sinon, 3 pas pu vérifier, 4 exercice non récupéré.
set -euo pipefail
ICI="$( cd "$( dirname "${BASH_SOURCE[0]}" )" && pwd )"
PROTEGES=/opt/kua-banc/kua/banc-public
PUBLIC=/var/lib/kua-banc
DEPOT=https://github.com/harbor-framework/terminal-bench.git
COMMIT=452bf305c6daa62fc59061d22133a7cbc7c1572e
# Notre limite de temps pour l'agent, en secondes : un travail de GitHub s'arrête à six heures, préparation et jugement compris.
LIMITE=10800
# La liste de duel.mjs, dans le même ordre : un essai les compare.
EXERCICES='gsea-proteomics ks-solver-cpp freecad-spring-clip sound-change-cascade production-planning photonic-waveguide-routing roy-polymorph-cn mvcc-lsm-compaction mp-checkpoint-consolidation cad-model atrx-vep-crispr telecom-entity-resolution'
DEPOSABLE="${RUNNER_TEMP}/depot-duel"
[[ "${GITHUB_ACTIONS:-}" == true ]] || { echo "seulement sur une machine de GitHub"; exit 2; }

acces() {
  [[ -r "${PUBLIC}/acces" ]] || { echo "::error::La passerelle n'est pas lancee"; exit 3; }
  mkdir -p "${SORTIES}"
  set -a
  # shellcheck source=/dev/null
  source "${PUBLIC}/acces"
  KUA_BANC_JOURNAUX="${SORTIES}"
  KUA_BANC_CONTROLE="${PROTEGES}/cle.mjs"
  set +a
}

# Pris au commit fixé, jamais recopié chez nous. Rend le dossier de l'exercice.
recuperer() {
  local nom="$1" copie="${RUNNER_TEMP}/terminal-bench"
  git init --quiet "${copie}"
  git -C "${copie}" remote add origin "${DEPOT}"
  git -C "${copie}" sparse-checkout set "tasks/${nom}"
  git -C "${copie}" fetch --quiet --depth 1 --filter=blob:none origin "${COMMIT}"
  git -C "${copie}" checkout --quiet --detach "${COMMIT}"
  # Appelée derrière un « || », où « set -e » ne vaut plus : c'est ce contrôle qui conclut.
  [[ "$( git -C "${copie}" rev-parse HEAD )" == "${COMMIT}" && -f "${copie}/tasks/${nom}/task.toml" ]] || return 1
  # Un docker-compose pourrait ouvrir l'hôte à l'exercice.
  [[ -z "$( find "${copie}/tasks/${nom}" -iname '*compose*.y*ml' -print -quit )" ]] || { echo "::error::Exercice refuse : docker-compose" >&2; return 1; }
  printf '%s' "${copie}/tasks/${nom}"
}

# Qui passe, avec quoi : lu par juger-vrai.mjs et duel.mjs.
identite() { # outil, exercice
  export KUA_DUEL_OUTIL="$1" KUA_DUEL_EXERCICE="$2" KUA_DUEL_SERIE="${SERIE:-premier}" KUA_DUEL_MODELE="${MODELE:-faux}" KUA_DUEL_COMMIT="${GITHUB_SHA}"
  case "$1" in
    # Vide si le téléchargement a échoué : juger-vrai.mjs la refuse, une ligne perdue la dit absente.
    kua) KUA_DUEL_EMPREINTE="${KUA_MOTEUR_SOMME:-}" ;;
    opencode) KUA_DUEL_EMPREINTE="${KUA_OPENCODE_SOMME:-}" ;;
    pi) KUA_DUEL_EMPREINTE="${KUA_PI_SOMME:-}" ;;
    *) echo "::error::Outil inconnu"; exit 2 ;;
  esac
  export KUA_DUEL_EMPREINTE
}

passerelle() {
  local modele="${1:?modele manquant}" code=0
  sudo "${PROTEGES}/machine.sh" passerelle "${modele}" "${OUTIL:?}" || code=$?
  [[ "${code}" != 5 ]] || echo "motif=reserve" >> "${GITHUB_OUTPUT}"
  exit "${code}"
}

controler() {
  local code=0
  acces
  node "${PROTEGES}/cle.mjs" essai || code=$?
  [[ "${code}" != 1 ]] || echo "controle=rate" >> "${GITHUB_OUTPUT}"
  exit "${code}"
}

# Rien que des constantes de duel.mjs et notre identité : personne n'a à y chercher la clé, et la passerelle ne le peut peut-être plus.
sans_passage() {
  identite "${OUTIL:?}" "${EXERCICE:?}"
  mkdir -p "${DEPOSABLE}"
  node "${ICI}/duel.mjs" sans-passage "${SORTIES}/controle-cle.txt" "${DEPOSABLE}/ligne-duel.json" | tee -a "${GITHUB_STEP_SUMMARY}"
  echo "ligne=oui" >> "${GITHUB_OUTPUT}"
}

# Le compte rendu et la ligne du duel, cherchés ensemble par la passerelle, qui s'arrête après.
publier() { # compte rendu, ligne
  local code=0
  local -a pieces=( "$1" )
  [[ ! -s "$2" ]] || pieces+=( "$2" )
  sudo "${PROTEGES}/machine.sh" publier "${pieces[@]}" | tee -a "${GITHUB_STEP_SUMMARY}" || code=$?
  [[ "${code}" != 6 ]] || echo "controle=rate" >> "${GITHUB_OUTPUT}"
  [[ "${code}" == 0 ]] || exit "${code}"
  [[ -s "$2" ]] || return 0
  mkdir -p "${DEPOSABLE}"
  cp "${PUBLIC}/depot/ligne-duel.json" "${DEPOSABLE}/ligne-duel.json"
  echo "ligne=oui" >> "${GITHUB_OUTPUT}"
}

jouer() {
  local outil="${1:?outil manquant}" nom="${2:?exercice manquant}" dossier part agent code=0 juge=0 rendu="${RUNNER_TEMP}/compte-rendu.txt"; shift 2
  export KUA_DUEL_LIGNE="${RUNNER_TEMP}/ligne-duel.json"
  identite "${outil}" "${nom}"
  case "${outil}" in kua) agent=agent_kua:AgentKua ;; opencode) agent=agent_opencode:AgentOpenCode ;; pi) agent=agent_pi:AgentPi ;; esac
  rm -f "${KUA_DUEL_LIGNE}"
  if [[ "${nom}" == exemple ]]; then
    dossier="${ICI}/exercice"
  elif [[ " ${EXERCICES} " == *" ${nom} "* ]]; then
    dossier="$( recuperer "${nom}" )" || { echo "::error::Exercice non recupere au commit fixe"; exit 4; }
  else
    echo "::error::Exercice inconnu"; exit 2
  fi
  acces
  # Harbor multiplie la limite de l'exercice : la part qui la ramène à la nôtre, ou 1 si elle est déjà plus courte.
  part="$( python3 -I -c 'import sys, tomllib; print(min(1.0, float(sys.argv[2]) / tomllib.load(open(sys.argv[1], "rb"))["agent"]["timeout_sec"]))' "${dossier}/task.toml" "${LIMITE}" )"
  PYTHONPATH="${ICI}" "${RUNNER_TEMP}/harbor/bin/harbor" run -p "${dossier}" --agent "${agent}" -m banc/deepseek \
    -o "${SORTIES}" --job-name "${nom}" -k 1 -n 1 -y --agent-timeout-multiplier "${part}" > "${SORTIES}/harbor-${nom}.txt" 2>&1 < /dev/null || code=$?
  echo "harbor : sortie ${code}"
  echo "::group::Controle de la cle, dans la machine de l'exercice"
  cat "${SORTIES}/controle-cle.txt" 2> /dev/null || echo "non joue"
  echo "::endgroup::"
  # Une panne de l'outil peut faire sortir Harbor en erreur : le juge lit le dossier et le journal de la passerelle, et lui seul conclut.
  node "${ICI}/juger-vrai.mjs" "${SORTIES}/${nom}" "${PUBLIC}/passerelle.jsonl" "${SORTIES}/controle-cle.txt" "${nom}" "$@" > "${rendu}" || juge=$?
  publier "${rendu}" "${KUA_DUEL_LIGNE}"
  exit "${juge}"
}

GESTE="${1:-}"
[[ $# -eq 0 ]] || shift
case "${GESTE}" in
  preparer) sudo bash "${ICI}/machine.sh" preparer "$( cd "${ICI}/../.." && pwd )" "$( dirname "$( dirname "$( realpath "$( command -v node )" )" )" )" ;;
  passerelle) passerelle "$@" ;;
  temoin) acces; node "${PROTEGES}/cle.mjs" temoin ;;
  controler) controler ;;
  jouer) jouer "$@" ;;
  sans-passage) sans_passage ;;
  *) echo "Usage : vrai.sh preparer | passerelle | temoin | controler | jouer | sans-passage"; exit 2 ;;
esac
