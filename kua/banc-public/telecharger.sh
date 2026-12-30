#!/bin/bash
# kua_change: fichier propre à Kua (bancs). Prend un artefact d'un run : une connexion coupée ne fait plus tomber toute une mesure.
# Usage : GH_TOKEN=… telecharger.sh <run> <artefact> <dossier neuf>     Trois essais au plus, chacun dit ; un morceau d'essai raté n'est jamais gardé.
# Sortie : 0 pris, 2 demande mal formée, 3 pas pu prendre.
set -euo pipefail
RUN="${1:-}" ARTEFACT="${2:-}" DOSSIER="${3:-}"
if [[ ! "${RUN}" =~ ^[1-9][0-9]{0,15}$ || -z "${ARTEFACT}" || -z "${DOSSIER}" || -e "${DOSSIER}" ]]; then
  echo "::error::telecharger.sh <run> <artefact> <dossier neuf>"
  exit 2
fi
mkdir -p "$( dirname "${DOSSIER}" )"
for ESSAI in 1 2 3; do
  # À côté du dossier voulu : le renommage rend tout ou rien.
  RECU="$( mktemp -d "${DOSSIER}.XXXXXX" )"
  if gh run download "${RUN}" -R "${GITHUB_REPOSITORY}" -n "${ARTEFACT}" -D "${RECU}"; then
    # mktemp ferme le dossier aux autres comptes ; le juge lit sous le sien.
    chmod 755 "${RECU}"
    mv "${RECU}" "${DOSSIER}"
    [[ "${ESSAI}" == 1 ]] || echo "::warning::${ARTEFACT} : pris au ${ESSAI}e essai"
    exit 0
  fi
  echo "${ARTEFACT} : essai ${ESSAI} rate"
  sleep "${ESSAI}"
done
echo "::error::${ARTEFACT} : pas pu le prendre en trois essais"
exit 3
