#!/bin/bash
# Fait partir la tâche « evolution » d'un projet écrit par Kua : src/, tests/ et package.json du dossier sont remplacés par ceux
# du projet rendu ; CAHIER.md, README.md et EVOLUTION.md restent. Rien du projet rendu n'est exécuté.
# Usage : bash kua/vrai-modele/preparer-evolution.sh <projet rendu> <dossier evolution>
# Sortie : 0 fait ; 2 refusé, avec sa raison, et rien n'est changé.
set -euo pipefail

refuser() { echo "refusé : $1" >&2; exit 2; }

[[ $# -eq 2 ]] || refuser "deux dossiers attendus : le projet rendu, puis le dossier evolution"
RENDU="${1%/}"
EVOLUTION="${2%/}"
[[ -d "${EVOLUTION}" && ! -L "${EVOLUTION}" && "$( basename "${EVOLUTION}" )" == evolution ]] \
  || refuser "la destination n'est pas un dossier « evolution »"
[[ -d "${RENDU}" && ! -L "${RENDU}" ]] || refuser "le projet rendu n'est pas un dossier"
[[ ! "${RENDU}" -ef "${EVOLUTION}" ]] || refuser "le projet rendu et la destination sont le même dossier"

# Tout est contrôlé avant de toucher à quoi que ce soit.
for nom in src tests package.json; do
  [[ -e "${RENDU}/${nom}" || -L "${RENDU}/${nom}" ]] || continue
  liens="$( find "${RENDU}/${nom}" -type l )"
  [[ -z "${liens}" ]] || refuser "lien symbolique dans le projet rendu : ${liens}"
  autres="$( find "${RENDU}/${nom}" ! -type f ! -type d )"
  [[ -z "${autres}" ]] || refuser "ni fichier ni dossier dans le projet rendu : ${autres}"
done
[[ -f "${RENDU}/src/atelier.ts" ]] || refuser "src/atelier.ts manque dans le projet rendu"
[[ -f "${RENDU}/package.json" ]] || refuser "package.json manque dans le projet rendu"

rm -rf "${EVOLUTION:?}/src" "${EVOLUTION:?}/tests" "${EVOLUTION:?}/package.json"
cp -R "${RENDU}/src" "${EVOLUTION}/src"
[[ ! -d "${RENDU}/tests" ]] || cp -R "${RENDU}/tests" "${EVOLUTION}/tests"
cp "${RENDU}/package.json" "${EVOLUTION}/package.json"
echo "départ remplacé : ${EVOLUTION}"
