#!/bin/bash
# kua_change: fichier propre à Kua (banc public). Les gestes de root pour les vrais exercices, sur un Linux jetable de GitHub : la clé
# n'est que dans la mémoire de la passerelle, qui tourne sous son propre utilisateur, et une machine d'exercice ne joint qu'elle.
# Le pendant, sur Mac, de kua/vrai-modele/{installer,demarrer-passerelle}.sh. Appelé par vrai.sh :
#   sudo machine.sh preparer <dépôt> <dossier de Node>   sans clé : l'utilisateur, la copie des outils, les règles réseau
#   sudo machine.sh passerelle <faux|deepseek> <kua|opencode|pi>   pour deepseek, la clé sur l'entrée standard ; sort 5 faute de réserve
#   sudo machine.sh publier <compte rendu> [ligne]       si la passerelle n'y trouve pas la clé : affiche le premier, laisse la ligne du
#                                                        duel dans depot/ ; puis la passerelle s'arrête, donc une seule fois. Sort 6 si la clé y est
set -euo pipefail
set +x
export PATH=/usr/sbin:/usr/bin:/sbin:/bin
umask 022
OUTILS=/opt/kua-banc                 # à root, lisible par tous
PRIVE=/var/lib/kua-banc-prive        # à root seul
ECHANGES=/var/lib/kua-banc-echanges  # entre root et la passerelle
PUBLIC=/var/lib/kua-banc             # journal et accès, sans la clé
JOURNAL="${PUBLIC}/passerelle.jsonl"
COMPTE=kua-passerelle
PORT=47811
PORT_FAUX=47812
# Par passage, et ce que la clé garde. Contre Pi (30/12/2026) : 4,82 $ avant le départ, 1,70 $ avant le dernier, donc 2,30 $ au pire, deux à la fois.
PLAFOND=0.30
PLANCHER=2.82
# À quoi se reconnaît, dans le refus de credit.mjs, une clé où il ne reste pas assez.
RESERVE='moins que le plafond de ce lancement|entamerait la réserve'
SANS_RESERVE=5
TAILLE_MAX=200000

# Sur la sortie d'erreur : une fonction appelée dans « $( ) » y perdrait son message.
echec() { echo "::error::$1" >&2; exit "${2:-1}"; }
[[ "$( id -u )" == 0 && "$( uname )" == Linux && "${SUDO_USER:-}" == runner && -d /home/runner ]] \
  || echec "ce script change la machine : il ne se lance que par sudo, sur un Linux de GitHub" 2

# Attendre un fait : la commande réussit, ou la limite passe.
attendre_que() { # secondes, commande...
  local limite=$(( SECONDS + $1 )); shift
  until "$@"; do
    [[ "${SECONDS}" -lt "${limite}" ]] || return 1
    sleep 0.2
  done
}

adresse_du_pont() {
  local pont
  pont="$( docker network inspect bridge --format '{{ (index .IPAM.Config 0).Gateway }}' )"
  [[ "${pont}" =~ ^172\.[0-9]+\.[0-9]+\.[0-9]+$ ]] || echec "adresse du pont Docker inattendue : ${pont}" 3
  printf '%s' "${pont}"
}

poser_les_regles() {
  local pont="$1" entree protocole
  # Vers l'hôte, depuis toute machine de Docker : la passerelle seulement.
  iptables -N KUA-HOTE
  iptables -A KUA-HOTE -m conntrack --ctstate ESTABLISHED,RELATED -j ACCEPT
  iptables -A KUA-HOTE -d "${pont}" -p tcp --dport "${PORT}" -j ACCEPT
  iptables -A KUA-HOTE -j REJECT
  for entree in docker0 br-+; do
    iptables -I INPUT 1 -i "${entree}" -j KUA-HOTE
    ip6tables -I INPUT 1 -i "${entree}" -j DROP
  done
  # Les services d'Azure, sauf le DNS. Chaque règle passe devant les précédentes ; RETURN rend la main à celles de Docker.
  iptables -I DOCKER-USER 1 -d 169.254.0.0/16 -j REJECT
  iptables -I DOCKER-USER 1 -d 168.63.129.16 -j REJECT
  for protocole in udp tcp; do iptables -I DOCKER-USER 1 -d 168.63.129.16 -p "${protocole}" --dport 53 -j RETURN; done
}

