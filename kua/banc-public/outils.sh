#!/bin/bash
# kua_change: fichier propre à Kua (banc public). Ce que tous les travaux de kua-banc-public.yml installent, contrôlé avant usage.
# Usage, sur une machine de GitHub : outils.sh moteur (GH_TOKEN et EXTENSION_RUN) | harbor
set -euo pipefail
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
    {
      echo "KUA_MOTEUR_ARCHIVE=${PWD}/kua-moteur-linux-x64.tar.gz"
      echo "KUA_MOTEUR_SOMME=$( cut -d' ' -f1 kua-moteur-linux-x64.tar.gz.sha256 )"
    } >> "${GITHUB_ENV}"
    ;;
  harbor)
    python3.12 -m venv "${RUNNER_TEMP}/harbor"
    "${RUNNER_TEMP}/harbor/bin/pip" install --quiet --only-binary=:all: --require-hashes -r "${ICI}/harbor.lock.txt"
    "${RUNNER_TEMP}/harbor/bin/harbor" --version
    ;;
  *) echo "Usage : outils.sh moteur | harbor"; exit 2 ;;
esac
