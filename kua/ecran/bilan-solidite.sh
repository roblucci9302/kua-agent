#!/usr/bin/env bash
# Combien d'échecs de la vérification à l'écran ne venaient pas du travail jugé, lu sur les derniers runs de
# kua-ecran.yml. Une ligne par cause, avec les runs. Ne fait que lire GitHub.
#
# Usage : kua/ecran/bilan-solidite.sh [n] [branche]     (55 runs par défaut, toutes les branches)
#
# La cause est celle qu'écrit le compte rendu (rapport.json). Un run sans compte rendu se classe par son étape en
# échec, seulement si elle prouve que Kua n'y est pour rien (une signature cassée ne le prouve pas). Tout le reste est
# « non classé » : rien n'est deviné. « travail
# jugé » veut dire que le banc a mesuré un écart ; une erreur du banc découverte après coup n'y est pas reclassée.
# Sortie : 0, 2 usage, 3 pas pu être fait (GitHub illisible). Écrit pour le bash 3.2 de macOS ; demande gh, jq, unzip.

set -euo pipefail

DEPOT="roblucci9302/kua-agent"
usage() { echo "Usage : kua/ecran/bilan-solidite.sh [n] [branche]" >&2; exit 2; }
panne() { echo "Bilan pas pu être fait : $*" >&2; exit 3; }

[[ $# -le 2 ]] || usage
N="${1:-55}"
BRANCHE="${2:-}"
[[ "${N}" =~ ^[1-9][0-9]{0,2}$ ]] || usage
[[ -z "${BRANCHE}" || "${BRANCHE}" =~ ^[A-Za-z0-9._/-]+$ ]] || usage

TRAVAIL="$( mktemp -d "${TMPDIR:-/tmp}/bilan-solidite.XXXXXX" )"
trap 'rm -rf "${TRAVAIL}"' EXIT

: > "${TRAVAIL}/runs"
PAGE=1
while [[ "$( wc -l < "${TRAVAIL}/runs" )" -lt "${N}" ]]; do
  LUS="$( gh api "repos/${DEPOT}/actions/workflows/kua-ecran.yml/runs?per_page=100&page=${PAGE}${BRANCHE:+&branch=${BRANCHE}}" \
    --jq '.workflow_runs[] | "\(.id) \(.status) \(.conclusion // "aucune")"' )" || panne "liste des runs illisible"
  [[ -n "${LUS}" ]] || break
  echo "${LUS}" >> "${TRAVAIL}/runs"
  PAGE=$(( PAGE + 1 ))
done

# La cause d'un run sans compte rendu déposé, d'après l'étape de GitHub qui a échoué.
cause_de_l_etape() { # nom de l'étape
  case "$1" in
    "Essais de l'outil" | "Controler les entrees" | "Controler le run d'assemblage" | "Resoudre les versions de l'application") echo outil ;;
    "Set up job" | "Run actions/"* | "Telecharger l'application assemblee") echo machine ;;
    *) echo non-classe ;;
  esac
}

CAUSE=""
classer() { # run → CAUSE
  local artefact etape
  artefact="$( gh api "repos/${DEPOT}/actions/runs/$1/artifacts" \
    --jq '[.artifacts[] | select(.name == "ecran-kua")] | if length == 0 then "absent" elif .[0].expired then "expire" else (.[0].id | tostring) end' )" \
    || panne "artefacts du run $1 illisibles"
  case "${artefact}" in
    expire) CAUSE=non-classe ;;
    absent)
      etape="$( gh api "repos/${DEPOT}/actions/runs/$1/jobs" \
        --jq '[.jobs[].steps[]? | select(.conclusion == "failure" or .conclusion == "timed_out")] | .[0].name // ""' )" \
        || panne "étapes du run $1 illisibles"
      CAUSE="$( cause_de_l_etape "${etape}" )" ;;
    *)
      gh api "repos/${DEPOT}/actions/artifacts/${artefact}/zip" > "${TRAVAIL}/rapport.zip" || panne "compte rendu du run $1 illisible"
      # Un seul échec dû au travail jugé suffit ; sinon le moindre échec sans cause laisse le run non classé.
      CAUSE="$( unzip -p "${TRAVAIL}/rapport.zip" rapport.json 2> /dev/null | jq -r '
        [(.cause // empty), (.etapes[]? | select(.statut == "echec" or .statut == "indeterminee") | .cause // "non-classe")]
        | if any(. == "travail") then "travail" elif length == 0 or any(. == "non-classe") then "non-classe" else .[0] end' 2> /dev/null )" || CAUSE=non-classe
      [[ -n "${CAUSE}" ]] || CAUSE=non-classe ;;
  esac
  case "${CAUSE}" in travail | outil | machine) ;; *) CAUSE=non-classe ;; esac
}

LUS=0 VERTS=0 AUTRES=0 ECHECS=0
for NOM in travail outil machine non-classe; do : > "${TRAVAIL}/${NOM}"; done
while read -r ID STATUT CONCLUSION <&3; do
  [[ "${LUS}" -lt "${N}" ]] || break
  LUS=$(( LUS + 1 ))
  if [[ "${STATUT}" != "completed" || "${CONCLUSION}" == "cancelled" || "${CONCLUSION}" == "skipped" ]]; then
    AUTRES=$(( AUTRES + 1 ))
  elif [[ "${CONCLUSION}" == "success" ]]; then
    VERTS=$(( VERTS + 1 ))
  else
    ECHECS=$(( ECHECS + 1 ))
    classer "${ID}"
    echo "${ID}" >> "${TRAVAIL}/${CAUSE}"
  fi
done 3< "${TRAVAIL}/runs"

compte() { wc -l < "${TRAVAIL}/$1" | tr -d ' '; }
ligne() { # libellé fichier
  local runs
  runs="$( tr '\n' ' ' < "${TRAVAIL}/$2" )"
  echo "$1 : $( compte "$2" )${runs:+ (${runs% })}"
}

echo "${LUS} vérifications lues (${BRANCHE:+branche ${BRANCHE}}$( [[ -n "${BRANCHE}" ]] || echo "toutes les branches" )) : ${ECHECS} en échec, ${VERTS} vertes, ${AUTRES} annulées ou en cours"
ligne "travail jugé" travail
ligne "outil" outil
ligne "machine" machine
ligne "non classé" non-classe
echo "Sur ${ECHECS} échecs : $(( $( compte outil ) + $( compte machine ) )) prouvés hors du travail jugé (outil ou machine), $( compte travail ) du travail jugé, $( compte non-classe ) non classés"
