#!/bin/bash
# La séance : prouve que la clé est hors de portée de Kua, joue les tâches, juge, puis cherche la clé dans les résultats.
# Usage : sudo seance.sh <modèle de choix.json, ou faux> <Kua.app> <tâches, séparées par des virgules>
# À lancer depuis la copie posée par installer.sh : celle du dépôt pourrait être changée par l'agent pendant la séance.
# L'utilisateur de Kua est celui de la session, seul à pouvoir ouvrir une fenêtre. Avant que Kua s'ouvre, il perd ses droits
# d'administration, celui de lire la mémoire d'un autre programme, et celui de changer ce dont le job se sert encore ; il ne
# les retrouve pas.
# Sortie : 0 toutes les tâches réussies, 1 une tâche ratée ou un défaut, 3 pas pu vérifier.
set -euo pipefail
MODELE="${1:?modele manquant}"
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
garder_releve() { cp -RP "$1/controle-$2.txt" "${RESULTATS}/" 2> /dev/null || true; }
controler() { # nom, code attendu
  local code=0
  # /usr/local/bin est peut-être à l'agent : le contrôle ne prend ses outils que chez le système.
  comme_kua env PATH=/usr/bin:/bin:/usr/sbin:/sbin "${CONTROLE}" "$1" || code=$?
  garder_releve "${TRAVAIL}" "$1"
  [[ "${code}" == "$2" ]]
}
exiger_vu() { # relevé, textes...
  local releve="${RESULTATS}/controle-$1.txt" attendu; shift
  for attendu in "$@"; do grep -q "^ACCESSIBLE : .*${attendu}" "${releve}" || echec "sans la separation, le controle ne voit pas : ${attendu}" 3; done
}

sudo -u "${UTILISATEUR}" mkdir -p "${SORTIE}"

