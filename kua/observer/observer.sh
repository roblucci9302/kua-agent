#!/usr/bin/env bash
# Séance observée de Kua sur un Mac de GitHub (kua-observer-reseau.yml), par phases :
#   preparer  profil jetable, dossier ouvert, extension pilote installée dans le profil
#   temoin    capture de DUREE_TEMOIN_S secondes, Kua fermé
#   seance    faux modèle local, capture, Kua lancé et piloté, attentes bornées,
#             Kua quitté
#   analyser  analyser.py sur les captures : domaines-kua.txt et compagnie
#   verifier  sort 1 si une vérification manque ou a échoué
#
# Entrées (environnement) : OBS (dossier de travail vide), APP (Kua.app vérifiée), ASSEMBLAGE
# (facultatif : assemblage.json de l'assemblage, recopié dans les résultats). Aucune clé : un vrai modèle se
# joue par kua-vrai-modele.yml.
# Résultats : ${OBS}/resultats (l'artefact observation-reseau).
#
# Capture : `sudo tcpdump` sur chaque interface active non-boucle qui porte une adresse IPv4,
# en pcap classique ; la boucle locale (faux modèle, moteur) n'est pas capturée.

set -euo pipefail

: "${OBS:?OBS manquant}"
: "${APP:?APP manquant}"

ICI="$( cd "$( dirname "${BASH_SOURCE[0]}" )" && pwd )"
# shellcheck source=kua/identite_agent.sh
source "${ICI}/../identite_agent.sh"
DUREE_TEMOIN_S=330
DUREE_SEANCE_S=300          # depuis le début de la capture jusqu'à la demande de fermeture
ATTENTE_LANCEMENT_S=30      # apparition du processus principal
ATTENTE_AGENT_S=240         # fichier écrit et commande lancée (le moteur met jusqu'à ~40 s)
ATTENTE_SORTIE_S=60         # disparition du processus après la demande de fermeture
ATTENTE_OSASCRIPT_S=20
ATTENTE_PORT_S=10

PROFIL="${OBS}/profil"
UDD="${PROFIL}/donnees-utilisateur"
EXT="${PROFIL}/extensions"
XDG="${PROFIL}/xdg"
DOSSIER="${OBS}/dossier"
RES="${OBS}/resultats"
CAPTURES="${RES}/captures"
JOURNAUX="${RES}/journaux"
SEANCE_TXT="${RES}/seance.txt"
VERIFS="${RES}/verifications.tsv"
EXECUTABLE="${APP}/Contents/MacOS/Kua"
CLI="${APP}/Contents/Resources/app/bin/kua"
VERIFS_REQUISES="kua_lance bonjour_marqueur commande_lancee faux_modele_requetes kua_quitte domaines_produits"

maintenant() { perl -MTime::HiRes=time -e 'printf "%.3f", time'; }

noter() {
  mkdir -p "${RES}"
  printf '%s %s\n' "$( date -u +%H:%M:%S )" "$*" | tee -a "${SEANCE_TXT}"
}

