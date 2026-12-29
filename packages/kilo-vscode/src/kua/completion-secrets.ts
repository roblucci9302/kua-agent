// kua_change: module de Kua (« la complétion pendant la frappe ») : de quels fichiers rien ne part. Pur.
//
// La règle du moteur, recopiée mot pour mot de packages/opencode/src/kua/secrets.ts : l'extension n'importe pas le moteur, et
// refuse avant de demander. Une règle changée là-bas se recopie ici ; l'essai « kua completion editeur : secrets » compare
// les deux textes.

const MODELE_A_REMPLIR = /\.(?:example|sample|template)$/
const FICHIERS = /^\.env|^credentials\.json$|^service-account.*\.json$|\.(?:pem|key)$|^\.npmrc$/

export function estFichierDeSecrets(nom: string) {
  const petit = nom.toLowerCase()
  return FICHIERS.test(petit) && !MODELE_A_REMPLIR.test(petit)
}

const FICHIERS_EN_PLUS = [
  /\.env(?:\.|$)|^\.dev\.vars/,
  /^id_(?:rsa|dsa|ecdsa|ed25519)(?!.*\.pub$)/,
  /\.(?:p8|p12|pfx|ppk|jks|keystore)$/,
  /\.(?:tfvars|tfstate)(?:\.|$)/,
  /^(?:\.git-)?credentials(?:\.(?:ya?ml|toml|ini))?$|^auth\.json$/,
  /^service[-_]?account.*\.json$|^client_secret.*\.json$|firebase-adminsdk.*\.json$/,
  /^[._]netrc$|^\.(?:pgpass|pypirc|htpasswd)$/,
  /^secrets?\.(?:ya?ml|json|toml)$|\.(?:secrets?|token)$/,
]
const DOSSIERS = new Set(["secrets", ".ssh", ".aws", ".kube", ".gnupg"])
/** La copie d'un fichier de secrets en est un : `cle.pem.old`, `id_rsa~`. */
const COPIE = /(?:\.(?:bak|backup|old|orig)|~)+$/
const IMPROPRE = /^[a-z][\w+.-]*:|[\0-\x1f\x7f]/

/**
 * Pour la complétion : rien de ce fichier ne doit partir. `relatif` : son chemin dans le projet, tel que l'éditeur l'envoie.
 * Plus large que la liste ci-dessus, où l'agent lit quels fichiers masquer. Un chemin vide, absolu, ou qui sort du projet
 * est refusé de même : on ne sait pas ce qu'il désigne.
 */
export function estCheminDeSecrets(relatif: string) {
  const chemin = relatif.normalize("NFKC").toLowerCase()
  if (IMPROPRE.test(chemin)) return true
  const ecrits = chemin.split(/[\\/]/)
  if (ecrits.includes("..")) return true
  // Windows ignore les points et les blancs en fin de nom.
  const noms = ecrits.filter((nom) => nom !== ".").map((nom) => nom.replace(/[. ]+$/, ""))
  if (noms.length === 0 || noms.includes("")) return true
  if (noms.some((un) => DOSSIERS.has(un))) return true
  const nom = (noms.at(-1) ?? "").replace(COPIE, "")
  if (MODELE_A_REMPLIR.test(nom)) return false
  return estFichierDeSecrets(nom) || FICHIERS_EN_PLUS.some((sorte) => sorte.test(nom))
}
