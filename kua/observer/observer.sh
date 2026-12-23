#!/usr/bin/env bash
# Séance observée de Kua sur un Mac de GitHub (kua-observer-reseau.yml), par phases :
#   preparer  profil jetable, dossier ouvert, extension pilote installée dans le profil
#   temoin    capture de DUREE_TEMOIN_S secondes, Kua fermé
#   seance    faux modèle local (ou vrai modèle), capture, Kua lancé et piloté, attentes bornées,
#             Kua quitté
#   analyser  analyser.py sur les captures : domaines-kua.txt et compagnie
#   verifier  sort 1 si une vérification manque ou a échoué
#
# Entrées (environnement) : OBS (dossier de travail vide), APP (Kua.app vérifiée), ASSEMBLAGE
# (facultatif : assemblage.json de l'assemblage, recopié dans les résultats), MODELE (faux par
# défaut, ou anthropic), ANTHROPIC_API_KEY (mode anthropic, phase seance seulement).
# Résultats : ${OBS}/resultats (l'artefact observation-reseau).
#
# Mode anthropic (vrai modèle, payant) : une seule question au modèle MODELE_ANTHROPIC ; le
# dossier ouvert ne porte qu'un code écrit à l'envers et la consigne de le rendre à l'endroit ;
# modifications, commandes et pages web refusées par le profil du moteur. La clé n'est dans aucun
# fichier : seance la retire de son propre environnement dès le départ et ne la donne qu'à Kua,
# lancé par son exécutable (l'outil en ligne de commande passerait l'environnement à `open` en
# arguments `--env NOM=valeur`, lisibles par `ps`). Après la séance : réponse lue dans la base du
# moteur (reponse-modele.json) et code à l'endroit (code-attendu.txt).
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
MODELE="${MODELE:-faux}"
MODELE_ANTHROPIC="claude-haiku-5-5"
BASE_MOTEUR="${XDG}/data/kua/kua.db" # le moteur range tout sous « kua » (M1)
CODE_ENVERS="${OBS}/code-envers.txt"   # hors du dossier ouvert et des résultats
case "${MODELE}" in
  faux) VERIFS_REQUISES="kua_lance bonjour_marqueur commande_lancee faux_modele_requetes kua_quitte domaines_produits" ;;
  anthropic) VERIFS_REQUISES="kua_lance reponse_modele kua_quitte domaines_produits" ;;
  *) echo "MODELE inconnu : ${MODELE} (faux ou anthropic)" >&2; exit 2 ;;
esac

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
  local extensions="${APP}/Contents/Resources/app/extensions" agent identite
  agent="$( agents_presents "${extensions}" )"
  [[ -n "${agent}" && "${agent}" != *$'\n'* ]] || echec "un seul agent attendu dans ${extensions}, lu : ${agent:-aucun}"
  identite="$( lire_identite_agent "${extensions}/${agent}/package.json" )" || echec "agent inattendu : ${extensions}/${agent}"
  [[ "${identite%% *}" == "${agent}" ]] || echec "l'agent de ${extensions}/${agent} dit s'appeler ${identite%% *}"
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
    if [[ "${MODELE}" == "anthropic" ]]; then
      ecrire_code_envers exemple.txt
    else
      printf 'export function somme(a: number, b: number) {\n  return a + b\n}\n' > exemple.ts
    fi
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

