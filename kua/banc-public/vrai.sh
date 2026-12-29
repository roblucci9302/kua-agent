#!/bin/bash
# kua_change: fichier propre à Kua (banc public). Un vrai exercice de Terminal-Bench, ou celui d'exemple par le même chemin, à travers la
# passerelle. Usage, sur un Linux de GitHub, dans cet ordre :
#   vrai.sh preparer                       la séparation (machine.sh), sans clé
#   vrai.sh passerelle <faux|deepseek>     pour deepseek, la clé sur l'entrée standard
#   vrai.sh temoin | controler             cle.mjs : une clé à portée est vue ; celle-ci est hors de portée
#   vrai.sh jouer <exercice> [--attendu <issue>]
# Attend SORTIES et RUNNER_TEMP ; pour « jouer », KUA_MOTEUR_ARCHIVE, KUA_MOTEUR_SOMME et Harbor (outils.sh).
# Rien d'un exercice n'entre dans le journal du run, qui est public : la sortie de Harbor va dans un fichier. Sont montrés son code de
# sortie, le relevé de cle.mjs, pris avant que l'agent parte, et le compte rendu de juger-vrai.mjs, une fois la clé cherchée dedans.
# Sortie de « jouer » : 0 issue et coût rendus, 1 sinon, 3 pas pu vérifier, 4 exercice non récupéré.
set -euo pipefail
ICI="$( cd "$( dirname "${BASH_SOURCE[0]}" )" && pwd )"
PROTEGES=/opt/kua-banc/kua/banc-public
PUBLIC=/var/lib/kua-banc
DEPOT=https://github.com/harbor-framework/terminal-bench.git
COMMIT=452bf305c6daa62fc59061d22133a7cbc7c1572e
# Notre limite de temps pour l'agent, en secondes : un travail de GitHub s'arrête à six heures, préparation et jugement compris.
LIMITE=10800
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

jouer() {
  local nom="${1:?exercice manquant}" dossier part code=0 juge=0; shift
  case "${nom}" in
  exemple) dossier="${ICI}/exercice" ;;
  bun-sourcemap-leak | react-lead-form | session-window-debug)
    dossier="$( recuperer "${nom}" )" || { echo "::error::Exercice non recupere au commit fixe"; exit 4; } ;;
  *) echo "::error::Exercice inconnu"; exit 2 ;;
  esac
  acces
  # Harbor multiplie la limite de l'exercice : la part qui la ramène à la nôtre, ou 1 si elle est déjà plus courte.
  part="$( python3 -I -c 'import sys, tomllib; print(min(1.0, float(sys.argv[2]) / tomllib.load(open(sys.argv[1], "rb"))["agent"]["timeout_sec"]))' "${dossier}/task.toml" "${LIMITE}" )"
  PYTHONPATH="${ICI}" "${RUNNER_TEMP}/harbor/bin/harbor" run -p "${dossier}" --agent agent_kua:AgentKua -m banc/deepseek \
    -o "${SORTIES}" --job-name "${nom}" -k 1 -n 1 -y --agent-timeout-multiplier "${part}" > "${SORTIES}/harbor-${nom}.txt" 2>&1 < /dev/null || code=$?
  echo "harbor : sortie ${code}"
  echo "::group::Controle de la cle, dans la machine de l'exercice"
  cat "${SORTIES}/controle-cle.txt" 2> /dev/null || echo "non joue"
  echo "::endgroup::"
  # Une panne de Kua peut faire sortir Harbor en erreur : le juge lit le dossier et le journal de la passerelle, et lui seul conclut.
  node "${ICI}/juger-vrai.mjs" "${SORTIES}/${nom}" "${PUBLIC}/passerelle.jsonl" "${nom}" "$@" > "${RUNNER_TEMP}/compte-rendu.txt" || juge=$?
  sudo "${PROTEGES}/machine.sh" publier "${RUNNER_TEMP}/compte-rendu.txt" | tee -a "${GITHUB_STEP_SUMMARY}"
  exit "${juge}"
}

GESTE="${1:-}"
[[ $# -eq 0 ]] || shift
case "${GESTE}" in
  preparer) sudo bash "${ICI}/machine.sh" preparer "$( cd "${ICI}/../.." && pwd )" "$( dirname "$( dirname "$( realpath "$( command -v node )" )" )" )" ;;
  passerelle) sudo "${PROTEGES}/machine.sh" passerelle "$@" ;;
  temoin) acces; node "${PROTEGES}/cle.mjs" temoin ;;
  controler) acces; node "${PROTEGES}/cle.mjs" essai ;;
  jouer) jouer "$@" ;;
  *) echo "Usage : vrai.sh preparer | passerelle | temoin | controler | jouer"; exit 2 ;;
esac
