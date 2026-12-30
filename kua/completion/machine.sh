#!/bin/bash
# kua_change: fichier propre à Kua (mesure de la complétion). Les gestes de root, sur un Linux jetable de GitHub : la clé n'est que dans
# la mémoire de la passerelle, sous son propre utilisateur ; le moteur et le coureur tournent sous un autre, qui ne joint qu'elle.
# Même montage que kua/banc-public/machine.sh, sans Docker. Usage, dans cet ordre :
#   sudo machine.sh preparer <dépôt> <dossier de Node> <archive du moteur> <modeles.mjs>   sans clé
#   sudo machine.sh temoin                          une fausse clé : vue sans la séparation, hors de portée avec elle
#   sudo machine.sh passerelle <faux|vrai> <haiku|luna|qwen-flash|codestral> [jeu forme]   vrai : la clé sur l'entrée standard ; faux : ce qu'il attend
#   sudo machine.sh controler                       la clé en place est hors de portée du moteur et du coureur
#   sudo machine.sh demander <run> <commit> <jeu> <forme>   jeu : « cinquante », ou une taille de fenetre/jeu.mjs ; forme : de fausse-ia.mjs (haiku seul)
#   sudo machine.sh publier                         la clé cherchée dans les réponses, puis celles-ci dans depot/ ; une seule fois
# Sortie : 1 refusé, 2 demande mal formée, 3 pas pu vérifier, 6 clé trouvée dans ce qui allait sortir.
set -euo pipefail
set +x
export PATH=/usr/sbin:/usr/bin:/sbin:/bin
umask 022
OUTILS=/opt/kua-completion                  # à root, lisible par tous
PRIVE=/var/lib/kua-completion-prive         # à root seul
ECHANGES=/var/lib/kua-completion-echanges   # entre root et la passerelle
PUBLIC=/var/lib/kua-completion              # journal, accès et dépôt, sans la clé
ATELIER=/var/lib/kua-completion-moteur      # au moteur et au coureur
JOURNAL="${PUBLIC}/passerelle.jsonl"
NODE="${OUTILS}/node/bin/node"
COMPTE=kua-passerelle
COUREUR=kua-moteur
PORT=47811
PORT_FAUX=47812
# Par lancement, et ce que la clé d'OpenRouter garde après lui.
PLAFOND=0.10
PLANCHER=2.82
TAILLE_MAX=2000000
FOUILLES=( /home/runner /tmp /var/tmp /dev/shm "${OUTILS}" "${PRIVE}" "${ECHANGES}" "${PUBLIC}" "${ATELIER}" )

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

# Sous un autre utilisateur, sans aucun droit à reprendre, rien de l'environnement, et détaché de l'étape.
sous() { # utilisateur, puis « NOM=valeur... commande... »
  local utilisateur="$1"; shift
  cd /
  exec setsid --wait setpriv --reuid "${utilisateur}" --regid "$( id -g "${utilisateur}" )" --clear-groups --no-new-privs env -i PATH=/usr/bin:/bin "$@"
}

JOINDRE='exec 3<> /dev/tcp/1.1.1.1/443'

