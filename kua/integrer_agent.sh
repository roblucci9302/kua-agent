#!/usr/bin/env bash
# Intègre notre extension de l'agent comme extension d'office d'une application Kua construite
# sans agent (dépôt public roblucci9302/kua, workflow kua-macos.yml).
#
# Usage : kua/integrer_agent.sh <chemin de Kua.app> <chemin de la VSIX>
# Aucun téléchargement : la VSIX vient du workflow kua-extension.yml de ce dépôt.

set -euo pipefail

AGENT_VERSION="7.8.40-kua.3"
AGENT_ID="kilocode.kilo-code"

APP="${1:?chemin de Kua.app attendu}"
VSIX="${2:?chemin de la VSIX attendu}"
EXTENSIONS="${APP}/Contents/Resources/app/extensions"
DESTINATION="${EXTENSIONS}/${AGENT_ID}"

if [[ ! -d "${EXTENSIONS}" ]]; then
  echo "Dossier des extensions d'office introuvable : ${EXTENSIONS}" >&2
  exit 1
fi

if [[ -e "${DESTINATION}" ]]; then
  echo "Extension deja presente : ${DESTINATION}" >&2
  exit 1
fi

if [[ ! -f "${VSIX}" ]]; then
  echo "VSIX introuvable : ${VSIX}" >&2
  exit 1
fi

TRAVAIL="$( mktemp -d "${RUNNER_TEMP:-${TMPDIR:-/tmp}}/agent.XXXXXX" )"
trap 'rm -rf "${TRAVAIL}"' EXIT

unzip -q "${VSIX}" 'extension/*' -d "${TRAVAIL}/vsix"

IDENTITE=$( jq -r '.publisher + "." + .name + "@" + .version' "${TRAVAIL}/vsix/extension/package.json" )

if [[ "${IDENTITE}" != "${AGENT_ID}@${AGENT_VERSION}" ]]; then
  echo "Archive inattendue : ${IDENTITE} (attendu ${AGENT_ID}@${AGENT_VERSION})" >&2
  exit 1
fi

mv "${TRAVAIL}/vsix/extension" "${DESTINATION}"

echo "Extension integree : ${IDENTITE} dans ${DESTINATION}"
