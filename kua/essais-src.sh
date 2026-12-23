#!/usr/bin/env bash
# essais-src.sh <dossier de l'extension>
# Joue les essais ranges sous src/, que Kilo ne joue pas dans sa suite (plusieurs sont ecrits pour
# vitest, qu'il n'installe pas). Lit sur l'entree standard des lignes "<fichier>=<echecs>" : les
# fichiers deja rouges chez Kilo sur notre base commune, avec leur nombre d'echecs releve la-bas.
# Echoue si un autre fichier est rouge, ou si l'un de ceux-la n'a pas exactement ce nombre d'echecs :
# un echec de plus vient de nous, un de moins veut dire que la liste est a revoir.
# Utilise par kua-essais.yml.
set -euo pipefail

DUREE_MAX_S=120
cd "${1:?dossier de l extension manquant}"
CONNUS="$( cat )"
JOURNAL="$( mktemp )"
trap 'rm -f "${JOURNAL}"' EXIT

FAUTES=0
LUS=0
while IFS= read -r FICHIER; do
  LUS=$(( LUS + 1 ))
  CODE=0
  timeout "${DUREE_MAX_S}" bun test "./${FICHIER}" > "${JOURNAL}" 2>&1 < /dev/null || CODE=$?
  # Le bilan de bun (« 3 fail ») ; sans bilan (arret, delai depasse), le code de sortie seul compte.
  ECHECS="$( grep -aEo '^ *[0-9]+ fail$' "${JOURNAL}" | tail -1 | tr -dc '0-9' || true )"
  [[ -n "${ECHECS}" ]] || ECHECS="sans-bilan"
  ATTENDUS="$( awk -F= -v f="${FICHIER}" '$1 == f { print $2 }' <<< "${CONNUS}" )"
  [[ "${CODE}" -eq 0 || "${ECHECS}" != "0" ]] || ECHECS="sortie-${CODE}"
  echo "${FICHIER}=${ECHECS} (attendu : ${ATTENDUS:-0})"
  if [[ "${ECHECS}" != "${ATTENDUS:-0}" ]]; then
    echo "::error::${FICHIER} : ${ECHECS} echec(s) au lieu de ${ATTENDUS:-0}"
    tr -d '\000' < "${JOURNAL}" | tail -60
    FAUTES=$(( FAUTES + 1 ))
  fi
done < <( find src -type f | grep -E '[._](test|spec)\.(js|jsx|ts|tsx|mjs|cjs|mts|cts)$' | sort )

[[ "${LUS}" -gt 0 ]] || { echo "::error::Aucun essai trouve sous src/"; exit 1; }

# Un fichier de la liste qui n'existe plus : la liste est a revoir.
while IFS= read -r LIGNE; do
  [[ -z "${LIGNE}" || -f "${LIGNE%%=*}" ]] || { echo "::error::Absent : ${LIGNE%%=*}"; FAUTES=$(( FAUTES + 1 )); }
done <<< "${CONNUS}"

echo "${LUS} fichiers joues sous src/, ${FAUTES} ecart(s)"
[[ "${FAUTES}" -eq 0 ]]
