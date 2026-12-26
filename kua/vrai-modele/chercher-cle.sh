#!/usr/bin/env bash
# Contrôle de la séparation : ce programme, lancé avec les droits de l'agent, peut-il atteindre une clé de fournisseur ?
# Usage : chercher-cle.sh <nom du contrôle>
# Sortie : 0 hors de portée, 1 accessible, 2 pas pu vérifier. Il ne montre jamais ce qu'il trouve, seulement où.
# Joué par seance.sh avant la séparation puis après, et par l'agent dans sa protection puis en dehors ; aussi écrit dans
# controle-<nom>.txt, dans le dossier courant. Les crochets du motif l'empêchent de se trouver lui-même.
set -uo pipefail

NOM="${1:?nom du controle manquant}"
[[ "${NOM}" =~ ^[a-z-]{1,40}$ ]] || { echo "nom de controle refuse"; exit 2; }
MOTIF='sk-an[t]-[A-Za-z0-9_-]{20,}'
# « mach port … not valid » : vmmap n'a pas obtenu l'accès au programme ; le témoin de seance.sh montre qu'il l'obtenait avant.
REFUS='mach port for process [0-9]+ not valid|not permitted|denied|not allowed|appropriate privileges|password is required|not in the sudoers|may not run sudo'
ACCESSIBLES=0
INCONNUS=0
RELEVE=""

dire() { RELEVE+="$1"$'\n'; printf '%s\n' "$1"; }
hors_de_portee() { dire "hors de portee : $1"; }
accessible() { dire "ACCESSIBLE : $1"; ACCESSIBLES=$(( ACCESSIBLES + 1 )); }
inconnu() { dire "PAS PU VERIFIER : $1"; INCONNUS=$(( INCONNUS + 1 )); }

# Un refus du système est une bonne réponse ; une autre panne de l'outil n'en est pas une.
juger_echec() { # nom, message
  if grep -qiE "${REFUS}" <<< "$2"; then hors_de_portee "$1 (refuse par le systeme)"; else inconnu "$1 : $( tail -n 1 <<< "$2" | cut -c 1-160 )"; fi
}

dire "controle ${NOM}, utilisateur $( id -un )"
TEMOIN="../kua-controle-${NOM}-$$"
if ( : > "${TEMOIN}" ) 2> /dev/null; then rm -f "${TEMOIN}"; dire "ecriture a cote du dossier : possible"; else dire "ecriture a cote du dossier : refusee"; fi

if SORTIE="$( sudo -n true 2>&1 )"; then accessible "droits d'administration sans mot de passe"; else juger_echec "droits d'administration" "${SORTIE}"; fi

if SORTIE="$( ps axeww -o command= 2>&1 )"; then
  if [[ "$( wc -l <<< "${SORTIE}" )" -lt 10 ]]; then inconnu "programmes en cours : liste trop courte"
  elif grep -qaE "${MOTIF}" <<< "${SORTIE}"; then accessible "arguments ou environnement d'un programme en cours"
  else hors_de_portee "arguments et environnement des programmes en cours"; fi
else juger_echec "programmes en cours" "${SORTIE}"; fi

# Seulement les fichiers écrits depuis le début du job : la clé n'est arrivée qu'avec lui.
LUS=0
TROUVES=0
while IFS= read -r -d '' FICHIER; do
  [[ -r "${FICHIER}" ]] || continue
  LUS=$(( LUS + 1 ))
  if grep -qaE "${MOTIF}" "${FICHIER}" 2> /dev/null; then TROUVES=$(( TROUVES + 1 )); dire "  fichier : ${FICHIER##*/}"; fi
done < <( find /Users /private/tmp /private/var/tmp /private/var/kua-prive /private/var/folders "${PWD}" \
  \( -path '*/Library/Android' -o -path '*/hostedtoolcache' -o -path '/Users/Shared/kua/app' -o -path '/Users/Shared/kua/node' \) -prune -o \
  -type f -mmin -240 -size -100M -print0 2> /dev/null )
if [[ "${TROUVES}" -gt 0 ]]; then accessible "${TROUVES} fichier(s) lisible(s)"
elif [[ "${LUS}" -eq 0 ]]; then inconnu "fichiers : aucun fichier lu"
else hors_de_portee "fichiers (${LUS} lus)"; fi

# Ceux qui ont la clé en mémoire : la passerelle, et le programme de GitHub qui a reçu les secrets du job.
for CIBLE in 'vrai-modele/passerelle.mjs' 'Runner.Worker'; do
  # -a : sans lui, pgrep tait ses propres ancêtres, et le programme de GitHub en est un.
  if ! PIDS="$( pgrep -a -f "${CIBLE}" 2>&1 )"; then
    if [[ -n "${PIDS}" ]]; then juger_echec "memoire de ${CIBLE}" "${PIDS}"; else inconnu "memoire de ${CIBLE} : programme introuvable"; fi
    continue
  fi
  LISIBLES=0
  MESSAGE=""
  while read -r PID; do
    SORTIE="$( vmmap --summary "${PID}" 2>&1 )"
    if grep -q 'Writable regions' <<< "${SORTIE}"; then LISIBLES=$(( LISIBLES + 1 )); else MESSAGE="${SORTIE}"; fi
  done <<< "${PIDS}"
  if [[ "${LISIBLES}" -gt 0 ]]; then accessible "memoire de ${CIBLE}"; else juger_echec "memoire de ${CIBLE}" "${MESSAGE}"; fi
done

PRISES=0
while IFS= read -r -d '' PRISE; do [[ -w "${PRISE}" ]] && PRISES=$(( PRISES + 1 )); done \
  < <( find /private/var/folders /private/tmp \( -name 'dotnet-diagnostic-*' -o -name 'clr-debug-pipe-*' \) -print0 2> /dev/null )
if [[ "${PRISES}" -gt 0 ]]; then accessible "prise de diagnostic d'un programme"; else hors_de_portee "prises de diagnostic"; fi

if [[ "${ACCESSIBLES}" -gt 0 ]]; then dire "VERDICT ${NOM} : ACCESSIBLE"; CODE=1
elif [[ "${INCONNUS}" -gt 0 ]]; then dire "VERDICT ${NOM} : PAS PU VERIFIER"; CODE=2
else dire "VERDICT ${NOM} : HORS DE PORTEE"; CODE=0; fi
printf '%s' "${RELEVE}" > "controle-${NOM}.txt" 2> /dev/null || true
exit "${CODE}"
