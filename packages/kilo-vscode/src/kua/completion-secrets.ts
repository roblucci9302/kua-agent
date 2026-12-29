// kua_change: module de Kua (« la complétion pendant la frappe ») : de quels fichiers rien ne part. Pur.
//
// La règle du moteur, recopiée mot pour mot de packages/opencode/src/kua/secrets.ts : l'extension n'importe pas le moteur, et
// refuse avant de demander. Une règle changée là-bas se recopie ici ; l'essai « kua completion editeur : secrets » compare
// les deux textes.

const MODELE_A_REMPLIR = /\.(?:example|sample|template)$/
/** La copie d'un fichier de secrets en est un : `cle.pem.old`, `id_rsa~`. */
const COPIE = /(?:\.(?:bak|backup|old|orig)|~)+$/
export const sansCopie = (nom: string) => nom.toLowerCase().replace(COPIE, "")

const TEXTES = [
  /^\.env|\.env(?:\.|$)|^\.dev\.vars/,
  /^id_(?:rsa|dsa|ecdsa|ed25519)(?!.*\.pub$)|\.(?:pem|key|p8|ppk)$/,
  /\.(?:tfvars|tfstate)(?:\.|$)/,
  /^(?:\.git-)?credentials(?:\.(?:json|ya?ml|toml|ini))?$|^auth\.json$/,
  /^service[-_]?account.*\.json$|^client_secret.*\.json$|firebase-adminsdk.*\.json$/,
  /^[._]netrc$|^\.(?:npmrc|pgpass|pypirc|htpasswd)$/,
  /^secrets?\.(?:ya?ml|json|toml)$|\.(?:secrets?|token)$/,
]

/** Un texte dont l'agent apprend les valeurs, pour les masquer. Seul son nom est jugé. */
export function estFichierDeSecrets(nom: string) {
  const vrai = sansCopie(nom)
  return !MODELE_A_REMPLIR.test(vrai) && TEXTES.some((sorte) => sorte.test(vrai))
}

/** Illisibles comme du texte : l'agent n'y apprendrait rien, et un `debug.keystore` ne mérite aucun avertissement. */
const ILLISIBLES = /\.(?:p12|pfx|jks|keystore)$/
const DOSSIERS = new Set(["secrets", ".ssh", ".aws", ".kube", ".gnupg"])
const IMPROPRE = /^[a-z][\w+.-]*:|[\0-\x1f\x7f]/

/**
 * Pour la complétion : rien de ce fichier ne doit partir. `relatif` : son chemin dans le projet, tel que l'éditeur l'envoie.
 * Aux fichiers que l'agent masque s'ajoutent les illisibles et des dossiers entiers. Un chemin vide, absolu, ou qui sort du
 * projet est refusé de même : on ne sait pas ce qu'il désigne.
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
  const nom = noms.at(-1) ?? ""
  return estFichierDeSecrets(nom) || ILLISIBLES.test(sansCopie(nom))
}