preparer() {
  local depot="${1:?depot manquant}" node="${2:?dossier de Node manquant}" pont
  useradd --system --user-group --no-create-home --home-dir /nonexistent --shell /usr/sbin/nologin "${COMPTE}"
  [[ "$( id -nG "${COMPTE}" )" == "${COMPTE}" ]] || echec "l'utilisateur de la passerelle a d'autres groupes : $( id -nG "${COMPTE}" )"
  mkdir -p "${OUTILS}" "${PRIVE}" "${ECHANGES}" "${PUBLIC}"
  cp -R "${node}" "${OUTILS}/node"
  cp -R "${depot}/kua" "${OUTILS}/kua"
  chown -R root:root "${OUTILS}" "${PRIVE}" "${PUBLIC}"
  chmod -R go-w,a+rX "${OUTILS}" "${PUBLIC}"
  chmod 700 "${PRIVE}" "${ECHANGES}"
  chown "${COMPTE}:${COMPTE}" "${ECHANGES}"
  pont="$( adresse_du_pont )"
  poser_les_regles "${pont}"
  echo "machine prete"
}

# Sous un autre utilisateur, sans aucun droit à reprendre, rien de l'environnement, et détaché de l'étape.
sous() { # utilisateur, puis « NOM=valeur... commande... »
  local utilisateur="$1"; shift
  cd /
  exec setsid setpriv --reuid "${utilisateur}" --regid "$( id -g "${utilisateur}" )" --clear-groups --no-new-privs env -i PATH=/usr/bin:/bin "$@"
}

