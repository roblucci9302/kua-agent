// kua_change: fichier propre à Kua (M4b-1, « Kua répond par notre serveur »).
// KILO_CONFIG_CONTENT, posé par l'extension (packages/kilo-vscode/src/kua/modeles.ts), est fusionné après tout le reste :
// ses `model` et `small_model` effaceraient le choix fait dans Réglages > Modèles. Fonction pure.

const PREFIXE = "kua/"
const CHAMPS = ["model", "small_model"] as const

type Choix = { model?: string | null; small_model?: string | null }
type Contenu = Choix & { provider?: { kua?: { whitelist?: readonly string[] } } }

/**
 * `contenu` (KILO_CONFIG_CONTENT), où chaque choix de la configuration GLOBALE (`global`, jamais celle d'un projet) pour
 * un modèle de la liste de `kua` remplace le nôtre. Sans `provider.kua`, `contenu` est rendu tel quel.
 */
export function garderChoixGlobal<T extends Contenu>(contenu: T, global: Choix): T {
  const kua = contenu.provider?.kua
  if (!kua) return contenu
  const servis = new Set((kua.whitelist ?? []).map((cle) => `${PREFIXE}${cle}`))
  const gardes = CHAMPS.flatMap((champ) => {
    const choix = global[champ]
    return choix && servis.has(choix) ? [[champ, choix] as const] : []
  })
  return { ...contenu, ...Object.fromEntries(gardes) }
}
