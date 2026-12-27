// kua_change: fichier propre à Kua. Le fournisseur de modèles de Kua, tel que la page le reçoit (`FOURNISSEUR_KUA` de
// src/kua/modeles.ts, que la page n'importe pas : il amènerait ses schémas).
export const FOURNISSEUR_KUA = "kua"

/** La liste de Kua est là : aucune organisation ne peut plus changer le modèle, même pendant qu'elle est relue. */
export const listeDeKua = (connectes: readonly string[]) => connectes.includes(FOURNISSEUR_KUA)
