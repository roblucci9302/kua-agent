# Chemins et gestes partagés par installer.sh, demarrer-passerelle.sh et seance.sh, tous lancés par root sur un Mac de
# GitHub. Rien ici n'est modifiable par l'utilisateur de Kua une fois installé.
# shellcheck shell=bash disable=SC2034
# Root ne lance rien que l'utilisateur de Kua puisse remplacer : sudo garde ici le PATH de l'appelant.
export PATH=/usr/bin:/bin:/usr/sbin:/sbin
PUBLIC=/Users/Shared/kua              # ce que Kua et l'agent peuvent lire
PRIVE=/private/var/kua-prive          # à root seul : essais cachés, juge, faux fournisseur, accès
ECHANGES=/private/var/kua-echanges    # entre root et la passerelle
JOURNAL_DIR=/private/var/kua-journal  # le journal de la passerelle, sans secret, lu par le banc
RESULTATS=/private/var/kua-resultats  # pas encore contrôlés
DEPOT=/private/var/kua-depot          # contrôlés : le seul dossier déposé
JOURNAL="${JOURNAL_DIR}/passerelle.jsonl"
COMPTE_PASSERELLE=kua-passerelle
PORT=47811
PORT_FAUX=47812
PLAFOND=0.5
NODE="${PUBLIC}/node/bin/node"

echec() { echo "::error::$1"; exit "${2:-1}"; }

exiger_mac_de_github() {
  [[ "$( id -u )" == 0 && "$( uname )" == Darwin && "${SUDO_USER:-}" == runner && -d /Users/runner/actions-runner ]] \
    || echec "ces scripts changent la machine : ils ne se lancent que par sudo, sur un Mac de GitHub" 2
}

# Attendre un fait : la commande réussit, ou la limite passe.
attendre_que() { # secondes, commande...
  local limite=$(( SECONDS + $1 )); shift
  until "$@"; do
    [[ "${SECONDS}" -lt "${limite}" ]] || return 1
    sleep 0.2
  done
}