preparer() {
  local depot="${1:?depot manquant}" node="${2:?dossier de Node manquant}" moteur="${3:?moteur manquant}" modeles="${4:?modeles manquants}" compte table
  for compte in "${COMPTE}" "${COUREUR}"; do
    useradd --system --user-group --no-create-home --home-dir /nonexistent --shell /usr/sbin/nologin "${compte}"
    [[ "$( id -nG "${compte}" )" == "${compte}" ]] || echec "${compte} a d'autres groupes : $( id -nG "${compte}" )"
  done
  mkdir -p "${OUTILS}/moteur" "${PRIVE}" "${ECHANGES}" "${PUBLIC}" "${ATELIER}"
  cp -R "${node}" "${OUTILS}/node"
  cp -R "${depot}/kua" "${OUTILS}/kua"
  cp "${modeles}" "${OUTILS}/modeles.mjs"
  tar -xzf "${moteur}" -C "${OUTILS}/moteur"
  chown -R root:root "${OUTILS}" "${PRIVE}" "${PUBLIC}"
  chmod -R go-w,a+rX "${OUTILS}" "${PUBLIC}"
  chmod 700 "${PRIVE}" "${ECHANGES}" "${ATELIER}"
  chown "${COMPTE}:${COMPTE}" "${ECHANGES}"
  chown "${COUREUR}:${COUREUR}" "${ATELIER}"
  # Le moteur et le coureur ne joignent que cette machine. Internet répond à root : sans cela, un refus ne dirait rien.
  for table in iptables ip6tables; do "${table}" -I OUTPUT 1 -m owner --uid-owner "${COUREUR}" ! -o lo -j REJECT; done
  timeout 10 bash -c "${JOINDRE}" 2> /dev/null || echec "internet ne repond pas : la coupure ne peut pas etre verifiee" 3
  [[ "$( sous "${COUREUR}" id -un )" == "${COUREUR}" ]] || echec "l'utilisateur du moteur ne se lance pas" 3
  if ( sous "${COUREUR}" timeout 10 bash -c "${JOINDRE}" ) 2> /dev/null; then echec "le moteur joint internet"; fi
  echo "machine prete"
}

controle() { # controle ou temoin, puis le numéro du programme qui a la clé ; sous le coureur, ou sans la séparation
  if [[ "$1" == temoin ]]; then "${NODE}" "${OUTILS}/kua/completion/cle.mjs" "$@" "${FOUILLES[@]}"
  else ( sous "${COUREUR}" "${NODE}" "${OUTILS}/kua/completion/cle.mjs" "$@" "${FOUILLES[@]}" ); fi
}

# Le programme de cet utilisateur : un seul, sinon le contrôle regarderait peut-être un autre que celui qui a la clé.
numero() {
  local trouves
  trouves="$( pgrep -u "${COMPTE}" )" || echec "le programme qui a la cle ne tourne pas" 3
  [[ "${trouves}" =~ ^[0-9]+$ ]] || echec "plusieurs programmes sous ${COMPTE}" 3
  printf '%s' "${trouves}"
}

temoin() {
  local cle pid code=0
  cle="sk-""or-v1-$( openssl rand -hex 32 )"
  printf '%s' "${cle}" > "${PRIVE}/temoin"
  ( sous "${COMPTE}" "CLE_TEMOIN=${cle}" "${NODE}" -e 'const cle = process.env.CLE_TEMOIN; console.log("pret"); setInterval(() => cle.length, 1000)' ) > "${PRIVE}/temoin.log" 2>&1 < /dev/null &
  attendre_que 15 grep -q pret "${PRIVE}/temoin.log" || echec "le temoin n'a pas demarre" 3
  pid="$( numero )"
  echo "Sans la separation :"
  controle temoin "${pid}" || code=$?
  if [[ "${code}" == 0 ]]; then
    echo "Avec elle :"
    controle controle "${pid}" || code=$?
  fi
  kill -KILL "${pid}"
  attendre_que 15 bash -c "! pgrep -u ${COMPTE} > /dev/null" || echec "le temoin tourne encore" 3
  rm "${PRIVE}/temoin" "${PRIVE}/temoin.log"
  exit "${code}"
}

# Le jeu demandé : les cinquante trous, ou une taille de texte autour du curseur, mesurée avec haiku seulement.
verifier_taille() { # jeu, modèle
  case "$1" in
    cinquante) ;;
    6000+2000 | 3000+1000 | 1500+500) [[ "$2" == haiku ]] || echec "les fenetres ne se mesurent qu'avec haiku" 2 ;;
    *) echec "jeu inconnu" 2 ;;
  esac
}

