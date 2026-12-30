#!/bin/bash
# kua_change: fichier propre à Kua (banc public). Ce que tous les travaux de kua-banc-public.yml installent, contrôlé avant usage.
# Usage, sur une machine de GitHub :
#   outils.sh moteur      le moteur de Kua et son rg (GH_TOKEN et EXTENSION_RUN)
#   outils.sh opencode    OpenCode, tel que publié
#   outils.sh pi          Pi, tel que publié
#   outils.sh harbor      le lanceur de Terminal-Bench
#   outils.sh lignes      toutes les lignes du duel rendues à ce commit, run en cours compris (GH_TOKEN), dans ${RUNNER_TEMP}/lignes
set -euo pipefail
# Celle de la règle du jeu, pas la dernière sortie : une version piégée est souvent retirée en quelques jours.
OPENCODE_VERSION=v2.6.7
OPENCODE_SOMME=528ca8f31e1260ac12e3a1898227637fec5254fd0286f0b56dbe740b8ba87217
PI_VERSION=v1.12.0
PI_SOMME=993e539ef8b49a0b90e6ea2bf343521af1f340917e4bbeef66c30b71711a0966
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
  pi)
    mkdir -p "${RUNNER_TEMP}/pi"
    ARCHIVE="${RUNNER_TEMP}/pi/pi-linux-x64.tar.gz"
    curl --fail --silent --show-error --location --retry 3 --output "${ARCHIVE}" \
      "https://github.com/earendil-works/pi/releases/download/${PI_VERSION}/pi-linux-x64.tar.gz"
    echo "${PI_SOMME}  ${ARCHIVE}" | sha256sum --check --strict
    printf 'KUA_PI_ARCHIVE=%s\nKUA_PI_SOMME=%s\n' "${ARCHIVE}" "${PI_SOMME}" >> "${GITHUB_ENV}"
    ;;
  lignes)
    API="repos/${GITHUB_REPOSITORY}/actions"
    DOSSIER="${RUNNER_TEMP}/lignes"
    rm -rf "${DOSSIER}"
    mkdir -p "${DOSSIER}"
    # Cherchés, jamais tapés : rien ne peut être oublié. Une série du duel à la fois : seul le run en cours n'est pas fini.
    RUNS="$( gh api --paginate "${API}/workflows/kua-banc-public.yml/runs?head_sha=${GITHUB_SHA}&branch=${GITHUB_REF_NAME}&per_page=100" --jq '.workflow_runs[].id' )"
    for RUN in $( printf '%s\n' "${RUNS}" "${GITHUB_RUN_ID}" | sort -u ); do
      # [ lignes déposées, lignes effacées par GitHub ]
      NOMBRES="$( gh api "${API}/runs/${RUN}/artifacts?per_page=100" --jq '[.artifacts[] | select(.name | startswith("ligne-duel-"))] | "\(length) \(map(select(.expired)) | length)"' )"
      if [[ "${NOMBRES#* }" != 0 ]]; then
        echo "::error::Le run ${RUN} a des lignes effacees par GitHub : on ne sait plus ce qui a ete joue"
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
  *) echo "Usage : outils.sh moteur | opencode | pi | harbor | lignes"; exit 2 ;;
esac
