#!/usr/bin/env bash
# Lance la passerelle sous son propre utilisateur, devant Anthropic ou devant le faux fournisseur.
# Usage : sudo demarrer-passerelle.sh <faux|reel>   (en réel, la clé sur l'entrée standard)
# La clé ne passe que d'une entrée standard à l'autre. En faux, une clé factice reconnaissable est tirée ici : le reste du
# parcours est le même, contrôles compris.
set -euo pipefail
set +x
MODE="${1:?faux ou reel}"
# shellcheck source=kua/vrai-modele/commun.sh
source "$( dirname "${BASH_SOURCE[0]}" )/commun.sh"
exiger_mac_de_github

case "${MODE}" in
  reel)
    CLE="$( cat )"
    [[ -n "${CLE}" ]] || echec "secret ANTHROPIC_API_KEY absent"
    # Le contrôle de la séparation cherche cette forme : une clé d'une autre forme lui échapperait.
    grep -qE '^sk-an[t]-[A-Za-z0-9_-]{20,}$' <( printf '%s\n' "${CLE}" ) || echec "la cle n'a pas la forme que le controle sait chercher"
    export KUA_VRAI_MODELE=oui
    ;;
  faux)
    CLE="sk-""ant-factice-$( openssl rand -hex 24 )"
    export KUA_AMONT_ANTHROPIC="http://127.0.0.1:${PORT_FAUX}"
    nohup "${NODE}" "${PRIVE}/kua/vrai-modele/faux-anthropic.mjs" "${PORT_FAUX}" "${PRIVE}/faux-fournisseur.jsonl" > "${PRIVE}/faux.log" 2>&1 < /dev/null &
    attendre_que 15 grep -q "pret\|prêt" "${PRIVE}/faux.log" || echec "le faux fournisseur n'a pas demarre"
    ;;
  *) echec "mode inconnu" 2 ;;
esac

export KUA_PASSERELLE_PORT="${PORT}" KUA_ADRESSE_PUBLIQUE="http://127.0.0.1:${PORT}" KUA_SERVICE_COMPTES=faux
export KUA_PLAFOND_JOUR_DOLLARS="${PLAFOND}" KUA_PLAFOND_COMPTE_DOLLARS="${PLAFOND}"
KUA_SECRET_ADMIN="$( openssl rand -hex 32 )"
export KUA_SECRET_ADMIN
printf '{"adresse":"%s","secretAdmin":"%s","journal":"%s"}' "${KUA_ADRESSE_PUBLIQUE}" "${KUA_SECRET_ADMIN}" "${JOURNAL}" > "${PRIVE}/acces.json"

: > "${JOURNAL}"
chmod 644 "${JOURNAL}"
cd /private/var/empty
printf '%s' "${CLE}" | nohup sudo -u "${COMPTE_PASSERELLE}" \
  --preserve-env=KUA_VRAI_MODELE,KUA_AMONT_ANTHROPIC,KUA_PASSERELLE_PORT,KUA_ADRESSE_PUBLIQUE,KUA_SERVICE_COMPTES,KUA_PLAFOND_JOUR_DOLLARS,KUA_PLAFOND_COMPTE_DOLLARS,KUA_SECRET_ADMIN \
  "${NODE}" --disable-sigusr1 "${PUBLIC}/kua/vrai-modele/passerelle.mjs" "${ECHANGES}" >> "${JOURNAL}" 2> "${PRIVE}/passerelle.log" &
unset CLE
if ! attendre_que 20 grep -q '^passerelle sur ' "${JOURNAL}"; then
  cat "${PRIVE}/passerelle.log"
  echec "la passerelle n'a pas demarre"
fi
echo "passerelle prete (${MODE}), plafond ${PLAFOND} \$ pour ce lancement"
