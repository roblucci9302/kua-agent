#!/usr/bin/env bash
# Séance observée de Kua sur un Mac de GitHub (kua-observer-reseau.yml), par phases :
#   preparer  dossier des résultats, version observée
#   seance    capture par programme, relevé des programmes, sentinelle de début, la séance (seance.mjs : passerelle
#             locale, faux modèle, connexion, demande, fermeture, puis le moteur lancé à la main), sentinelle de fin, arrêt
#   analyser  analyser.py : qui a joint quoi, et le verdict
#   verifier  sort 0 (rien d'autre joint), 1 (site inattendu) ou 2 (pas pu vérifier) ; une ligne (pass) ou (fail) pour le
#             moteur lancé à la main, que lisent les preuves
#
# Entrées (environnement) : OBS (dossier de travail vide), APP (Kua.app vérifiée), ASSEMBLAGE (facultatif :
# assemblage.json, recopié dans les résultats), TEMOIN_INATTENDU (« true » : séance témoin, qui doit sortir rouge),
# TEMOIN_DETACHE (« true » : témoin dont le parent meurt tout de suite, qui doit sortir rouge ou « pas pu vérifier »).
# Aucune clé : un vrai modèle se joue par kua-vrai-modele.yml.
# Résultats : ${OBS}/resultats (l'artefact observation-reseau). La capture brute reste à côté, dans ${OBS}/captures.
#
# Capture : `sudo tcpdump` sur `pktap` et chaque interface active non-boucle qui porte une adresse IPv4 : chaque paquet
# porte son programme. La boucle locale (passerelle, faux modèle, moteur) n'est pas capturée.

set -euo pipefail

: "${OBS:?OBS manquant}"
: "${APP:?APP manquant}"

ICI="$( cd "$( dirname "${BASH_SOURCE[0]}" )" && pwd )"
# shellcheck source=kua/identite_agent.sh
source "${ICI}/../identite_agent.sh"
ATTENTE_CAPTURE_S=30        # tcpdump à l'écoute
ATTENTE_SENTINELLE_S=60     # le paquet de la sentinelle visible dans le fichier
TAMPON_CAPTURE_KIO=65536    # tampon du noyau pour la capture : une perte rend la séance « pas pu vérifier »
TEMOIN_INATTENDU="${TEMOIN_INATTENDU:-false}"
TEMOIN_DETACHE="${TEMOIN_DETACHE:-false}"

RES="${OBS}/resultats"
CAPTURES="${OBS}/captures"
JOURNAUX="${RES}/journaux"
CAPTURE="${CAPTURES}/seance.pcapng"
JOURNAL_CAPTURE="${RES}/tcpdump.log"
SEANCE_TXT="${RES}/seance.txt"
VERIFS="${RES}/verifications.tsv"
EXECUTABLE="${APP}/Contents/MacOS/Kua"
VERIFS_REQUISES="kua_lance connexion demande_envoyee bonjour_marqueur commande_lancee passerelle_demandes faux_modele_requetes kua_quitte moteur_a_la_main"

noter() {
  mkdir -p "${RES}"
  printf '%s %s\n' "$( date -u +%H:%M:%S )" "$*" | tee -a "${SEANCE_TXT}"
}

echec() {
  noter "ECHEC : $*"
  exit 1
}

# PID du processus principal (chemin exact de l'exécutable), vide sinon.
pid_principal() {
  ps -axo pid=,command= | awk -v exe="${EXECUTABLE}" '
    { pid = $1; sub(/^ *[0-9]+ /, ""); if (!vu && ($0 == exe || index($0, exe " ") == 1)) { print pid; vu = 1 } }'
}

# ---------- capture ----------

interfaces() {
  local i info
  for i in $( ifconfig -l ); do
    [[ "${i}" == lo* ]] && continue
    info="$( ifconfig "${i}" 2>/dev/null || true )"
    [[ "${info}" == *"status: inactive"* ]] && continue
    printf '%s\n' "${info}" | awk '$1 == "inet" { trouve = 1 } END { exit !trouve }' || continue
    echo "${i}"
  done
}

vider_cache_dns() {
  sudo -n dscacheutil -flushcache || true
  sudo -n killall -HUP mDNSResponder || true
}