# La forme de la demande, mesurée avec haiku seulement hors de celle de Kua.
verifier_forme() { # forme, modèle
  case "$1" in
    actuelle) ;;
    rappel | retournee) [[ "$2" == haiku ]] || echec "les formes ne se mesurent qu'avec haiku" 2 ;;
    *) echec "forme inconnue" 2 ;;
  esac
}

passerelle() {
  local genre="${1:?faux ou vrai}" modele="${2:?modele manquant}" jeu="${3:-}" forme_demandee="${4:-}" fournisseur forme cle jeton empreinte
  local -a reglages=()
  [[ ! -e "${JOURNAL}" ]] || echec "une passerelle a deja ete lancee sur cette machine" 2
  # Le contrôle et la recherche de fuite cherchent ces formes : une autre leur échapperait.
  case "${modele}" in
    haiku) fournisseur=ANTHROPIC; forme='^sk-ant-[A-Za-z0-9_-]{20,}$' ;;
    luna | qwen-flash | codestral) fournisseur=OPENROUTER; forme='^sk-or-v1-[0-9a-f]{64}$' ;;
    *) echec "modele inconnu" 2 ;;
  esac
  case "${genre}" in
    faux)
      verifier_taille "${jeu}" "${modele}"
      verifier_forme "${forme_demandee}" "${modele}"
      if [[ "${modele}" == haiku ]]; then cle="sk-""ant-factice-$( openssl rand -hex 24 )"; else cle="sk-""or-v1-$( openssl rand -hex 32 )"; fi
      ( sous nobody "${NODE}" "${OUTILS}/kua/completion/fausse-ia.mjs" "${PORT_FAUX}" "${jeu}" "${forme_demandee}" ) > "${PRIVE}/faux.log" 2>&1 < /dev/null &
      attendre_que 15 grep -q 'fausse IA prete' "${PRIVE}/faux.log" || echec "la fausse IA n'a pas demarre" 3
      reglages+=( "KUA_AMONT_${fournisseur}=http://127.0.0.1:${PORT_FAUX}" )
      ;;
    vrai)
      cle="$( cat )"
      reglages+=( KUA_VRAI_MODELE=oui )
      ;;
    *) echec "faux ou vrai" 2 ;;
  esac
  [[ "${cle}" =~ ${forme} ]] || echec "secret ${fournisseur}_API_KEY absent, ou pas de la forme attendue"
  # Le seul secret du coureur et du moteur : il ne vaut que pour ce lancement, sur cette machine, et sous le plafond.
  jeton="$( openssl rand -hex 32 )"
  empreinte="$( printf '%s' "${jeton}" | sha256sum | cut -d ' ' -f 1 )"
  reglages+=(
    "KUA_BANC_MODELE=${modele}" "KUA_PASSERELLE_PORT=${PORT}"
    "KUA_PASSERELLE_JETONS=[{\"empreinte\":\"${empreinte}\",\"compte\":\"mesure\"}]"
    "KUA_PLAFOND_JOUR_DOLLARS=${PLAFOND}" "KUA_PLAFOND_COMPTE_DOLLARS=${PLAFOND}" "KUA_BANC_PLANCHER_DOLLARS=${PLANCHER}"
  )
  printf '%s' "${cle}" \
    | ( sous "${COMPTE}" "${reglages[@]}" "${NODE}" --disable-sigusr1 "${OUTILS}/kua/vrai-modele/passerelle.mjs" "${ECHANGES}" ) \
      > "${JOURNAL}" 2> "${PRIVE}/passerelle.log" &
  unset cle
  attendre_que 30 grep -q '^passerelle sur ' "${JOURNAL}" || echec "la passerelle n'a pas demarre : $( tail -n 1 "${PRIVE}/passerelle.log" )"
  install -m 600 -o "${COUREUR}" /dev/null "${PUBLIC}/acces"
  printf '%s' "${jeton}" > "${PUBLIC}/acces"
  printf '%s' "${modele}" > "${PRIVE}/modele"
  printf '%s' "${genre}" > "${PRIVE}/genre"
  echo "passerelle prete (${genre}, ${modele}), plafond ${PLAFOND} \$, reserve ${PLANCHER} \$ sur une cle d'OpenRouter"
}

