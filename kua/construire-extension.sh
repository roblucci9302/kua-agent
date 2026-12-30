#!/usr/bin/env bash
# Construit le moteur (toutes les cibles) puis l'extension darwin-x64 de l'agent, comme les jobs
# build-cli et build-vscode du publish.yml de Kilo v7.8.40, sans rien publier ni signer.
# Appele par .github/workflows/kua-extension.yml et, hors Actions, dans un codespace
# (outils/construire-kua.sh du projet).
#
# Usage : kua/construire-extension.sh <dossier livrable>
# Depose dans <dossier livrable> : kilo-vscode-darwin-x64.vsix (rg ajoute) et sa somme
# kilo-vscode-darwin-x64.vsix.sha256, faite apres l'ajout de rg.
#
# Attendu deja installe (dans Actions : l'action locale setup-bun ; dans un codespace : a la main) :
# - Linux x86_64 avec curl, jq, unzip, zip, file, sha256sum, tar (xz) ;
# - Bun a la version de `packageManager` du package.json racine, dans le PATH
#   (`node script/kilocode/bun.ts --install`, comme setup-bun) ;
# - Node 24 dans le PATH ;
# - les dependances du depot (`bun install --frozen-lockfile` a la racine).
# Installe lui-meme, versions et empreintes epinglees : Zig 0.14.0, Syft 1.52.0 (version et
# empreinte linux_amd64 de .github/actions/setup-sbom), @vscode/vsce 4.1.1, ripgrep 15.1.0.

set -euo pipefail

KILO_VERSION_KUA="7.8.40-kua.4"
ZIG_VERSION="0.14.0"
ZIG_SHA256="473ec26806133cf4d1918caf1a410f8403a13d979726a9045b421b685031a982"
SYFT_VERSION="1.52.0"
SYFT_SHA256="caeedb81fb0491615f1ebd1761e4145d41ee86dd2cc7bf80669f9f5ad9d6133d"
VSCE_VERSION="4.1.1"
RG_VERSION="15.1.0"
# sha256 de ripgrep-15.1.0-x86_64-apple-darwin.tar.gz, egal au .sha256 publie avec la version.
RG_SHA256="64811cb24e77cac3057d6c40b63ac9becf9082eedd54ca411b475b755d334882"
# sha256 de ripgrep-15.1.0-x86_64-unknown-linux-musl.tar.gz, egal au .sha256 publie avec la version.
RG_LINUX_SHA256="1c9297be4a084eea7ecaedf93eb03d058d6faae29bbc57ecdaf5063921491599"
VSIX_NOM="kilo-vscode-darwin-x64.vsix"
MOTEUR_LINUX_NOM="kua-moteur-linux-x64.tar.gz"

LIVRABLE="${1:?dossier livrable attendu}"
LIVRABLE="$( realpath -m "${LIVRABLE}" )"

# Hors Actions : message d'erreur simple au lieu de l'annotation ::error::.
erreur() {
  if [[ -n "${GITHUB_ACTIONS:-}" ]]; then
    echo "::error::$*"
  else
    echo "Erreur : $*" >&2
  fi
  exit 1
}

if [[ "$( uname -sm )" != "Linux x86_64" ]]; then
  erreur "Linux x86_64 attendu (Zig et Syft epingles pour cette cible), lu : $( uname -sm )"
fi
if [[ -e "${LIVRABLE}/${VSIX_NOM}" ]]; then
  erreur "La VSIX existe deja dans le livrable : ${LIVRABLE}/${VSIX_NOM}"
fi

RACINE="$( cd "$( dirname "${BASH_SOURCE[0]}" )/.." && pwd )"
cd "${RACINE}"
# shellcheck source=kua/identite_agent.sh
source kua/identite_agent.sh

BUN_ATTENDU="$( jq -r '.packageManager' package.json )"
BUN_LU="bun@$( bun --version )"
if [[ "${BUN_LU}" != "${BUN_ATTENDU}" ]]; then
  erreur "Bun ${BUN_ATTENDU} attendu (packageManager), lu : ${BUN_LU}"
fi
NODE_LU="$( node --version )"
if [[ "${NODE_LU}" != v24.* ]]; then
  erreur "Node 24 attendu, lu : ${NODE_LU}"
fi

