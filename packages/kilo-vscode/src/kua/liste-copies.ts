// kua_change: une lecture ratée de `git worktree list` n'est pas une réponse (« aucune copie » en ferait oublier).
// Une relecture tout de suite, chaque échec au journal ; « undefined » : pas pu lire, rien n'est conclu.
export async function listeDesCopies(lire: () => Promise<string>, log: (msg: string) => void): Promise<string | undefined> {
  for (const lecture of [1, 2]) {
    try {
      return await lire()
    } catch (erreur) {
      log(`git worktree list failed (lecture ${lecture} sur 2) : ${erreur}`)
    }
  }
  return undefined
}
