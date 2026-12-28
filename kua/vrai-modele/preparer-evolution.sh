#!/bin/bash
# Fait partir la tâche « evolution » d'un projet écrit par Kua : un dossier neuf, projets/evolution-autre, que le banc prend à la
# place de la référence projets/evolution. CAHIER.md, EVOLUTION.md et README.md viennent de la référence ; src/, tests/ et
# package.json du projet rendu (celui de la référence s'il n'en a pas). Rien du projet rendu n'est exécuté, rien n'est effacé.
# Usage : bash kua/vrai-modele/preparer-evolution.sh <projet rendu> <dépôt>/kua/vrai-modele/projets/evolution-autre
# Sortie : 0 fait ; 2 refusé, avec sa raison, et rien n'est écrit.
set -euo pipefail

refuser() { echo "refusé : $1" >&2; exit 2; }

[[ $# -eq 2 ]] || refuser "deux dossiers attendus : le projet rendu, puis le dossier à écrire"
RENDU="${1%/}"
NEUF="${2%/}"
REFERENCE="$( dirname "${BASH_SOURCE[0]}" )/projets/evolution"
[[ "$( basename "${NEUF}" )" == evolution-autre ]] || refuser "la destination doit s'appeler « evolution-autre »"
[[ ! -e "${NEUF}" && ! -L "${NEUF}" ]] || refuser "la destination existe déjà : ${NEUF}"
[[ -d "${RENDU}" && ! -L "${RENDU}" ]] || refuser "le projet rendu n'est pas un dossier"

# Tout est contrôlé avant d'écrire.
for nom in src tests package.json; do
  [[ -e "${RENDU}/${nom}" || -L "${RENDU}/${nom}" ]] || continue
  liens="$( find "${RENDU}/${nom}" -type l )"
  [[ -z "${liens}" ]] || refuser "lien symbolique dans le projet rendu : ${liens}"
  autres="$( find "${RENDU}/${nom}" ! -type f ! -type d )"
  [[ -z "${autres}" ]] || refuser "ni fichier ni dossier dans le projet rendu : ${autres}"
done
[[ -f "${RENDU}/src/atelier.ts" ]] || refuser "src/atelier.ts manque dans le projet rendu"

mkdir "${NEUF}"
cp "${REFERENCE}/CAHIER.md" "${REFERENCE}/EVOLUTION.md" "${REFERENCE}/README.md" "${REFERENCE}/package.json" "${NEUF}/"
cp -R "${RENDU}/src" "${NEUF}/src"
[[ ! -d "${RENDU}/tests" ]] || cp -R "${RENDU}/tests" "${NEUF}/tests"
[[ ! -f "${RENDU}/package.json" ]] || cp "${RENDU}/package.json" "${NEUF}/package.json"
echo "départ écrit : ${NEUF}"