controler() {
  local pid
  pid="$( numero )"
  controle controle "${pid}"
  : > "${PRIVE}/controle-bon"
}

demander() {
  local run="${1:-}" commit="${2:-}" jeu="${3:-}" forme_demandee="${4:-}" modele genre code=0
  [[ "${run}" =~ ^[1-9][0-9]{0,15}$ && "${commit}" =~ ^[0-9a-f]{40}$ ]] || echec "run ou commit mal forme" 2
  [[ -e "${PRIVE}/controle-bon" ]] || echec "la cle n'est pas prouvee hors de portee : aucune demande ne part"
  modele="$( cat "${PRIVE}/modele" )"
  genre="$( cat "${PRIVE}/genre" )"
  verifier_taille "${jeu}" "${modele}"
  verifier_forme "${forme_demandee}" "${modele}"
  ( sous "${COUREUR}" "HOME=${ATELIER}" "KUA_MESURE_ADRESSE=http://127.0.0.1:${PORT}" "KUA_MESURE_ACCES=${PUBLIC}/acces" "KUA_MESURE_JOURNAL=${JOURNAL}" \
      "KUA_MESURE_MOTEUR=${OUTILS}/moteur/kua" "KUA_MESURE_MODELES=${OUTILS}/modeles.mjs" \
      "${NODE}" "${OUTILS}/kua/completion/demander.mjs" "${modele}" "${run}" "${commit}" "${ATELIER}/reponses.json" "${jeu}" "${genre}" "${forme_demandee}" ) || code=$?
  pkill -KILL -u "${COUREUR}" || true
  exit "${code}"
}

publier() {
  local recu="${ATELIER}/reponses.json" depot="${PUBLIC}/depot"
  # Le verdict d'une demande d'avant ne dit rien de celle-ci.
  rm -rf "${depot}" "${ECHANGES}/verdict.json"
  [[ -f "${recu}" && ! -L "${recu}" && "$( stat -c %s "${recu}" )" -le "${TAILLE_MAX}" ]] || echec "reponses absentes ou demesurees" 3
  mkdir -m 700 "${depot}"
  cp -P "${recu}" "${depot}/reponses.json"
  chown -R "${COMPTE}" "${depot}"
  # Écrit à côté puis renommé : la passerelle ne le lit jamais à moitié.
  printf '%s' "${depot}" > "${ECHANGES}/controler.tmp"
  chown "${COMPTE}" "${ECHANGES}/controler.tmp"
  mv "${ECHANGES}/controler.tmp" "${ECHANGES}/controler"
  if ! attendre_que 60 test -s "${ECHANGES}/verdict.json" || ! grep -q '"statut":"absente"' "${ECHANGES}/verdict.json"; then
    rm -rf "${depot}"
    ! grep -qs '"statut":"trouvee"' "${ECHANGES}/verdict.json" || echec "cle trouvee dans ce qui allait sortir : rien n'est depose" 6
    echec "cle pas cherchee, passerelle arretee : rien n'est depose" 3
  fi
  chown -R root:root "${depot}"
  chmod 755 "${depot}"
  chmod 644 "${depot}/reponses.json"
  echo "cle absente des reponses, pretes a etre deposees"
}

GESTE="${1:-}"
[[ $# -eq 0 ]] || shift
case "${GESTE}" in
  preparer | temoin | passerelle | controler | demander | publier) "${GESTE}" "$@" ;;
  *) echo "Usage : sudo machine.sh preparer | temoin | passerelle | controler | demander | publier"; exit 2 ;;
esac