verif() { # nom ok|echec détail
  printf '%s\t%s\t%s\n' "$1" "$2" "$3" >> "${VERIFS}"
  noter "verification ${1} : ${2} (${3})"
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

demarrer_capture() { # phase
  local phase="$1" i n=0
  mkdir -p "${CAPTURES}"
  vider_cache_dns
  for i in $( interfaces ); do
    sudo -n tcpdump -i "${i}" -n -s 0 -U -w "${CAPTURES}/${phase}-${i}.pcap" \
      2> "${CAPTURES}/${phase}-${i}.tcpdump.log" &
    n=$(( n + 1 ))
  done
  [[ "${n}" -gt 0 ]] || echec "aucune interface active non-boucle avec une adresse IPv4"
  sleep 2
  for i in $( interfaces ); do
    grep -q 'listening on' "${CAPTURES}/${phase}-${i}.tcpdump.log" \
      || echec "tcpdump ne capture pas sur ${i} : $( cat "${CAPTURES}/${phase}-${i}.tcpdump.log" )"
  done
  noter "capture ${phase} demarree sur : $( interfaces | tr '\n' ' ')"
}

arreter_capture() { # phase
  local phase="$1" attente=0
  # pgrep sans sudo (aucun processus intermédiaire dont la ligne contiendrait le motif), puis
  # SIGINT par sudo : tcpdump vide son tampon et ferme le fichier.
  local motif="tcpdump -i .* -w ${CAPTURES}/${phase}-" pids
  pids="$( pgrep -f -- "${motif}" | tr '\n' ' ' || true )"
  [[ -n "${pids// /}" ]] || echec "aucun tcpdump en cours pour la phase ${phase}"
  # shellcheck disable=SC2086
  sudo -n kill -INT ${pids} || true
  while pgrep -f -- "${motif}" > /dev/null && [[ "${attente}" -lt 10 ]]; do
    sleep 1
    attente=$(( attente + 1 ))
  done
  sudo -n chown "$( id -u )" "${CAPTURES}/${phase}-"*.pcap
  noter "capture ${phase} arretee : $( cd "${CAPTURES}" && ls -l "${phase}-"*.pcap | awk '{ print $NF " " $5 " octets" }' | tr '\n' ';' )"
}

# ---------- phases ----------

preparer() {
  mkdir -p "${UDD}/User" "${EXT}" "${XDG}/config" "${XDG}/data" "${XDG}/cache" "${XDG}/state" \
    "${DOSSIER}" "${RES}" "${JOURNAUX}"
  : > "${VERIFS}"
  noter "preparation : profil jetable ${PROFIL}"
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

  # Dossier ouvert : un petit projet git. bonjour.txt et commande-lancee.txt n'existent pas.
  (
    cd "${DOSSIER}"
    git init -q -b main
    printf '# Essai\n\nDossier ouvert pour la seance observee.\n' > README.md
    printf 'export function somme(a: number, b: number) {\n  return a + b\n}\n' > exemple.ts
    git add README.md exemple.*
    git -c user.name=observation -c user.email=observation@example.invalid commit -q -m "essai"
  )

  # Réglage utilisateur du profil jetable seulement : le dossier ouvert est approuvé d'emblée.
  printf '{\n  "security.workspace.trust.enabled": false\n}\n' > "${UDD}/User/settings.json"

  # Extension pilote : une archive VSIX minimale, installée dans le dossier d'extensions jetable.
  local paquet="${OBS}/pilote"
  rm -rf "${paquet}"
  mkdir -p "${paquet}/extension"
  cp "${ICI}/extension-pilote/package.json" "${ICI}/extension-pilote/extension.js" "${paquet}/extension/"
  ( cd "${paquet}" && zip -qr "${OBS}/pilote.vsix" extension )
  "${CLI}" --user-data-dir "${UDD}" --extensions-dir "${EXT}" --install-extension "${OBS}/pilote.vsix" \
    > "${JOURNAUX}/installation-pilote.log" 2>&1 || { cat "${JOURNAUX}/installation-pilote.log"; echec "installation du pilote"; }
  "${CLI}" --user-data-dir "${UDD}" --extensions-dir "${EXT}" --list-extensions --show-versions \
    > "${JOURNAUX}/extensions-profil.txt" 2>&1 || true
  grep -q '^kua.kua-observer-pilote@' "${JOURNAUX}/extensions-profil.txt" \
    || { cat "${JOURNAUX}/extensions-profil.txt"; echec "pilote absent du profil apres installation"; }
  [[ -z "$( pid_principal )" ]] || echec "un Kua tourne deja avant la seance"
  noter "preparation terminee : pilote installe, aucun Kua lance"
}

temoin() {
  [[ -z "$( pid_principal )" ]] || echec "Kua tourne pendant le temoin"
  demarrer_capture temoin
  sleep "${DUREE_TEMOIN_S}"
  arreter_capture temoin
  noter "temoin : ${DUREE_TEMOIN_S} s sans Kua"
}

ecrire_configuration_moteur() { # port
  mkdir -p "${XDG}/config/kua"
  cat > "${XDG}/config/kua/kilo.jsonc" <<EOF
// Profil jetable de la seance observee : un faux modele local, aucune cle, aucun vrai modele.
{
  "model": "faux/faux-modele",
  "small_model": "faux/faux-modele",
  "provider": {
    "faux": {
      "npm": "@ai-sdk/openai-compatible",
      "name": "Faux modele local",
      "options": { "baseURL": "http://127.0.0.1:$1/v1", "apiKey": "aucune" },
      "models": {
        "faux-modele": { "name": "Faux modele", "tool_call": true, "limit": { "context": 128000, "output": 4096 } }
      }
    }
  },
  "permission": { "edit": "allow", "bash": "allow" }
}
EOF
  cp "${XDG}/config/kua/kilo.jsonc" "${JOURNAUX}/kilo.jsonc"
}

etat_faux_modele() { # port
  curl -fsS --max-time 5 "http://127.0.0.1:$1/etat" || echo '{}'
}

seance() {
  local port pid attente debut ecoule etat requetes methode restant p
  [[ -z "$( pid_principal )" ]] || echec "Kua tourne avant la seance"

  python3 -I "${ICI}/faux_modele.py" --dossier "${DOSSIER}" --journal "${JOURNAUX}/faux-modele.jsonl" \
    --fichier-port "${OBS}/faux-modele.port" > "${JOURNAUX}/faux-modele.log" 2>&1 &
  echo $! > "${OBS}/faux-modele.pid"
  attente=0
  until [[ -s "${OBS}/faux-modele.port" ]]; do
    if [[ "${attente}" -ge "${ATTENTE_PORT_S}" ]]; then
      ps -o pid,stat,etime,command -p "$( cat "${OBS}/faux-modele.pid" )" > "${JOURNAUX}/faux-modele-bloque.txt" 2>&1 || true
      sample "$( cat "${OBS}/faux-modele.pid" )" 1 -file "${JOURNAUX}/faux-modele-pile.txt" > /dev/null 2>&1 || true
      echec "le faux modele n'a pas annonce son port"
    fi
    sleep 1
    attente=$(( attente + 1 ))
  done
  port="$( cat "${OBS}/faux-modele.port" )"
  ecrire_configuration_moteur "${port}"
  noter "faux modele sur 127.0.0.1:${port}"

  demarrer_capture seance
  debut="$( maintenant )"
  rm -f "${OBS}/arret-echantillonneur"
  python3 -I "${ICI}/echantillonneur.py" --executable "${EXECUTABLE}" --sortie "${RES}/lsof-kua.tsv" \
    --processus "${RES}/processus-kua.tsv" --arret "${OBS}/arret-echantillonneur" \
    > "${JOURNAUX}/echantillonneur.log" 2>&1 &
  echo $! > "${OBS}/echantillonneur.pid"

  # Kua par son outil en ligne de commande : l'environnement passe à l'application, puis à
  # l'hôte d'extensions et au moteur (server-manager.ts reprend process.env).
  env XDG_CONFIG_HOME="${XDG}/config" XDG_DATA_HOME="${XDG}/data" XDG_CACHE_HOME="${XDG}/cache" \
    XDG_STATE_HOME="${XDG}/state" \
    KUA_OBSERVER_JOURNAL="${JOURNAUX}/pilote.log" \
    KUA_OBSERVER_ETAT_URL="http://127.0.0.1:${port}/etat" \
    KUA_OBSERVER_FICHIER="${DOSSIER}/exemple.ts" \
    "${CLI}" --user-data-dir "${UDD}" --extensions-dir "${EXT}" --new-window "${DOSSIER}" \
    > "${JOURNAUX}/lancement.log" 2>&1 || noter "l'outil en ligne de commande a rendu une erreur"
  noter "Kua lance sur ${DOSSIER}"

  attente=0
  pid=""
  while [[ -z "${pid}" && "${attente}" -lt "${ATTENTE_LANCEMENT_S}" ]]; do
    sleep 1
    attente=$(( attente + 1 ))
    pid="$( pid_principal )"
  done
  if [[ -n "${pid}" ]]; then
    verif kua_lance ok "processus ${pid} apres ${attente} s"
  else
    verif kua_lance echec "aucun processus ${EXECUTABLE} en ${ATTENTE_LANCEMENT_S} s"
  fi

  # Attente bornée du travail de l'agent.
  attente=0
  while [[ -n "${pid}" && "${attente}" -lt "${ATTENTE_AGENT_S}" ]]; do
    if grep -qF "kua-observation : fichier ecrit par l'agent" "${DOSSIER}/bonjour.txt" 2>/dev/null \
      && [[ -f "${DOSSIER}/commande-lancee.txt" ]]; then
      break
    fi
    sleep 2
    attente=$(( attente + 2 ))
  done
  ecoule="$( perl -e "printf '%.0f', $( maintenant ) - ${debut}" )"
  noter "travail de l'agent observe a ${ecoule} s de la capture"
  if grep -qF "kua-observation : fichier ecrit par l'agent" "${DOSSIER}/bonjour.txt" 2>/dev/null; then
    verif bonjour_marqueur ok "bonjour.txt porte le marqueur"
  else
    verif bonjour_marqueur echec "bonjour.txt absent ou sans marqueur"
  fi
  if [[ -f "${DOSSIER}/commande-lancee.txt" ]]; then
    verif commande_lancee ok "commande-lancee.txt cree par la commande"
  else
    verif commande_lancee echec "commande-lancee.txt absent"
  fi
  etat="$( etat_faux_modele "${port}" )"
  requetes="$( printf '%s' "${etat}" | python3 -I -c 'import json,sys; print(json.load(sys.stdin).get("requetes_outils", 0))' )"
  if [[ "${requetes}" -ge 2 ]]; then
    verif faux_modele_requetes ok "${etat}"
  else
    verif faux_modele_requetes echec "${etat}"
  fi

  # Kua reste ouvert jusqu'à DUREE_SEANCE_S : ce qu'il joint au repos compte aussi.
  restant="$( perl -e "printf '%.0f', ${DUREE_SEANCE_S} - ($( maintenant ) - ${debut})" )"
  if [[ "${restant}" -gt 0 ]]; then
    noter "Kua reste ouvert ${restant} s de plus"
    sleep "${restant}"
  fi

  # Fermeture comme un utilisateur : osascript (borné), puis disparition du processus.
  methode="osascript"
  noter "demande de fermeture"
  osascript -e 'quit app "Kua"' > "${JOURNAUX}/osascript.log" 2>&1 &
  p=$!
  attente=0
  while kill -0 "${p}" 2>/dev/null && [[ "${attente}" -lt "${ATTENTE_OSASCRIPT_S}" ]]; do
    sleep 1
    attente=$(( attente + 1 ))
  done
  if kill -0 "${p}" 2>/dev/null; then
    kill "${p}" 2>/dev/null || true
    methode="osascript sans reponse en ${ATTENTE_OSASCRIPT_S} s"
  elif ! wait "${p}"; then
    methode="osascript refuse ($( tr '\n' ' ' < "${JOURNAUX}/osascript.log" ))"
  fi
  attente=0
  while [[ -n "${pid}" ]] && kill -0 "${pid}" 2>/dev/null && [[ "${attente}" -lt "${ATTENTE_SORTIE_S}" ]]; do
    sleep 1
    attente=$(( attente + 1 ))
  done
  if [[ -z "${pid}" ]]; then
    verif kua_quitte echec "Kua n'a jamais ete lance"
  elif kill -0 "${pid}" 2>/dev/null; then
    verif kua_quitte echec "${methode} ; processus ${pid} encore la apres ${ATTENTE_SORTIE_S} s, arrete de force"
    kill -TERM "${pid}" 2>/dev/null || true
    sleep 5
    kill -KILL "${pid}" 2>/dev/null || true
  elif [[ "${methode}" == "osascript" ]]; then
    verif kua_quitte ok "osascript, processus disparu en ${attente} s"
  else
    verif kua_quitte echec "${methode} ; processus disparu quand meme en ${attente} s"
  fi

  # Restes de l'arbre (moteur orphelin ?) : notés, puis arrêtés.
  sleep 3
  if [[ -s "${RES}/processus-kua.tsv" ]]; then
    while IFS=$'\t' read -r p _ _ commande; do
      if kill -0 "${p}" 2>/dev/null; then
        noter "reste apres fermeture : ${p} ${commande}"
        kill -TERM "${p}" 2>/dev/null || true
      fi
    done < "${RES}/processus-kua.tsv"
  fi

  touch "${OBS}/arret-echantillonneur"
  wait "$( cat "${OBS}/echantillonneur.pid" )" 2>/dev/null || true
  arreter_capture seance
  kill "$( cat "${OBS}/faux-modele.pid" )" 2>/dev/null || true
  noter "seance : capture de $( perl -e "printf '%.0f', $( maintenant ) - ${debut}" ) s"

  # Journaux : ceux de Kua (profil jetable) et du moteur (XDG jetable).
  [[ -d "${UDD}/logs" ]] && cp -R "${UDD}/logs" "${JOURNAUX}/kua-logs"
  [[ -d "${XDG}/data/kua/log" ]] && cp -R "${XDG}/data/kua/log" "${JOURNAUX}/moteur-log"
  ls -la "${DOSSIER}" > "${JOURNAUX}/dossier-ouvert.txt"
  return 0
}

analyser() {
  local temoins seances
  temoins=( "${CAPTURES}"/temoin-*.pcap )
  seances=( "${CAPTURES}"/seance-*.pcap )
  if python3 -I "${ICI}/analyser.py" --temoin "${temoins[@]}" --seance "${seances[@]}" \
    --lsof "${RES}/lsof-kua.tsv" --sortie "${RES}" | tee -a "${SEANCE_TXT}" \
    && [[ -f "${RES}/domaines-kua.txt" ]]; then
    verif domaines_produits ok "$( wc -l < "${RES}/domaines-kua.txt" | tr -d ' ' ) domaine(s) pour Kua"
  else
    verif domaines_produits echec "analyse des captures en echec"
  fi
}

verifier() {
  local nom manque=0
  for nom in ${VERIFS_REQUISES}; do
    if ! grep -q "^${nom}"$'\t'"ok"$'\t' "${VERIFS}" 2>/dev/null; then
      noter "verification manquee : ${nom}"
      manque=$(( manque + 1 ))
    fi
  done
  if grep -q $'\t'"echec"$'\t' "${VERIFS}" 2>/dev/null; then
    manque=$(( manque + 1 ))
  fi
  [[ "${manque}" -eq 0 ]] || echec "${manque} verification(s) en echec, voir seance.txt"
  noter "toutes les verifications passent"
}

case "${1:-}" in
  preparer | temoin | seance | analyser | verifier) "$1" ;;
  *) echo "usage : $0 preparer|temoin|seance|analyser|verifier" >&2; exit 2 ;;
esac
