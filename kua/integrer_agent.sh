#!/usr/bin/env bash
# Intègre notre extension de l'agent comme extension d'office d'une application Kua construite
# sans agent (dépôt public roblucci9302/kua, workflow kua-macos.yml).
#
# Usage : kua/integrer_agent.sh <chemin de Kua.app> <chemin de la VSIX>
# Aucun téléchargement : la VSIX vient du workflow kua-extension.yml de ce dépôt.
# Il copie aussi, hors de l'agent, la pièce qui dit dans un dossier non approuvé pourquoi l'agent est éteint (M6c). Elle
# reste active dans ce dossier parce qu'elle n'a pas de programme : le script la refuse si elle manque ou porte autre chose
# que son manifeste et ses icônes.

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

if [[ -e "${EXTENSIONS}/${ID_AGENT}" ]]; then
  echo "Agent deja present dans l'application : ${ID_AGENT}" >&2
  exit 1
fi

if [[ ! -f "${VSIX}" ]]; then
  echo "VSIX introuvable : ${VSIX}" >&2
  exit 1
fi

if [[ -e "${EXTENSIONS}/${ID_DOSSIER}" ]]; then
  echo "Deja present dans l'application : ${ID_DOSSIER}" >&2
  exit 1
fi

refuser_dossier() {
  echo "Dossier a approuver refuse : $1" >&2
  exit 1
}

# Liste de ce qui est admis, pas de ce qui est interdit : un programme, un evenement d'activation, une commande, une
# dependance ou un fichier de code, sous quelque nom que ce soit, est refuse.
controler_dossier() {
  local piece="$1" intrus faute identifiant
  [[ -d "${piece}" && ! -L "${piece}" && -f "${piece}/package.json" ]] || refuser_dossier "absente de la VSIX"
  intrus="$( cd "${piece}" && find . ! -type d ! \( -type f \( -path ./package.json -o -path './icons/*.png' \) \) )"
  [[ -z "${intrus}" ]] || refuser_dossier "fichier non admis : ${intrus}"
  faute="$( jq -r '
    [ (keys[] | select(IN("publisher", "name", "displayName", "version", "engines", "contributes") | not)),
      ((.contributes // {}) | keys[] | select(IN("viewsContainers", "views", "viewsWelcome") | not) | "contributes." + .)
    ] | join(", ")' "${piece}/package.json" )" || refuser_dossier "manifeste illisible"
  [[ -z "${faute}" ]] || refuser_dossier "le manifeste porte : ${faute}"
  identifiant="$( jq -r '"\(.publisher).\(.name)"' "${piece}/package.json" )"
  [[ "${identifiant}" == "${ID_DOSSIER}" ]] || refuser_dossier "identifiant inattendu : ${identifiant} (attendu ${ID_DOSSIER})"
}

TRAVAIL="$( mktemp -d "${RUNNER_TEMP:-${TMPDIR:-/tmp}}/agent.XXXXXX" )"
trap 'rm -rf "${TRAVAIL}"' EXIT

unzip -q "${VSIX}" 'extension/*' -d "${TRAVAIL}/vsix"

IDENTITE="$( lire_identite_agent "${TRAVAIL}/vsix/extension/package.json" )"
DESTINATION="${EXTENSIONS}/${IDENTITE%% *}"
# Avant de rien poser : une piece refusee laisse l'application intacte.
controler_dossier "${TRAVAIL}/vsix/extension/${CHEMIN_DOSSIER}"

mv "${TRAVAIL}/vsix/extension" "${DESTINATION}"
# Copiee, pas deplacee : l'original reste dans l'agent, que assembler.sh compare a la VSIX apres la signature.
cp -R "${DESTINATION}/${CHEMIN_DOSSIER}" "${EXTENSIONS}/${ID_DOSSIER}"

echo "Extension integree : ${IDENTITE/ /@} dans ${DESTINATION}"
