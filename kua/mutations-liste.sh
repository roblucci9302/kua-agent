#!/usr/bin/env bash
# kua_change: provisoire (M4b-2), retire au commit suivant. Retire une protection de PUT /kua/modeles a la fois et dit
# quels essais de « kua liste au moteur » cassent : un refus que rien ne garde se verrait ici.
set -euo pipefail
cd "$(dirname "$0")/../packages/opencode"
ROUTE=src/kua/jeton-route.ts
LISTE=src/kua/liste.ts
MANQUES=0

muter() {
  local nom="$1" fichier="$2" regle="$3"
  perl -0pi -e "${regle}" "${fichier}"
  if git diff --quiet -- "${fichier}"; then
    echo "MUTATION ${nom} : la regle n'a rien change"
    MANQUES=1
    return
  fi
  bun test --timeout 60000 ./test/kua/liste.test.ts > "${RUNNER_TEMP}/mutation.txt" 2>&1 || true
  echo "MUTATION ${nom}"
  grep -aE '^\((pass|fail)\)' "${RUNNER_TEMP}/mutation.txt" | sed -E 's/ \[[0-9.]+m?s\]$//; s/^/   /'
  grep -aqE '^\(fail\)' "${RUNNER_TEMP}/mutation.txt" || MANQUES=1
  git checkout -q -- "${fichier}"
}

muter "sans l'autorisation" "${ROUTE}" 's/\n    \.middleware\(Authorization\),/,/'
muter "sans l'exigence d'un mot de passe" "${ROUTE}" \
  's/(handleRaw\("modeles".*?)\n[^\n]*ServerAuth\.required\(acces\)[^\n]*/$1/s'
muter "sans le refus de la session au travail" "${ROUTE}" 's/occupees\.size > 0 \|\| //'
muter "sans le refus de la liste pleine" "${LISTE}" 's/whitelist: z\.tuple\(\[\]\)/whitelist: z.array(z.unknown())/'
muter "sans la limite de taille" "${LISTE}" 's/\n[^\n]*Buffer\.byteLength[^\n]*//'
muter "sans le refus des references" "${LISTE}" 's/ && !REFERENCE\.test\(JSON\.stringify\(lue\.data\)\)//'
muter "sans la forme du corps" "${LISTE}" \
  's/const lue = liste\.safeParse\(lireJson\(texte\)\)/const lue = { success: true, data: lireJson(texte) as Liste }/'

exit "${MANQUES}"
