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

# -a : un essai peut ecrire un octet nul, et grep lirait alors le journal comme un binaire.
while IFS= read -r LIGNE; do
  [[ -n "${LIGNE}" ]] || continue
  MOTIF="${LIGNE%=*}"
  ATTENDUS="${LIGNE##*=}"
  LUS="$( grep -acF -- "${MOTIF}" "${JOURNAL}" || true )"
  echo "Essais « ${MOTIF} » lus : ${LUS} (attendus : ${ATTENDUS})"
  if [[ "${LUS}" != "${ATTENDUS}" ]]; then
    SENS="trop"; (( LUS > ATTENDUS )) || SENS="pas assez"
    echo "::error::Les essais « ${MOTIF} » : ${SENS} d'essais lus (${LUS} au lieu de ${ATTENDUS})"
    exit 1
  fi
done

# Le journal peut réunir plusieurs lancements de bun test (un par fichier) : leurs nombres s'ajoutent.
FICHIERS_LUS="$( { grep -aEo 'across [0-9]+ files?' "${JOURNAL}" || true; } | awk '{ n += $2 } END { print n + 0 }' )"
if [[ "${FICHIERS_LUS}" != "${FICHIERS}" ]]; then
  echo "::error::bun test a lu ${FICHIERS_LUS} fichiers d'essais au lieu de ${FICHIERS}"
  exit 1
fi
