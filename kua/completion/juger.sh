#!/bin/bash
# kua_change: fichier propre à Kua (mesure de la complétion). Le code complété par une IA se joue ici, sur un Linux jetable de GitHub sans
# aucun secret : sous un utilisateur à part, sans sudo, sans réseau, et dans sa propre liste de programmes, tous tués à la fin.
# Usage, une fois par machine : sudo juger.sh <dépôt> <node> <bun> <go> <dossier>
#   <dossier>/<nom>/reponses.json, déposé par le coureur ; verdicts.json est écrit à côté, pour chacun.
# Sortie : 0 jugé, 1 la séparation ne tient pas, 2 demande mal formée, 3 pas pu vérifier.
set -euo pipefail
export PATH=/usr/sbin:/usr/bin:/sbin:/bin
umask 022
OUTILS=/opt/kua-juge
MAISON=/var/lib/kua-juge
COMPTE=kua-juge
TAILLE_MAX=2000000

echec() { echo "::error::$1" >&2; exit "${2:-1}"; }
[[ "$( id -u )" == 0 && "$( uname )" == Linux && "${SUDO_USER:-}" == runner && -d /home/runner ]] \
  || echec "ce script change la machine : il ne se lance que par sudo, sur un Linux de GitHub" 2
[[ $# -eq 5 && -d "$5" ]] || echec "Usage : juger.sh <depot> <node> <bun> <go> <dossier>" 2
DEPOT="$1"
DOSSIER="$5"
GO="$( dirname "$( realpath "$4" )" )"

useradd --system --user-group --no-create-home --home-dir "${MAISON}" --shell /usr/sbin/nologin "${COMPTE}"
mkdir -p "${OUTILS}/bin" "${OUTILS}/kua"
cp -L "$2" "${OUTILS}/bin/node"
cp -L "$3" "${OUTILS}/bin/bun"
cp -R "${DEPOT}/kua/completion" "${OUTILS}/kua/completion"
chmod -R go-w,a+rX "${OUTILS}"
install -d -m 700 -o "${COMPTE}" -g "${COMPTE}" "${MAISON}"

a_part() { # commande...
  ( cd / && exec unshare --net --pid --fork --kill-child --mount-proc \
      setpriv --reuid "${COMPTE}" --regid "${COMPTE}" --clear-groups --no-new-privs \
      env -i "PATH=${OUTILS}/bin:${GO}:/usr/bin:/bin" "HOME=${MAISON}" "TMPDIR=${MAISON}" GITHUB_ACTIONS=true "$@" )
}
JOINDRE='exec 3<> /dev/tcp/1.1.1.1/443'

# Des faits, avant la moindre ligne d'une IA. Internet répond à root : sans cela, un refus ne dirait rien.
timeout 10 bash -c "${JOINDRE}" 2> /dev/null || echec "internet ne repond pas : la coupure ne peut pas etre verifiee" 3
[[ "$( a_part id -un )" == "${COMPTE}" && "$( a_part id -nG )" == "${COMPTE}" ]] || echec "l'utilisateur a part ne se lance pas, ou a d'autres groupes" 3
if a_part timeout 10 bash -c "${JOINDRE}" 2> /dev/null; then echec "le code juge joindrait internet"; fi
if a_part sudo -n true 2> /dev/null; then echec "le code juge aurait les droits d'administration"; fi
echo "a part : connexion refusee, sudo refuse"
# Ce qu'un code laisserait tourner derrière lui est tué avant le trou suivant.
a_part node --input-type=module -e "
  import { spawn } from 'node:child_process'
  import { tuerLesRestes } from '${OUTILS}/kua/completion/juger.mjs'
  const reste = spawn('sleep', ['600'], { detached: true, stdio: 'ignore' })
  const limite = setTimeout(() => process.exit(1), 10_000)
  reste.on('spawn', tuerLesRestes)
  reste.on('exit', (_, signal) => { clearTimeout(limite); process.exitCode = signal === 'SIGKILL' ? 0 : 1 })
" || echec "un programme laisse derriere lui survit au trou"
for OUTIL in "bun --version" "python3 --version" "go version"; do
  # shellcheck disable=SC2086
  a_part ${OUTIL} || echec "outil absent pour le juge : ${OUTIL}" 3
done

VERDICTS="${MAISON}/verdicts.json"
for RECU in "${DOSSIER}"/*/reponses.json; do
  [[ -f "${RECU}" && ! -L "${RECU}" && "$( stat -c %s "${RECU}" )" -le "${TAILLE_MAX}" ]] || echec "reponses absentes ou demesurees" 3
  echo "::group::Verdicts $( basename "$( dirname "${RECU}" )" )"
  install -m 644 "${RECU}" "${OUTILS}/reponses.json"
  rm -f "${VERDICTS}"
  a_part node "${OUTILS}/kua/completion/juger.mjs" "${OUTILS}/reponses.json" "${VERDICTS}" || echec "le juge n'a pas pu travailler" 3
  echo "::endgroup::"
  [[ -f "${VERDICTS}" && ! -L "${VERDICTS}" && "$( stat -c %s "${VERDICTS}" )" -le "${TAILLE_MAX}" ]] || echec "verdicts absents" 3
  install -m 644 -o runner "${VERDICTS}" "$( dirname "${RECU}" )/verdicts.json"
done