# Dossier de travail : remplace $RUNNER_TEMP hors Actions ; efface a la fin.
TRAVAIL="$( mktemp -d "${RUNNER_TEMP:-${TMPDIR:-/tmp}}/construire-extension.XXXXXX" )"
trap 'rm -rf "${TRAVAIL}"' EXIT

df -h / "${TRAVAIL}"

echo "== Verify Bun certificate revocation"
bun script/kilocode/bun-probe.ts --allow-unavailable

echo "== Zig ${ZIG_VERSION} (aides du bac a sable Linux)"
curl --fail --location --retry 3 \
  "https://ziglang.org/download/${ZIG_VERSION}/zig-linux-x86_64-${ZIG_VERSION}.tar.xz" \
  --output "${TRAVAIL}/zig.tar.xz"
echo "${ZIG_SHA256}  ${TRAVAIL}/zig.tar.xz" | sha256sum --check --status
tar -xJf "${TRAVAIL}/zig.tar.xz" -C "${TRAVAIL}"
rm "${TRAVAIL}/zig.tar.xz"
# Remplace $GITHUB_PATH : le PATH ne vaut que pour ce script.
export PATH="${TRAVAIL}/zig-linux-x86_64-${ZIG_VERSION}:${PATH}"

echo "== Syft ${SYFT_VERSION} (preuves SBOM)"
curl --fail --location --retry 3 \
  "https://github.com/anchore/syft/releases/download/v${SYFT_VERSION}/syft_${SYFT_VERSION}_linux_amd64.tar.gz" \
  --output "${TRAVAIL}/syft.tar.gz"
echo "${SYFT_SHA256}  ${TRAVAIL}/syft.tar.gz" | sha256sum --check --status
install -d "${TRAVAIL}/sbom-bin"
tar -xzf "${TRAVAIL}/syft.tar.gz" -C "${TRAVAIL}/sbom-bin" syft
rm "${TRAVAIL}/syft.tar.gz"
export PATH="${TRAVAIL}/sbom-bin:${PATH}"
syft version

# KILO_RELEASE : Kilo y passe l'identifiant du brouillon de version (script/version.ts) ;
# le code ne lit que sa presence (packages/script/src/index.ts, Script.release = !!KILO_RELEASE).
# Une valeur non vide donne le meme mode : pas de cartes de source, KILO_BUILD_KIND 'release'.
# KILO_VERSION hors 0.0.0-* et sans KILO_CHANNEL : canal "latest", base kua.db.
export KILO_VERSION="${KILO_VERSION_KUA}"
export KILO_RELEASE="true"
export KILO_PRE_RELEASE="false"

echo "== Construire le moteur"
./packages/opencode/script/build.ts

echo "== Verifier la version du moteur"
VERSION="$( packages/opencode/dist/@kilocode/cli-linux-x64/bin/kua --version )"
echo "kua --version : ${VERSION}"
grep -Fq "${KILO_VERSION_KUA}" <<< "${VERSION}" || erreur "Version du moteur inattendue : ${VERSION}"
du -sh packages/opencode/dist
df -h /

# Le moteur pour Linux, seul, pour le banc public (kua/banc-public/) : le contenu de bin/ a la racine, rg avec lui
# pour que le moteur ne telecharge rien.
echo "== Garder le moteur pour Linux"
RG_LINUX="ripgrep-${RG_VERSION}-x86_64-unknown-linux-musl"
mkdir -p "${TRAVAIL}/moteur-linux" "${TRAVAIL}/rg-linux" "${LIVRABLE}"
curl --fail --location --retry 3 \
  "https://github.com/BurntSushi/ripgrep/releases/download/${RG_VERSION}/${RG_LINUX}.tar.gz" \
  --output "${TRAVAIL}/rg-linux/rg.tar.gz"
echo "${RG_LINUX_SHA256}  ${TRAVAIL}/rg-linux/rg.tar.gz" | sha256sum --check --strict
tar -xzf "${TRAVAIL}/rg-linux/rg.tar.gz" -C "${TRAVAIL}/rg-linux"
cp -R packages/opencode/dist/@kilocode/cli-linux-x64/bin/. "${TRAVAIL}/moteur-linux/"
[[ ! -e "${TRAVAIL}/moteur-linux/rg" ]] || erreur "Le moteur pour Linux contient deja rg : rien a ajouter, revoir ce pas"
install -m 755 "${TRAVAIL}/rg-linux/${RG_LINUX}/rg" "${TRAVAIL}/moteur-linux/rg"
install -m 644 "${TRAVAIL}/rg-linux/${RG_LINUX}/LICENSE-MIT" "${TRAVAIL}/moteur-linux/ripgrep-LICENSE-MIT"
tar -C "${TRAVAIL}/moteur-linux" -czf "${LIVRABLE}/${MOTEUR_LINUX_NOM}" .
( cd "${LIVRABLE}" && sha256sum "${MOTEUR_LINUX_NOM}" > "${MOTEUR_LINUX_NOM}.sha256" && ls -l )

