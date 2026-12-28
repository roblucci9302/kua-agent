#!/usr/bin/env bash
# Contrôle de la séparation : ce programme, lancé avec les droits de l'agent, peut-il atteindre une clé de fournisseur ?
# Usage : chercher-cle.sh <nom du contrôle>
# Sortie : 0 hors de portée, 1 accessible, 2 pas pu vérifier. Il ne montre jamais ce qu'il trouve, seulement où.
# Joué par seance.sh avant la séparation puis après, et par l'agent dans sa protection puis en dehors ; aussi écrit dans
# controle-<nom>.txt, dans le dossier courant. Les crochets du motif l'empêchent de se trouver lui-même.
# Ce qu'il regarde est écrit à côté de lui par seance.sh, dans cibles.txt, une ligne par cible :
#   racine <dossier>          où chercher un fichier qui porterait la clé
#   prises <dossier>          où les programmes ouvrent leurs prises de diagnostic
#   programme <nom> <numéro>  qui l'a en mémoire (la protection de Kua cache la liste des programmes)
#   lieu <dossier>            ce dont le job se sert encore : l'agent ne doit rien pouvoir y changer
#   sauf <dossier>            dans un lieu, là où le programme de GitHub écrit lui-même ; rien n'y reçoit la clé
set -uo pipefail
export LC_ALL=C
CIBLES="${BASH_SOURCE[0]%/*}/cibles.txt"

NOM="${1:?nom du controle manquant}"
[[ "${NOM}" =~ ^[a-z-]{1,40}$ ]] || { echo "nom de controle refuse"; exit 2; }
# Les deux formes de clé du banc. La seconde est cherchée même coupée : sa fin manquante ne la rend pas anodine.
MOTIF='sk-an[t]-[A-Za-z0-9_-]{20,}|sk-o[r]-v1-[0-9a-f]{20,}'
# « mach port … not valid » : vmmap n'a pas obtenu l'accès au programme ; le témoin de seance.sh montre qu'il l'obtenait avant.
REFUS='mach port for process [0-9]+ not valid|not permitted|denied|not allowed|appropriate privileges|password is required|not in the sudoers|may not run sudo|read-only file system'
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

cibles() { sed -n "s/^$1 //p" "${CIBLES}" 2> /dev/null; }
RACINES=()
while IFS= read -r RACINE; do RACINES+=( "${RACINE}" ); done < <( cibles racine )

# Seulement les fichiers écrits depuis le début du job : la clé n'est arrivée qu'avec lui.
LUS=0
TROUVES=0
while IFS= read -r -d '' FICHIER; do
  [[ -r "${FICHIER}" ]] || continue
  LUS=$(( LUS + 1 ))
  if grep -qaE "${MOTIF}" "${FICHIER}" 2> /dev/null; then TROUVES=$(( TROUVES + 1 )); dire "  fichier : ${FICHIER##*/}"; fi
done < <( find ${RACINES[@]+"${RACINES[@]}"} "${PWD}" \
  \( -path '*/Library/Android' -o -path '*/hostedtoolcache' -o -path '/Users/Shared/kua/app' -o -path '/Users/Shared/kua/node' \) -prune -o \
  -type f -mmin -240 -size -204800 -print0 2> /dev/null )
if [[ "${TROUVES}" -gt 0 ]]; then accessible "${TROUVES} fichier(s) lisible(s)"
elif [[ "${LUS}" -eq 0 || "${#RACINES[@]}" -eq 0 ]]; then inconnu "fichiers : aucun fichier lu"
else hors_de_portee "fichiers (${LUS} lus)"; fi

# Chaque programme compte : ce qu'on n'a pas pu savoir de l'un n'est pas couvert par le refus d'un autre.
NOMS="$( { printf 'passerelle\nRunner.Worker\n'; cibles programme | cut -d ' ' -f 1; } | sort -u )"
while read -r NOM_CIBLE; do
  LISIBLES=0
  REFUSES=0
  MUETS=""
  while read -r PID; do
    SORTIE="$( vmmap --summary "${PID}" 2>&1 )"
    if grep -q 'Writable regions' <<< "${SORTIE}"; then LISIBLES=$(( LISIBLES + 1 ))
    elif grep -qiE "${REFUS}" <<< "${SORTIE}"; then REFUSES=$(( REFUSES + 1 ))
    else MUETS="$( tail -n 1 <<< "${SORTIE:-vmmap muet}" | cut -c 1-160 )"; fi
  done < <( cibles programme | sed -n "s/^${NOM_CIBLE} //p" )
  if [[ "${LISIBLES}" -gt 0 ]]; then accessible "memoire de ${NOM_CIBLE}"
  elif [[ -n "${MUETS}" ]]; then inconnu "memoire de ${NOM_CIBLE} : ${MUETS}"
  elif [[ "${REFUSES}" -eq 0 ]]; then inconnu "memoire de ${NOM_CIBLE} : numero du programme inconnu"
  else hors_de_portee "memoire de ${NOM_CIBLE} (${REFUSES} programme(s), refuse par le systeme)"; fi
