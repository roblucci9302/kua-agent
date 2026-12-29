#!/bin/bash
# kua_change: fichier propre à Kua (banc public). Un parcours : la fausse IA dans un mode, un essai de l'exercice par Harbor,
# puis notre juge. Usage : parcours.sh <bon|mauvais|panne> <juste|fausse|pas-pu-verifier> [nom du dossier, le mode par défaut]
# Attend SORTIES, PORT, KUA_MOTEUR_ARCHIVE, KUA_MOTEUR_SOMME, et Harbor dans ${RUNNER_TEMP}/harbor.
# Sortie : celle de juger.mjs (0 issue attendue, 1 autre issue, 3 illisible) ; 4 si la fausse IA ou Harbor n'a pas marché.
set -euo pipefail
MODE="${1:?mode manquant}"
ATTENDU="${2:?issue attendue manquante}"
NOM="${3:-${MODE}}"
ICI="$( cd "$( dirname "${BASH_SOURCE[0]}" )" && pwd )"
mkdir -p "${SORTIES}"

# Le pont de Docker : joignable depuis la machine de l'exercice, pas depuis l'extérieur.
PONT="$( docker network inspect bridge --format '{{ (index .IPAM.Config 0).Gateway }}' )"
[[ "${PONT}" =~ ^172\.[0-9]+\.[0-9]+\.[0-9]+$ ]] || { echo "adresse du pont Docker inattendue : ${PONT}"; exit 4; }

JOURNAL="${SORTIES}/fausse-ia-${NOM}.txt"
node "${ICI}/fausse-ia.mjs" "${PONT}" "${PORT}" "${MODE}" > "${JOURNAL}" 2>&1 &
IA=$!
trap 'kill "${IA}" 2> /dev/null || true; wait "${IA}" 2> /dev/null || true' EXIT
for _ in $( seq 100 ); do
  grep -q 'fausse IA prête' "${JOURNAL}" && break
  kill -0 "${IA}" 2> /dev/null || break
  sleep 0.1
done
grep -q 'fausse IA prête' "${JOURNAL}" || { echo "la fausse IA n'a pas démarré :"; cat "${JOURNAL}"; exit 4; }

# Une panne de l'agent peut faire sortir Harbor en erreur : le juge lit le dossier, et lui seul conclut.
CODE=0
PYTHONPATH="${ICI}" KUA_BANC_ADRESSE="http://${PONT}:${PORT}/v1" \
  "${RUNNER_TEMP}/harbor/bin/harbor" run -p "${ICI}/exercice" --agent agent_kua:AgentKua -m banc/faux \
  -o "${SORTIES}" --job-name "${NOM}" -k 1 -n 1 -y || CODE=$?
echo "harbor : sortie ${CODE}"
[[ -d "${SORTIES}/${NOM}" ]] || { echo "Harbor n'a rien rangé"; exit 4; }
echo "demandes reçues par la fausse IA :"; tail -n 20 "${JOURNAL}"

node "${ICI}/juger.mjs" "${SORTIES}/${NOM}" --attendu "${ATTENDU}"