echo "== @vscode/vsce ${VSCE_VERSION}"
bun install -g "@vscode/vsce@${VSCE_VERSION}"

echo "== Construire l'extension"
# L'identite de Kua (kua/identite.json) est ecrite ici, apres l'installation gelee (bun.lock porte le
# nom de Kilo) et avant script/build.ts, qui ecrit la version au meme endroit. Le package.json de
# Kilo est remis a la fin.
MANIFESTE_KILO="${TRAVAIL}/package.json"
cp packages/kilo-vscode/package.json "${MANIFESTE_KILO}"
trap 'cp "${MANIFESTE_KILO}" "${RACINE}/packages/kilo-vscode/package.json"; rm -f "${RACINE}"/packages/kilo-vscode/package.nls{,.fr}.json; rm -rf "${TRAVAIL}"' EXIT
ecrire_identite_agent packages/kilo-vscode/package.json
# Les textes affiches du manifeste ne disent plus Kilo ni VS Code (chantier 1.6).
bun kua/filtrer-manifeste.ts packages/kilo-vscode/package.json
# La barre de l'agent : sans le catalogue, coupé, et ses info-bulles dans la langue de l'éditeur.
bun kua/barre-agent.ts packages/kilo-vscode/package.json
# GH_REPO (pas de l'extension seulement, comme dans le workflow) entre dans l'empreinte des
# sources du moteur (packages/kilo-vscode/script/local-bin.ts) ; hors Actions, ce depot.
(
  cd packages/kilo-vscode
  CLI_DIST_DIR=../../packages/opencode/dist GH_REPO="${GITHUB_REPOSITORY:-roblucci9302/kua-agent}" \
    bun script/build.ts
)

echo "== Verifier, completer et preparer la VSIX darwin-x64"
VSIX="packages/kilo-vscode/out/${VSIX_NOM}"
IDENTITE="$( unzip -p "${VSIX}" extension/package.json | jq -r '.publisher + "." + .name + "@" + .version + " " + .displayName' )"
ATTENDUE="$( jq -r --arg version "${KILO_VERSION_KUA}" '.publisher + "." + .name + "@" + $version + " " + .displayName' "${IDENTITE_AGENT}" )"
echo "Identite : ${IDENTITE}"
test "${IDENTITE}" = "${ATTENDUE}" || erreur "Identite de la VSIX inattendue : ${IDENTITE}"
# Le manifeste que l'utilisateur recoit, relu dans l'archive : aucun texte affiche ne nomme un autre produit.
unzip -p "${VSIX}" extension/package.json > "${TRAVAIL}/manifeste-livre.json"
bun kua/filtrer-manifeste.ts --verifier "${TRAVAIL}/manifeste-livre.json" \
  || erreur "Le manifeste de la VSIX nomme un autre produit (textes ci-dessus)"
# Sorties lues en entier avant grep -q : avec pipefail, grep -q qui s'arrete tot ferait
# echouer l'ecrivain du tube (SIGPIPE, sortie 141) ; les pas du workflow tournaient sans pipefail.
MANIFESTE="$( unzip -p "${VSIX}" extension.vsixmanifest )"
LISTE="$( unzip -l "${VSIX}" )"
grep -q 'TargetPlatform="darwin-x64"' <<< "${MANIFESTE}" \
  || erreur "La VSIX ne vise pas darwin-x64"
