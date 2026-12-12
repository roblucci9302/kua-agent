// kua_change: fichier propre à Kua (N6, « la connexion perdue ») : ébauche, les essais sont rouges jusqu'à la réponse.
import type { KiloClient } from "@kilocode/sdk/v2/client"

export async function reessayerConnexion(_client: KiloClient | null, _sessionID: string, _directory: string): Promise<number> {
  throw new Error("N6 : Réessayer pas encore relié")
}
