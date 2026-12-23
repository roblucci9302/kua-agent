#!/usr/bin/env bash
# Intègre notre extension de l'agent comme extension d'office d'une application Kua construite
# sans agent (dépôt public roblucci9302/kua, workflow kua-macos.yml).
#
# Usage : kua/integrer_agent.sh <chemin de Kua.app> <chemin de la VSIX>
# Aucun téléchargement : la VSIX vient du workflow kua-extension.yml de ce dépôt.

set -euo pipefail

# shellcheck source=kua/identite_agent.sh
source "$( cd "$( dirname "${BASH_SOURCE[0]}" )" && pwd )/identite_agent.sh"

APP="${1:?chemin de Kua.app attendu}"
VSIX="${2:?chemin de la VSIX attendu}"
EXTENSIONS="${APP}/Contents/Resources/app/extensions"

if [[ ! -d "${EXTENSIONS}" ]]; then
  echo "Dossier des extensions d'office introuvable : ${EXTENSIONS}" >&2
  exit 1
fi

# Un seul agent dans l'application, quel que soit son identifiant.
PRESENTS="$( agents_presents "${EXTENSIONS}" )"
if [[ -n "${PRESENTS}" ]]; then
  echo "Agent deja present dans l'application : ${PRESENTS//$'\n'/ }" >&2
  exit 1
fi

if [[ ! -f "${VSIX}" ]]; then
  echo "VSIX introuvable : ${VSIX}" >&2
  exit 1
fi

TRAVAIL="$( mktemp -d "${RUNNER_TEMP:-${TMPDIR:-/tmp}}/agent.XXXXXX" )"
trap 'rm -rf "${TRAVAIL}"' EXIT

unzip -q "${VSIX}" 'extension/*' -d "${TRAVAIL}/vsix"

IDENTITE="$( lire_identite_agent "${TRAVAIL}/vsix/extension/package.json" )"
DESTINATION="${EXTENSIONS}/${IDENTITE%% *}"

mv "${TRAVAIL}/vsix/extension" "${DESTINATION}"

echo "Extension integree : ${IDENTITE/ /@} dans ${DESTINATION}"
