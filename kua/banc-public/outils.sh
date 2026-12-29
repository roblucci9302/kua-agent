#!/bin/bash
# kua_change: fichier propre à Kua (banc public). Ce que tous les travaux de kua-banc-public.yml installent, contrôlé avant usage.
# Usage, sur une machine de GitHub :
#   outils.sh moteur      le moteur de Kua et son rg (GH_TOKEN et EXTENSION_RUN)
#   outils.sh opencode    OpenCode, tel que publié
#   outils.sh harbor      le lanceur de Terminal-Bench
#   outils.sh lignes      les lignes du duel (GH_TOKEN, et RUNS : des numéros de runs, ou « tous ») dans ${RUNNER_TEMP}/lignes
set -euo pipefail
# La dernière version de la 1 : la 2.6.7 refuse la commande qu'écrit Harbor 0.32.0 (« --model » avant « run »).
OPENCODE_VERSION=v1.19.6
OPENCODE_SOMME=47734e08968b30cc22a0bffb6d9feeed76ad4aa743213a12122040392d09a057
ICI="$( cd "$( dirname "${BASH_SOURCE[0]}" )" && pwd )"
case "${1:-}" in
  moteur)
    if [[ ! "${EXTENSION_RUN:-}" =~ ^[1-9][0-9]{0,15}$ ]]; then
      echo "::error::extension_run n'est pas un identifiant de run"
      exit 1
    fi
    LU="$( gh api "repos/${GITHUB_REPOSITORY}/actions/runs/${EXTENSION_RUN}" --jq '[.path, .conclusion, .event, .head_repository.full_name] | join(" ")' )"
    if [[ "${LU}" != ".github/workflows/kua-extension.yml success workflow_dispatch ${GITHUB_REPOSITORY}" ]]; then
      echo "::error::Il faut un run reussi de kua-extension.yml, lance a la main dans ce depot. Lu : ${LU}"
      exit 1
    fi
    gh run download "${EXTENSION_RUN}" -R "${GITHUB_REPOSITORY}" -n kua-moteur-linux-x64 -D "${RUNNER_TEMP}/moteur"
    cd "${RUNNER_TEMP}/moteur"
    sha256sum --check --strict kua-moteur-linux-x64.tar.gz.sha256
    # Le même rg pour les deux outils.
    tar -xzf kua-moteur-linux-x64.tar.gz ./rg
    {
      echo "KUA_MOTEUR_ARCHIVE=${PWD}/kua-moteur-linux-x64.tar.gz"
      echo "KUA_MOTEUR_SOMME=$( cut -d' ' -f1 kua-moteur-linux-x64.tar.gz.sha256 )"
      echo "KUA_RG=${PWD}/rg"
      echo "KUA_RG_SOMME=$( sha256sum rg | cut -d' ' -f1 )"
    } >> "${GITHUB_ENV}"
    ;;
  opencode)
    mkdir -p "${RUNNER_TEMP}/opencode"
    ARCHIVE="${RUNNER_TEMP}/opencode/opencode-linux-x64.tar.gz"
    curl --fail --silent --show-error --location --retry 3 --output "${ARCHIVE}" \
      "https://github.com/anomalyco/opencode/releases/download/${OPENCODE_VERSION}/opencode-linux-x64.tar.gz"
    echo "${OPENCODE_SOMME}  ${ARCHIVE}" | sha256sum --check --strict
    printf 'KUA_OPENCODE_ARCHIVE=%s\nKUA_OPENCODE_SOMME=%s\n' "${ARCHIVE}" "${OPENCODE_SOMME}" >> "${GITHUB_ENV}"
    ;;
  lignes)
    API="repos/${GITHUB_REPOSITORY}/actions"
    DOSSIER="${RUNNER_TEMP}/lignes"
    mkdir -p "${DOSSIER}"
    if [[ "${RUNS:-}" == tous ]]; then
      # Une reprise se juge sur tout ce qui a été joué à ce commit : rien ne peut être oublié.
      RUNS="$( gh api --paginate "${API}/workflows/kua-banc-public.yml/runs?head_sha=${GITHUB_SHA}&branch=${GITHUB_REF_NAME}&status=completed&per_page=100" --jq '.workflow_runs[].id' | grep -vx "${GITHUB_RUN_ID}" | tr '\n' ' ' )" || RUNS=""
    fi
    if [[ ! "${RUNS:-}" =~ ^[1-9][0-9]{0,15}([\ ,]+[1-9][0-9]{0,15}){0,39}[\ ,]*$ ]]; then
      echo "::error::runs : aucun run, ou autre chose que des numeros de runs separes par des espaces"
      exit 1
    fi
    for RUN in ${RUNS//,/ }; do
      LU="$( gh api "${API}/runs/${RUN}" --jq '[.path, .status, .event, .head_repository.full_name, .head_branch, .head_sha] | join(" ")' )"
      if [[ "${LU}" != ".github/workflows/kua-banc-public.yml completed workflow_dispatch ${GITHUB_REPOSITORY} ${GITHUB_REF_NAME} ${GITHUB_SHA}" ]]; then
        echo "::error::Le run ${RUN} n'est pas un run fini de ce workflow, sur cette branche et a ce commit. Lu : ${LU}"
        exit 1
      fi
      # [ lignes déposées, lignes effacées par GitHub ]
      NOMBRES="$( gh api "${API}/runs/${RUN}/artifacts?per_page=100" --jq '[.artifacts[] | select(.name | startswith("ligne-duel-"))] | "\(length) \(map(select(.expired)) | length)"' )"
      if [[ "${NOMBRES#* }" != 0 ]]; then
        echo "::error::Le run ${RUN} a des lignes effacees par GitHub : le tableau serait incomplet"
        exit 1
      fi
      echo "run ${RUN} : ${NOMBRES% *} ligne(s)"
      [[ "${NOMBRES% *}" == 0 ]] || gh run download "${RUN}" -R "${GITHUB_REPOSITORY}" -p 'ligne-duel-*' -D "${DOSSIER}/${RUN}"
    done
    ;;
  harbor)
    python3.12 -m venv "${RUNNER_TEMP}/harbor"
    "${RUNNER_TEMP}/harbor/bin/pip" install --quiet --only-binary=:all: --require-hashes -r "${ICI}/harbor.lock.txt"
    "${RUNNER_TEMP}/harbor/bin/harbor" --version
    ;;
  *) echo "Usage : outils.sh moteur | opencode | harbor | lignes"; exit 2 ;;
esac
