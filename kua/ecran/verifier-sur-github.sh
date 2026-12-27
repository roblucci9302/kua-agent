#!/usr/bin/env bash
# Vérifie à l'écran, sur un Mac de GitHub, le Kua construit depuis la dernière version d'une branche, et rapporte
# le compte rendu et ses images. Rien ne se construit, ne se télécharge (application) ni ne s'ouvre sur ce poste.
#
# Usage : kua/ecran/verifier-sur-github.sh <branche> <scenario.json> [--sortie <dossier>]
#         kua/ecran/verifier-sur-github.sh --dernier <branche> [mode...]
#
# LE SCÉNARIO, LES IMAGES ET LES JOURNAUX SONT PUBLICS : rien de personnel dedans.
#
# Premier usage : extension (kua-extension.yml) de la tête de la branche et éditeur (kua-editeur.yml) de la tête de
# `kua` dans roblucci9302/kua, réutilisés si leur run a réussi pour ce commit exact et que leur artefact est encore
# là, attendus s'ils tournent, lancés sinon ; pareil pour l'assemblage de ces deux runs ; puis kua-ecran.yml,
# retrouvé par l'identifiant de ce lancement. Une étape rouge n'est pas rejouée : à vous de relancer.
# --dernier : ne lance rien ; 0 seulement si le dernier run d'écran de la tête actuelle a un compte rendu VERT avec
# la question simple (agent-fil), un refus, et chaque mode nommé.
# KUA_BANC_LOCAL (facultatif) : un exemplaire local de mesurer-coque.mjs, qui doit être identique au banc publié.
# Sortie : 0 VERT, 1 ROUGE, 2 usage ou refus de lancer, 3 INDÉTERMINÉ (la vérification n'a pas eu lieu).
# Écrit pour le bash 3.2 de macOS ; demande gh (connecté), node et unzip.

set -euo pipefail

AGENT="roblucci9302/kua-agent"
EDITEUR="roblucci9302/kua" # ses sources ; il se construit dans le dépôt de l'agent
REF="kua"
SONDAGE_S="${KUA_SONDAGE_S:-60}"
SONDAGES_MAX="${KUA_SONDAGES_MAX:-180}" # 3 h par attente : plus que le plus long des workflows et sa file
APPARITION_MAX=10                       # sondages avant de renoncer à voir paraître un run lancé
ICI="$( cd "$( dirname "${BASH_SOURCE[0]}" )" && pwd )"

# Toute panne imprévue (gh, réseau) est un INDÉTERMINÉ, jamais un ROUGE.
VERDICT_RENDU=""
TRAVAIL=""
sortir() {
  local code=$?
  [[ -z "${TRAVAIL}" ]] || rm -rf "${TRAVAIL}"
  if [[ -z "${VERDICT_RENDU}" && "${code}" -ne 2 ]]; then
    echo "[ecran-github] INDÉTERMINÉ" >&2
    exit 3
  fi
  exit "${code}"
}
trap sortir EXIT

refuser() { echo "Refus : $*" >&2; exit 2; }
echec() { echo "La vérification n'a pas pu se faire : $*" >&2; exit 3; }
usage() { sed -n 's/^# \(Usage : \)/\1/p; s/^#         \(kua\/ecran.*\)/        \1/p' "${BASH_SOURCE[0]}" >&2; exit 2; }
dire() { echo "[$( date +%H:%M )] $*"; }
adresse() { echo "https://github.com/$1/actions/runs/$2"; }