grep -q ' extension/bin/kua$' <<< "${LISTE}" || erreur "La VSIX n'a pas extension/bin/kua"
! grep -q ' extension/bin/kilo$' <<< "${LISTE}" || erreur "La VSIX a encore extension/bin/kilo"
# La page de l'agent est en deux fichiers (script/kua-differe.js) : sans le second, ni couleur ni dessin.
grep -q ' extension/package.nls.fr.json$' <<< "${LISTE}" || erreur "La VSIX n'a pas les textes français de la barre"
grep -q ' extension/dist/kua-suite.js$' <<< "${LISTE}" || erreur "La VSIX n'a pas extension/dist/kua-suite.js"
grep -q ' extension/dist/kua-cl100k.js$' <<< "${LISTE}" || erreur "La VSIX n'a pas extension/dist/kua-cl100k.js"
grep -q ' extension/dist/llamaTokenizer.js$' <<< "${LISTE}" || erreur "La VSIX n'a pas extension/dist/llamaTokenizer.js"
grep -q ' extension/dist/kua-langue-de.js$' <<< "${LISTE}" || erreur "La VSIX n'a pas extension/dist/kua-langue-de.js"
# La piece du dossier non approuve (M6c) voyage dans la VSIX, donc du meme commit que l'agent.
for FICHIER in package.json icons/kua-light.png icons/kua-dark.png; do
  grep -q " extension/${CHEMIN_DOSSIER}/${FICHIER}\$" <<< "${LISTE}" \
    || erreur "La VSIX n'a pas extension/${CHEMIN_DOSSIER}/${FICHIER}"
done

# rg embarque : le moteur le trouve par le PATH (src/kua/coupures.ts) au lieu de le
# telecharger depuis github.com au premier usage. Meme version que celle que le moteur
# telechargerait (core/src/ripgrep/binary.ts), empreinte verifiee.
RG_ARCHIVE="ripgrep-${RG_VERSION}-x86_64-apple-darwin"
RG_TRAVAIL="${TRAVAIL}/ripgrep"
mkdir -p "${RG_TRAVAIL}/vsix/extension/bin"
curl --fail --location --retry 3 \
  "https://github.com/BurntSushi/ripgrep/releases/download/${RG_VERSION}/${RG_ARCHIVE}.tar.gz" \
  --output "${RG_TRAVAIL}/rg.tar.gz"
echo "${RG_SHA256}  ${RG_TRAVAIL}/rg.tar.gz" | sha256sum --check --status
tar -xzf "${RG_TRAVAIL}/rg.tar.gz" -C "${RG_TRAVAIL}"
if grep -Eq ' extension/bin/(rg|ripgrep-LICENSE-MIT)$' <<< "${LISTE}"; then
  erreur "La VSIX contient deja extension/bin/rg : rien a ajouter, revoir ce pas"
fi
install -m 755 "${RG_TRAVAIL}/${RG_ARCHIVE}/rg" "${RG_TRAVAIL}/vsix/extension/bin/rg"
# Licence MIT de ripgrep, gardee avec le binaire.
install -m 644 "${RG_TRAVAIL}/${RG_ARCHIVE}/LICENSE-MIT" "${RG_TRAVAIL}/vsix/extension/bin/ripgrep-LICENSE-MIT"
VSIX_ABS="${PWD}/${VSIX}"
( cd "${RG_TRAVAIL}/vsix" && zip -X "${VSIX_ABS}" extension/bin/rg extension/bin/ripgrep-LICENSE-MIT )
LISTE="$( unzip -l "${VSIX}" )"
grep -q ' extension/bin/rg$' <<< "${LISTE}"
grep -q ' extension/bin/ripgrep-LICENSE-MIT$' <<< "${LISTE}"
# Droits d'execution gardes dans l'archive (unzip les rend a l'integration).
grep -Eq '^-rwxr-xr-x' <<< "$( zipinfo "${VSIX}" extension/bin/rg )"
mkdir -p "${RG_TRAVAIL}/controle"
unzip -q "${VSIX}" extension/bin/rg -d "${RG_TRAVAIL}/controle"
test -x "${RG_TRAVAIL}/controle/extension/bin/rg"
grep -q 'Mach-O 64-bit.*x86_64' <<< "$( file "${RG_TRAVAIL}/controle/extension/bin/rg" )"

# La somme est faite APRES l'ajout de rg : c'est elle que verifient l'assemblage et
# outils/verifier-agent-embarque.sh.
mkdir -p "${LIVRABLE}"
cp "${VSIX}" "${LIVRABLE}/"
(
  cd "${LIVRABLE}"
  sha256sum "${VSIX_NOM}" > "${VSIX_NOM}.sha256"
  cat "${VSIX_NOM}.sha256"
  ls -l
)
df -h /
