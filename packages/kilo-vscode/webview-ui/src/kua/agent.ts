// kua_change: fichier propre à Kua : le nom des agents fournis par Kua sur leur carte. Seuls ceux qui ont déjà un nom
// ont une ligne ici ; les autres, et les agents de l'utilisateur, gardent le leur.
import { texteKua } from "./textes"

export function titreAgent(
  langue: string,
  agents: readonly { name: string; native?: boolean }[],
  type: string,
): string | undefined {
  if (!agents.some((agent) => agent.name === type && agent.native)) return undefined
  return texteKua(langue, `kua.agent.${type}`)
}
