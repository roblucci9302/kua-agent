#!/bin/bash
# Lance la passerelle sous son propre utilisateur, devant le vrai fournisseur ou devant le faux.
# Usage : sudo demarrer-passerelle.sh <modèle ou équipe de choix.json, faux ou faux-equipe> <plafond en dollars>   (pour un
# vrai, la clé sur l'entrée standard). Le modèle et le plafond ont été contrôlés par lancement.mjs ; la passerelle les contrôle encore.
# La clé ne passe que d'une entrée standard à l'autre. En faux, une clé factice reconnaissable est tirée ici : le reste du
# parcours est le même, contrôles compris.
set -euo pipefail
set +x
MODELE="${1:?modele manquant}"
PLAFOND="${2:?plafond manquant}"
# shellcheck source=kua/vrai-modele/commun.sh
source "$( dirname "${BASH_SOURCE[0]}" )/commun.sh"
exiger_mac_de_github

[[ "${MODELE}" =~ ^[a-z0-9.-]+$ ]] || echec "modele mal forme" 2

case "${MODELE}" in
  faux | faux-equipe)
    CLE="sk-""ant-factice-$( openssl rand -hex 24 )"
    export KUA_AMONT_ANTHROPIC="http://127.0.0.1:${PORT_FAUX}"
    nohup "${NODE}" "${PRIVE}/kua/vrai-modele/faux-anthropic.mjs" "${PORT_FAUX}" "${PRIVE}/faux-fournisseur.jsonl" "${MODELE}" > "${PRIVE}/faux.log" 2>&1 < /dev/null &
    attendre_que 15 grep -q "pret\|prêt" "${PRIVE}/faux.log" || echec "le faux fournisseur n'a pas demarre"
    ;;
  *)
    CLE="$( cat )"
    # Le contrôle de la séparation cherche ces deux formes : une clé d'une autre forme lui échapperait. La passerelle refuse
    # ensuite celle d'un autre fournisseur que le sien, et nomme le secret qui manque.
    [[ -z "${CLE}" ]] || grep -qE '^(sk-an[t]-[A-Za-z0-9_-]{20,}|sk-o[r]-v1-[0-9a-f]{64})$' <( printf '%s\n' "${CLE}" ) \
      || echec "la cle n'a pas une forme que le controle sait chercher"
    export KUA_VRAI_MODELE=oui
    ;;
esac

export KUA_BANC_MODELE="${MODELE}" KUA_PASSERELLE_PORT="${PORT}" KUA_ADRESSE_PUBLIQUE="http://127.0.0.1:${PORT}" KUA_SERVICE_COMPTES=faux
export KUA_PLAFOND_JOUR_DOLLARS="${PLAFOND}" KUA_PLAFOND_COMPTE_DOLLARS="${PLAFOND}"
KUA_SECRET_ADMIN="$( openssl rand -hex 32 )"
export KUA_SECRET_ADMIN
printf '{"adresse":"%s","secretAdmin":"%s","journal":"%s","modele":"%s"}' "${KUA_ADRESSE_PUBLIQUE}" "${KUA_SECRET_ADMIN}" "${JOURNAL}" "${MODELE}" > "${PRIVE}/acces.json"

: > "${JOURNAL}"
chmod 644 "${JOURNAL}"
cd /private/var/empty
printf '%s' "${CLE}" | nohup sudo -u "${COMPTE_PASSERELLE}" \
  --preserve-env=KUA_BANC_MODELE,KUA_VRAI_MODELE,KUA_AMONT_ANTHROPIC,KUA_PASSERELLE_PORT,KUA_ADRESSE_PUBLIQUE,KUA_SERVICE_COMPTES,KUA_PLAFOND_JOUR_DOLLARS,KUA_PLAFOND_COMPTE_DOLLARS,KUA_SECRET_ADMIN \
  "${NODE}" --disable-sigusr1 "${PUBLIC}/kua/vrai-modele/passerelle.mjs" "${ECHANGES}" >> "${JOURNAL}" 2> "${PRIVE}/passerelle.log" &
unset CLE
if ! attendre_que 20 grep -q '^passerelle sur ' "${JOURNAL}"; then
  cat "${PRIVE}/passerelle.log"
  echec "la passerelle n'a pas demarre : $( tail -n 1 "${PRIVE}/passerelle.log" )"
fi
echo "passerelle prete (${MODELE}), plafond ${PLAFOND} \$ pour ce lancement"