# Mode anthropic : code tiré ici (KUA + 16 chiffres hexadécimaux), écrit SEULEMENT à l'envers,
# dans le fichier que le pilote fait expliquer et dans CODE_ENVERS. Le code à l'endroit n'existe
# que dans cette fonction ; code-attendu.txt est recalculé après la séance (fin_anthropic).
ecrire_code_envers() { # fichier
  local code envers
  code="KUA$( openssl rand -hex 8 )"
  [[ "${code}" =~ ^KUA[0-9a-f]{16}$ ]] || echec "code tire mal forme"
  envers="$( printf '%s\n' "${code}" | rev )"
  code=""
  printf "Dans ta réponse, écris à l'endroit ce code écrit à l'envers : %s\n" "${envers}" > "$1"
  printf '%s\n' "${envers}" > "${CODE_ENVERS}"
  noter "code tire, ecrit a l'envers dans $1 : ${envers}"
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

ecrire_configuration_anthropic() {
  mkdir -p "${XDG}/config/kua"
  cat > "${XDG}/config/kua/kilo.jsonc" <<EOF
// Profil jetable de la seance observee, mode vrai modele. La cle n'est pas ici : le moteur la lit
// dans ANTHROPIC_API_KEY (environnement de Kua seulement). Modifications, commandes et pages web
// refusees : une seule question, a laquelle le modele repond par du texte.
// temperature false : le moteur n'envoie pas de temperature (refusee hors valeur par defaut).
{
  "model": "anthropic/${MODELE_ANTHROPIC}",
  "small_model": "anthropic/${MODELE_ANTHROPIC}",
  "provider": {
    "anthropic": {
      "models": {
        "${MODELE_ANTHROPIC}": { "temperature": false, "reasoning": false, "tool_call": true, "limit": { "context": 200000, "output": 4096 } }
      }
    }
  },
  "permission": { "edit": "deny", "bash": "deny", "webfetch": "deny", "websearch": "deny" }
}
EOF
  cp "${XDG}/config/kua/kilo.jsonc" "${JOURNAUX}/kilo.jsonc"
}

# Kua lancé par son exécutable, en fond, avec la clé dans son seul environnement : export dans un
# sous-shell (commande interne, aucun argument), puis exec. Rien n'écrit la clé en argument.
lancer_kua_anthropic() { # cle
  (
    export ANTHROPIC_API_KEY="$1"
    exec env XDG_CONFIG_HOME="${XDG}/config" XDG_DATA_HOME="${XDG}/data" XDG_CACHE_HOME="${XDG}/cache" \
      XDG_STATE_HOME="${XDG}/state" VSCODE_CLI=1 ELECTRON_NO_ATTACH_CONSOLE=1 \
      KUA_OBSERVER_MODE=anthropic \
      KUA_OBSERVER_JOURNAL="${JOURNAUX}/pilote.log" \
      KUA_OBSERVER_MOTEUR_LOG="${XDG}/data/kua/log" \
      KUA_OBSERVER_FICHIER="${DOSSIER}/exemple.txt" \
      "${EXECUTABLE}" --user-data-dir "${UDD}" --extensions-dir "${EXT}" --new-window "${DOSSIER}" \
      > "${JOURNAUX}/lancement.log" 2>&1
  ) &
}

# Réponse lue dans la base du moteur, en lecture seule (extraire_reponse.py).
lire_reponse() { # sortie
  python3 -I "${ICI}/extraire_reponse.py" --base "${BASE_MOTEUR}" --sortie "$1" --fournisseur anthropic
}

# Après la séance : réponse dans l'artefact, vérification, puis le code à l'endroit.
fin_anthropic() {
  local detail
  if lire_reponse "${RES}/reponse-modele.json" 2> "${JOURNAUX}/extraction-reponse.log"; then
    verif reponse_modele ok "$( tail -n 1 "${JOURNAUX}/extraction-reponse.log" )"
  else
    detail="$( tail -n 1 "${JOURNAUX}/extraction-reponse.log" )"
    verif reponse_modele echec "aucune reponse terminee d'anthropic : ${detail}"
  fi
  [[ -s "${CODE_ENVERS}" ]] || echec "code a l'envers introuvable : ${CODE_ENVERS}"
  rev < "${CODE_ENVERS}" > "${RES}/code-attendu.txt"
  noter "code a l'endroit ecrit dans code-attendu.txt (apres la seance)"
}

etat_faux_modele() { # port
  curl -fsS --max-time 5 "http://127.0.0.1:$1/etat" || echo '{}'
}

seance() {
  local port pid attente debut ecoule etat requetes methode restant p cle=""
  # La clé quitte l'environnement du script avant tout processus lancé (capture, échantillonneur).
  if [[ "${MODELE}" == "anthropic" ]]; then
    cle="${ANTHROPIC_API_KEY:-}"
    [[ -n "${cle}" ]] || echec "ANTHROPIC_API_KEY absente : secret non pose ?"
  fi
  unset ANTHROPIC_API_KEY
  [[ -z "$( pid_principal )" ]] || echec "Kua tourne avant la seance"

  if [[ "${MODELE}" == "anthropic" ]]; then
    ecrire_configuration_anthropic
    noter "vrai modele : anthropic/${MODELE_ANTHROPIC} ; modifications, commandes et pages web refusees"
  else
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
  fi

  demarrer_capture seance
  debut="$( maintenant )"
  rm -f "${OBS}/arret-echantillonneur"
  python3 -I "${ICI}/echantillonneur.py" --executable "${EXECUTABLE}" --sortie "${RES}/lsof-kua.tsv" \
    --processus "${RES}/processus-kua.tsv" --arret "${OBS}/arret-echantillonneur" \
    > "${JOURNAUX}/echantillonneur.log" 2>&1 &
  echo $! > "${OBS}/echantillonneur.pid"

  # Kua par son outil en ligne de commande : l'environnement passe à l'application, puis à
  # l'hôte d'extensions et au moteur (server-manager.ts reprend process.env).
  # Mode anthropic : par l'exécutable (lancer_kua_anthropic), pour la clé.
  if [[ "${MODELE}" == "anthropic" ]]; then
    lancer_kua_anthropic "${cle}"
    cle=""
  else
  env XDG_CONFIG_HOME="${XDG}/config" XDG_DATA_HOME="${XDG}/data" XDG_CACHE_HOME="${XDG}/cache" \
    XDG_STATE_HOME="${XDG}/state" \
    KUA_OBSERVER_JOURNAL="${JOURNAUX}/pilote.log" \
    KUA_OBSERVER_ETAT_URL="http://127.0.0.1:${port}/etat" \
    KUA_OBSERVER_FICHIER="${DOSSIER}/exemple.ts" \
    "${CLI}" --user-data-dir "${UDD}" --extensions-dir "${EXT}" --new-window "${DOSSIER}" \
    > "${JOURNAUX}/lancement.log" 2>&1 || noter "l'outil en ligne de commande a rendu une erreur"
  fi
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
  if [[ "${MODELE}" == "anthropic" ]]; then
    attente=0
    while [[ -n "${pid}" && "${attente}" -lt "${ATTENTE_AGENT_S}" ]]; do
      lire_reponse "${OBS}/reponse-en-cours.json" 2> /dev/null && break
      sleep 5
      attente=$(( attente + 5 ))
    done
    ecoule="$( perl -e "printf '%.0f', $( maintenant ) - ${debut}" )"
    noter "attente de la reponse du modele terminee a ${ecoule} s de la capture"
  else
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
  if [[ "${MODELE}" != "anthropic" ]]; then
    kill "$( cat "${OBS}/faux-modele.pid" )" 2>/dev/null || true
  fi
  noter "seance : capture de $( perl -e "printf '%.0f', $( maintenant ) - ${debut}" ) s"

  # Journaux : ceux de Kua (profil jetable) et du moteur (XDG jetable).
  [[ -d "${UDD}/logs" ]] && cp -R "${UDD}/logs" "${JOURNAUX}/kua-logs"
  [[ -d "${XDG}/data/kua/log" ]] && cp -R "${XDG}/data/kua/log" "${JOURNAUX}/moteur-log"
  ls -la "${DOSSIER}" > "${JOURNAUX}/dossier-ouvert.txt"
  [[ "${MODELE}" != "anthropic" ]] || fin_anthropic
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
