#!/usr/bin/env bash
# Assemble Kua sous Linux : application sans agent (depot public, kua-macos.yml) + notre
# extension (kua-extension.yml), signature ad hoc par rcodesign, archive pour Mac.
# Appele par .github/workflows/kua-assembler.yml et, hors Actions, dans un codespace.
#
# Usage : kua/assembler.sh <archive de l'editeur> <archive de l'extension> <archive produite>
# Environnement : EDITEUR_RUN (run de kua-macos.yml) et, pour l'extension, exactement un de
# EXTENSION_RUN (run de kua-extension.yml) ou EXTENSION_COMMIT (empreinte git de 40 caracteres
# de la version construite par kua/construire-extension.sh, dans un codespace) ; tous notes
# dans assemblage.json. GITHUB_RUN_ID (Actions) ou CODESPACE_NAME (codespace) dit ou
# l'assemblage a tourne.
# Aucune verification de signature ici : elle se fait sur Mac (codesign --verify).

set -euo pipefail

RCODESIGN_VERSION="0.29.0"
declare -A RCODESIGN_SHA256=(
  [x86_64]="dbe85cedd8ee4217b64e9a0e4c2aef92ab8bcaaa41f20bde99781ff02e600002"
  [aarch64]="4af92c87ddf52f5f2d1258a3b4e56c7dcb8f1b2468df744976c5f139e031961f"
)
VSIX_NOM="kilo-vscode-darwin-x64.vsix"
EXTENSIONS_DOSSIER="Contents/Resources/app/extensions"

EDITEUR_ZIP="$( realpath "${1:?archive editeur attendue}" )"
EXTENSION_ZIP="$( realpath "${2:?archive extension attendue}" )"
SORTIE="${3:?archive produite attendue}"
SORTIE="$( realpath -m "${SORTIE}" )"
: "${EDITEUR_RUN:?EDITEUR_RUN attendu}"
EXTENSION_RUN="${EXTENSION_RUN:-}"
EXTENSION_COMMIT="${EXTENSION_COMMIT:-}"
if [[ -n "${EXTENSION_RUN}" && -n "${EXTENSION_COMMIT}" ]] || [[ -z "${EXTENSION_RUN}${EXTENSION_COMMIT}" ]]; then
  echo "Exactement un de EXTENSION_RUN ou EXTENSION_COMMIT attendu" >&2
  exit 1
fi
RUNS=(EDITEUR_RUN)
if [[ -n "${EXTENSION_RUN}" ]]; then
  RUNS+=(EXTENSION_RUN)
elif [[ ! "${EXTENSION_COMMIT}" =~ ^[0-9a-f]{40}$ ]]; then
  echo "EXTENSION_COMMIT n'est pas une empreinte git de 40 caracteres : ${EXTENSION_COMMIT}" >&2
  exit 1
fi
for NOM in "${RUNS[@]}"; do
  if [[ ! "${!NOM}" =~ ^[0-9]+$ ]]; then
    echo "${NOM} n'est pas un identifiant de run : ${!NOM}" >&2
    exit 1
  fi
done
if [[ -e "${SORTIE}" ]]; then
  echo "L'archive produite existe deja : ${SORTIE}" >&2
  exit 1
fi

ICI="$( cd "$( dirname "${BASH_SOURCE[0]}" )" && pwd )"
# shellcheck source=kua/identite_agent.sh
source "${ICI}/identite_agent.sh"
TRAVAIL="$( mktemp -d "${RUNNER_TEMP:-${TMPDIR:-/tmp}}/assemblage.XXXXXX" )"
trap 'rm -rf "${TRAVAIL}"' EXIT
APP="${TRAVAIL}/app/Kua.app"

# Editeur : __MACOSX (attributs etendus mis a part par ditto) n'a pas d'usage ici.
unzip -q "${EDITEUR_ZIP}" -x '__MACOSX/*' -d "${TRAVAIL}/app"
ATTENDUS="$( zipinfo "${EDITEUR_ZIP}" | grep -v ' __MACOSX/' | grep -c '^l' || true )"
TROUVES="$( find "${TRAVAIL}/app" -type l | wc -l )"
if [[ "${ATTENDUS}" -eq 0 || "${ATTENDUS}" -ne "${TROUVES}" ]]; then
  echo "Liens symboliques : ${ATTENDUS} dans l'archive, ${TROUVES} apres decompression" >&2
  exit 1
fi
echo "Liens symboliques gardes : ${TROUVES}"
test -d "${APP}"

# Extension : somme verifiee avant usage.
unzip -q "${EXTENSION_ZIP}" -d "${TRAVAIL}/extension"
( cd "${TRAVAIL}/extension" && sha256sum -c "${VSIX_NOM}.sha256" )
"${ICI}/integrer_agent.sh" "${APP}" "${TRAVAIL}/extension/${VSIX_NOM}"

