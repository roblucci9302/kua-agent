// kua_change: module de Kua. Comment la fenêtre « Agents » tient une conversation, sans rien y changer (kua/annexe.ts).
import { resolveManagedSession } from "../agent-manager/reveal-session"

/** Rien si elle n'est pas à elle. `montre` : c'est celle qu'elle affiche ; `boite` : la copie qui range son brouillon. */
export function tenue(
  contexts: Parameters<typeof resolveManagedSession>[0],
  directories: ReadonlyMap<string, string>,
  sessionID: string,
  affichee: string | undefined,
): { montre: boolean; boite: string } | undefined {
  const cible = resolveManagedSession(contexts, directories, sessionID)
  return cible && { montre: affichee === sessionID, boite: `agent-manager:${cible.worktreeId ?? "local"}` }
}