demarrer_capture() {
  local liste attente=0
  mkdir -p "${CAPTURES}"
  liste="$( interfaces | tr '\n' ',' )"
  [[ -n "${liste}" ]] || echec "aucune interface active non-boucle avec une adresse IPv4"
  vider_cache_dns
  sudo -n tcpdump -i "pktap,${liste%,}" -n -s 0 -B "${TAMPON_CAPTURE_KIO}" -U -w "${CAPTURE}" 2> "${JOURNAL_CAPTURE}" &
  until grep -q 'listening on' "${JOURNAL_CAPTURE}" 2>/dev/null; do
    [[ "${attente}" -lt "${ATTENTE_CAPTURE_S}" ]] || echec "tcpdump ne capture pas : $( cat "${JOURNAL_CAPTURE}" )"
    sleep 1
    attente=$(( attente + 1 ))
  done
  noter "capture demarree sur : pktap,${liste%,}"
}

# Un curl de pid connu joint example.org ; la capture doit le montrer avec ce pid. Au début, cela prouve que le relevé
# attribue ; à la fin, que tout ce qui précède est écrit. Pid ajouté à ${OBS}/sentinelles.
sentinelle() { # nom
  local pid attente=0
  curl -sS --max-time 20 -o /dev/null https://example.org/ &
  pid=$!
  wait "${pid}" || echec "sentinelle ${1} : example.org injoignable"
  until python3 -I "${ICI}/analyser.py" --voit "${pid}" --seance "${CAPTURE}"; do
    [[ "${attente}" -lt "${ATTENTE_SENTINELLE_S}" ]] || echec "sentinelle ${1} (pid ${pid}) absente de la capture"
    sleep 1
    attente=$(( attente + 1 ))
  done
  printf '%s,' "${pid}" >> "${OBS}/sentinelles"
  noter "sentinelle ${1} vue dans la capture"
}

arreter_capture() {
  # pgrep sans sudo (aucun processus intermédiaire dont la ligne contiendrait le motif), puis
  # SIGINT par sudo : tcpdump vide son tampon et ferme le fichier.
  local motif="tcpdump -i pktap.* -w ${CAPTURE}" pids attente=0
  pids="$( pgrep -f -- "${motif}" | tr '\n' ' ' || true )"
  [[ -n "${pids// /}" ]] || echec "aucun tcpdump en cours"
  # shellcheck disable=SC2086
  sudo -n kill -INT ${pids} || true
  while pgrep -f -- "${motif}" > /dev/null && [[ "${attente}" -lt 10 ]]; do
    sleep 1
    attente=$(( attente + 1 ))
  done
  sudo -n chown "$( id -u )" "${CAPTURE}"
  noter "capture arretee : $( wc -c < "${CAPTURE}" | tr -d ' ' ) octets"
}

# ---------- phases ----------

preparer() {
  mkdir -p "${RES}" "${JOURNAUX}"
  : > "${VERIFS}"
  : > "${OBS}/sentinelles"
  ifconfig > "${RES}/interfaces.txt"
  scutil --dns > "${RES}/resolveurs-dns.txt" || true

  # Version de l'agent observé : le contrôle outils/domaines-couverts.sh --permis-seulement la lit.
  local agent="${APP}/Contents/Resources/app/extensions/${ID_AGENT}" identite
  identite="$( lire_identite_agent "${agent}/package.json" )" || echec "agent absent ou inattendu : ${agent}"
  printf '%s\n' "${identite#* }" > "${RES}/version-agent.txt"
  noter "agent observe : ${identite/ /@}"

  # Runs assemblés (kua-assembler.yml) : outils/domaines-couverts.sh --editeur lit editeur_run.
  # Absent d'un assemblage ancien : la séance est observée quand même, ce contrôle échouera.
  if [[ -n "${ASSEMBLAGE:-}" && -f "${ASSEMBLAGE}" ]]; then
    cp "${ASSEMBLAGE}" "${RES}/assemblage.json"
    noter "assemblage : $( tr -d '\n' < "${RES}/assemblage.json" )"
  else
    noter "assemblage.json absent (${ASSEMBLAGE:-ASSEMBLAGE non fourni})"
  fi
  [[ -z "$( pid_principal )" ]] || echec "un Kua tourne deja avant la seance"
}

