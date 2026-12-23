# À charger par « source » : l'identité de l'agent, lue dans la VSIX ou dans l'application, jamais
# supposée. Utilisé par integrer_agent.sh, assembler.sh et observer/observer.sh.
# Écrit pour le bash 3.2 de macOS ; demande jq.

# kilocode.kilo-code : l'agent d'avant M2.
IDS_AGENT=( "kua.agent" "kilocode.kilo-code" )
MOTIF_VERSION_AGENT='^7\.8\.40-kua\.[0-9]+$'

# lire_identite_agent <package.json> : écrit « <identifiant> <version> » ; faux, avec un message, si
# l'identité ou la version n'est pas admise.
lire_identite_agent() {
  local lue id version admis
  lue="$( jq -r '"\(.publisher).\(.name) \(.version)"' "$1" 2>/dev/null )" || lue=""
  id="${lue%% *}"
  version="${lue#* }"
  for admis in "${IDS_AGENT[@]}"; do
    if [[ "${id}" == "${admis}" && "${version}" =~ ${MOTIF_VERSION_AGENT} ]]; then
      echo "${id} ${version}"
      return 0
    fi
  done
  echo "Agent inattendu : ${id:-illisible}@${version:-illisible} (attendu ${IDS_AGENT[*]}, version 7.8.40-kua.<nombre>)" >&2
  return 1
}

# agents_presents <dossier des extensions> : les identifiants admis qui y ont un dossier, un par ligne.
agents_presents() {
  local admis
  for admis in "${IDS_AGENT[@]}"; do
    [[ ! -e "$1/${admis}" ]] || echo "${admis}"
  done
}
