#!/usr/bin/env bash
# Essais du bac a sable sur un Mac de GitHub (M12a, M12b), appeles par kua-essais.yml.
# Echoue si un essai echoue, si un groupe compte moins d'essais PASSES que prevu, ou si l'un d'eux est saute.
# Usage : kua/essais-mac.sh <journal> [internet]
# « internet » : seulement les essais qui joignent de vrais sites, que l'autre lancement ne joue pas.
set -euo pipefail

JOURNAL="${1:?journal manquant}"
LOT="${2:-}"
[[ -z "${LOT}" || "${LOT}" == "internet" ]] || { echo "::error::Lot inconnu : ${LOT}"; exit 1; }
[[ "$(uname)" == "Darwin" ]] || { echo "::error::Ces essais ne prouvent rien ailleurs que sur Mac"; exit 1; }

FICHIERS=(
  ./test/kua/bac-reel.test.ts
  ./test/kua/registre-dossiers-reel.test.ts
  ./test/kua/bac-https-reel.test.ts
  ./test/kua/bac-sortie-reel.test.ts
  ./test/kua/sans-accord-reel.test.ts
  ./test/kua/sans-carte-reel.test.ts
  ./test/kua/arriere-plan-ferme-reel.test.ts
  ./test/kua/reseau-filtre-reel.test.ts
  ./test/kua/sites-demandes-reel.test.ts
  ./test/kua/outils-maison-reel.test.ts
  ./test/kua/projet-reel.test.ts
  ./test/kua/projet-commandes-reel.test.ts
  ./test/kua/verificateurs-reel.test.ts
  ./test/kua/erreurs-de-code-reel.test.ts
  ./test/kua/surveillance-reel.test.ts
  ./test/kua/premiere-demande.test.ts
  ./test/kilocode/sandbox/macos-confinement.test.ts
  ./test/kilocode/sandbox/session-tools.test.ts
)
# « <describe>=<nombre minimal d'essais passes> »
GROUPES=(
  "kua bac reel=49"
  "kua registre des dossiers reel=4"
  "kua bac reel : https=3"
  "kua bac reel : sortie=3"
  "kua sans accord reel=11"
  "kua sans carte reel=3"
  "kua arriere-plan ferme reel=3"
  "kua reseau filtre reel=5"
  "kua sites demandes reel=3"
  "kua outils de la maison reel=4"
  "kua projet reel=10"
  "kua lance par le projet=9"
  "kua verificateurs reel=12"
  "kua verificateurs vrais=4"
  "kua erreurs de code reel=3"
  "kua surveillance reel=5"
  "kua premiere demande=4"
  "real macOS sandbox confinement=8"
)
if [[ "${LOT}" == "internet" ]]; then
  FICHIERS=(./test/kua/reseau-filtre-internet.test.ts ./test/kua/sites-demandes-internet.test.ts)
  GROUPES=("kua reseau filtre internet=3" "kua sites demandes internet=2")
fi

cd "$(dirname "$0")/../packages/opencode"
CODE=0
# L'autorite que bac-https-reel.test.ts fait juger par le Mac ; absente, seuls ses essais echouent, en le disant.
POSEE="${RUNNER_TEMP:?}/autorite-essai"
if [[ "${LOT}" != "internet" ]]; then
  if ../../kua/autorite-mac.sh "${POSEE}"; then export KUA_ESSAI_AUTORITE="${POSEE}"; else CODE=1; fi
fi
: > "${JOURNAL}"
# Un processus par fichier, comme kua-essais.yml. Un fichier fige est arrete et nomme : sans cela, le Mac entier attend la
# limite du travail, et GitHub ne garde aucun journal (52298464831, le 28/12/2026).
PLAFOND_FICHIER=900
for FICHIER in "${FICHIERS[@]}"; do
  DEBUT="${SECONDS}"
  SORTIE=0
  perl -e 'alarm shift; exec @ARGV' "${PLAFOND_FICHIER}" bun test --timeout 60000 "${FICHIER}" >> "${JOURNAL}" 2>&1 || SORTIE=$?
  echo "${FICHIER} : $(( SECONDS - DEBUT )) s, sortie ${SORTIE}"
  if (( SORTIE == 142 )); then
    echo "::error::${FICHIER} s'est fige : arrete apres ${PLAFOND_FICHIER} s"
    tail -40 "${JOURNAL}"
  fi
  if (( SORTIE != 0 )); then CODE=1; fi
done
cat "${JOURNAL}"

for LIGNE in "${GROUPES[@]}"; do
  GROUPE="${LIGNE%=*}"
  ATTENDUS="${LIGNE##*=}"
  PASSES="$( grep -acF -- "(pass) ${GROUPE} > " "${JOURNAL}" || true )"
  SAUTES="$( grep -acF -- "(skip) ${GROUPE} > " "${JOURNAL}" || true )"
  echo "Essais « ${GROUPE} » passes : ${PASSES} (au moins ${ATTENDUS}), sautes : ${SAUTES}"
  if (( PASSES < ATTENDUS || SAUTES > 0 )); then
    echo "::error::Les essais « ${GROUPE} » n'ont pas tous tourne et passe"
    CODE=1
  fi
done
exit "${CODE}"
