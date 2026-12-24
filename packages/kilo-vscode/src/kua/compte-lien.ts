// kua_change: module de Kua (M6a, « se connecter à Kua ») : la seule adresse `kua://kua.agent/…` que l'extension écoute, le
// lien de connexion. L'éditeur la remet sans question, et n'importe quelle page web peut l'ouvrir : seule une tentative
// demandée par ce Mac a un effet (compte.ts).
import { Secret } from "./compte-coffre"
import type { Compte } from "./compte"

const CHEMIN = "/kua/connexion"
/** Ce que le serveur met à la place du code quand le lien ne vaut plus rien. */
const LIEN_EXPIRE = "expire"

/** `montrer` : met le panneau de l'agent au premier plan ; seulement si le lien répond à une demande de ce Mac. */
export async function recevoirAdresse(
  uri: { path: string; query: string },
  compte: Compte,
  montrer: () => void,
): Promise<void> {
  if (uri.path !== CHEMIN) return
  const parametres = new URLSearchParams(uri.query)
  const tentative = Secret.safeParse(parametres.get("tentative"))
  const code = Secret.safeParse(parametres.get("code"))
  if (!tentative.success) return
  if (!code.success && parametres.get("erreur") !== LIEN_EXPIRE) return
  await compte.recevoir({ tentative: tentative.data, code: code.data }, montrer)
}