echo "::group::Ce que le contrôle regarde"
# -a : sans lui, pgrep tait ses propres ancêtres, et le programme de GitHub en est un.
PASSERELLES="$( pgrep -a -f 'vrai-modele/passerelle.mjs' )" || echec "la passerelle est introuvable" 3
OUVRIERS="$( pgrep -a -f 'Runner.Worker' )" || echec "le programme de GitHub est introuvable" 3
# Ceux qui l'ont lancé lui ont transmis les secrets du job : ils comptent comme lui.
LANCEURS=""
PERE="$( head -n 1 <<< "${OUVRIERS}" )"
while PERE="$( ps -o ppid= -p "${PERE}" | tr -d ' ' )" && [[ "${PERE:-1}" -gt 1 ]]; do LANCEURS+="${PERE} "; done
for PID in ${OUVRIERS} ${LANCEURS}; do ps -o pid=,user=,comm= -p "${PID}"; done
# Ce dont le job se sert encore après Kua : le programme de GitHub, les actions téléchargées, et nos scripts.
LIEUX=( /Users/runner/actions-runner /Users/runner/work )
SAUF=( /Users/runner/work/_temp )
RACINES=( /Users /private/tmp /private/var/tmp "${PRIVE}" /private/var/folders )
# Un lanceur rangé ailleurs compte aussi, ses journaux compris ; ceux du système sont déjà hors d'atteinte.
for PID in ${OUVRIERS} ${LANCEURS}; do
  LIEU="$( dirname "$( ps -o comm= -p "${PID}" )" )"
  case "${LIEU}/" in /Users/runner/actions-runner/* | /bin/ | /sbin/ | /usr/bin/ | /usr/sbin/ | /usr/libexec/) ;; /*) LIEUX+=( "${LIEU}" ); RACINES+=( "${LIEU}" ); ls -la "${LIEU}" ;; *) echec "emplacement d'un lanceur inconnu" 3 ;; esac
done
while IFS= read -r DOSSIER; do SAUF+=( "${DOSSIER}" ); done < <( find /Users/runner/actions-runner -maxdepth 3 -type d -name _diag )
{
  for DOSSIER in "${RACINES[@]}"; do echo "racine ${DOSSIER}"; done
  for DOSSIER in /private/tmp /private/var/folders; do echo "prises ${DOSSIER}"; done
  for PID in ${PASSERELLES}; do echo "programme passerelle ${PID}"; done
  for PID in ${OUVRIERS}; do echo "programme Runner.Worker ${PID}"; done
  for PID in ${LANCEURS}; do echo "programme lanceur ${PID}"; done
  for DOSSIER in "${LIEUX[@]}" "${PUBLIC}/kua"; do echo "lieu ${DOSSIER}"; done
  for DOSSIER in "${SAUF[@]}"; do echo "sauf ${DOSSIER}"; done
} > "${CONTROLE%/*}/cibles.txt"
chmod 644 "${CONTROLE%/*}/cibles.txt"
cat "${CONTROLE%/*}/cibles.txt"
echo "::endgroup::"

echo "::group::Témoin : sans séparation, le contrôle doit trouver"
# Une forme de clé par voie : l'une dans un fichier, l'autre dans l'environnement d'un programme.
FAUSSE="sk-""ant-temoin-$( openssl rand -hex 16 )"
printf '%s\n' "sk-""or-v1-$( openssl rand -hex 32 )" > "${TRAVAIL}/temoin.txt"
comme_kua env "CLE_TEMOIN=${FAUSSE}" /bin/sleep 600 &
TEMOIN=$!
attendre_que 10 pgrep -u "${UTILISATEUR}" -f '^/bin/sleep 600' > /dev/null || echec "le temoin n'a pas demarre" 3
controler temoin 1 || echec "le controle n'a rien trouve sans la separation : il ne prouverait rien" 3
exiger_vu temoin "droits d'administration" "environnement d'un programme" "fichier(s) lisible" "memoire de Runner.Worker" "prise de diagnostic" \
  "ecriture dans /Users/runner/actions-runner" "ecriture dans /Users/runner/work"
# La mémoire de la passerelle n'a jamais été ouverte à l'utilisateur de Kua. Ce qui prouve que l'outil saurait la lire : le même
# contrôle, joué par l'utilisateur de la passerelle.
( cd "${ECHANGES}" && sudo -u "${COMPTE_PASSERELLE}" "${CONTROLE}" temoin-passerelle ) || true
garder_releve "${ECHANGES}" temoin-passerelle
exiger_vu temoin-passerelle "memoire de passerelle"
pkill -u "${UTILISATEUR}" -f '^/bin/sleep 600' || true
wait "${TEMOIN}" 2> /dev/null || true
rm -f "${TRAVAIL}/temoin.txt"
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
# Ce dont le job se sert encore passe à root ; le programme de GitHub garde l'écriture là où il écrit lui-même.
EXCEPTES=( -path '' )
for DOSSIER in "${SAUF[@]}"; do EXCEPTES+=( -o -path "${DOSSIER}" ); done
for LIEU in "${LIEUX[@]}"; do
  find "${LIEU}" \( "${EXCEPTES[@]}" \) -prune -o ! -type l -exec chmod -N {} + -exec chmod go+rX,go-w {} +
  find "${LIEU}" \( "${EXCEPTES[@]}" \) -prune -o -exec chown -h root:wheel {} +
  # Son dossier parent reste à l'utilisateur : figé, le lieu ne peut être ni ôté ni renommé.
  chflags schg "${LIEU}"
done
controler separation 0 || echec "la cle n'est pas prouvee hors de portee : aucune tache jouee, aucun appel"
echo "::endgroup::"

echo "::group::Tâches"
[[ ",${TACHES}," == *,evolution,* ]] || rm -rf "${PUBLIC:?}/kua/vrai-modele/projets/evolution" "${PUBLIC:?}/kua/vrai-modele/projets/evolution-autre"
# Parti d'un autre projet, l'agent n'a pas à lire la référence, bien construite.
[[ ! -d "${PUBLIC}/kua/vrai-modele/projets/evolution-autre" ]] || rm -rf "${PUBLIC:?}/kua/vrai-modele/projets/evolution"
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
TMPDIR=/private/tmp "${NODE}" "${PRIVE}/kua/vrai-modele/juger.mjs" "${RESULTATS}" "${MODELE}" "${TACHES}" "$( id -u "${UTILISATEUR}" )" "$( id -g "${UTILISATEUR}" )" || CODE_JUGE=$?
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
# Il reste à root : ce qui est déposé est ce qui a été contrôlé.
mv "${RESULTATS}" "${DEPOT}"
echo
echo "::endgroup::"

[[ "${CODE_FIN}" == 0 ]] || echec "apres la seance, la cle n'est plus prouvee hors de portee"
exit "${CODE_JUGE}"