seance() {
  local p commande options=()
  [[ -z "$( pid_principal )" ]] || echec "Kua tourne avant la seance"
  [[ "${TEMOIN_INATTENDU}" != "true" ]] || options=( --temoin-inattendu )
  [[ "${TEMOIN_DETACHE}" != "true" ]] || options=( --temoin-detache )

  rm -f "${OBS}/arret-echantillonneur"
  : > "${RES}/processus-kua.tsv"
  python3 -I "${ICI}/echantillonneur.py" --application "${APP}" --processus "${RES}/processus-kua.tsv" \
    --vus "${RES}/programmes-vus.txt" --arret "${OBS}/arret-echantillonneur" > "${JOURNAUX}/echantillonneur.log" 2>&1 &
  echo $! > "${OBS}/echantillonneur.pid"
  demarrer_capture
  sentinelle debut

  noter "seance de Kua${options[*]:+ (temoin ${options[*]:-})}"
  node "${ICI}/seance.mjs" "${APP}" "${RES}" ${options[@]+"${options[@]}"} 2>&1 | tee -a "${SEANCE_TXT}"

  # Restes de l'arbre (moteur orphelin ?) : notés, puis arrêtés.
  while IFS=$'\t' read -r p _ _ commande; do
    if kill -0 "${p}" 2>/dev/null; then
      noter "reste apres fermeture : ${p} ${commande}"
      kill -TERM "${p}" 2>/dev/null || true
    fi
  done < "${RES}/processus-kua.tsv"

  sentinelle fin
  touch "${OBS}/arret-echantillonneur"
  wait "$( cat "${OBS}/echantillonneur.pid" )"
  arreter_capture
}

analyser() {
  local requises="${VERIFS_REQUISES}" code
  [[ "${TEMOIN_INATTENDU}" != "true" && "${TEMOIN_DETACHE}" != "true" ]] || requises="${requises} temoin_execute"
  mkdir -p "${RES}"
  set +e
  python3 -I "${ICI}/analyser.py" --seance "${CAPTURE}" --application "${APP}" --processus "${RES}/processus-kua.tsv" \
    --journal-capture "${JOURNAL_CAPTURE}" --resolveurs "${RES}/resolveurs-dns.txt" \
    --vus "${RES}/programmes-vus.txt" --sentinelles "$( cat "${OBS}/sentinelles" )" --verifications "${VERIFS}" \
    --requises "${requises}" --sortie "${RES}" | tee -a "${SEANCE_TXT}"
  # Le code de l'analyse seule : une panne de « tee » ne doit pas se lire « site inattendu ».
  code="${PIPESTATUS[0]}"
  set -e
  printf '%s\n' "${code}" > "${RES}/code-verdict.txt"
}

# Une ligne, lue dans le journal du run : « pass » si le moteur lancé à la main a répondu et si rien d'inattendu n'est joint.
dire_moteur_a_la_main() { # code du verdict
  local groupe="kua moteur lancé à la main >"
  if ! awk -F '\t' '$1 == "moteur_a_la_main" { vu = 1; if ($2 != "ok") mal = 1 } END { exit !(vu && !mal) }' "${VERIFS}" 2>/dev/null; then
    echo "(fail) ${groupe} il n'a pas répondu, ou n'a pas été lancé"
  elif [[ "${1}" == 0 ]]; then
    echo "(pass) ${groupe} il répond, et rien d'inattendu n'est joint"
  elif [[ "${1}" == 1 ]]; then
    echo "(fail) ${groupe} il répond, mais un site inattendu est joint"
  else
    echo "(fail) ${groupe} il répond, mais pas pu vérifier ce qui est joint"
  fi
}

verifier() {
  local code
  code="$( cat "${RES}/code-verdict.txt" 2>/dev/null || true )"
  if [[ ! -s "${RES}/verdict.txt" || ! "${code}" =~ ^[012]$ ]]; then
    echo "::error::PAS PU VERIFIER : l'analyse n'a pas rendu de verdict"
    dire_moteur_a_la_main 2
    exit 2
  fi
  cat "${RES}/verdict.txt"
  # Un interpréteur en panne sort aussi 1 : « inattendu » n'est dit que si le verdict le dit.
  if [[ "${code}" == 1 ]] && ! grep -q '^SITE INATTENDU' "${RES}/verdict.txt"; then code=2; fi
  case "${code}" in
    1) echo "::error::SITE INATTENDU : voir le verdict ci-dessus" ;;
    2) echo "::error::PAS PU VERIFIER : voir le verdict ci-dessus" ;;
  esac
  dire_moteur_a_la_main "${code}"
  exit "${code}"
}

case "${1:-}" in
  preparer | seance | analyser | verifier) "$1" ;;
  *) echo "usage : $0 preparer|seance|analyser|verifier" >&2; exit 2 ;;
esac