# rcodesign, verifie par son empreinte publiee.
ARCH="$( uname -m )"
if [[ -z "${RCODESIGN_SHA256[${ARCH}]:-}" ]]; then
  echo "Architecture sans rcodesign epingle : ${ARCH}" >&2
  exit 1
fi
RC_NOM="apple-codesign-${RCODESIGN_VERSION}-${ARCH}-unknown-linux-musl"
curl -fsSL -o "${TRAVAIL}/${RC_NOM}.tar.gz" \
  "https://github.com/indygreg/apple-platform-rs/releases/download/apple-codesign%2F${RCODESIGN_VERSION}/${RC_NOM}.tar.gz"
echo "${RCODESIGN_SHA256[${ARCH}]}  ${TRAVAIL}/${RC_NOM}.tar.gz" | sha256sum -c -
mkdir "${TRAVAIL}/rcodesign"
tar -xzf "${TRAVAIL}/${RC_NOM}.tar.gz" -C "${TRAVAIL}/rcodesign"
RCODESIGN="$( find "${TRAVAIL}/rcodesign" -type f -name rcodesign -perm -u+x | head -n 1 )"
test -n "${RCODESIGN}"
"${RCODESIGN}" --version

# Les applications d'aide d'Electron n'ont pas CFBundleExecutable : codesign le deduit du nom
# du paquet, rcodesign non (il signerait leur programme comme un simple fichier et
# laisserait leurs ressources sans sceau). On ecrit la cle avec le nom que macOS deduit.
for AIDE in "${APP}/Contents/Frameworks/"*.app; do
  PROGRAMME="$( basename "${AIDE}" .app )"
  if [[ -f "${AIDE}/Contents/MacOS/${PROGRAMME}" ]]; then
    python3 -I - "${AIDE}/Contents/Info.plist" "${PROGRAMME}" <<'PY'
import plistlib, sys
chemin, programme = sys.argv[1], sys.argv[2]
with open(chemin, "rb") as f:
    infos = plistlib.load(f)
if "CFBundleExecutable" not in infos:
    infos["CFBundleExecutable"] = programme
    with open(chemin, "wb") as f:
        plistlib.dump(infos, f, fmt=plistlib.FMT_XML)
    print(f"CFBundleExecutable ajoute : {programme}")
PY
  fi
done

# Signature ad hoc. Comme codesign --deep : les sous-paquets sont signes, les binaires de
# Contents/Resources (agent compris) restent des ressources scellees, non modifiees.
"${RCODESIGN}" sign --exclude 'Contents/Resources/**' "${APP}"

# La signature n'a change ni l'agent ni la piece du dossier non approuve.
unzip -q "${TRAVAIL}/extension/${VSIX_NOM}" 'extension/*' -d "${TRAVAIL}/reference"
IDENTITE="$( lire_identite_agent "${TRAVAIL}/reference/extension/package.json" )"
diff -rq --no-dereference "${TRAVAIL}/reference/extension" "${APP}/${EXTENSIONS_DOSSIER}/${IDENTITE%% *}"
diff -rq --no-dereference "${TRAVAIL}/reference/extension/${CHEMIN_DOSSIER}" "${APP}/${EXTENSIONS_DOSSIER}/${ID_DOSSIER}"

# A cote de Kua.app : les runs assembles et le lieu de l'assemblage. L'observation le recopie
# et outils/domaines-couverts.sh --editeur du projet en lit editeur_run.
jq -n --argjson editeur "${EDITEUR_RUN}" --arg extension "${EXTENSION_RUN}" \
  --arg commit "${EXTENSION_COMMIT}" \
  --arg run "${GITHUB_RUN_ID:-}" --arg codespace "${CODESPACE_NAME:-}" \
  '{editeur_run: $editeur}
   + (if $extension != "" then {extension_run: ($extension | tonumber)} else {extension_commit: $commit} end)
   + (if $run != "" then {assembler_run: ($run | tonumber)} else {} end)
   + (if $codespace != "" then {codespace: $codespace} else {} end)' \
  > "${TRAVAIL}/app/assemblage.json"
cat "${TRAVAIL}/app/assemblage.json"

# -y : les liens symboliques restent des liens (sinon la signature casse).
mkdir -p "$( dirname "${SORTIE}" )"
( cd "${TRAVAIL}/app" && zip -q -r -y -X "${SORTIE}" Kua.app assemblage.json )
CONTENU="$( unzip -l "${SORTIE}" )"
grep -E ' assemblage\.json$' <<< "${CONTENU}"
grep -E ' Kua\.app/Contents/Info\.plist$' <<< "${CONTENU}"
sha256sum "${SORTIE}"