controler_branche() {
  if [[ ! "$1" =~ ^[A-Za-z0-9._/-]+$ || "$1" == *..* || "$1" == -* || "$1" == /* ]]; then
    refuser "nom de branche : $1"
  fi
}

TETE=""
lire_tete() { # dépôt branche → TETE
  TETE="$( gh api "repos/$1/git/ref/heads/$2" --jq .object.sha )" || echec "branche $2 introuvable dans $1"
  [[ "${TETE}" =~ ^[0-9a-f]{40}$ ]] || echec "tête de $2 illisible dans $1"
}

ETAT=""
CONCLUSION=""
lire_run() { # dépôt run → ETAT, CONCLUSION ; faux si l'API ne répond pas
  local lu
  lu="$( gh api "repos/$1/actions/runs/$2" --jq '[.status, (.conclusion // "aucune")] | join(" ")' )" || return 1
  ETAT="${lu%% *}"
  CONCLUSION="${lu#* }"
}

attendre_run() { # dépôt run quoi → CONCLUSION
  local tours=0
  while :; do
    # Une lecture ratée (réseau) compte comme un tour, sans arrêter l'attente.
    if lire_run "$1" "$2" && [[ "${ETAT}" == "completed" ]]; then return 0; fi
    tours=$(( tours + 1 ))
    if [[ "${tours}" -gt "${SONDAGES_MAX}" ]]; then
      echec "$3 sans fin après $(( SONDAGES_MAX * SONDAGE_S / 60 )) min ($( adresse "$1" "$2" ))"
    fi
    sleep "${SONDAGE_S}"
  done
}

exiger_reussite() { # dépôt run quoi
  attendre_run "$1" "$2" "$3"
  [[ "${CONCLUSION}" == "success" ]] || echec "$3 a échoué, run $2 (${CONCLUSION}) : $( adresse "$1" "$2" )"
}

ARTEFACT=""
lire_artefact() { # dépôt run filtre-jq → ARTEFACT (vide si absent, expiré ou en double)
  ARTEFACT="$( gh api "repos/$1/actions/runs/$2/artifacts" \
    --jq "[.artifacts[] | select((${3}) and .expired == false)] | if length == 1 then .[0].id else empty end" )" \
    || echec "artefacts du run $2 illisibles"
}

lister_runs() { # dépôt workflow filtre [nom exact] → LISTE : « id statut conclusion » par ligne, du plus récent au plus ancien
  local choix=""
  [[ -z "${4:-}" ]] || choix=" | select(.display_title == \"$4\")"
  LISTE="$( gh api "repos/$1/actions/workflows/$2/runs?per_page=50&event=workflow_dispatch&$3" \
    --jq ".workflow_runs[]${choix} | [.id, .status, (.conclusion // \"aucune\")] | join(\" \")" )"
}

# Run du workflow pour ce commit exact : réussi avec son artefact, sinon en cours, sinon lancé → RUN. Le filtre de l'API
# et le nom (vide : n'importe lequel) disent quels runs sont de ce commit.
RUN=""
obtenir_run() { # dépôt workflow ref filtre-api nom filtre-artefact quoi [options du lancement...]
  local depot="$1" workflow="$2" ref="$3" runs="$4" nom="$5" filtre="$6" quoi="$7"
  shift 7
  local LISTE="" connus="" en_cours="" id statut conclusion tours=0
  lister_runs "${depot}" "${workflow}" "${runs}" "${nom}" || echec "runs de ${workflow} illisibles"
  while read -r id statut conclusion; do
    [[ -n "${id}" ]] || continue
    connus="${connus} ${id} "
    if [[ "${statut}" != "completed" ]]; then
      [[ -n "${en_cours}" ]] || en_cours="${id}"
    elif [[ "${conclusion}" == "success" ]]; then
      lire_artefact "${depot}" "${id}" "${filtre}"
      if [[ -n "${ARTEFACT}" ]]; then
        RUN="${id}"
        dire "${quoi} : déjà construit, run ${RUN} réutilisé"
        return 0
      fi
    fi
  done <<< "${LISTE}"
  if [[ -n "${en_cours}" ]]; then
    RUN="${en_cours}"
    dire "${quoi} : construction déjà en cours, $( adresse "${depot}" "${RUN}" )"
    return 0
  fi
  gh workflow run "${workflow}" -R "${depot}" --ref "${ref}" "$@" > /dev/null || echec "lancement de ${workflow} refusé"
  while [[ "${tours}" -lt "${APPARITION_MAX}" ]]; do
    tours=$(( tours + 1 ))
    sleep "${SONDAGE_S}"
    lister_runs "${depot}" "${workflow}" "${runs}" "${nom}" || continue
    while read -r id statut conclusion; do
      if [[ -n "${id}" && "${connus}" != *" ${id} "* ]]; then
        RUN="${id}"
        dire "${quoi} : construction lancée, $( adresse "${depot}" "${RUN}" )"
        return 0
      fi
    done <<< "${LISTE}"
  done
  echec "le run lancé de ${workflow} est introuvable pour ${nom:-${runs}} (poussée entre-temps ?)"
}

# L'assemblage a-t-il pris ces deux runs ? Lu dans son journal, où assembler.sh écrit assemblage.json : l'archive
# de l'application (grosse) n'est pas téléchargée. Les versions sont recontrôlées sur le Mac de GitHub.
assemblage_porte() { # run editeur extension
  local tache journal="${TRAVAIL}/journal"
  tache="$( gh api "repos/${AGENT}/actions/runs/$1/jobs" --jq '.jobs[0].id // empty' )" || return 1
  [[ -n "${tache}" ]] || return 1
  gh api "repos/${AGENT}/actions/jobs/${tache}/logs" > "${journal}" 2> /dev/null || return 1
  grep -Eq "\"editeur_run\": $2([^0-9]|\$)" "${journal}" && grep -Eq "\"extension_run\": $3([^0-9]|\$)" "${journal}"
}

essayer_assemblage() { # run editeur extension : vrai s'il est réussi, encore là et fait de ces deux runs
  attendre_run "${AGENT}" "$1" "l'assemblage"
  [[ "${CONCLUSION}" == "success" ]] || return 1
  lire_artefact "${AGENT}" "$1" '.name | startswith("Kua-darwin-x64-assemble")'
  [[ -n "${ARTEFACT}" ]] && assemblage_porte "$@"
}

obtenir_assemblage() { # editeur extension → RUN
  local workflow="kua-assembler.yml" LISTE="" vus="" id reste tours=0
  lister_runs "${AGENT}" "${workflow}" "branch=${REF}" || echec "runs de ${workflow} illisibles"
  while read -r id reste; do
    [[ -n "${id}" ]] || continue
    vus="${vus} ${id} "
    case "${reste}" in completed\ success | queued* | in_progress* | waiting* | pending* | requested*) ;; *) continue ;; esac
    if essayer_assemblage "${id}" "$1" "$2"; then
      RUN="${id}"
      dire "Application : déjà assemblée, run ${RUN} réutilisé"
      return 0
    fi
  done <<< "${LISTE}"
  gh workflow run "${workflow}" -R "${AGENT}" --ref "${REF}" -f "editeur_run=$1" -f "extension_run=$2" > /dev/null \
    || echec "lancement de ${workflow} refusé"
  dire "Application : assemblage lancé"
  # kua-assembler.yml ne porte pas d'identifiant de lancement : un run neuf est reconnu à ses deux runs.
  while [[ "${tours}" -lt "${APPARITION_MAX}" ]]; do
    tours=$(( tours + 1 ))
    sleep "${SONDAGE_S}"
    lister_runs "${AGENT}" "${workflow}" "branch=${REF}" || continue
    while read -r id reste; do
      [[ -n "${id}" && "${vus}" != *" ${id} "* ]] || continue
      vus="${vus} ${id} "
      if essayer_assemblage "${id}" "$1" "$2"; then
        RUN="${id}"
        dire "Application : assemblée, $( adresse "${AGENT}" "${RUN}" )"
        return 0
      fi
      dire "Assemblage ${id} écarté : échoué, ou fait d'autres runs"
    done <<< "${LISTE}"
  done
  echec "aucun assemblage réussi des runs $1 et $2 (https://github.com/${AGENT}/actions/workflows/${workflow})"
}

chercher_ecran() { # texte du titre → « id statut conclusion titre » par ligne, du plus récent au plus ancien
  gh api "repos/${AGENT}/actions/workflows/kua-ecran.yml/runs?per_page=100&event=workflow_dispatch&branch=${REF}" \
    --jq ".workflow_runs[] | select(.display_title | contains(\"$1\")) | [.id, .status, (.conclusion // \"aucune\"), .display_title] | join(\" \")"
}

rapatrier() { # run dossier : compte rendu et images seulement ; faux s'il manque ou ne sort pas en entier
  lire_artefact "${AGENT}" "$1" '.name == "ecran-kua"'
  [[ -n "${ARTEFACT}" ]] || return 1
  gh api "repos/${AGENT}/actions/artifacts/${ARTEFACT}/zip" > "${TRAVAIL}/ecran.zip" || return 1
  local code=0
  unzip -q -o "${TRAVAIL}/ecran.zip" rapport.json rapport.html 'etape-*.png' -d "$2" || code=$?
  # 11 : un motif sans fichier (un refus avant l'ouverture ne rend aucune image). Autre code : sorti en partie.
  if [[ "${code}" == 0 || "${code}" == 11 ]] && [[ -f "$2/rapport.json" && -f "$2/rapport.html" ]]; then return 0; fi
  rm -f "$2/rapport.json" "$2/rapport.html" "$2"/etape-*.png
  return 1
}

juger() { # arguments de lire-rapport.mjs ; rend le code du verdict et finit
  local code=0
  node "${ICI}/lire-rapport.mjs" "$@" || code=$?
  case "${code}" in 0 | 1 | 3) VERDICT_RENDU=oui ;; esac
  return "${code}"
}

dernier() { # branche mode...
  local ligne id statut conclusion titre mode exiges=(--exiger-parcours)
  controler_branche "$1"
  for mode in "${@:2}"; do
    [[ "${mode}" =~ ^[a-z][a-z0-9-]*$ ]] || refuser "nom de mode : ${mode}"
    exiges+=(--mode "${mode}")
  done
  lire_tete "${AGENT}" "$1"
  ligne="$( chercher_ecran " ${TETE} " )" || echec "runs de kua-ecran.yml illisibles"
  ligne="${ligne%%$'\n'*}"
  [[ -n "${ligne}" ]] || echec "aucune vérification à l'écran pour $1 à ${TETE}"
  read -r id statut conclusion titre <<< "${ligne}"
  [[ "${statut}" == "completed" ]] || echec "la dernière vérification n'est pas finie : $( adresse "${AGENT}" "${id}" )"
  mkdir "${TRAVAIL}/rapport"
  rapatrier "${id}" "${TRAVAIL}/rapport" || echec "aucun compte rendu complet dans le run ${id} : $( adresse "${AGENT}" "${id}" )"
  echo "Branche $1 à ${TETE} ; dernière vérification : $( adresse "${AGENT}" "${id}" )"
  juger "${TRAVAIL}/rapport/rapport.json" --run "${id}" --conclusion "${conclusion}" --agent "${TETE}" \
    --lancement "${titre##* }" "${exiges[@]}"
}

verifier() { # branche scenario sortie
  local branche="$1" scenario="$2" sortie="$3" commit_agent commit_editeur commit_kua
  local run_extension run_editeur run_assemblage run_ecran="" jeton tours=0 ligne code=0
  controler_branche "${branche}"
  [[ -f "${scenario}" ]] || refuser "scénario introuvable : ${scenario}"
  node "${ICI}/verifier-ecran.mjs" --controler "${scenario}" || refuser "scénario non accepté"
  [[ -z "${KUA_BANC_LOCAL:-}" || -f "${KUA_BANC_LOCAL}" ]] || refuser "KUA_BANC_LOCAL introuvable : ${KUA_BANC_LOCAL}"

  lire_tete "${AGENT}" "${branche}"; commit_agent="${TETE}"
  lire_tete "${AGENT}" "${REF}"; commit_kua="${TETE}"
  lire_tete "${EDITEUR}" "${REF}"; commit_editeur="${TETE}"
  echo "Branche ${branche} à ${commit_agent} ; éditeur à ${commit_editeur}"

  # Le banc ne connaît que les noms « kua » du moteur : avant eux, il rendrait un faux rouge.
  gh api -H "Accept: application/vnd.github.raw" "repos/${AGENT}/contents/packages/core/src/global.ts?ref=${commit_agent}" \
    > "${TRAVAIL}/global.ts" || echec "packages/core/src/global.ts illisible à ${commit_agent}"
  grep -Eq '^const app = "kua"' "${TRAVAIL}/global.ts" \
    || refuser "le moteur de ${branche} n'a pas encore les noms « kua » (packages/core/src/global.ts) : cette vérification ne sait pas le juger. Fusionnez d'abord ces noms dans la branche."
  if [[ -n "${KUA_BANC_LOCAL:-}" ]]; then
    gh api -H "Accept: application/vnd.github.raw" "repos/${AGENT}/contents/kua/ecran/mesurer-coque.mjs?ref=${commit_kua}" \
      > "${TRAVAIL}/banc.mjs" || echec "banc publié illisible sur ${REF}"
    cmp -s "${TRAVAIL}/banc.mjs" "${KUA_BANC_LOCAL}" \
      || refuser "le banc publié (kua/ecran/mesurer-coque.mjs sur ${REF}) diffère de ${KUA_BANC_LOCAL} : publiez-le d'abord."
  fi

  if [[ -z "${sortie}" ]]; then sortie="$( mktemp -d "${TMPDIR:-/tmp}/kua-ecran.XXXXXX" )"; fi
  mkdir -p "${sortie}"
  # Rien d'une vérification précédente ne doit passer pour celle-ci.
  rm -f "${sortie}/rapport.html" "${sortie}/rapport.json" "${sortie}"/etape-*.png

  # Les deux constructions tournent en même temps.
  obtenir_run "${AGENT}" kua-extension.yml "${branche}" "head_sha=${commit_agent}" "" '.name == "kua-agent-darwin-x64"' "Agent"
  run_extension="${RUN}"
  # head_sha y est celui de l'agent : le commit de l'éditeur n'est que dans le nom, de confiance sur kua seulement.
  obtenir_run "${AGENT}" kua-editeur.yml "${REF}" "branch=${REF}" "Kua - editeur ${commit_editeur}" \
    '.name == "Kua-darwin-x64.zip" or .name == "Kua-darwin-x64"' "Éditeur" -f "commit=${commit_editeur}"
  run_editeur="${RUN}"
  exiger_reussite "${AGENT}" "${run_extension}" "la construction de l'agent"
  exiger_reussite "${AGENT}" "${run_editeur}" "la construction de l'éditeur"
  obtenir_assemblage "${run_editeur}" "${run_extension}"
  run_assemblage="${RUN}"

  jeton="$( date -u +%Y%m%dT%H%M%SZ )-$( od -An -N8 -tx1 /dev/urandom | tr -d ' \n' )"
  gh workflow run kua-ecran.yml -R "${AGENT}" --ref "${REF}" -f "assembler_run=${run_assemblage}" -f "agent_commit=${commit_agent}" \
    -f "editeur_commit=${commit_editeur}" -f "jeton=${jeton}" -F "scenario=@${scenario}" > /dev/null \
    || echec "lancement de kua-ecran.yml refusé"
  while [[ -z "${run_ecran}" ]]; do
    tours=$(( tours + 1 ))
    [[ "${tours}" -le "${APPARITION_MAX}" ]] || echec "le run lancé de kua-ecran.yml est introuvable (lancement ${jeton})"
    sleep "${SONDAGE_S}"
    ligne="$( chercher_ecran " ${jeton}" )" || continue
    run_ecran="${ligne%% *}"
  done
  dire "Vérification à l'écran lancée : $( adresse "${AGENT}" "${run_ecran}" )"
  attendre_run "${AGENT}" "${run_ecran}" "la vérification à l'écran"
  rapatrier "${run_ecran}" "${sortie}" || echec "aucun compte rendu complet déposé (${CONCLUSION}) : $( adresse "${AGENT}" "${run_ecran}" )"
  juger "${sortie}/rapport.json" --run "${run_ecran}" --conclusion "${CONCLUSION}" --agent "${commit_agent}" \
    --editeur "${commit_editeur}" --lancement "${jeton}" || code=$?
  echo "Compte rendu : ${sortie}/rapport.html"
  return "${code}"
}

[[ $# -gt 0 ]] || usage
if [[ "$1" == "--dernier" ]]; then
  [[ $# -ge 2 ]] || usage
  TRAVAIL="$( mktemp -d "${TMPDIR:-/tmp}/ecran-github.XXXXXX" )"
  dernier "${@:2}"
  exit 0
fi
if [[ $# -eq 4 && "$3" == "--sortie" && -n "$4" ]]; then
  SORTIE="$4"
elif [[ $# -eq 2 ]]; then
  SORTIE=""
else
  usage
fi
TRAVAIL="$( mktemp -d "${TMPDIR:-/tmp}/ecran-github.XXXXXX" )"
verifier "$1" "$2" "${SORTIE}"