passerelle() {
  local modele="${1:?modele manquant}" outil="${2:?outil manquant}" cle jeton empreinte pont node="${OUTILS}/node/bin/node"
  local -a reglages=()
  [[ ! -e "${JOURNAL}" ]] || echec "une passerelle a deja ete lancee sur cette machine" 2
  case "${modele}" in
    faux)
      # De la forme d'une vraie : tous les contrôles la cherchent comme telle.
      cle="sk-""or-v1-$( openssl rand -hex 32 )"
      ( sous nobody "${node}" "${OUTILS}/kua/banc-public/fausse-ia.mjs" 127.0.0.1 "${PORT_FAUX}" bon "${outil}" ) > "${PRIVE}/faux.log" 2>&1 < /dev/null &
      attendre_que 15 grep -q 'fausse IA prête' "${PRIVE}/faux.log" || echec "la fausse IA n'a pas demarre : $( tail -n 1 "${PRIVE}/faux.log" )" 3
      reglages+=( "KUA_AMONT_OPENROUTER=http://127.0.0.1:${PORT_FAUX}" )
      ;;
    deepseek)
      cle="$( cat )"
      # Le contrôle de la clé et la recherche de fuite cherchent cette forme : une autre leur échapperait.
      [[ "${cle}" =~ ^sk-or-v1-[0-9a-f]{64}$ ]] || echec "secret OPENROUTER_API_KEY absent, ou pas de la forme d'une cle d'OpenRouter"
      reglages+=( KUA_VRAI_MODELE=oui )
      ;;
    *) echec "modele inconnu : faux ou deepseek" 2 ;;
  esac
  pont="$( adresse_du_pont )"
  # Le seul secret que l'exercice reçoit : il ne vaut que pour ce lancement, sur cette machine, et sous le plafond.
  jeton="$( openssl rand -hex 32 )"
  empreinte="$( printf '%s' "${jeton}" | sha256sum | cut -d ' ' -f 1 )"
  reglages+=(
    KUA_BANC_MODELE=deepseek "KUA_BANC_HOTE=${pont}" "KUA_PASSERELLE_PORT=${PORT}" KUA_BANC_COUT_ECRIT=oui
    "KUA_PASSERELLE_JETONS=[{\"empreinte\":\"${empreinte}\",\"compte\":\"exercice\"}]"
    KUA_PLAFOND_JOUR_DOLLARS="${PLAFOND}" KUA_PLAFOND_COMPTE_DOLLARS="${PLAFOND}" KUA_BANC_PLANCHER_DOLLARS="${PLANCHER}"
  )
  printf '%s' "${cle}" \
    | ( sous "${COMPTE}" "${reglages[@]}" "${node}" --disable-sigusr1 "${OUTILS}/kua/vrai-modele/passerelle.mjs" "${ECHANGES}" ) \
      > "${JOURNAL}" 2> "${PRIVE}/passerelle.log" &
  unset cle
  if ! attendre_que 30 grep -q '^passerelle sur ' "${JOURNAL}"; then
    ! tail -n 1 "${PRIVE}/passerelle.log" | grep -qE "${RESERVE}" || echec "pas assez sur la cle : $( tail -n 1 "${PRIVE}/passerelle.log" )" "${SANS_RESERVE}"
    echec "la passerelle n'a pas demarre : $( tail -n 1 "${PRIVE}/passerelle.log" )"
  fi
  install -m 600 -o "${SUDO_USER}" /dev/null "${PUBLIC}/acces"
  printf 'KUA_BANC_ADRESSE=http://%s:%s/v1/openrouter\nKUA_BANC_JETON=%s\n' "${pont}" "${PORT}" "${jeton}" > "${PUBLIC}/acces"
  echo "::add-mask::${jeton}"
  echo "passerelle prete (${modele}), plafond ${PLAFOND} \$, reserve ${PLANCHER} \$"
}

publier() {
  local rendu="${1:?compte rendu manquant}" ligne="${2:-}" depot="${PUBLIC}/depot" recu
  # Le verdict d'une demande d'avant ne dit rien de celle-ci.
  rm -rf "${depot}" "${ECHANGES}/verdict.json"
  for recu in "${rendu}" ${ligne:+"${ligne}"}; do
    [[ -f "${recu}" && ! -L "${recu}" && "$( stat -c %s "${recu}" )" -le "${TAILLE_MAX}" ]] || echec "compte rendu ou ligne absent ou demesure" 3
  done
  mkdir "${depot}"
  cp -P "${rendu}" "${depot}/compte-rendu.txt"
  [[ -z "${ligne}" ]] || cp -P "${ligne}" "${depot}/ligne-duel.json"
  chmod 644 "${depot}"/*
  # Écrit à côté puis renommé : la passerelle ne le lit jamais à moitié.
  printf '%s' "${depot}" > "${ECHANGES}/controler.tmp"
  chown "${COMPTE}" "${ECHANGES}/controler.tmp"
  mv "${ECHANGES}/controler.tmp" "${ECHANGES}/controler"
  if ! attendre_que 60 test -s "${ECHANGES}/verdict.json" || ! grep -q '"statut":"absente"' "${ECHANGES}/verdict.json"; then
    rm -rf "${depot}"
    ! grep -qs '"statut":"trouvee"' "${ECHANGES}/verdict.json" || echec "cle trouvee dans ce qui allait sortir : rien n'est montre" 6
    echec "cle pas cherchee, passerelle arretee : rien n'est montre" 3
  fi
  cat "${depot}/compte-rendu.txt"
}

GESTE="${1:-}"
[[ $# -eq 0 ]] || shift
case "${GESTE}" in
  preparer | passerelle | publier) "${GESTE}" "$@" ;;
  *) echo "Usage : sudo machine.sh preparer | passerelle | publier"; exit 2 ;;
esac
