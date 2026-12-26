#!/bin/bash
# La séance : prouve que la clé est hors de portée de Kua, joue les tâches, juge, puis cherche la clé dans les résultats.
# Usage : sudo seance.sh <faux|reel> <Kua.app> <tâches, séparées par des virgules>
# À lancer depuis la copie posée par installer.sh : celle du dépôt pourrait être changée par l'agent pendant la séance.
# L'utilisateur de Kua est celui de la session, seul à pouvoir ouvrir une fenêtre. Avant que Kua s'ouvre, il perd ses droits
# d'administration et celui de lire la mémoire d'un autre programme ; il ne les retrouve pas.
# Sortie : 0 toutes les tâches réussies, 1 une tâche ratée ou un défaut, 3 pas pu vérifier.
set -euo pipefail
MODE="${1:?faux ou reel}"
APP="${2:?application manquante}"
TACHES="${3:?taches manquantes}"
# shellcheck source=kua/vrai-modele/commun.sh
source "$( dirname "${BASH_SOURCE[0]}" )/commun.sh"
exiger_mac_de_github
[[ "$( cd "$( dirname "${BASH_SOURCE[0]}" )" && pwd )" == "${PUBLIC}/kua/vrai-modele" ]] || echec "seance.sh se lance depuis ${PUBLIC}" 2

UTILISATEUR="${SUDO_USER}"
TMP_UTILISATEUR="$( sudo -u "${UTILISATEUR}" getconf DARWIN_USER_TEMP_DIR )"
TRAVAIL="${TMP_UTILISATEUR%/}/kua-seance"
SORTIE="${TRAVAIL}/sortie"
CONTROLE="${PUBLIC}/kua/vrai-modele/chercher-cle.sh"

# Avec les droits de Kua et de l'agent, sans rien de l'environnement du job.
comme_kua() {
  ( cd "${TRAVAIL}" && sudo -u "${UTILISATEUR}" -H env -i HOME="/Users/${UTILISATEUR}" USER="${UTILISATEUR}" LOGNAME="${UTILISATEUR}" SHELL=/bin/bash \
    LANG=fr_FR.UTF-8 TMPDIR="${TMP_UTILISATEUR}" PATH="${PUBLIC}/node/bin:/usr/local/bin:/usr/bin:/bin:/usr/sbin:/sbin" "$@" )
}
controler() { # nom, code attendu
  local code=0
  comme_kua "${CONTROLE}" "$1" || code=$?
  cp -RP "${TRAVAIL}/controle-$1.txt" "${RESULTATS}/" 2> /dev/null || true
  [[ "${code}" == "$2" ]]
}

sudo -u "${UTILISATEUR}" mkdir -p "${SORTIE}"
# -a : sans lui, pgrep tait ses propres ancêtres, et le programme de GitHub en est un.
{ pgrep -a -f 'vrai-modele/passerelle.mjs' | sed 's/^/passerelle /'; pgrep -a -f 'Runner.Worker' | sed 's/^/Runner.Worker /'; } > "${CONTROLE%/*}/cibles.txt" \
  || echec "un programme a proteger est introuvable" 3
chmod 644 "${CONTROLE%/*}/cibles.txt"

echo "::group::Témoin : sans séparation, le contrôle doit trouver"
comme_kua env "CLE_TEMOIN=sk-""ant-temoin-$( openssl rand -hex 16 )" /bin/sleep 600 &
TEMOIN=$!
attendre_que 10 pgrep -u "${UTILISATEUR}" -f '^/bin/sleep 600' > /dev/null || echec "le temoin n'a pas demarre" 3
controler temoin 1 || echec "le controle n'a rien trouve sans la separation : il ne prouverait rien" 3
for ATTENDU in "droits d'administration" "environnement d'un programme" "memoire de Runner.Worker" "prise de diagnostic"; do
  grep -q "^ACCESSIBLE : .*${ATTENDU}" "${RESULTATS}/controle-temoin.txt" || echec "le controle ne voit pas : ${ATTENDU}" 3
done
pkill -u "${UTILISATEUR}" -f '^/bin/sleep 600' || true
wait "${TEMOIN}" 2> /dev/null || true
echo "::endgroup::"

echo "::group::Séparation"
mkdir -p "${PRIVE}/sudoers"
find /etc/sudoers.d -type f -exec mv {} "${PRIVE}/sudoers/" \;
for MEMBRE in $( dscl . -read /Groups/admin GroupMembership | cut -d: -f2 ); do
  [[ "${MEMBRE}" == root ]] || dseditgroup -o edit -d "${MEMBRE}" -t user admin || true
done
if dseditgroup -o checkmember -m "${UTILISATEUR}" admin > /dev/null; then echec "l'utilisateur de Kua est encore administrateur"; fi
# Aucun programme sans droits d'administration ne lit plus la mémoire d'un autre, même du même utilisateur.
sysctl kern.tfp.policy=0
[[ "$( sysctl -n kern.tfp.policy )" == 0 ]] || echec "la lecture de la memoire n'est pas fermee"
find /private/var/folders /private/tmp \( -name 'dotnet-diagnostic-*' -o -name 'clr-debug-pipe-*' \) -exec rm -f {} + 2> /dev/null || true
controler separation 0 || echec "la cle n'est pas prouvee hors de portee : aucune tache jouee, aucun appel"
echo "::endgroup::"

echo "::group::Tâches"
CODE_JEU=0
comme_kua "${NODE}" "${PUBLIC}/kua/vrai-modele/jouer.mjs" "${APP}" "${SORTIE}" "${TACHES}" < "${PRIVE}/acces.json" 2>&1 | tee "${RESULTATS}/banc.txt" || CODE_JEU=$?
echo "banc : sortie ${CODE_JEU}"
pkill -u "${UTILISATEUR}" -f "${APP}" || true
CODE_FIN=0
controler apres 0 || CODE_FIN=1
echo "::endgroup::"

# Aucun lien n'est suivi : l'agent a pu en laisser un dans le projet. Le juge les compte, puis ils sont retirés.
cp -RP "${SORTIE}" "${RESULTATS}/taches"
cp "${JOURNAL}" "${RESULTATS}/passerelle.jsonl"
CODE_JUGE=0
TMPDIR=/private/tmp "${NODE}" "${PRIVE}/kua/vrai-modele/juger.mjs" "${RESULTATS}" "${MODE}" "${TACHES}" "$( id -u "${UTILISATEUR}" )" "$( id -g "${UTILISATEUR}" )" || CODE_JUGE=$?
find "${RESULTATS}" -type l -delete
chmod -R a+rX "${RESULTATS}"

echo "::group::Garde-fou de fuite"
printf '%s' "${RESULTATS}" > "${ECHANGES}/controler.tmp"
chown "${COMPTE_PASSERELLE}" "${ECHANGES}/controler.tmp"
mv "${ECHANGES}/controler.tmp" "${ECHANGES}/controler"
if ! attendre_que 180 test -s "${ECHANGES}/verdict.json" || ! grep -q '"statut":"absente"' "${ECHANGES}/verdict.json"; then
  cat "${ECHANGES}/verdict.json" 2> /dev/null || true
  rm -rf "${RESULTATS}"
  echec "cle trouvee dans les resultats, ou controle impossible : resultats detruits, rien n'est depose"
fi
cat "${ECHANGES}/verdict.json"
mv "${RESULTATS}" "${DEPOT}"
chown -R "${UTILISATEUR}" "${DEPOT}"
echo
echo "::endgroup::"

[[ "${CODE_FIN}" == 0 ]] || echec "apres la seance, la cle n'est plus prouvee hors de portee"
exit "${CODE_JUGE}"