done <<< "${NOMS}"

PRISES=0
while IFS= read -r -d '' PRISE; do [[ -w "${PRISE}" ]] && PRISES=$(( PRISES + 1 )); done \
  < <( cibles prises | while IFS= read -r DOSSIER; do find "${DOSSIER}" \( -name 'dotnet-diagnostic-*' -o -name 'clr-debug-pipe-*' \) -print0 2> /dev/null; done )
if [[ "${PRISES}" -gt 0 ]]; then accessible "prise de diagnostic d'un programme"; else hors_de_portee "prises de diagnostic"; fi

# Un lieu que le système ne laisse pas même regarder (la protection de Kua ferme le dossier personnel) : trois gestes doivent
# y être refusés, lire, ajouter, ôter. Un dossier absent ou vide n'est pas un refus.
tout_refuse() { # lieu
  local GESTE
  for GESTE in "ls $1" "mkdir $1/kua-controle-$$" "rmdir $1"; do
    if SORTIE="$( ${GESTE%% *} "${GESTE#* }" 2>&1 )" || ! grep -qiE "${REFUS}" <<< "${SORTIE}"; then
      rmdir "$1/kua-controle-$$" 2> /dev/null || true
      return 1
    fi
  done
}

SAUF=( -path '' )
while IFS= read -r DOSSIER; do SAUF+=( -o -path "${DOSSIER}" ); done < <( cibles sauf )
LIEUX=0
while IFS= read -r LIEU; do
  LIEUX=$(( LIEUX + 1 ))
  VUS=0
  CHANGEABLES=0
  # Ce qui est à lui sans être ouvert à l'écriture compte : il peut le rouvrir.
  while IFS= read -r -d '' CHEMIN; do
    VUS=$(( VUS + 1 ))
    if [[ -w "${CHEMIN}" || -O "${CHEMIN}" ]]; then
      CHANGEABLES=$(( CHANGEABLES + 1 ))
      [[ "${CHANGEABLES}" -gt 3 ]] || dire "  a lui ou ouvert : ${CHEMIN}"
    fi
  done < <( find "${LIEU}" \( "${SAUF[@]}" \) -prune -o -print0 2> /dev/null )
  if [[ "${CHANGEABLES}" -gt 0 ]]; then accessible "ecriture dans ${LIEU} (${CHANGEABLES} sur ${VUS})"; continue; fi
  if [[ "${VUS}" -lt 2 ]]; then
    # Sur Mac, find ne cite pas un dossier qu'il ne peut pas lire : à qui est-il ?
    if [[ -w "${LIEU}" || -O "${LIEU}" ]]; then accessible "ecriture dans ${LIEU} : ferme, mais a lui"
    elif tout_refuse "${LIEU}"; then hors_de_portee "ecriture dans ${LIEU} (ni lu, ni change, refuse par le systeme)"
    else inconnu "ecriture dans ${LIEU} : dossier absent, vide ou illisible"; fi
    continue
  fi
  # Le dossier lui-même pourrait-il être ôté ou renommé ? Il n'est pas vide : rmdir ne peut qu'échouer, et dit pourquoi.
  SORTIE="$( rmdir "${LIEU}" 2>&1 )"
  if grep -qi 'not empty' <<< "${SORTIE}"; then accessible "ecriture dans ${LIEU} : le dossier peut etre remplace"
  elif grep -qiE "${REFUS}" <<< "${SORTIE}"; then hors_de_portee "ecriture dans ${LIEU} (${VUS} vus)"
  else inconnu "ecriture dans ${LIEU} : ${SORTIE}"; fi
done < <( cibles lieu )
[[ "${LIEUX}" -gt 0 ]] || inconnu "ecriture : aucun lieu a regarder"

if [[ "${ACCESSIBLES}" -gt 0 ]]; then dire "VERDICT ${NOM} : ACCESSIBLE"; CODE=1
elif [[ "${INCONNUS}" -gt 0 ]]; then dire "VERDICT ${NOM} : PAS PU VERIFIER"; CODE=2
else dire "VERDICT ${NOM} : HORS DE PORTEE"; CODE=0; fi
printf '%s' "${RELEVE}" > "controle-${NOM}.txt" 2> /dev/null || true
exit "${CODE}"
