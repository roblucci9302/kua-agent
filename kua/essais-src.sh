#!/usr/bin/env bash
# essais-src.sh <dossier de l'extension> <echecs connus>
# Joue les essais ranges sous src/, que Kilo ne joue pas dans sa suite (plusieurs sont ecrits pour
# vitest, qu'il n'installe pas). <echecs connus> : une ligne "<fichier> > <nom de l'essai>" par essai
# deja rouge chez Kilo sur notre base commune ; "<fichier> > (ne se charge pas)" pour un fichier rouge
# sans essai en echec ; "<fichier> > (bilan) sortie 1, 5 pass, 2 fail, Ran 7 tests" pour chaque fichier
# rouge : un arret en route, une erreur hors essai ou un homonyme repare changent ce bilan, pas les noms.
# "#" ouvre un commentaire.
# Echoue si la liste des echecs n'est pas exactement celle-la : un nom de plus vient de nous, un nom
# de moins veut dire que la liste est a revoir. Utilise par kua-essais.yml.
set -euo pipefail

DUREE_MAX_S=120
DOSSIER="${1:?dossier de l extension manquant}"
CONNUS="${2:?liste des echecs connus manquante}"
TRAVAIL="$( mktemp -d )"
trap 'rm -rf "${TRAVAIL}"' EXIT
grep -vE '^(#|$)' "${CONNUS}" | LC_ALL=C sort > "${TRAVAIL}/attendus" || true

LUS=0
while IFS= read -r FICHIER; do
  LUS=$(( LUS + 1 ))
  CODE=0
  ( cd "${DOSSIER}" && timeout "${DUREE_MAX_S}" bun test "./${FICHIER}" ) > "${TRAVAIL}/journal" 2>&1 < /dev/null || CODE=$?
  # Une ligne "(fail) nom [12.30ms]" par echec ; bun les repete dans son bilan, d'ou sort -u plus bas.
  NOMS="$( tr -d '\000' < "${TRAVAIL}/journal" | sed -nE 's/^\(fail\) (.*)$/\1/p' | sed -E 's/ \[[0-9.]+m?s\]$//' )"
  [[ -n "${NOMS}" || "${CODE}" -eq 0 ]] || NOMS="(ne se charge pas)"
  if [[ -n "${NOMS}" ]]; then
    COMPTES="$( tr -d '\000' < "${TRAVAIL}/journal" | sed -nE 's/^ *([0-9]+ (pass|skip|todo|fail|errors?))$/\1/p; s/^(Ran [0-9]+ tests?) across .*$/\1/p' | paste -sd, - | sed 's/,/, /g' )"
    printf '%s\n(bilan) sortie %s, %s\n' "${NOMS}" "${CODE}" "${COMPTES:-sans bilan}" | sed "s|^|${FICHIER} > |" >> "${TRAVAIL}/lus"
  fi
  echo "${FICHIER} : sortie ${CODE}"
done < <( cd "${DOSSIER}" && find src -type f | grep -E '[._](test|spec)\.(js|jsx|ts|tsx|mjs|cjs|mts|cts)$' | sort )

[[ "${LUS}" -gt 0 ]] || { echo "::error::Aucun essai trouve sous src/"; exit 1; }
touch "${TRAVAIL}/lus"
LC_ALL=C sort -u "${TRAVAIL}/lus" > "${TRAVAIL}/echecs"
echo "${LUS} fichiers joues sous src/, $( wc -l < "${TRAVAIL}/echecs" | tr -d ' ' ) echecs, $( wc -l < "${TRAVAIL}/attendus" | tr -d ' ' ) connus"
if ! diff "${TRAVAIL}/attendus" "${TRAVAIL}/echecs" > "${TRAVAIL}/ecarts"; then
  sed -nE 's/^> (.*)$/NOUVEL ECHEC \1/p; s/^< (.*)$/ECHEC DISPARU \1/p' "${TRAVAIL}/ecarts"
  echo "::error::Les echecs sous src/ ne sont pas ceux de Kilo (liste ci-dessus)"
  exit 1
fi
