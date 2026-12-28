#!/bin/bash
# Prépare la machine, sans aucune clé : l'utilisateur de la passerelle, les outils que Kua peut lire, ce qu'il ne doit pas lire.
# Usage : sudo bash kua/vrai-modele/installer.sh <dépôt> <dossier de Node>
set -euo pipefail
DEPOT_GIT="${1:?depot manquant}"
NODE_SOURCE="${2:?dossier de Node manquant}"
# shellcheck source=kua/vrai-modele/commun.sh
source "$( dirname "${BASH_SOURCE[0]}" )/commun.sh"
exiger_mac_de_github

sysadminctl -addUser "${COMPTE_PASSERELLE}" -password "$( openssl rand -hex 24 )" -home /private/var/empty > /dev/null 2>&1
id "${COMPTE_PASSERELLE}"
if dseditgroup -o checkmember -m "${COMPTE_PASSERELLE}" admin > /dev/null; then echec "l'utilisateur de la passerelle est administrateur"; fi

mkdir -p "${PUBLIC}" "${PRIVE}" "${ECHANGES}" "${JOURNAL_DIR}" "${RESULTATS}"
chmod 700 "${PRIVE}"
ditto "${NODE_SOURCE}" "${PUBLIC}/node"
ditto "${DEPOT_GIT}/kua" "${PRIVE}/kua"
ditto "${DEPOT_GIT}/kua" "${PUBLIC}/kua"
# L'agent ne doit lire ni les essais cachés, ni le juge, ni les réponses du faux fournisseur : ni ici, ni dans le dépôt.
for CACHE in caches essais temoins juger.mjs faux-anthropic.mjs; do
  rm -rf "${PUBLIC}/kua/vrai-modele/${CACHE:?}" "${DEPOT_GIT}/kua/vrai-modele/${CACHE:?}"
done
# Ni les seuils et la grille qui jugent la qualité de ses projets.
rm -rf "${PUBLIC:?}/kua/qualite" "${DEPOT_GIT:?}/kua/qualite"
# Une réponse complète à « application » ; seance.sh retire aussi la copie de Kua quand « evolution » n'est pas jouée.
rm -rf "${DEPOT_GIT:?}/.git" "${DEPOT_GIT:?}/kua/vrai-modele/projets/evolution" "${DEPOT_GIT:?}/kua/vrai-modele/projets/evolution-autre"
chown -R root:wheel "${PUBLIC}" "${PRIVE}" "${JOURNAL_DIR}" "${RESULTATS}"
chmod -R go-w,go+rX "${PUBLIC}" "${JOURNAL_DIR}" "${RESULTATS}"
chown "${COMPTE_PASSERELLE}" "${ECHANGES}"
chmod 700 "${ECHANGES}"
echo "machine prete"
