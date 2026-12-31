// kua_change: fichier propre à Kua (« mémoire discrète »).
// Les pannes du résumé d'arrière-plan de la mémoire (packages/kilo-memory/src/effect/capture.ts) : la réponse de l'IA était
// mal formée, le résumé de secours est gardé. L'utilisateur n'a rien à faire, donc rien ne s'affiche.
const RESUME_RATE = new Set<unknown>(["digest parse_error", "consolidate parse_error"])

export const panneDiscrete = (reason: unknown) => RESUME_RATE.has(reason)
