#!/usr/bin/env bash
# compter-essais.sh <journal de bun test> <nombre de fichiers attendu>
# Lit sur l'entrée standard des lignes "<motif>=<nombre>" (le motif : nom du describe suivi de
# " >", tel que bun l'écrit devant chaque essai). Échoue si un motif n'apparaît pas exactement ce
# nombre de fois dans le journal, ou si bun test n'a pas lu le nombre de fichiers attendu : sans
# cela, un vert ne prouverait pas que les essais de Kua ont tourné. Utilisé par kua-essais.yml.
set -euo pipefail

JOURNAL="${1:?journal de bun test manquant}"
FICHIERS="${2:?nombre de fichiers attendu manquant}"
[[ -f "${JOURNAL}" ]] || { echo "::error::Journal absent : ${JOURNAL}"; exit 1; }

while IFS= read -r LIGNE; do
  [[ -n "${LIGNE}" ]] || continue
  MOTIF="${LIGNE%=*}"
  ATTENDUS="${LIGNE##*=}"
  LUS="$( grep -cF -- "${MOTIF}" "${JOURNAL}" || true )"
  echo "Essais « ${MOTIF} » lus : ${LUS} (attendus : ${ATTENDUS})"
  if [[ "${LUS}" != "${ATTENDUS}" ]]; then
    echo "::error::Les essais « ${MOTIF} » n'ont pas tous tourne"
    exit 1
  fi
done

if ! grep -Eq "across ${FICHIERS} files" "${JOURNAL}"; then
  echo "::error::bun test n'a pas lu les ${FICHIERS} fichiers d'essais attendus"
  exit 1
fi
