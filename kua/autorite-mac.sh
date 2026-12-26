#!/usr/bin/env bash
# Une autorite de certificats inventee, que le Mac de GitHub reconnait le temps des essais : le bac se juge sans joindre
# aucun site. Elle change la confiance de toute la machine : jamais ailleurs que sur une machine jetable de GitHub.
# Usage : kua/autorite-mac.sh poser|retirer <dossier>
# « poser » y range un certificat bon et trois mauvais : <nom>.crt et <nom>.key, pour bon, autre-nom, perime, inconnu.
set -euo pipefail

GESTE="${1:?geste manquant}"
DOSSIER="${2:?dossier manquant}"
[[ "$(uname)" == "Darwin" && "${GITHUB_ACTIONS:-}" == "true" ]] \
  || { echo "::error::Cette autorite ne se pose que sur un Mac jetable de GitHub"; exit 1; }

readonly OPENSSL=/usr/bin/openssl
readonly TROUSSEAU=/Library/Keychains/System.keychain
readonly DROIT=com.apple.trust-settings.admin

autorite() { # <nom> <sujet>
  "${OPENSSL}" req -x509 -newkey rsa:2048 -nodes -sha256 -days 2 -subj "/CN=$2" -config openssl.cnf -extensions autorite \
    -keyout "$1.key" -out "$1.crt"
}

certificat() { # <nom> <nom du serveur> <autorite> <debut> <fin>
  "${OPENSSL}" req -new -newkey rsa:2048 -nodes -sha256 -subj "/CN=$2" -config openssl.cnf -keyout "$1.key" -out "$1.csr"
  NOM_DU_SERVEUR="$2" "${OPENSSL}" ca -batch -notext -config openssl.cnf -extensions serveur -cert "$3.crt" -keyfile "$3.key" \
    -startdate "$4" -enddate "$5" -in "$1.csr" -out "$1.crt"
}

poser() {
  mkdir -p "${DOSSIER}"
  cd "${DOSSIER}"
  : > index.txt
  echo 1000 > serial
  # `openssl ca` : la seule commande du Mac qui date un certificat dans le passe.
  cat > openssl.cnf <<'FIN'
[req]
distinguished_name = sujet
prompt = no
[sujet]
CN = essai
[ca]
default_ca = essai
[essai]
new_certs_dir = .
database = index.txt
serial = serial
default_md = sha256
policy = libre
unique_subject = no
[libre]
commonName = supplied
[autorite]
basicConstraints = critical,CA:TRUE
keyUsage = critical,keyCertSign,cRLSign
subjectKeyIdentifier = hash
[serveur]
basicConstraints = critical,CA:FALSE
keyUsage = critical,digitalSignature,keyEncipherment
extendedKeyUsage = serverAuth
subjectAltName = DNS:${ENV::NOM_DU_SERVEUR}
FIN
  export NOM_DU_SERVEUR=localhost
  local hier demain
  hier="$(date -u -v-1d +%Y%m%d%H%M%SZ)"
  demain="$(date -u -v+1d +%Y%m%d%H%M%SZ)"
  autorite reconnue "Kua essai reconnue"
  autorite ignoree "Kua essai ignoree"
  certificat bon localhost reconnue "${hier}" "${demain}"
  certificat autre-nom autre.invalid reconnue "${hier}" "${demain}"
  certificat perime localhost reconnue 20240101000000Z 20240201000000Z
  certificat inconnu localhost ignoree "${hier}" "${demain}"
  # Plus personne ne signe avec elles.
  rm reconnue.key ignoree.key
  # Sans personne devant l'ecran, macOS refuse ce changement a un administrateur ; le droit d'origine est rendu ensuite.
  security authorizationdb read "${DROIT}" > droit.plist
  sudo security authorizationdb write "${DROIT}" allow
  sudo security add-trusted-cert -d -r trustRoot -k "${TROUSSEAU}" reconnue.crt
}

retirer() {
  cd "${DOSSIER}"
  if [[ -f reconnue.crt ]]; then
    sudo security remove-trusted-cert -d reconnue.crt || true
    sudo security delete-certificate -c "Kua essai reconnue" "${TROUSSEAU}" || true
  fi
  if [[ -f droit.plist ]]; then sudo security authorizationdb write "${DROIT}" < droit.plist; fi
}

case "${GESTE}" in
  poser) poser ;;
  retirer) retirer ;;
  *) echo "::error::Geste inconnu : ${GESTE}"; exit 1 ;;
esac
