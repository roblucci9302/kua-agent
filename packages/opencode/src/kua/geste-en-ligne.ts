// kua_change: module de Kua : la marque d'un geste de l'agent sur un site public (`navigateur-agir.ts`).
//
// Seul un clic y répond : ni une règle « autoriser », ni « toujours », ni « tout permettre », ni l'approbation automatique. Elle
// n'ouvre rien d'autre : à la différence de `sandboxEscalation`, elle ne fait sortir aucune commande du bac. L'extension lit
// la même marque dans `kilo-vscode/src/commands/toggle-auto-approve.ts`.
export const GESTE_EN_LIGNE = "gesteEnLigne"

export const estEnLigne = (demande: { readonly metadata?: Readonly<Record<string, unknown>> }): boolean =>
  demande.metadata?.[GESTE_EN_LIGNE] === true
