# À charger par « source » : l'identité attendue de l'agent, son contrôle dans la VSIX ou dans
# l'application, et son écriture à la construction. Utilisé par construire-extension.sh, integrer_agent.sh,
# assembler.sh et observer/observer.sh.
# Écrit pour le bash 3.2 de macOS ; demande jq.

IDENTITE_AGENT="$( cd "$( dirname "${BASH_SOURCE[0]}" )" && pwd )/identite.json"
ID_AGENT="kua.agent"
# La pièce sans programme qui parle dans un dossier non approuvé (M6c) : son dossier dans la VSIX, et l'identifiant sous
# lequel integrer_agent.sh la copie dans l'application.
ID_DOSSIER="kua.dossier"
CHEMIN_DOSSIER="kua/dossier-a-approuver"
MOTIF_VERSION_AGENT='^7\.8\.40-kua\.[0-9]+$'

# lire_identite_agent <package.json> : écrit « <identifiant> <version> » ; faux, avec un message, si
# l'identité ou la version n'est pas admise.
lire_identite_agent() {
  local lue id version
  lue="$( jq -r '"\(.publisher).\(.name) \(.version)"' "$1" 2>/dev/null )" || lue=""
  id="${lue%% *}"
  version="${lue#* }"
  if [[ "${id}" == "${ID_AGENT}" && "${version}" =~ ${MOTIF_VERSION_AGENT} ]]; then
    echo "${id} ${version}"
    return 0
  fi
  echo "Agent inattendu : ${id:-illisible}@${version:-illisible} (attendu ${ID_AGENT}, version 7.8.40-kua.<nombre>)" >&2
  return 1
}

# ecrire_identite_agent <package.json> : y écrit l'identité de kua/identite.json (éditeur, nom, nom
# affiché, dépôt), le reste inchangé. À la construction seulement, après l'installation des dépendances :
# bun.lock connaît le nom de Kilo, et l'installation gelée refuserait le nôtre.
ecrire_identite_agent() {
  local neuf
  neuf="$( jq --slurpfile identite "${IDENTITE_AGENT}" '. + $identite[0]' "$1" )" || return 1
  printf '%s\n' "${neuf}" > "$1"
}
