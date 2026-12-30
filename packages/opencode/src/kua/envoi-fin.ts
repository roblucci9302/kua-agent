// kua_change: fichier propre à Kua (« Envoyer maintenant »). La fin d'une réponse arrêtée pour laisser partir le message
// en attente. Ni « stop » (elle n'est pas complète), ni une erreur (rien n'a échoué). Sans import : lu par message-v2.
export const FIN = "superseded"

/** Coupée avant d'avoir rien rendu d'autre que de la réflexion : elle ne repart pas vers le modèle, comme après « Stop ». */
export function sansRendu(info: { finish?: string }, parts: readonly { type: string }[]) {
  return info.finish === FIN && parts.every((part) => part.type === "step-start" || part.type === "reasoning")
}
